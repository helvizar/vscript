// VScript v1.5.0 - AI Script Doctor. Pure helpers: prompt, validation and merge. No network, no storage.
//
// Flow (see geminiService.structureFullScript):
//   1. Phases are locked locally (FASE n = Act n) or split by the AI at scene/mood transitions.
//   2. ONE Gemini request receives all 5 phases and returns a polished text per phase, a short log, lore candidates
//      and production notes. One request (not five) keeps the 5-RPM / 20-RPD free tier usable.
//   3. applyDoctor() checks every phase: if its word count drifts more than +-10% from the raw phase, or its text
//      is unusable, THAT phase keeps the raw text. A safety net then fixes any leftover stiff "tidak" and banned
//      poetic words. The raw split is returned too, so the UI can offer "Revert to Raw Script".

import { PHASE_DEFINITIONS, countSpokenWords } from './schema.js';
import { LORE_CATEGORIES, isKnownLore, loadDiscoveredLore } from './loreStore.js';
import { seriesPromptBlock } from './seriesContext.js';
import { buildProductionSheet, checkScriptCompliance, composePhaseText, normalizeAiPhaseText, withPhaseTitles } from './scriptStructurer.js';

export const WORD_TOLERANCE = 0.1; // each polished phase must stay within +-10% of the raw phase

const SYSTEM = `You are the AI Script Doctor inside VScript, a studio for voice-acted Indonesian M4F ASMR roleplay (character: Dio Vesper). Reply with ONLY valid JSON. No markdown, no commentary.`;

const keyOf = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, '');
const wordsOfLines = (lines) => lines.reduce((n, l) => n + countSpokenWords(l.dialog), 0);

/** Allowed word range of one phase after polishing. */
export const wordRange = (rawWords) => ({
  min: Math.floor(rawWords * (1 - WORD_TOLERANCE)),
  max: Math.ceil(rawWords * (1 + WORD_TOLERANCE)),
});

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

/**
 * phases: [{ key, lines }] (the locked or AI-split raw phases). headers: { key: { label, time } }.
 * One prompt for the direct Gemini call; includeSystem adds the role line for a web chat.
 */
export function buildDoctorPrompt({ phases, headers = {}, pronounRegister = 'aku - kamu', loreContext = '', seriesContext = '', includeSystem = false }) {
  const sections = phases
    .map((p, i) => {
      const def = PHASE_DEFINITIONS[i];
      const raw = wordsOfLines(p.lines);
      const { min, max } = wordRange(raw);
      const h = headers[p.key];
      return [
        `### ${def.key} = Act ${i + 1}: ${def.title}${h?.label ? ` (${h.label}${h.time ? `, ${h.time}` : ''})` : ''}`,
        `raw spoken words: ${raw}. Allowed after polish: ${min}-${max}.`,
        composePhaseText(p.lines) || '(empty phase: return an empty string)',
      ].join('\n');
    })
    .join('\n\n');

  return `${includeSystem ? `${SYSTEM}\n\n` : ''}You are polishing a voice-acting script for Dio Vesper. The 5 phases below are FIXED. Never move a line, sentence or beat from one phase to another and never merge phases. Polish INSIDE each phase only.

TASKS (per phase)
1. Voice-acting flow: rewrite tongue-twisters, overly long single-breath sentences (more than ~22 words) and awkward phrasing that is hard to speak smoothly. Short, breathable sentences. Natural rhythm for close-mic ASMR.
2. Story consistency: fix logic gaps between scenes, stiff transitions and contradictions so the story flows in everyday conversational Indonesian. Keep every story beat and fact.
3. Register: pronouns ${pronounRegister}. Address the listener individually as "kamu", never as a crowd. Replace stiff formal "tidak" with "ga" or "ngga" (skip this only for saya - kamu / anda - saya).
4. Banned words: never use kalut, sendu, merengkuh, rengkuh, nestapa, sembilu, pilu, aksara, larat (any affix). Use everyday words instead.
5. Cues: keep every [SFX: ...] (Indonesian wording is fine) and [PAUSE Xs]. Refine pauses and pacing: use [PAUSE 1s]-[PAUSE 3s] at emotional beats. You may add a few cues where the scene needs them. Vocal register tags go on their own: [WHISPER], [SOFT], [NORMAL], [INTENSE], written before the lines they apply to, only when the voice changes.
6. WORD BALANCE: each phase must stay within the allowed word range given under its heading (about +-10% of the raw length). Count spoken words only, not [cues]. Do not summarise, do not pad.
7. Production: for every [SFX: ...] cue give a clean 2-4 word ENGLISH Pixabay search phrase. For every phase give a short English "eq" (mixing direction) and "ambience" note. Fill them even when the script has none.
8. Lore: list NEW facts about Dio or the world that are NOT in KNOWN LORE (max 6).

HARD RULES
- Keep the story, names, places and events. Do not add spoilers from other phases.
- Dio's canon: birthday 24 December, tear allergy, motorcycle, he never sings. His look: single tiny black dot ear stud, thin silver chain necklace, minimalist silver rings. No dangling or hoop earrings, no moles.
- Text per phase: one row per spoken line, rows separated by \\n. No HTML, no markdown, no phase headers, no title, no (editing notes).

Return ONE JSON object and nothing else:
{
  "phases": [ { "key": "open_loop" | "immersion" | "re_hook" | "klimaks" | "outro", "text": string } ],
  "log": [ string ],
  "lore": [ { "text": string, "category": ${LORE_CATEGORIES.map((c) => `"${c}"`).join(' | ')} } ],
  "production": {
    "mix": [ { "phase": "open_loop" | "immersion" | "re_hook" | "klimaks" | "outro", "eq": string, "ambience": string } ],
    "sfx": [ { "cue": string, "keyword": string } ]
  }
}
"log" = 3-8 short English bullets saying what you improved (for example "Act 2: split 3 long sentences", "Act 3: fixed the jump from the call to the street").

KNOWN LORE (canon, never contradict):
${loreContext || '(none)'}
${seriesPromptBlock(seriesContext)}
PHASES
${sections}`;
}

// ---------------------------------------------------------------------------
// Safety net: deterministic fixes the AI may have missed
// ---------------------------------------------------------------------------

const BANNED_SWAPS = [
  [/\b(me|mem|meng|di|ter)?kalut(an|nya)?\b/gi, 'panik'],
  [/\bsendu\b/gi, 'murung'],
  [/\b(me|mem|meng)?rengkuh(kan|i)?\b/gi, 'peluk'],
  [/\bnestapa\b/gi, 'sedih'],
  [/\bsembilu\b/gi, 'perih'],
  [/\bpilu\b/gi, 'sedih'],
  [/\baksara\b/gi, 'tulisan'],
  [/\blarat\b/gi, 'tersesat'],
];
const matchCase = (from, to) => (from[0] === from[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to);

/** Fixes leftover banned poetic words and (outside formal registers) stiff "tidak". Returns { text, fixed }. */
export function safetyNet(text, { formal = false } = {}) {
  let fixed = 0;
  let out = String(text || '');
  for (const [re, to] of BANNED_SWAPS) {
    out = out.replace(re, (m) => {
      fixed++;
      return matchCase(m, to);
    });
  }
  if (!formal) {
    // Only dialogue: [cues] stay untouched
    out = out
      .split(/(\[[^\]]*\])/)
      .map((part) =>
        part.startsWith('[')
          ? part
          : part.replace(/\btidak\b/gi, (m) => {
              fixed++;
              return matchCase(m, 'ga');
            })
      )
      .join('');
  }
  return { text: out, fixed };
}

// ---------------------------------------------------------------------------
// Apply
// ---------------------------------------------------------------------------

/**
 * base = the raw structured result ({ phases, production, lore, issues, headers, notes, ... }).
 * json = the Doctor JSON. Returns { phases, rawPhases, lore, issues, production, polish } where polish =
 * { log, stats, kept, applied, warnings }. A phase the Doctor broke (empty, off-balance, unparseable) keeps its raw text.
 */
export function applyDoctor(base, json, { pronounRegister = 'aku - kamu', modelUsed = '' } = {}) {
  const formal = /saya|anda/i.test(pronounRegister);
  const list = Array.isArray(json?.phases) ? json.phases : [];
  const warnings = [];
  const stats = [];
  const log = (Array.isArray(json?.log) ? json.log : []).map((l) => String(l || '').trim()).filter(Boolean).slice(0, 8);
  let safetyFixes = 0;

  const phases = base.phases.map((raw, i) => {
    const def = PHASE_DEFINITIONS[i];
    const rawWords = wordsOfLines(raw.lines);
    const entry = list.find((x) => keyOf(x?.key) === keyOf(def.key)) || null;
    const keep = (why) => {
      if (why) warnings.push(`Act ${i + 1} kept the raw text: ${why}.`);
      stats.push({ key: def.key, rawWords, words: rawWords, kept: true });
      return raw;
    };
    if (!raw.lines.length) return keep('');
    if (!entry || typeof entry.text !== 'string' || !entry.text.trim()) return keep('the Doctor returned no text for it');

    const net = safetyNet(entry.text, { formal });
    const lines = normalizeAiPhaseText(net.text, raw.lines[0]?.register);
    const words = wordsOfLines(lines);
    const { min, max } = wordRange(rawWords);
    if (!lines.length || words < min || words > max) {
      const diff = rawWords ? Math.round(((words - rawWords) / rawWords) * 100) : 0;
      return keep(`the polished version was ${diff > 0 ? '+' : ''}${diff}% of the raw length (limit +-10%)`);
    }
    safetyFixes += net.fixed;
    stats.push({ key: def.key, rawWords, words, kept: false });
    return { ...raw, lines };
  });

  const polishedCount = stats.filter((s) => !s.kept).length;
  if (safetyFixes) log.push(`Safety net replaced ${safetyFixes} leftover stiff or banned ${safetyFixes === 1 ? 'word' : 'words'}.`);

  // lore: Doctor candidates are merged with the ones the structure step found
  const discovered = loadDiscoveredLore();
  const seen = [...(base.lore || [])];
  const lore = [...(base.lore || [])];
  for (const c of Array.isArray(json?.lore) ? json.lore : []) {
    const text = String(c?.text || '').trim();
    if (!text || isKnownLore(text, [...discovered, ...seen])) continue;
    seen.push({ text });
    lore.push({ id: `cand_${Date.now().toString(36)}_${lore.length}`, text, category: LORE_CATEGORIES.includes(c?.category) ? c.category : 'Habits', source: 'AI Script Doctor' });
    if (lore.length >= 10) break;
  }

  // production: rebuild SFX rows from the POLISHED lines. Notes written in the script still win for EQ / mix.
  const ai = json?.production || {};
  const production = { ...buildProductionSheet(phases.map((p) => ({ ...p, lines: p.lines })), ai, base.notes || {}), source: 'ai' };

  const issues = checkScriptCompliance(withPhaseTitles(phases), { pronounRegister });
  return {
    phases,
    rawPhases: base.phases,
    lore,
    issues,
    production,
    polish: { log, stats, applied: polishedCount > 0, warnings, polishedCount, modelUsed },
  };
}

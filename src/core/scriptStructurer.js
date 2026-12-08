// VScript - pure helpers for "AI Auto Structure": no network, no storage.
//   extractTags()         pulls [SFX: ...], [PAUSE Xs] and [REGISTER - N WPM] tags out of text
//   structureOffline()    deterministic 5-phase split (also the safety net when Gemini fails or shortens the script)
//   normalizeAiPhases()   cleans the JSON Gemini returns into { key, beatSummary, lines[] }
//   checkScriptCompliance() style and canon checks (stiff Indonesian, banned words, canon violations)
// Line shape matches schema.js normalizePhaseLine: { register, cue, pauseSeconds, dialog }.
// A single cue is stored bare ("SFX: hujan tipis"); several are stored as "[SFX: a] [SFX: b]" (sopParser cueGroups).

import {
  PHASE_DEFINITIONS,
  V3_REGISTER_KEYS,
  blocksFromPhases,
  countSpokenWords,
  createPhaseLine,
  normalizeEpisode,
  normalizeProductionSheet,
  resolveRegister,
} from './schema.js';
import { LORE_CATEGORIES, isKnownLore, loadDiscoveredLore } from './loreStore.js';
import { seriesPromptBlock } from './seriesContext.js';
import { isVocalCue } from './cues.js';
import {
  extractEditingNotes,
  isTimestampOrHeadingCue,
  parsePhaseHeader,
  parseStructuralHeading,
  preprocessScript,
  sanitizeTitleCandidate,
} from './phaseParser.js';

const PAUSE_RE = /^(?:pause|jeda)\s*:?\s*(\d+(?:[.,]\d+)?)\s*(?:s|sec|secs|second|seconds|detik|dtk)?$/i;
const SFX_RE = /^sfx\s*:\s*(.+)$/i;
const REG_RE = /^([a-z][a-z /]*?)\s*[-–—•·]\s*\d{2,3}\s*wpm\b(.*)$/i;
const BARE_REG_RE = /^(whisper|soft|normal|intense)$/i;

const stripSpans = (s) => String(s || '').replace(/<\/?span[^>]*>/gi, '');

/** "WHISPER" | "Soft Comfort" | anything -> one of WHISPER / SOFT / NORMAL / INTENSE. */
export function toV3Register(name, fallback = 'SOFT') {
  const up = String(name || '').trim().toUpperCase();
  if (V3_REGISTER_KEYS.includes(up)) return up;
  const r = resolveRegister(name).name;
  if (V3_REGISTER_KEYS.includes(r)) return r;
  if (/whisper|intimate|bisik/i.test(r)) return 'WHISPER';
  if (/yandere|energetic|tsundere|intens/i.test(r)) return 'INTENSE';
  if (/deep|stern|kuudere/i.test(r)) return 'NORMAL';
  return fallback;
}

export const buildCue = (groups) => {
  const seen = new Set();
  const g = [];
  for (const x of groups) {
    const t = String(x).trim();
    if (!t) continue;
    const k = t.toLowerCase().replace(/^sfx\s*:\s*/i, 'sfx:').replace(/\s+/g, ' ');
    if (seen.has(k)) continue;
    seen.add(k);
    g.push(t);
  }
  return g.length > 1 ? g.map((x) => `[${x}]`).join(' ') : g[0] || '';
};

/**
 * Removes recognised tags from text. Unknown [bracket] groups are kept as cue groups too,
 * except timestamp ranges/markers and Act headings which are strictly discarded.
 * Returns { dialog, sfx: string[], other: string[], pause: number, register: string|null }.
 */
export function extractTags(text) {
  const sfx = [];
  const other = [];
  let pause = 0;
  let register = null;
  const dialog = stripSpans(text)
    .replace(/\[([^\]]*)\]/g, (_, inner) => {
      // A combined production tag: "SOFT • 125 WPM | SFX: rain | PAUSE 2s"
      const parts = inner.split('|').map((p) => p.trim()).filter(Boolean);
      for (const [i, part] of parts.entries()) {
        let m;
        if (i === 0 && (m = part.match(REG_RE))) register = toV3Register(m[1].trim(), register || 'SOFT');
        else if ((m = part.match(BARE_REG_RE))) register = m[1].toUpperCase();
        else if ((m = part.match(PAUSE_RE))) pause += Number(m[1].replace(',', '.'));
        else if ((m = part.match(SFX_RE))) {
          const val = m[1].trim();
          if (val && !isTimestampOrHeadingCue(val)) sfx.push(`SFX: ${val}`);
        } else if (part && !isTimestampOrHeadingCue(part)) {
          other.push(part);
        }
      }
      return ' ';
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return { dialog, sfx, other, pause, register };
}

const wc = (s) => (String(s || '').trim().match(/\S+/g) || []).length;

/** Splits dialogue into teleprompter lines of 1-2 natural sentences. */
export function splitSentences(text) {
  const sentences = (String(text).replace(/\s+/g, ' ').trim().match(/[^.!?…]+(?:[.!?…]+["')”’]*|$)\s*/g) || [])
    .map((s) => s.trim())
    .filter(Boolean);
  const lines = [];
  for (let i = 0; i < sentences.length; i++) {
    const a = sentences[i];
    const b = sentences[i + 1];
    if (b && wc(a) <= 12 && wc(a) + wc(b) <= 28) {
      lines.push(`${a} ${b}`);
      i++;
    } else lines.push(a);
  }
  return lines;
}

const HEADING_RE = /^[\s#*_>\-–—=\d.)(]*\b(open\s*loop|immersion|re-?\s*hook|klimaks|climax|outro)\b[^a-z]{0,40}$/i;
const headingKey = (line) => {
  const m = stripSpans(line).trim().match(HEADING_RE);
  if (!m) return null;
  const k = m[1].toLowerCase().replace(/\s|-/g, '');
  if (k === 'openloop') return 'open_loop';
  if (k === 'immersion') return 'immersion';
  if (k === 'rehook') return 're_hook';
  if (k === 'outro') return 'outro';
  return 'klimaks';
};

const freshParseState = () => ({ register: 'SOFT', registerTagged: false, pendingSfx: [], pendingPause: 0, phaseKey: null });

/**
 * Parses one text into `out` (flat lines) and keeps `state` between calls, so a cue or register set at the end of one
 * phase section carries into the next. Structural heading lines (such as "Pembukaan & Kedatangan", "Immersion",
 * "[00:00 - 01:30] ...") are stripped so they never enter spoken dialogue.
 */
function parseInto(out, raw, state, { forcedKey = null, detectHeadings = true } = {}) {
  for (const srcLine of String(raw || '').replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = srcLine.trim();
    if (!trimmed) continue;
    const sh = parseStructuralHeading(trimmed);
    if (sh) {
      if (detectHeadings && sh.phaseKey) state.phaseKey = sh.phaseKey;
      continue;
    }
    const hk = detectHeadings ? headingKey(trimmed) : null;
    if (hk) {
      state.phaseKey = hk;
      continue;
    }
    // Process tags and text in order so a [PAUSE] after dialogue lands on that dialogue.
    for (const token of stripSpans(trimmed).split(/(\[[^\]]*\])/)) {
      if (!token.trim()) continue;
      if (token.startsWith('[')) {
        const t = extractTags(token);
        if (t.register) {
          state.register = t.register;
          state.registerTagged = true;
        }
        if (t.sfx.length || t.other.length) state.pendingSfx.push(...t.sfx, ...t.other);
        if (t.pause) {
          if (out.length) out[out.length - 1].pauseSeconds += t.pause;
          else state.pendingPause += t.pause;
        }
        continue;
      }
      for (const dialog of splitSentences(token)) {
        if (parseStructuralHeading(dialog)) continue;
        out.push({
          register: state.register,
          cue: buildCue(state.pendingSfx),
          pauseSeconds: state.pendingPause,
          dialog,
          phaseKey: forcedKey || state.phaseKey,
          tagged: state.registerTagged,
        });
        state.pendingSfx = [];
        state.pendingPause = 0;
      }
    }
  }
  return out;
}

/** Raw text -> flat lines [{ register, cue, pauseSeconds, dialog, phaseKey|null }] with tags applied. */
export function parseRawLines(raw) {
  return parseInto([], raw, freshParseState());
}

/** Offline structure: explicit phase headings if the text has them, else proportional by spoken words. */
export function structureOffline(raw) {
  const flat = parseRawLines(raw);
  const byKey = Object.fromEntries(PHASE_DEFINITIONS.map((d) => [d.key, []]));
  const headed = new Set(flat.map((l) => l.phaseKey).filter(Boolean));

  if (headed.size >= 3) {
    let cur = 'open_loop';
    for (const l of flat) {
      cur = l.phaseKey || cur;
      byKey[cur].push(l);
    }
  } else {
    const total = flat.reduce((s, l) => s + countSpokenWords(l.dialog), 0) || 1;
    let run = 0;
    let openWords = 0;
    for (const l of flat) {
      const w = countSpokenWords(l.dialog);
      let key;
      if (openWords < 25 && byKey.open_loop.length < 4) {
        key = 'open_loop'; // first ~10 s of speech
        openWords += w;
      } else {
        const f = run / total;
        key = f < 0.35 ? 'immersion' : f < 0.6 ? 're_hook' : f < 0.85 ? 'klimaks' : 'outro';
      }
      run += w;
      byKey[key].push(l);
    }
  }
  return PHASE_DEFINITIONS.map((d) => ({
    key: d.key,
    beatSummary: '',
    lines: byKey[d.key].map(({ register, cue, pauseSeconds, dialog }) => ({ register, cue, pauseSeconds, dialog })),
  }));
}

/** Gemini JSON -> [{ key, beatSummary, lines }] in canonical order. Tags left inside dialog are moved to cue/pause/register. */
export function normalizeAiPhases(json) {
  const list = Array.isArray(json?.phases) ? json.phases : [];
  return PHASE_DEFINITIONS.map((def, i) => {
    const p =
      list.find((x) => String(x?.key || '').toLowerCase().replace(/[^a-z]/g, '') === def.key.replace(/_/g, '')) ||
      list.find((x) => String(x?.title || '').toLowerCase().replace(/[^a-z]/g, '') === def.title.toLowerCase().replace(/[^a-z]/g, '')) ||
      list[i];
    const lines = [];
    for (const l of Array.isArray(p?.lines) ? p.lines : []) {
      const t = extractTags(typeof l?.dialog === 'string' ? l.dialog : '');
      const cueGroups = [];
      const given = String(l?.cue || '').trim();
      if (given) {
        const inner = given.includes('[') ? [...given.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1].trim()) : [given];
        for (const g of inner.filter(Boolean)) {
          const sub = extractTags(`[${g}]`);
          if (sub.pause) t.pause += sub.pause;
          cueGroups.push(...sub.sfx, ...sub.other);
        }
      }
      cueGroups.push(...t.sfx, ...t.other);
      const pause = Math.max(0, Math.min(60, (Number(l?.pauseSeconds) || 0) + t.pause));
      if (!t.dialog && !cueGroups.length && !pause) continue;
      lines.push({
        register: toV3Register(t.register || l?.register),
        cue: buildCue(cueGroups),
        pauseSeconds: Math.round(pause * 10) / 10,
        dialog: t.dialog,
      });
    }
    return { key: def.key, beatSummary: String(p?.beatSummary || '').trim(), lines };
  });
}

/** Spoken words of the raw script with every tag removed, for the "did the AI cut text?" check. */
export const rawSpokenWords = (raw) => countSpokenWords(stripSpans(raw).replace(/\[[^\]]*\]/g, ' '));
export const phasesSpokenWords = (phases) => phases.reduce((s, p) => s + p.lines.reduce((a, l) => a + countSpokenWords(l.dialog), 0), 0);

// ---------------------------------------------------------------------------
// Style and canon compliance
// ---------------------------------------------------------------------------

const AFFIX = '(?:me|men|mem|meng|meny|di|ter|ber|pe|per|se)?';
const BANNED_RE = new RegExp(
  `\\b${AFFIX}(kalut|topang|sendu|rengkuh|nestapa|sembilu|pilu|aksara|larat)(?:an|nya|kan|i)?\\b`,
  'gi'
);
const STIFF_RE = /\btidak\b/gi;
// v1.5.0: Dio wears ONE tiny black dot stud, so "tindik" / "stud" are fine. Dangling, hoop and flashy ear jewelry are not.
const EAR_RE = /\b(dangling\s*earrings?|hoop\s*earrings?|hoops?|flashy\s*ear\s*jewelry|ear\s*cuffs?|anting\s*(?:gantung|hoop|besar|panjang|mencolok)|anting-anting|giwang\s*besar)\b/gi;
const MOLE_RE = /\b(tahi\s*lalat|moles?|beauty\s*marks?)\b/gi;
const SING_RE = /\b(?:me|ber)?nyanyi\w*|\b(?:sing|sings|singing)\b|\bdendang\w*|\bmenyenandung\w*/gi;
const SING_REFUSE = /(ga|gak|nggak|ngga|enggak|tidak|nggak)\s+(mau|bisa|pernah|akan|bakal|boleh|jago)|nolak|menolak|pantang|ogah|malu/i;

/**
 * Returns [{ id, severity: 'error' | 'warn' | 'info', type: 'stiff' | 'banned' | 'canon', phaseKey, lineNumber, match, message }].
 * Only dialog is checked for style; dialog and cue for canon. Formal registers (saya/anda) skip the "tidak" check.
 */
export function checkScriptCompliance(phases, { pronounRegister = 'aku - kamu' } = {}) {
  const formal = /saya|anda/i.test(pronounRegister);
  const out = [];
  let n = 0;
  const push = (severity, type, phase, lineNumber, match, message) =>
    out.push({ id: `chk_${n++}`, severity, type, phaseKey: phase.key, phaseTitle: phase.title || phase.key, lineNumber, match, message });

  for (const phase of phases) {
    phase.lines.forEach((line, idx) => {
      const ln = idx + 1;
      const dialog = String(line.dialog || '').replace(/\[[^\]]*\]/g, ' ');
      const all = `${dialog} ${line.cue || ''}`;

      if (!formal) {
        for (const m of dialog.matchAll(STIFF_RE)) push('info', 'stiff', phase, ln, m[0], `"${m[0]}" terdengar kaku. Pakai "ga" atau "ngga".`);
      }
      for (const m of dialog.matchAll(BANNED_RE)) push('warn', 'banned', phase, ln, m[0], `"${m[0]}" kata puitis/alay yang dilarang. Ganti dengan kata sehari-hari.`);
      for (const m of all.matchAll(EAR_RE)) push('error', 'canon', phase, ln, m[0], `Canon: Dio hanya pakai satu tindik stud titik hitam kecil. Tanpa dangling/hoop earrings ("${m[0]}").`);
      for (const m of all.matchAll(MOLE_RE)) push('error', 'canon', phase, ln, m[0], `Canon: kulit Dio mulus tanpa tahi lalat ("${m[0]}").`);
      const sing = [...all.matchAll(SING_RE)];
      if (sing.length) {
        const refuses = SING_REFUSE.test(all);
        push(
          refuses ? 'info' : 'error',
          'canon',
          phase,
          ln,
          sing[0][0],
          refuses ? 'Menyanyi disebut, tapi Dio menolak. Itu sesuai canon.' : 'Canon: Dio pantang menyanyi. Hapus atau buat Dio menolak.'
        );
      }
    });
  }
  return out;
}

/**
 * Splits a text into [{ text, kind: null | 'stiff' | 'banned' }] so the UI can highlight stiff "tidak" (amber) and
 * banned poetic words (rose) inside Preview Cues. formal = pronoun register saya/anda (then "tidak" is allowed).
 */
export function flagSegments(text, { formal = false } = {}) {
  const src = String(text || '');
  const hits = [];
  if (!formal) for (const m of src.matchAll(STIFF_RE)) hits.push({ start: m.index, end: m.index + m[0].length, kind: 'stiff' });
  for (const m of src.matchAll(BANNED_RE)) hits.push({ start: m.index, end: m.index + m[0].length, kind: 'banned' });
  hits.sort((a, b) => a.start - b.start);
  const out = [];
  let cursor = 0;
  for (const h of hits) {
    if (h.start < cursor) continue;
    if (h.start > cursor) out.push({ text: src.slice(cursor, h.start), kind: null });
    out.push({ text: src.slice(h.start, h.end), kind: h.kind });
    cursor = h.end;
  }
  if (cursor < src.length) out.push({ text: src.slice(cursor), kind: null });
  return out.length ? out : [{ text: src, kind: null }];
}

// ---------------------------------------------------------------------------
// Apply to an episode
// ---------------------------------------------------------------------------

/**
 * Replaces the episode's 5 phases (and the legacy blocks derived from them) with the structured result.
 * Cleared sync hashes make normalizeEpisode treat phases as the source of truth (same trick as applySopToEpisode).
 */
export function applyPhasesToEpisode(episode, structured, rawScript) {
  const base = normalizeEpisode(episode);
  const phases = base.phases.map((old) => {
    const inc = structured.find((p) => p.key === old.key);
    const lines = (inc?.lines || []).map((l) => createPhaseLine(l));
    return { ...old, beatSummary: inc?.beatSummary || '', status: lines.length ? 'drafted' : 'pending', lines };
  });
  return normalizeEpisode({
    ...base,
    rawScript,
    phases,
    blocks: blocksFromPhases(phases),
    blocksSyncHash: '',
    phasesSyncHash: '',
    updatedAt: new Date().toISOString(),
  });
}

/** Adds titles so compliance messages can name the phase. */
export const withPhaseTitles = (structured) =>
  structured.map((p) => ({ ...p, title: PHASE_DEFINITIONS.find((d) => d.key === p.key)?.title || p.key }));

// ---------------------------------------------------------------------------
// Line-index pipeline: ONE Gemini call (or one pasted JSON) -> phases, lore, audit flags, production sheet.
// The AI only ever sees numbered lines and only ever returns line numbers. The user's Indonesian text is
// re-assembled here from the original lines, so 100% of it is preserved untouched.
// ---------------------------------------------------------------------------

export const lineLabel = (n) => `L${String(n).padStart(3, '0')}`;

/**
 * Raw script -> { lines: [{ n, ...parsedLine }], text: "[L001] ...", count, locked, title, headers, notes }.
 * The title header, the FASE/ACT/BABAK header lines and the (Catatan Editing: ...) notes are removed from the lines.
 *   locked   true when the script has explicit phase headers: every line carries its phaseKey and nothing may move it.
 *   title    cleaned title from line 1 ('' when there is none)
 *   headers  { phaseKey: { label, time, raw } }
 *   notes    [{ key|null, text, wordsBefore }]  key is set when locked; otherwise wordsBefore places the note
 * Tags are applied locally, never sent to the AI.
 */
export function numberScript(raw) {
  const pre = preprocessScript(raw);
  const state = freshParseState();
  const all = [];
  const notes = [];
  for (const seg of pre.segments) {
    const before = all.length;
    parseInto(all, seg.text, state, { forcedKey: pre.locked ? seg.key || 'open_loop' : null, detectHeadings: !pre.locked });
    const spokenBefore = all.slice(0, before).reduce((n, l) => n + countSpokenWords(l.dialog), 0);
    for (const n of seg.notes) notes.push({ key: pre.locked ? seg.key || 'open_loop' : null, text: n.text, wordsBefore: spokenBefore + n.wordsBefore });
  }
  const lines = all.filter((l) => l.dialog).map((l, i) => ({ ...l, n: i + 1 }));
  return {
    lines,
    count: lines.length,
    text: lines.map((l) => `[${lineLabel(l.n)}] ${l.dialog}`).join('\n'),
    locked: pre.locked,
    title: pre.title,
    headers: pre.headers,
    notes,
  };
}

/** [{ key, from, to }] line ranges of a locked script, in phase order. Empty phases are left out. */
export function lockedRanges(numbered) {
  return PHASE_DEFINITIONS.map((d) => {
    const mine = numbered.lines.filter((l) => l.phaseKey === d.key);
    return mine.length ? { key: d.key, from: mine[0].n, to: mine[mine.length - 1].n } : null;
  }).filter(Boolean);
}

const REGISTER_HELP = 'WHISPER (105 WPM) | SOFT (125 WPM) | NORMAL (145 WPM) | INTENSE (160 WPM)';

export const COMPACT_SCHEMA = `Return ONE JSON object and nothing else (no markdown fence, no commentary):
{
  "lineCount": <the number N of numbered lines you were given>,
  "packaging": { "title": string, "mainHook": string },
  "phases": [ { "key": "open_loop" | "immersion" | "re_hook" | "klimaks" | "outro", "startLine": int, "endLine": int, "beatTitle": string, "beatSummary": string } ],
  "registers": [ { "from": int, "register": "WHISPER" | "SOFT" | "NORMAL" | "INTENSE" } ],
  "cues": [ { "line": int, "sfx": string, "pause": number } ],
  "lore": [ { "line": int, "text": string, "category": ${LORE_CATEGORIES.map((c) => `"${c}"`).join(' | ')} } ],
  "audit": [ { "line": int, "type": "stiff" | "banned" | "canon", "match": string, "message": string } ],
  "production": {
    "mix": [ { "phase": "open_loop" | "immersion" | "re_hook" | "klimaks" | "outro", "eq": string, "ambience": string } ],
    "sfx": [ { "line": int, "cue": string, "keyword": string } ],
    "keywords": [ string ]
  }
}`;

/**
 * The single prompt used by BOTH the direct Gemini call and the Manual AI Bridge "Copy AI Prompt" button.
 * includeSystem adds the role line a web chat needs (the API call sends it as systemInstruction instead).
 */
const lockedBlock = (numbered) => {
  if (!numbered.locked) return '';
  const r = lockedRanges(numbered).map((x) => `${x.key} L${String(x.from).padStart(3, '0')}-L${String(x.to).padStart(3, '0')}`).join(', ');
  return `\n  PHASES ARE LOCKED by the FASE/ACT headers of the source script. Return exactly these ranges and do not move a line: ${r}.`;
};

export function buildCompactPrompt({ numbered, loreContext = '', seriesContext = '', includeSystem = false }) {
  return `${includeSystem ? 'You are the script architect inside VScript, a studio for voice-acted Indonesian M4F ASMR roleplay (character: Dio). Reply with ONLY valid JSON.\n\n' : ''}Analyse this numbered Indonesian script (${numbered.count} lines, L001 to ${lineLabel(numbered.count)}). Do NOT rewrite, translate, summarise or return any script text. Refer to lines ONLY by number.

${COMPACT_SCHEMA}

RULES
- packaging: "title" = compelling Bahasa Indonesia YouTube CTR title (max 56 characters so it never truncates on mobile, no timestamps or [tags]). "mainHook" = 2 to 4 punchy Bahasa Indonesia words for the thumbnail center hook.
- phases: all 5, in this order, contiguous, covering L001 to ${lineLabel(numbered.count)} with no gap or overlap (startLine of a phase = endLine of the previous + 1). Split only at a natural scene or mood transition, never in the middle of a spoken turn or sentence.${lockedBlock(numbered)}
  open_loop = the first ~10 seconds of speech (about 20-30 words, an unfinished promise or tension). immersion = setup and sensory comfort. re_hook = mid-script emotional or proximity shift. klimaks = peak payoff. outro = aftercare, closes the opening loop.
  beatTitle = 2-5 words, beatSummary = one short sentence, both in Bahasa Indonesia.
- registers: vocal register changes only, active from line "from" until the next entry. Values: ${REGISTER_HELP}. You may also write the tag form, e.g. "[WHISPER - 105 WPM]". At most 12 entries. Choose by emotional moment.
- cues: only where a line has NO existing [SFX: ...] cue and clearly implies a sound. "sfx" = short Bahasa Indonesia cue placed BEFORE that line, e.g. "hujan tipis". "pause" = seconds of silence AFTER that line (omit the field you do not need). At most 15 entries.
- lore: NEW facts about Dio or the world (traits, habits, preferences, backstory, appearance, world rules) that are NOT in KNOWN LORE. "text" = one short Bahasa Indonesia sentence stated as a fact. At most 6. Empty array if nothing new.
- audit: real problems only. "stiff" = formal "tidak" where "ga" or "ngga" fits in aku-kamu speech. "banned" = kalut, topang, sendu, merengkuh, nestapa, sembilu, pilu, aksara, larat (any affix). "canon" = contradicts KNOWN LORE (Dio sings, dangling or hoop earrings, flashy ear jewelry, moles, wrong birthday, etc.). Dio's single tiny black dot ear stud and minimalist silver rings are CANON and are not a problem. "match" = the exact word from that line. Empty array if clean.
- production.mix: one entry per phase. "eq" = short English mixing direction (e.g. telephone bandpass 300-3400 Hz for phone lines, close-mic warmth). "ambience" = short English ambience note.
- production.sfx: one entry per sfx cue you added or that the script already contains. "keyword" = 2-4 word ENGLISH Pixabay sound-effect search phrase, e.g. "rain on window heavy", "phone call beep", "door bell chime". "keywords" = extra English search phrases (max 8).

KNOWN LORE (canon, never contradict):
${loreContext || '(none)'}
${seriesPromptBlock(seriesContext)}
NUMBERED SCRIPT:
${numbered.text}`;
}

// --- validation -------------------------------------------------------------

/** Text or object -> JSON object. Throws an Error with a message that tells the user what to fix. */
export function parseCompactJson(input) {
  let data = input;
  if (typeof input === 'string') {
    const text = input.replace(/```json|```/gi, '').trim();
    if (!text) throw new Error('Nothing to apply. Paste the JSON block the AI returned.');
    try {
      data = JSON.parse(text);
    } catch (e) {
      const a = text.indexOf('{');
      const b = text.lastIndexOf('}');
      if (a === -1 || b <= a) throw new Error('No JSON found. Paste the whole block the AI returned, from the first { to the last }.');
      try {
        data = JSON.parse(text.slice(a, b + 1));
      } catch {
        throw new Error(`Invalid JSON (${e.message}). The paste may be cut off. Copy the whole block, from the first { to the last }.`);
      }
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('The JSON must be one object { ... }, not a list or plain text.');
  if (!Array.isArray(data.phases) || !data.phases.length) throw new Error('Missing "phases". The JSON needs the 5 acts with startLine and endLine. Run the prompt again.');
  const bad = data.phases.find((p) => !p || typeof p !== 'object' || refToLine(p.startLine ?? p.start) === null);
  if (bad) throw new Error('Every phase needs a numeric "startLine". Run the prompt again.');
  return data;
}

function refToLine(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v);
  const m = String(v ?? '').match(/\d+/);
  return m ? Number(m[0]) : null;
}

const keyOf = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, '');
const normCue = (s) => String(s || '').toLowerCase().replace(/^sfx\s*:\s*/i, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const cueGroupsOf = (cue) => {
  const c = String(cue || '').trim();
  if (!c) return [];
  return c.includes('[') ? [...c.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1].trim()).filter(Boolean) : [c];
};
const asSfx = (v) => {
  const t = String(v || '').replace(/^\[|\]$/g, '').trim();
  if (!t) return '';
  return /^sfx\s*:/i.test(t) ? `SFX: ${t.replace(/^sfx\s*:\s*/i, '')}` : `SFX: ${t}`;
};
const regFromAny = (v) => {
  const s = String(v || '');
  if (!s.trim()) return null;
  const t = extractTags(s.trim().startsWith('[') ? s.trim() : `[${s.trim()}]`);
  return t.register || toV3Register(s.replace(/\d+\s*wpm/i, '').replace(/[[\]\-–—•·]/g, ' ').trim(), '') || null;
};

/** Default phase for every line when the AI mapping is missing or unusable (same rule as structureOffline). */
function defaultPhaseKeys(lines) {
  const total = lines.reduce((s, l) => s + countSpokenWords(l.dialog), 0) || 1;
  let run = 0;
  let openWords = 0;
  let openCount = 0;
  return lines.map((l) => {
    const w = countSpokenWords(l.dialog);
    let key;
    if (openWords < 25 && openCount < 4) {
      key = 'open_loop';
      openWords += w;
      openCount++;
    } else {
      const f = run / total;
      key = f < 0.35 ? 'immersion' : f < 0.6 ? 're_hook' : f < 0.85 ? 'klimaks' : 'outro';
    }
    run += w;
    return key;
  });
}

/** Phase key for every line. Script headings win, then the AI ranges, then the proportional default. */
function mapPhases(lines, json, warnings, locked = false) {
  if (locked) return lines.map((l) => l.phaseKey || 'open_loop'); // FASE n = Act n, always
  const headed = new Set(lines.map((l) => l.phaseKey).filter(Boolean));
  if (headed.size >= 3) {
    let cur = 'open_loop';
    return lines.map((l) => (cur = l.phaseKey || cur));
  }
  const starts = PHASE_DEFINITIONS.map((def, i) => {
    const list = Array.isArray(json?.phases) ? json.phases : [];
    const p = list.find((x) => keyOf(x?.key) === keyOf(def.key)) || list[i];
    return refToLine(p?.startLine ?? p?.start);
  });
  const valid =
    lines.length >= PHASE_DEFINITIONS.length &&
    starts.every((v, i) => v !== null && v >= 1 && v <= lines.length && (i === 0 || v > starts[i - 1]));
  if (!valid) {
    if (json) warnings.push('The phase line numbers were missing or out of order, so the 5 acts were split by length instead.');
    return defaultPhaseKeys(lines);
  }
  starts[0] = 1; // everything before the first start belongs to the first phase
  return lines.map((l) => {
    let idx = 0;
    starts.forEach((st, i) => {
      if (l.n >= st) idx = i;
    });
    return PHASE_DEFINITIONS[idx].key;
  });
}

// --- production sheet --------------------------------------------------------

const DEFAULT_MIX = {
  open_loop: ['Close-mic warmth: high-pass 80 Hz, +2 dB near 150-200 Hz for proximity, light de-ess at 6-8 kHz. Dry voice, no reverb.', 'Almost silent: faint room tone only, so the first 10 seconds feel private.'],
  immersion: ['Same close-mic chain. Gentle compression (2:1), keep breaths audible, roll off above 12 kHz for softness.', 'Soft ambience bed 18-22 dB under the voice. Duck it 2-3 dB on every whisper.'],
  re_hook: ['Slightly wider stereo on the voice, +1 dB presence at 3 kHz so the shift in mood is felt.', 'Let one new sound enter or stop. Use a short riser or silence to mark the shift.'],
  klimaks: ['Most intimate settings: stronger proximity boost, low-cut 70 Hz, parallel compression for weight. Watch peaks on INTENSE lines.', 'Pull the ambience down, or drop it for the key line. Add heartbeat or breath detail if the script asks.'],
  outro: ['Return to the opening chain. Slow fade of low-mid warmth, final line left dry.', 'Bring back the opening ambience so the loop closes. Fade out over 6-10 seconds.'],
};
const PHONE_RE = /telepon|telpon|ponsel|\bhp\b|phone|dering|ringtone|nada sambung/i;
const PHONE_EQ = 'Phone-call lines: telephone bandpass 300-3400 Hz, mono, slight saturation. Return to the full close-mic chain right after the call.';

const SFX_DICT = [
  [/lonceng|bel\s*pintu|chime/, 'door bell chime'],
  [/hujan.*(jendela|kaca)|(jendela|kaca).*hujan/, 'rain on window heavy'],
  [/hujan.*(deras|lebat)|(deras|lebat).*hujan/, 'heavy rain ambience'],
  [/hujan|gerimis/, 'light rain ambience'],
  [/petir|guntur|geledek/, 'distant thunder rumble'],
  [/telepon|telpon|ponsel|\bhp\b|dering|ringtone|nada sambung/, 'phone call beep'],
  [/motor|vespa|knalpot/, 'motorcycle engine idle'],
  [/mobil/, 'car engine idle interior'],
  [/pintu.*(tutup|ditutup|banting)/, 'door close'],
  [/pintu/, 'door open creak'],
  [/ketuk/, 'knocking on door'],
  [/langkah|sepatu|jalan kaki/, 'footsteps on wood floor'],
  [/kunci/, 'keys jingle'],
  [/jaket|jas|baju/, 'jacket cloth rustle'],
  [/selimut|bantal|seprai|kain/, 'blanket rustle cloth'],
  [/napas|nafas|hembus/, 'soft breathing close mic'],
  [/detak|jantung/, 'slow heartbeat'],
  [/jam dinding|\bjam\b|tik tok/, 'clock ticking quiet room'],
  [/teh|menuang|tuang\s*air/, 'tea cup pour'],
  [/kopi|cangkir|gelas|\bmug\b/, 'coffee cup set down'],
  [/kipas|\bac\b/, 'fan hum room tone'],
  [/angin/, 'soft wind ambience'],
  [/jangkrik|serangga|malam/, 'night crickets ambience'],
  [/lampu|saklar/, 'light switch click'],
  [/tawa|terkekeh|kekeh/, 'soft laugh'],
  [/api unggun|kayu bakar|perapian/, 'fireplace crackling'],
  [/klakson|lalu lintas|jalanan|kota/, 'city traffic ambience distant'],
  [/radio|musik|lagu/, 'lofi radio background'],
  [/kereta/, 'train passing in distance'],
  [/ombak|laut|pantai/, 'gentle ocean waves'],
];
export const sfxKeywordFor = (cue) => {
  const t = normCue(cue);
  const hit = SFX_DICT.find(([re]) => re.test(t));
  return hit ? hit[1] : '';
};

function inferLocalAmbience(phaseKey, text) {
  if (/hujan|gerimis|petir/i.test(text)) {
    return phaseKey === 'klimaks'
      ? 'Rain-on-window bed pulled 4 dB lower so close whispers dominate.'
      : 'Soft rain-on-window stereo bed (-20 dB), ducked 2 dB on whispers.';
  }
  if (/malam|tidur|kamar|apartemen|teh|kopi/i.test(text) && phaseKey === 'immersion') {
    return 'Warm quiet room tone (-22 dB) with subtle indoor foley detail.';
  }
  return DEFAULT_MIX[phaseKey]?.[1] || 'Soft room tone (-22 dB) under close-mic voice.';
}

/**
 * Builds { phases: [{ key, eq, ambience, edited }], sfx: [{ id, phaseKey, cue, keyword, lineNumber, ... }], keywords: [] }.
 * SFX rows come from the cues that are really in the structured lines; the AI only supplies the English keyword.
 */
export function buildProductionSheet(phases, ai = {}, notesByKey = {}) {
  const mixAi = new Map((Array.isArray(ai.mix) ? ai.mix : []).map((m) => [keyOf(m?.phase || m?.key), m]));
  const kwByCue = new Map();
  const kwByLine = new Map();
  for (const r of Array.isArray(ai.sfx) ? ai.sfx : []) {
    const kw = String(r?.keyword || '').trim().toLowerCase();
    if (!kw) continue;
    if (r.cue) kwByCue.set(normCue(r.cue), kw);
    const ln = refToLine(r.line);
    if (ln !== null) kwByLine.set(ln, kw);
  }

  const mix = [];
  const sfx = [];
  const seen = new Set();
  let seq = 0;
  for (const phase of phases) {
    const text = phase.lines.map((l) => `${l.cue} ${l.dialog}`).join(' ');
    const a = mixAi.get(keyOf(phase.key));
    // Editing / mixing notes written in the script ("Catatan Editing: ...") win over AI and default text.
    const notes = (notesByKey[phase.key] || []).filter(Boolean);
    let eq = notes.length ? notes.join(' · ') : String(a?.eq || '').trim() || DEFAULT_MIX[phase.key][0];
    if (!notes.length && PHONE_RE.test(text) && !/bandpass|band-pass/i.test(eq)) eq = `${eq} ${PHONE_EQ}`;
    const ambience = String(a?.ambience || '').trim() || inferLocalAmbience(phase.key, text);
    mix.push({ key: phase.key, eq, ambience, edited: false });

    phase.lines.forEach((line, idx) => {
      for (const g of cueGroupsOf(line.cue)) {
        if (isVocalCue(g) || isTimestampOrHeadingCue(g)) continue; // vocal cues, timestamps, and Act headings are never SFX
        const cue = asSfx(g);
        const id = `${phase.key}|${normCue(cue)}`;
        if (!normCue(cue) || seen.has(id)) continue;
        seen.add(id);
        const keyword = kwByCue.get(normCue(cue)) || kwByLine.get(line.globalN) || sfxKeywordFor(cue);
        sfx.push({ id: `sfx_${Date.now().toString(36)}_${seq++}`, phaseKey: phase.key, cue, keyword, lineNumber: idx + 1, edited: false, manual: false, downloaded: false });
      }
    });
  }
  const keywords = [...new Set([...sfx.map((r) => r.keyword), ...(Array.isArray(ai.keywords) ? ai.keywords : []).map((k) => String(k).trim().toLowerCase())].filter(Boolean))].slice(0, 50);
  return { phases: mix, sfx, keywords };
}

/** New sheet + the old one. Phase mixes and keywords the user edited, and rows they added, survive a re-run. */
export function mergeProductionSheet(prev, next) {
  const old = normalizeProductionSheet(prev);
  const phases = next.phases.map((p) => {
    const keep = old.phases.find((o) => o.key === p.key && o.edited);
    return keep || p;
  });
  const rows = next.sfx.map((r) => {
    const same = old.sfx.find((o) => o.phaseKey === r.phaseKey && normCue(o.cue) === normCue(r.cue));
    const next = same?.edited ? { ...r, keyword: same.keyword, edited: true } : r;
    return same?.downloaded ? { ...next, downloaded: true } : next; // a ticked "downloaded" box survives a re-run
  });
  const manual = old.sfx.filter((o) => o.manual);
  return normalizeProductionSheet({ phases, sfx: [...rows, ...manual], source: next.source, generatedAt: new Date().toISOString() });
}

// --- autonomous packaging draft (CTR title <= 56 chars & 2-4 word mainHook) ---

const MOBILE_SAFE_TITLE_MAX = 56;

function clipWordsTo(text, maxLen) {
  const clean = String(text || '')
    .replace(/\bvesperscript\b|\bvesper\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (clean.length <= maxLen) return clean;
  const words = clean.split(/\s+/);
  let acc = '';
  for (const w of words) {
    const next = acc ? `${acc} ${w}` : w;
    if (next.length > maxLen) break;
    acc = next;
  }
  return (acc || clean.slice(0, maxLen)).replace(/[,:;–—\-&/]+$/, '').trim();
}

function clampHookWords(text) {
  const clean = sanitizeTitleCandidate(text, 48)
    .replace(/\bvesperscript\b|\bvesper\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!clean) return '';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length < 2) return '';
  return words.slice(0, 4).join(' ').slice(0, 36).trim();
}

/**
 * Produces a clean Mobile-safe CTR YouTube title (<= 56 chars) and a 2-4 word thumbnail mainHook
 * from AI packaging output, an explicit script title, or contextual dialogue motifs (0 API quota fallback).
 */
export function draftAutonomousPackaging({ phases = [], scriptTitle = '', aiPackaging = null } = {}) {
  const corpus = phases
    .flatMap((p) => (Array.isArray(p?.lines) ? p.lines.map((l) => l.dialog || '') : []))
    .join(' ');
  const beatTitles = phases
    .map((p) => String(p?.beatSummary || '').split(' - ')[0])
    .map((b) => sanitizeTitleCandidate(b, 48))
    .filter(Boolean);

  // 1. Title candidate (<= 56 chars)
  let title = '';
  for (const rawCand of [scriptTitle, aiPackaging?.title]) {
    const c = clipWordsTo(sanitizeTitleCandidate(rawCand, 80), MOBILE_SAFE_TITLE_MAX);
    if (c && c.length >= 10) {
      title = c;
      break;
    }
  }
  if (!title) {
    if (/hujan|gerimis|basah/i.test(corpus) && /pulang|malam|teh|apartemen/i.test(corpus)) {
      title = 'POV: Pulang Kehujanan & Aku Udah Nunggu Kamu';
    } else if (/capek|lelah|kantor|kerja/i.test(corpus) && /istirahat|tenang|teh|kopi/i.test(corpus)) {
      title = 'POV: Kamu Pulang Capek, Sini Istirahat Dulu';
    } else if (/telepon|telpon|panggilan/i.test(corpus) && /malam|tidur/i.test(corpus)) {
      title = 'POV: Telepon Tengah Malam Saat Kamu Sulit Tidur';
    } else if (/demam|sakit|obat/i.test(corpus)) {
      title = 'POV: Kamu Lagi Sakit, Biar Aku yang Jagain';
    } else if (/nangis|menangis|sedih|takut/i.test(corpus)) {
      title = 'POV: Sini Cerita Pelan-Pelan, Aku Dengerin';
    } else if (/tidur|insomnia|pejam/i.test(corpus)) {
      title = 'POV: Nemenin Kamu Sampai Tertidur Malam Ini';
    } else if (beatTitles[0]) {
      const base = /^pov\b/i.test(beatTitles[0]) ? beatTitles[0] : `POV: ${beatTitles[0]}`;
      title = clipWordsTo(base, MOBILE_SAFE_TITLE_MAX);
    } else {
      const firstLine = phases.flatMap((p) => p?.lines || []).find((l) => countSpokenWords(l?.dialog) >= 3)?.dialog || '';
      const cleanClause = sanitizeTitleCandidate(firstLine.split(/[.!?…]/)[0], 64);
      title = cleanClause
        ? clipWordsTo(/^pov\b/i.test(cleanClause) ? cleanClause : `POV: ${cleanClause}`, MOBILE_SAFE_TITLE_MAX)
        : 'POV: Malam Tenang Berdua Setelah Hari Panjang';
    }
  }
  title = clipWordsTo(title, MOBILE_SAFE_TITLE_MAX);

  // 2. Main hook candidate (strictly 2-4 words)
  let mainHook = clampHookWords(aiPackaging?.mainHook);
  if (!mainHook) {
    if (/pulang/i.test(corpus) && /hujan|basah|malam/i.test(corpus)) mainHook = 'Akhirnya Kamu Pulang.';
    else if (/capek|lelah|istirahat/i.test(corpus)) mainHook = 'Sini Istirahat Dulu.';
    else if (/sakit|demam/i.test(corpus)) mainHook = 'Biar Aku Jagain.';
    else if (/nangis|menangis|cerita/i.test(corpus)) mainHook = 'Jangan Dipendam Sendiri.';
    else if (/tidur|insomnia/i.test(corpus)) mainHook = 'Pejamkan Mata Pelan.';
    else mainHook = clampHookWords(beatTitles[0]) || 'Aku di Sini.';
  }

  return { title, mainHook };
}

// --- assemble -----------------------------------------------------------------

const AUDIT_SEVERITY = { canon: 'error', banned: 'warn', stiff: 'info' };

/**
 * numbered + AI JSON (or null for the offline split) -> {
 *   phases: [{ key, beatSummary, lines }] x5, lore: [{ id, text, category, source }], issues: [...],
 *   production: { phases, sfx, keywords }, warnings: string[], packagingDraft: { title, mainHook } }
 * Every dialog string is copied from numbered.lines, never from the AI.
 */
export function assembleFromLineIndex(numbered, json, { pronounRegister = 'aku - kamu' } = {}) {
  if (!numbered.count) throw new Error('The script has no spoken lines to structure.');
  const warnings = [];
  if (json && json.lineCount != null) {
    const n = refToLine(json.lineCount);
    if (n !== null && n !== numbered.count) {
      throw new Error(`This JSON was made for ${n} lines, but your script now has ${numbered.count}. Copy the AI prompt again after editing the script.`);
    }
  }

  const keys = mapPhases(numbered.lines, json, warnings, numbered.locked);

  // register change points (only used for lines the script itself did not tag)
  const regPoints = (Array.isArray(json?.registers) ? json.registers : [])
    .map((r) => ({ from: refToLine(r?.from ?? r?.line), register: regFromAny(r?.register) }))
    .filter((r) => r.from !== null && r.register)
    .sort((a, b) => a.from - b.from);
  const regAt = (n) => regPoints.reduce((cur, r) => (r.from <= n ? r.register : cur), null);

  const cuesByLine = new Map();
  for (const c of Array.isArray(json?.cues) ? json.cues : []) {
    const n = refToLine(c?.line);
    if (n === null || n < 1 || n > numbered.count) continue;
    if (!cuesByLine.has(n)) cuesByLine.set(n, []);
    cuesByLine.get(n).push(c);
  }

  const lineOwner = new Map(); // global line number -> { key, index }
  const phases = PHASE_DEFINITIONS.map((def, pi) => {
    const p = (Array.isArray(json?.phases) ? json.phases : []).find((x) => keyOf(x?.key) === keyOf(def.key)) || (Array.isArray(json?.phases) ? json.phases[pi] : null);
    const lines = [];
    numbered.lines.forEach((src) => {
      if (keys[src.n - 1] !== def.key) return;
      const groups = cueGroupsOf(src.cue).filter((g) => !isTimestampOrHeadingCue(g));
      // Prevent SFX duplication: if the source line already has an inherent [SFX: ...] cue, never inject another AI SFX on this line.
      const hasInherentSfx = groups.some((g) => !isVocalCue(g));
      let pause = src.pauseSeconds || 0;
      for (const c of cuesByLine.get(src.n) || []) {
        const rawCue = c.sfx ?? c.cue;
        if (!hasInherentSfx && rawCue && !isTimestampOrHeadingCue(rawCue)) {
          const sfx = asSfx(rawCue);
          if (sfx && !groups.some((g) => normCue(g) === normCue(sfx))) groups.push(sfx);
        }
        if (!pause && Number(c.pause) > 0) pause = Math.min(60, Math.round(Number(c.pause) * 10) / 10);
      }
      lineOwner.set(src.n, { key: def.key, index: lines.length });
      lines.push({
        register: src.tagged ? src.register : toV3Register(regAt(src.n) || src.register),
        cue: buildCue(groups),
        pauseSeconds: pause,
        dialog: src.dialog,
        globalN: src.n,
      });
    });
    const title = String(p?.beatTitle || '').trim();
    const summary = String(p?.beatSummary || '').trim();
    return { key: def.key, beatSummary: [title, summary].filter(Boolean).join(' - '), lines };
  });

  // lore candidates: dedupe against core + discovered lore, source excerpt copied from the real line
  const discovered = loadDiscoveredLore();
  const seen = [];
  const lore = [];
  for (const c of Array.isArray(json?.lore) ? json.lore : []) {
    const text = String(c?.text || '').trim();
    if (!text || isKnownLore(text, [...discovered, ...seen])) continue;
    seen.push({ text });
    const n = refToLine(c?.line);
    lore.push({
      id: `cand_${Date.now().toString(36)}_${lore.length}`,
      text,
      category: LORE_CATEGORIES.includes(c?.category) ? c.category : 'Habits',
      source: (numbered.lines[(n || 0) - 1]?.dialog || '').slice(0, 300),
    });
    if (lore.length >= 8) break;
  }

  // audit: local regex checks first (exact), then AI flags that survive verification
  const titled = withPhaseTitles(phases);
  const issues = checkScriptCompliance(titled, { pronounRegister });
  const have = new Set(issues.map((i) => `${i.phaseKey}|${i.lineNumber}|${String(i.match).toLowerCase()}`));
  let k = 0;
  for (const f of Array.isArray(json?.audit) ? json.audit : []) {
    const n = refToLine(f?.line);
    const owner = lineOwner.get(n);
    const type = ['stiff', 'banned', 'canon'].includes(f?.type) ? f.type : null;
    const match = String(f?.match || '').trim();
    const message = String(f?.message || '').trim();
    if (!owner || !type || !message) continue;
    const dialog = numbered.lines[n - 1].dialog;
    if (type !== 'canon' && (!match || !dialog.toLowerCase().includes(match.toLowerCase()))) continue; // not really in the line
    const id = `${owner.key}|${owner.index + 1}|${match.toLowerCase()}`;
    if (have.has(id)) continue;
    have.add(id);
    issues.push({
      id: `ai_${k++}`,
      severity: AUDIT_SEVERITY[type],
      type,
      phaseKey: owner.key,
      phaseTitle: titled.find((p) => p.key === owner.key)?.title || owner.key,
      lineNumber: owner.index + 1,
      match: match || '-',
      message,
    });
  }

  // (Catatan Editing: ...) notes -> the EQ / mix field of their phase
  const notesByKey = {};
  const cumulative = [];
  let run = 0;
  numbered.lines.forEach((l) => {
    run += countSpokenWords(l.dialog);
    cumulative.push(run);
  });
  for (const note of numbered.notes || []) {
    let key = note.key;
    if (!key) {
      const idx = cumulative.findIndex((w) => w >= note.wordsBefore);
      key = keys[idx === -1 ? keys.length - 1 : idx] || 'open_loop';
    }
    (notesByKey[key] ||= []).push(note.text);
  }
  const production = buildProductionSheet(phases, json?.production || {}, notesByKey);
  const clean = phases.map(({ key, beatSummary, lines }) => ({
    key,
    beatSummary,
    lines: lines.map(({ register, cue, pauseSeconds, dialog }) => ({ register, cue, pauseSeconds, dialog })),
  }));
  const packagingDraft = draftAutonomousPackaging({
    phases: clean,
    scriptTitle: numbered.title || '',
    aiPackaging: json?.packaging || null,
  });
  // production.sfx rows need globalN only while building; phases returned to callers stay in the standard line shape
  return {
    phases: clean,
    lore,
    issues,
    production: { ...production, source: json ? 'ai' : 'local' },
    warnings,
    title: numbered.title || '',
    packagingDraft,
    headers: numbered.headers || {},
    locked: Boolean(numbered.locked),
    notes: notesByKey,
  };
}

/** Manual AI Bridge entry point: raw script + pasted JSON text -> the same result shape as the direct Gemini call. */
export function structureFromCompactJson(raw, jsonText, opts = {}) {
  const numbered = numberScript(raw);
  const json = parseCompactJson(jsonText);
  return { ...assembleFromLineIndex(numbered, json, opts), offline: false, manual: true, modelUsed: null, fellBack: false };
}

/** Same pipeline with no AI: exact local split, local production defaults, local audit. */
export function structureLocally(raw, opts = {}) {
  return { ...assembleFromLineIndex(numberScript(raw), null, opts), offline: true, manual: false, modelUsed: null, fellBack: false };
}

/** Writes the production sheet and merged SFX keywords onto an episode. Manual edits survive a re-run. */
export function applyProductionToEpisode(episode, production) {
  const merged = mergeProductionSheet(episode.productionSheet, production);
  return {
    ...episode,
    productionSheet: merged,
    sfxKeywords: [...new Set([...(episode.sfxKeywords || []), ...production.keywords, ...merged.sfx.map((r) => r.keyword).filter(Boolean)])].slice(0, 50),
  };
}

// ---------------------------------------------------------------------------
// Phase text <-> lines (used by the AI Script Doctor)
// ---------------------------------------------------------------------------

const fmtPauseSec = (n) => String(Math.round(n * 10) / 10).replace(/\.0$/, '');

/** Phase lines -> editable text: "[WHISPER]" on register changes, "[SFX: ...]" before a line, "[PAUSE 2s]" after it. */
export function composePhaseText(lines) {
  let reg = 'SOFT';
  return (Array.isArray(lines) ? lines : [])
    .map((l) => {
      const parts = [];
      if (l.register && l.register !== reg) {
        parts.push(`[${l.register}]`);
        reg = l.register;
      }
      for (const g of cueGroupsOf(l.cue)) parts.push(`[${g}]`);
      if (l.dialog) parts.push(l.dialog);
      if (l.pauseSeconds > 0) parts.push(`[PAUSE ${fmtPauseSec(l.pauseSeconds)}s]`);
      return parts.join(' ');
    })
    .filter(Boolean)
    .join('\n');
}

/**
 * Text returned by the AI for ONE phase -> phase lines [{ register, cue, pauseSeconds, dialog }].
 * HTML, phase headers and editing notes the AI may have added are removed. Tags are applied exactly like the raw script.
 */
export function normalizeAiPhaseText(text, defaultRegister = 'SOFT') {
  const noHtml = String(text || '').replace(/<\/?[a-z][^<>]*>/gi, '');
  const body = extractEditingNotes(noHtml)
    .text.split('\n')
    .filter((l) => !parsePhaseHeader(l))
    .join('\n');
  const state = { ...freshParseState(), register: toV3Register(defaultRegister) };
  const out = parseInto([], body, state, { detectHeadings: false });
  return out.filter((l) => l.dialog).map(({ register, cue, pauseSeconds, dialog }) => ({ register, cue, pauseSeconds: Math.round(pauseSeconds * 10) / 10, dialog }));
}

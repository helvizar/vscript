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
  resolveRegister,
} from './schema.js';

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
  const g = groups.map((x) => String(x).trim()).filter(Boolean);
  return g.length > 1 ? g.map((x) => `[${x}]`).join(' ') : g[0] || '';
};

/**
 * Removes recognised tags from text. Unknown [bracket] groups are kept as cue groups too.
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
        else if ((m = part.match(SFX_RE))) sfx.push(`SFX: ${m[1].trim()}`);
        else if (part) other.push(part);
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

/** Raw text -> flat lines [{ register, cue, pauseSeconds, dialog, phaseKey|null }] with tags applied. */
export function parseRawLines(raw) {
  const lines = [];
  let register = 'SOFT';
  let pendingSfx = [];
  let phaseKey = null;
  let pendingPause = 0;

  for (const srcLine of String(raw || '').replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = srcLine.trim();
    if (!trimmed) continue;
    const hk = headingKey(trimmed);
    if (hk) {
      phaseKey = hk;
      continue;
    }
    // Process tags and text in order so a [PAUSE] after dialogue lands on that dialogue.
    for (const token of stripSpans(trimmed).split(/(\[[^\]]*\])/)) {
      if (!token.trim()) continue;
      if (token.startsWith('[')) {
        const t = extractTags(token);
        if (t.register) register = t.register;
        if (t.sfx.length || t.other.length) pendingSfx.push(...t.sfx, ...t.other);
        if (t.pause) {
          if (lines.length) lines[lines.length - 1].pauseSeconds += t.pause;
          else pendingPause += t.pause;
        }
        continue;
      }
      for (const dialog of splitSentences(token)) {
        lines.push({ register, cue: buildCue(pendingSfx), pauseSeconds: pendingPause, dialog, phaseKey });
        pendingSfx = [];
        pendingPause = 0;
      }
    }
  }
  return lines;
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
const EAR_RE = /\b(anting\w*|tindik\w*|piercings?|earrings?|ear\s*studs?|ear\s*cuffs?)\b/gi;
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
      for (const m of all.matchAll(EAR_RE)) push('error', 'canon', phase, ln, m[0], `Canon: Dio tidak punya anting atau tindik ("${m[0]}").`);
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

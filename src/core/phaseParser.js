// VScript v1.5.0 - deterministic script pre-parser. Pure text work: no network, no storage, no AI.
//
//   FASE n / ACT n / BABAK n headers  -> hard phase boundaries (FASE 1 = Act 1 ... FASE 5 = Act 5)
//   first-line script title           -> stripped from the spoken text, offered as the episode title
//   (Catatan Editing: ...) notes       -> pulled out of the spoken text, shown in the Production Sheet EQ / mix field
//
// preprocessScript(raw) returns { title, locked, headers, segments } where every segment is
// { key, text, notes } and `text` holds ONLY what the voice actor reads: spoken lines, [SFX: ...] and [PAUSE Xs].

import { PHASE_DEFINITIONS, countSpokenWords } from './schema.js';

const stripSpans = (s) => String(s || '').replace(/<\/?span[^>]*>/gi, '');
const stripMarks = (s) =>
  String(s || '')
    .replace(/^[\s#>*_\-–—=]+/, '')
    .replace(/[\s*_=]+$/, '')
    .trim();

// --- phase headers -------------------------------------------------------------------------------

const HEADER_RE = /^(?:FASE|ACT|BABAK|PHASE)\s*([1-5])\b\s*(.*)$/i;
const TIME_RE = /\(?\s*(\d{1,2}:\d{2}(?:\s*[-–—]\s*\d{1,2}:\d{2})?)\s*\)?/;

/** "FASE 1: Panggilan Tengah Malam (00:00 - 02:15)" -> { num, key, label, time, raw } or null. */
export function parsePhaseHeader(line) {
  const t = stripMarks(stripSpans(line).replace(/\*{1,3}|_{2,3}/g, ''));
  if (!t || t.length > 220) return null;
  const m = t.match(HEADER_RE);
  if (!m) return null;
  let rest = m[2].trim();
  // "FASE 2 sudah mulai" is dialogue. A header continues with a separator, a time range, or nothing.
  if (rest && !/^[:.)\-–—([|•·]/.test(rest)) return null;
  const tm = rest.match(TIME_RE);
  const time = tm ? tm[1].replace(/\s*[-–—]\s*/, '–').replace(/\s+/g, '') : '';
  if (tm) rest = rest.replace(tm[0], ' ');
  const label = rest.replace(/^[\s:.)\-–—|•·]+/, '').replace(/[\s:.(\-–—|•·]+$/, '').replace(/\s{2,}/g, ' ').trim();
  const num = Number(m[1]);
  return { num, key: PHASE_DEFINITIONS[num - 1].key, label, time, raw: t };
}

// --- script title --------------------------------------------------------------------------------

const TITLE_PREFIX = /^(?:script|naskah|judul|title)\b/i;

/** True for a title header such as "SCRIPT AUDIO ROLEPLAY: MILITER PART 2 (12-13 MENIT)". Never true for a phase header. */
export function isTitleLine(line) {
  const t = stripMarks(stripSpans(line));
  if (!t || t.length > 160 || parsePhaseHeader(t) || /[[\]]/.test(t)) return false;
  if (TITLE_PREFIX.test(t)) return true;
  const letters = t.replace(/[^A-Za-z]/g, '');
  const words = t.split(/\s+/).length;
  return letters.length >= 6 && letters === letters.toUpperCase() && words >= 3 && /roleplay|asmr|\bpart\b|episode|menit|minutes|audio/i.test(t);
}

const smartCase = (w) => (w.length <= 2 || (/\d/.test(w) && /[A-Za-z]/.test(w)) ? w : w[0] + w.slice(1).toLowerCase());

/** Title header -> a clean episode title: "SCRIPT AUDIO ROLEPLAY: MILITER PART 2 (12-13 MENIT)" -> "Militer Part 2". */
export function cleanTitle(line) {
  const original = stripMarks(stripSpans(line));
  let t = original
    .replace(/^(?:script|naskah)(?:\s+audio)?(?:\s+roleplay)?\s*[:\-–—]?\s*/i, '')
    .replace(/^(?:judul|title)\s*[:\-–—]?\s*/i, '')
    .replace(/\(\s*\d+(?:\s*[-–—]\s*\d+)?\s*(?:menit|min|minutes?)\s*\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!t) t = original;
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (letters && letters === letters.toUpperCase()) t = t.split(/(\s+)/).map((w) => (/^\s+$/.test(w) ? w : smartCase(w))).join('');
  return t.slice(0, 120);
}

// --- editing / mixing notes -----------------------------------------------------------------------

const NOTE_INNER = /^\s*(?:catatan\s*(?:editing|mixing|audio|produksi|edit)|editing\s*note|note\s*editing|efek\s*eq|efek\b|eq\b|mixing\b|mix\b|post[- ]?production)/i;
const NOTE_LINE = /^[ \t]*(?:catatan\s*(?:editing|mixing|audio|produksi|edit)|editing\s*note|note\s*editing)\s*:/i;
const NOTE_LABEL = /^\s*(?:catatan\s*(?:editing|mixing|audio|produksi|edit)|editing\s*note|note\s*editing)\s*:?\s*/i;
const cleanNote = (s) => s.replace(NOTE_LABEL, '').replace(/\s+/g, ' ').trim();

/**
 * Cuts editing / mixing notes out of a text. A note is a "( ... )" or "[ ... ]" group that starts with
 * Catatan Editing / Editing Note / Efek EQ / Efek / EQ / Mixing, or a whole line that starts with "Catatan Editing:".
 * Parentheses are balanced, so nested "(...)" inside a note stay inside it. An unclosed note ends at its line end.
 * Acting directions such as "(berbisik)" are NOT notes: they stay in the text.
 * Returns { text, notes: [{ text, wordsBefore }] }. wordsBefore = spoken words before the note (used to find its phase).
 */
export function extractEditingNotes(input) {
  const src = String(input || '');
  let out = '';
  const notes = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const atLineStart = i === 0 || src[i - 1] === '\n';
    if (atLineStart && NOTE_LINE.test(src.slice(i, src.indexOf('\n', i) === -1 ? undefined : src.indexOf('\n', i)))) {
      const eol = src.indexOf('\n', i);
      const end = eol === -1 ? src.length : eol;
      notes.push({ text: cleanNote(src.slice(i, end)), wordsBefore: countSpokenWords(out) });
      i = end;
      continue;
    }
    if (ch === '(' || ch === '[') {
      const close = ch === '(' ? ')' : ']';
      let depth = 1;
      let j = i + 1;
      for (; j < src.length && depth > 0; j++) {
        if (src[j] === '\n' && depth > 0 && src.slice(i, j).split('\n').length > 6) break; // runaway guard
        if (src[j] === ch) depth++;
        else if (src[j] === close) depth--;
      }
      const closed = depth === 0;
      const inner = src.slice(i + 1, closed ? j - 1 : j);
      if (NOTE_INNER.test(inner)) {
        let end = closed ? j : j;
        if (!closed) {
          const eol = src.indexOf('\n', i);
          end = eol === -1 ? src.length : eol;
        }
        notes.push({ text: cleanNote(src.slice(i + 1, closed ? end - 1 : end)), wordsBefore: countSpokenWords(out) });
        i = end;
        continue;
      }
    }
    out += ch;
    i++;
  }
  // tidy: a note on its own line leaves an empty line behind
  const text = out
    .split('\n')
    .map((l) => l.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
  return { text, notes: notes.filter((n) => n.text) };
}

// --- the pre-parser --------------------------------------------------------------------------------

/**
 * Raw pasted script -> { title, locked, headers, segments }.
 *   locked    true when 2+ different FASE/ACT/BABAK 1-5 headers exist. Every line then belongs to the phase of the
 *             header above it (text before the first header belongs to Act 1). No AI may move a line to another phase.
 *   headers   { open_loop: { label, time, raw }, ... } (first header of each phase wins)
 *   segments  locked: one per header section, in order. Not locked: one segment with key null.
 *             Each segment: { key, text, notes: [{ text, wordsBefore }] }
 */
export function preprocessScript(raw) {
  const lines = stripSpans(raw).replace(/\r\n?/g, '\n').split('\n');
  let start = lines.findIndex((l) => l.trim());
  if (start === -1) return { title: '', locked: false, headers: {}, segments: [{ key: null, text: '', notes: [] }] };

  let title = '';
  if (isTitleLine(lines[start])) {
    title = cleanTitle(lines[start]);
    start += 1;
  }
  const body = lines.slice(start);

  const found = new Set(body.map((l) => parsePhaseHeader(l)).filter(Boolean).map((h) => h.key));
  const locked = found.size >= 2;

  const segs = [];
  const headers = {};
  const open = (key) => {
    const seg = { key, parts: [] };
    segs.push(seg);
    return seg;
  };
  let cur = open(locked ? 'open_loop' : null);
  for (const line of body) {
    const h = locked ? parsePhaseHeader(line) : null;
    if (h) {
      if (!headers[h.key]) headers[h.key] = { label: h.label, time: h.time, raw: h.raw };
      else if (!headers[h.key].label && h.label) headers[h.key] = { label: h.label, time: headers[h.key].time || h.time, raw: h.raw };
      cur = open(h.key);
      continue;
    }
    cur.parts.push(line);
  }

  const segments = segs
    .map((s) => {
      const { text, notes } = extractEditingNotes(s.parts.join('\n'));
      return { key: s.key, text: text.trim(), notes };
    })
    .filter((s, i) => s.text || s.notes.length || i === 0);
  return { title, locked, headers, segments };
}

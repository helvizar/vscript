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
const TIMESTAMP_RANGE_RE = /\d{1,2}:\d{2}(?::\d{2})?\s*[-–—~]\s*\d{1,2}:\d{2}(?::\d{2})?/;
const TIMESTAMP_ONLY_RE = /^\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s*[-–—~]\s*\d{1,2}:\d{2}(?::\d{2})?)?\s*$/;
const LEAD_TIMESTAMP_LINE_RE =
  /^\s*[[(]?\s*(\d{1,2}:\d{2}(?::\d{2})?\s*[-–—~]\s*\d{1,2}:\d{2}(?::\d{2})?)\s*[\])]?\s*[:\-–—|•·]?\s*(.*)$/;
const DIALOGUE_CUE_RE = /\[\s*(?:sfx\s*:|pause\b|jeda\b|whisper\b|deep\b|soft\b|warm\b|low\s*voice\b|normal\b|intense\b)/i;
const TECHNICAL_BRACKET_RE =
  /\[\s*(?:\d{1,2}:\d{2}[^\]]*|sfx\s*:[^\]]*|pause[^\]]*|jeda[^\]]*|whisper|deep|soft|warm|low\s*voice|normal|intense|(?:fase|act|babak|phase)\s*[1-5][^\]]*)\s*\]/gi;
const ACT_LABEL_RE = /^(?:(?:fase|act|babak|phase)\s*[1-5]\b|open\s*loop\b|immersion\b|re-?\s*hook\b|klimaks\b|climax\b|outro\b)/i;
const GENERIC_SECTION_RE =
  /^(?:pembukaan|opening|intro|pendahuluan|kedatangan|perkenalan|isi|inti|klimaks|climax|penutup|closing|ending|outro|open\s*loop|immersion|re-?\s*hook|resolusi|aftercare)(?:\s*(?:&|dan|\/|-|–|—|:)\s*(?:pembukaan|opening|intro|pendahuluan|kedatangan|perkenalan|isi|inti|klimaks|climax|penutup|closing|ending|outro|open\s*loop|immersion|re-?\s*hook|resolusi|aftercare))*$/i;

function inferSectionPhaseKey(text) {
  const s = String(text || '').toLowerCase();
  if (/\b(open\s*loop|pembukaan|opening|intro|pendahuluan|kedatangan)\b/.test(s)) return 'open_loop';
  if (/\bimmersion\b/.test(s)) return 'immersion';
  if (/\bre-?\s*hook\b/.test(s)) return 're_hook';
  if (/\b(klimaks|climax)\b/.test(s)) return 'klimaks';
  if (/\b(outro|penutup|closing|ending|aftercare)\b/.test(s)) return 'outro';
  return null;
}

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

/**
 * Detects non-spoken structural heading lines such as:
 *   - "FASE 1: Pembukaan (00:00 - 01:30)"
 *   - "[00:00 - 01:30] Pembukaan & Kedatangan" or "[00:00 - 01:30]"
 *   - "Pembukaan & Kedatangan", "Immersion", "Re-Hook", "Klimaks", "Outro"
 * Never matches lines carrying vocal/SFX/PAUSE cues, quotes, or sentence-ending punctuation.
 */
export function parseStructuralHeading(line) {
  const raw = stripSpans(line).trim();
  if (!raw || raw.length > 180) return null;
  const ph = parsePhaseHeader(raw);
  if (ph) return { isHeading: true, phaseKey: ph.key, label: ph.label, time: ph.time, raw: ph.raw };
  if (DIALOGUE_CUE_RE.test(raw) || /["“”'‘’]/.test(raw)) return null;

  const unmarked = stripMarks(raw.replace(/\*{1,3}|_{2,3}/g, ''));
  const tsLead = unmarked.match(LEAD_TIMESTAMP_LINE_RE);
  if (tsLead) {
    const time = tsLead[1].replace(/\s*[-–—~]\s*/, '–').replace(/\s+/g, '');
    const rest = stripMarks(tsLead[2]);
    if (!rest) return { isHeading: true, phaseKey: null, label: '', time, raw: unmarked };
    const words = rest.split(/\s+/).filter(Boolean);
    if (words.length <= 8 && !/[.!?…]$/.test(rest) && !/\[[^\]]*\]/.test(rest)) {
      return { isHeading: true, phaseKey: inferSectionPhaseKey(rest), label: rest, time, raw: unmarked };
    }
    return null;
  }

  // Trailing timestamp range on a heading, e.g. "Pembukaan & Kedatangan (00:00 - 01:30)" or "Immersion [01:30 - 04:00]"
  let body = unmarked;
  let time = '';
  const tm = body.match(new RegExp(`[\\[(]?\\s*(${TIMESTAMP_RANGE_RE.source})\\s*[\\])]?\\s*$`));
  if (tm) {
    time = tm[1].replace(/\s*[-–—~]\s*/, '–').replace(/\s+/g, '');
    body = stripMarks(body.slice(0, tm.index));
  }
  if (!body || /[.!?…]$/.test(body) || /\[[^\]]*\]/.test(body)) return null;
  if (GENERIC_SECTION_RE.test(body)) {
    return { isHeading: true, phaseKey: inferSectionPhaseKey(body), label: body, time, raw: unmarked };
  }
  if (/^\s*#{1,4}\s+\S/.test(raw)) {
    const pk = inferSectionPhaseKey(body);
    if (pk && body.split(/\s+/).length <= 7) {
      return { isHeading: true, phaseKey: pk, label: body, time, raw: unmarked };
    }
  }
  return null;
}

export const isStructuralHeadingLine = (line) => Boolean(parseStructuralHeading(line));

/** True when a bracketed cue or raw SFX text is actually a timestamp range/marker or Act heading (never a real SFX). */
export function isTimestampOrHeadingCue(raw) {
  const inner = String(raw || '')
    .replace(/^\[+|\]+$/g, '')
    .replace(/^sfx\s*:\s*/i, '')
    .trim();
  if (!inner) return true;
  if (TIMESTAMP_ONLY_RE.test(inner) || TIMESTAMP_RANGE_RE.test(inner)) return true;
  if (parsePhaseHeader(inner) || ACT_LABEL_RE.test(inner) || GENERIC_SECTION_RE.test(inner)) return true;
  return false;
}

/** Removes timestamps, [SFX: ...], [PAUSE ...], vocal cue tags, and stray technical brackets from a candidate title/hook. */
export function stripTechnicalTags(text) {
  return stripMarks(
    stripSpans(text)
      .replace(TECHNICAL_BRACKET_RE, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(new RegExp(`\\(?\\s*${TIMESTAMP_RANGE_RE.source}\\s*\\)?`, 'g'), ' ')
      .replace(/\(\s*\d{1,2}:\d{2}(?::\d{2})?\s*\)/g, ' ')
      .replace(/^\s*\d{1,2}:\d{2}(?::\d{2})?\s*[-–—:]?\s*/, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
  )
    .replace(/^[:\-–—|•·]+/, '')
    .replace(/[:\-–—|•·]+$/, '')
    .trim();
}

/** Sanitizes bottomTag while preserving valid mood brackets like "— [Slice of Life] [Comfort] —". */
export function sanitizeBottomTag(text) {
  return String(text || '')
    .replace(TECHNICAL_BRACKET_RE, ' ')
    .replace(new RegExp(`\\(?\\s*${TIMESTAMP_RANGE_RE.source}\\s*\\)?`, 'g'), ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// --- script title --------------------------------------------------------------------------------

const TITLE_PREFIX = /^(?:script|naskah|judul|title)\b/i;

const smartCase = (w) => (w.length <= 2 || (/\d/.test(w) && /[A-Za-z]/.test(w)) ? w : w[0] + w.slice(1).toLowerCase());

/**
 * Cleans a candidate title or hook and rejects empty strings, timestamps, Act headings, or generic section names
 * (such as "Pembukaan & Kedatangan"). Returns '' when not a valid title.
 */
export function sanitizeTitleCandidate(line, maxLen = 120) {
  const cleaned = stripTechnicalTags(line)
    .replace(/^(?:script|naskah)(?:\s+audio)?(?:\s+roleplay)?\s*[:\-–—]?\s*/i, '')
    .replace(/^(?:judul|title)\s*[:\-–—]?\s*/i, '')
    .replace(/\(\s*\d+(?:\s*[-–—]\s*\d+)?\s*(?:menit|min|minutes?)\s*\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (parsePhaseHeader(cleaned) || ACT_LABEL_RE.test(cleaned) || GENERIC_SECTION_RE.test(cleaned)) return '';
  if (TIMESTAMP_ONLY_RE.test(cleaned) || TIMESTAMP_RANGE_RE.test(cleaned)) return '';
  const letters = cleaned.replace(/[^\p{L}]/gu, '');
  if (letters.length < 3) return '';
  let t = cleaned;
  const asciiLetters = t.replace(/[^A-Za-z]/g, '');
  if (asciiLetters && asciiLetters === asciiLetters.toUpperCase()) {
    t = t
      .split(/(\s+)/)
      .map((w) => (/^\s+$/.test(w) ? w : smartCase(w)))
      .join('');
  }
  return t.slice(0, maxLen).trim();
}

/** True for a title header such as "SCRIPT AUDIO ROLEPLAY: MILITER PART 2 (12-13 MENIT)". Never true for a phase header or timestamp line. */
export function isTitleLine(line) {
  const t = stripMarks(stripSpans(line));
  if (!t || t.length > 160 || parsePhaseHeader(t) || /[[\]]/.test(t) || TIMESTAMP_RANGE_RE.test(t)) return false;
  if (!sanitizeTitleCandidate(t)) return false;
  if (TITLE_PREFIX.test(t)) return true;
  const letters = t.replace(/[^A-Za-z]/g, '');
  const words = t.split(/\s+/).length;
  return letters.length >= 6 && letters === letters.toUpperCase() && words >= 3 && /roleplay|asmr|\bpart\b|episode|menit|minutes|audio/i.test(t);
}

/** Title header -> a clean episode title: "SCRIPT AUDIO ROLEPLAY: MILITER PART 2 (12-13 MENIT)" -> "Militer Part 2". */
export function cleanTitle(line) {
  return sanitizeTitleCandidate(line, 120);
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
  const recordHeader = (key, info) => {
    if (!key || !info) return;
    if (!headers[key]) headers[key] = { label: info.label || '', time: info.time || '', raw: info.raw || '' };
    else if (!headers[key].label && info.label) {
      headers[key] = { label: info.label, time: headers[key].time || info.time || '', raw: info.raw || headers[key].raw };
    }
  };
  const open = (key) => {
    const seg = { key, parts: [] };
    segs.push(seg);
    return seg;
  };
  let cur = open(locked ? 'open_loop' : null);
  for (const line of body) {
    const h = locked ? parsePhaseHeader(line) : null;
    if (h) {
      recordHeader(h.key, h);
      cur = open(h.key);
      continue;
    }
    const sh = parseStructuralHeading(line);
    if (sh) {
      recordHeader(sh.phaseKey || cur.key, sh);
      if (locked || !sh.phaseKey) continue; // keep phase-keyed headings only long enough for parseInto to switch phaseKey, then parseInto skips them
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

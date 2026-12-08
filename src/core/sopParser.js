// VScript V3 (Batch 1B) - deterministic Smart SOP Importer plus production exporters.
// Reads the full output of the "execute sesuai format" SOP, and the V3 production document made by
// exportProductionSopMarkdown, and maps every section into the VScript episode schema. No AI, no network:
// the same input always gives the same result.
//
// Classic sections, expected in this order (a section may be missing; the parser warns and moves on):
//   File Naming, Judul YouTube, 3 PAKET A/B TESTING, ISIAN NOTION (Script Properties),
//   SCRIPT AUDIO ROLEPLAY (FASE 1 to FASE 5), POTONGAN UNTUK TIKTOK/SHORTS,
//   REKOMENDASI KEYWORD SFX DI PIXABAY, METADATA & DESKRIPSI YOUTUBE.
// V3 release sections, in any position: STEP 2A, STEP 2B, STEP 3, STEP 4, STEP 5.
// Emoji, markdown (#, **, >, |tables|) and bullets around headings and labels are ignored.
//
// Script lines: every line is { id, register, cue, pauseSeconds, dialog, retakeFlag } inside the 5 phases
// (open_loop, immersion, re_hook, klimaks, outro). Legacy `blocks` are always rebuilt from the phases.
// A line may carry a production tag: <span style="color:#888888">[REGISTER • 125 WPM | SFX: ... | PAUSE 2s]</span>
//
// Usage:
//   const parsed = parseSopOutput(pastedText);   // { episode, warnings, found, foundRelease, matchedSections }
//   const next = applySopToEpisode(currentEpisode, parsed);
//   exportProductionSopMarkdown(next);           // production document, re-importable
//   extractPixabaySfxKeywords(next);             // English keywords for Pixabay
//   exportDaVinciMarkersCsv(next);               // HH:MM:SS:FF at 30 fps
//   exportDaVinciMarkersSrt(next);               // HH:MM:SS,mmm
//
// Warnings are English messages for the UI. Imported content stays as written (Bahasa Indonesia).

import { checkDioPrompts } from './dioCanon.js';
import { isTimestampOrHeadingCue, sanitizeBottomTag, sanitizeTitleCandidate } from './phaseParser.js';
import {
  DEFAULT_ACT_TITLES,
  DEFAULT_DISCLAIMER,
  PHASE_DEFINITIONS,
  THUMBNAIL_VARIANTS,
  blocksFromPhases,
  countSpokenWords,
  createPhaseLine,
  guessRegisterFromText,
  normalizeEpisode,
  resolveRegister,
  splitList,
} from './schema.js';

// ---------------------------------------------------------------------------
// Section anchors
// ---------------------------------------------------------------------------

// [key, English label for warnings, regex tested at the start of a cleaned heading line]
const SECTIONS = [
  ['fileNaming', 'File Naming', /^file\s*nam(?:e|ing)\b/i],
  ['youtubeTitle', 'Judul YouTube', /^(?:judul\s*youtube|youtube\s*title)\b/i],
  ['abTest', '3 PAKET A/B TESTING', /^(?:3\s*)?paket\b[^\n]*\ba\s*\/?\s*b\b/i],
  ['notion', 'ISIAN NOTION (Script Properties)', /^isian\s*notion\b/i],
  ['script', 'SCRIPT AUDIO ROLEPLAY', /^script\s*audio\s*roleplay\b/i],
  ['shorts', 'POTONGAN UNTUK TIKTOK/SHORTS', /^potongan\b[^\n]*\b(?:tiktok|shorts)\b/i],
  ['sfx', 'REKOMENDASI KEYWORD SFX DI PIXABAY', /^rekomendasi\s*keyword\s*sfx\b/i],
  ['metadata', 'METADATA & DESKRIPSI YOUTUBE', /^metadata\b/i],
];

// V3 release steps. Their headings are unambiguous, so unlike the classic sections they are accepted in any order.
const STEP_SECTIONS = [
  ['step2A', 'Step 2A: File Naming & Titles', /^(?:step|langkah|tahap)\s*2\s*a\b/i],
  ['step2B', 'Step 2B: Thumbnail Concepts', /^(?:step|langkah|tahap)\s*2\s*b\b/i],
  ['step3', 'Step 3: Notion Properties', /^(?:step|langkah|tahap)\s*3\b/i],
  ['step4', 'Step 4: YouTube Description', /^(?:step|langkah|tahap)\s*4\b/i],
  ['step5', 'Step 5: Community Post & Saved Replies', /^(?:step|langkah|tahap)\s*5\b/i],
];

// A V3 step also satisfies the classic section it replaces (used for `found` and the "section not found" warnings).
const COVERED_BY = { fileNaming: 'step2A', youtubeTitle: 'step2A', abTest: 'step2B', notion: 'step3', metadata: 'step4' };

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

// Strips emoji and markdown from the start of a line, and bold/code marks everywhere.
const headingText = (raw) =>
  String(raw)
    .replace(/^[^A-Za-z0-9]+/, '')
    .replace(/\*+/g, '')
    .replace(/`/g, '')
    .trim();

// Inline cleanup for field values: <br> becomes a newline, other tags and markdown marks are removed.
const cleanInline = (s) =>
  String(s ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\*+/g, '')
    .replace(/`/g, '')
    .trim();

const unquote = (s) => String(s).trim().replace(/^["“”'‘’`]+|["“”'‘’`]+$/g, '').trim();
const oneLine = (s) => String(s).replace(/\s*\n\s*/g, ' ').trim();
const afterColon = (s) => (s.match(/^[^:]*:\s*(.+)$/) || [])[1]?.trim() || '';
const BULLET = /^(?:[-*•]|\d+[.)])\s+/;

const decodeEntities = (s) =>
  String(s)
    .replace(/&(?:bull|#8226|#x2022);/gi, '•')
    .replace(/&(?:nbsp|#160);/gi, ' ')
    .replace(/&(?:vert|verbar|#124);/gi, '|')
    .replace(/&amp;/gi, '&');

// Combined production tag body: "REGISTER • 125 WPM | SFX: ... | PAUSE 2s"
const PRODUCTION_TAG_BODY = /^[^\[\]|•·]+?\s*[•·]\s*\d{2,3}\s*WPM\b/i;

// <span style="color: gray;">[...]</span> -> clean [SFX / VOCAL] cue. Text without brackets gets brackets.
// Combined production tags such as <span style="color:#888888">[SOFT • 125 WPM | SFX: rain | PAUSE 2s]</span>
// come out as one bracket group, with entities and escaped pipes decoded, ready for line parsing.
function convertCues(s) {
  return String(s).replace(/<span[^>]*>([\s\S]*?)<\/span>/gi, (_, inner) => {
    let t = decodeEntities(inner.replace(/<[^>]+>/g, ''))
      .replace(/\\\|/g, '|')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[*_]+|[*_]+$/g, '')
      .trim();
    if (!t) return '';
    if (/^\[[\s\S]*\]$/.test(t)) return t.replace(/^\[+/, '[').replace(/\]+$/, ']');
    t = t.replace(/^\(+|\)+$/g, '').trim();
    return `[${t}]`;
  });
}

// Script text cleanup. Line breaks are kept exactly as written (the SOP uses 1-2 sentence lines).
function cleanScriptBody(text) {
  return convertCues(text)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/^\s*```.*$/gm, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, '')
    .replace(/\*\*|__/g, '')
    .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?![*\w])/g, '$1$2')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const TIME = '\\d{1,2}:\\d{2}(?::\\d{2})?';
const SEP = '(?:-|–|—|~|s\\/d|sampai|to)';
const RANGE_RE = new RegExp(`(${TIME})\\s*${SEP}\\s*(${TIME})`, 'i');
const RANGE_PAREN_RE = new RegExp(`\\(?\\s*(?:target\\s*:?\\s*)?${TIME}\\s*${SEP}\\s*${TIME}\\s*\\)?`, 'gi');
const SINGLE_PAREN_RE = new RegExp(`\\(\\s*(?:target\\s*:?\\s*)?${TIME}\\s*\\)`, 'gi');

// "00:00 - 02:00" from a range, or a single target time after "Target:" or in parentheses.
function findTarget(text) {
  const range = String(text).match(RANGE_RE);
  if (range) return `${range[1]} - ${range[2]}`;
  const single =
    String(text).match(new RegExp(`(?:target|durasi|timestamps?|waktu)[^\\d]{0,15}(${TIME})`, 'i')) ||
    String(text).match(new RegExp(`\\(\\s*(${TIME})\\s*\\)`));
  return single ? single[1] : '';
}

const toSeconds = (h, m, s) => (s === undefined ? Number(h) * 60 + Number(m) : Number(h) * 3600 + Number(m) * 60 + Number(s));
function formatTime(total) {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${String(m).padStart(2, '0')}:${sec}`;
}

// ---------------------------------------------------------------------------
// Section splitter
// ---------------------------------------------------------------------------

// A section starts at a short line whose cleaned text matches its anchor. Classic anchors are accepted only in
// the expected order, so a "Judul" label inside the A/B section is not mistaken for the title section.
// V3 step anchors ("STEP 2A" ...) are accepted anywhere, once each.
function splitSections(lines) {
  const out = {};
  let currentKey = null;
  let order = -1;
  for (const raw of lines) {
    const h = headingText(raw);
    if (h && h.length <= 120) {
      const step = STEP_SECTIONS.find(([key, , re]) => !out[key] && re.test(h));
      if (step) {
        currentKey = step[0];
        out[currentKey] = { heading: h, inline: afterColon(h), lines: [] };
        continue;
      }
      const idx = SECTIONS.findIndex(([, , re], i) => i > order && re.test(h));
      if (idx !== -1) {
        const key = SECTIONS[idx][0];
        order = idx;
        currentKey = key;
        out[key] = { heading: h, inline: afterColon(h), lines: [] };
        continue;
      }
    }
    if (currentKey) out[currentKey].lines.push(raw);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Generic "Label: value" reader (bullets, bold labels, colon-less labels and |tables| all work)
// ---------------------------------------------------------------------------

/**
 * labels: [[key, regexSource]]. A label matches as the start of the text before the colon.
 * Bulleted lines without a bold label must match a label exactly, so list items such as
 * "- Hook awal: ..." stay content instead of starting a new field.
 * Returns { fields: {key: string}, preamble: string[] } where preamble is text before the first label.
 */
function parseFields(lines, labels, { single = [], keepBlank = [], cues = false } = {}) {
  const compiled = labels.map(([key, src]) => [key, new RegExp(`^(?:${src})\\b`, 'i'), new RegExp(`^(?:${src})$`, 'i')]);
  const fields = {};
  const preamble = [];
  let current = null;

  for (const rawLine of lines) {
    let trimmed = (cues ? convertCues(rawLine) : rawLine).trim().replace(/^>\s?/, '');
    if (!trimmed) {
      const list = current && fields[current];
      if (list && keepBlank.includes(current) && list.length && list[list.length - 1] !== '') list.push('');
      continue;
    }
    if (/^```/.test(trimmed) || /^[-*_=]{3,}$/.test(trimmed) || /^\|[\s:|-]+\|?$/.test(trimmed)) continue;

    if (trimmed.startsWith('|')) {
      const cells = trimmed.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (cells.length < 2 || /^(?:property|properti|field|kolom|isian)$/i.test(cleanInline(cells[0]))) continue;
      trimmed = `${cells[0]}: ${cells.slice(1).join(' | ')}`;
    }

    const bulleted = BULLET.test(trimmed);
    const body = trimmed.replace(BULLET, '');
    const boldLabel = /^\*\*[^*]+\*\*\s*:|^\*\*[^*]+:\*\*/.test(body);
    const text = cleanInline(body);

    let hit = null;
    let value = '';
    const colon = text.indexOf(':');
    if (colon > 0 && colon <= 45) {
      const label = text.slice(0, colon).replace(/\([^)]*\)/g, '').trim();
      const exactOnly = bulleted && !boldLabel;
      const found = compiled.find(([, includes, exact]) => (exactOnly ? exact : includes).test(label));
      if (found) {
        hit = found[0];
        value = text.slice(colon + 1).trim();
      }
    } else if (text.length <= 45) {
      const label = text.replace(/\([^)]*\)/g, '').trim();
      const found = compiled.find(([, , exact]) => exact.test(label));
      if (found) hit = found[0];
    }

    if (hit) {
      current = hit;
      fields[hit] = fields[hit] || [];
      if (value) fields[hit].push(value);
      continue;
    }
    const kept = cleanInline(trimmed);
    // A single-line field that already has its value does not absorb more lines: they go to the preamble
    // (for example the Shorts dialogue that follows "Promo Text: ...").
    if (current && !(single.includes(current) && fields[current].length)) fields[current].push(kept);
    else preamble.push(kept);
  }

  const out = {};
  for (const [key, values] of Object.entries(fields)) {
    out[key] = single.includes(key) ? values.find(Boolean) || '' : values.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  return { fields: out, preamble };
}

// ---------------------------------------------------------------------------
// File naming and titles
// ---------------------------------------------------------------------------

function parseFileName(sec) {
  const lines = [sec.inline, ...sec.lines];
  const m = lines.join('\n').match(/ASMR_[A-Za-z0-9_.\-]+/);
  if (m) return m[0].replace(/[.\-]+$/, '');
  return unquote(cleanInline(lines.find((l) => cleanInline(l)) || ''));
}

// Returns { main, byOption: {1: title, 2: title, 3: title} }. Understands "Opsi 1: ...", "Option 2 - ...",
// "3. ..." and a single plain title line.
function parseTitles(sec) {
  const byOption = {};
  const plain = [];
  for (const raw of [sec.inline, ...sec.lines]) {
    const line = unquote(cleanInline(raw.trim().replace(/^>\s?/, '').replace(/^[-•*]\s+/, '')));
    if (!line || /^```/.test(line) || /^[-=_]{3,}$/.test(line)) continue;
    const m =
      line.match(/^(?:opsi|option|paket|pilihan)\s*([1-3])\s*(?:\([^)]*\))?\s*[:.)\-–]?\s*(.*)$/i) ||
      line.match(/^([1-3])[.)]\s+(.*)$/);
    if (m) {
      if (m[2]) byOption[Number(m[1])] = unquote(m[2]);
      continue;
    }
    if (/^(?:judul|title)(?:\s*youtube)?\s*:?\s*$/i.test(line)) continue;
    plain.push(line);
  }
  if (!Object.keys(byOption).length && plain.length === 3) plain.forEach((t, i) => (byOption[i + 1] = t));
  return { main: plain[0] || '', byOption };
}

// ---------------------------------------------------------------------------
// 3 PAKET A/B TESTING
// ---------------------------------------------------------------------------

const OPTION_LABELS = [
  ['positive', 'positive\\s*prompt|prompt\\s*positif|positive'],
  ['negative', 'negative\\s*prompt|prompt\\s*negatif|negative'],
  ['font', 'font\\s*style|gaya\\s*font|font'],
  ['title', 'judul(?:\\s*youtube)?|youtube\\s*title|title'],
  ['top', '(?:(?:thumbnail\\s*)?(?:text|teks)\\s*)?(?:top|atas|eyebrow)(?:\\s*(?:text|teks|tag))?'],
  ['middle', '(?:(?:thumbnail\\s*)?(?:text|teks)\\s*)?(?:middle|tengah|center|main\\s*hook|hook)(?:\\s*(?:text|teks))?'],
  ['bottom', '(?:(?:thumbnail\\s*)?(?:text|teks)\\s*)?(?:bottom|bawah)(?:\\s*(?:text|teks|tag))?'],
];
const FIELD_WORDS = /\b(?:judul|title|top|atas|middle|tengah|bottom|bawah|font|prompt)\b/i;
const FIELD_NAMES = { title: 'title', top: 'Top text', middle: 'Middle text', bottom: 'Bottom text', font: 'Font Style', positive: 'Positive Prompt', negative: 'Negative Prompt' };

function parseAbTest(sec, titles, warnings) {
  // Split into Option 1/2/3 chunks. A line like "Option 1 Title: ..." is a field, not a heading.
  const chunks = {};
  let cur = null;
  for (const raw of sec.lines) {
    const h = headingText(raw);
    const m = h.length > 0 && h.length <= 100 && h.match(/^(?:opsi|option|paket|pilihan)\s*([1-3])\b/i);
    if (m && !FIELD_WORDS.test(h.replace(/^(?:opsi|option|paket|pilihan)\s*[1-3]/i, ''))) {
      cur = Number(m[1]);
      chunks[cur] = { heading: h.replace(/[:\s]+$/, ''), lines: [] };
      continue;
    }
    if (cur) chunks[cur].lines.push(raw);
  }
  if (!Object.keys(chunks).length) {
    if (sec.lines.some((l) => l.trim())) warnings.push('No "Option 1" to "Option 3" headings were found in the A/B testing section.');
    return [];
  }

  const packets = [];
  for (const n of [1, 2, 3]) {
    const chunk = chunks[n];
    if (!chunk) {
      warnings.push(`A/B testing: Option ${n} was not found.`);
      continue;
    }
    const { fields } = parseFields(chunk.lines, OPTION_LABELS, { single: ['title', 'top', 'middle', 'bottom'] });
    const rawTitle = unquote(fields.title || titles.byOption[n] || (n === 1 ? titles.main : ''));
    const rawHook = unquote(fields.middle || '');
    const rawBottom = unquote(fields.bottom || '');
    const cleanField = (v, max) => (/\[[^\]]*\]|\d{1,2}:\d{2}\s*[-–—~]\s*\d{1,2}:\d{2}/.test(v) ? sanitizeTitleCandidate(v, max) : v);
    const packet = {
      optionName: chunk.heading.slice(0, 80),
      youtubeTitle: cleanField(rawTitle, 120),
      topTag: unquote(fields.top || ''),
      mainHook: cleanField(rawHook, 80),
      bottomTag: sanitizeBottomTag(rawBottom),
      fontStyle: oneLine(fields.font || ''),
      positivePrompt: unquote(oneLine(fields.positive || '')),
      negativePrompt: unquote(oneLine(fields.negative || '')),
    };
    const missing = [
      ['title', packet.youtubeTitle],
      ['top', packet.topTag],
      ['middle', packet.mainHook],
      ['bottom', packet.bottomTag],
      ['font', packet.fontStyle],
      ['positive', packet.positivePrompt],
      ['negative', packet.negativePrompt],
    ]
      .filter(([, v]) => !v)
      .map(([k]) => FIELD_NAMES[k]);
    if (missing.length) warnings.push(`Option ${n} is missing: ${missing.join(', ')}.`);
    packets.push(packet);
  }
  return packets;
}

// ---------------------------------------------------------------------------
// Notion, Shorts, SFX, Metadata
// ---------------------------------------------------------------------------

const NOTION_LABELS = [
  ['bRollIdeas', 'b-?\\s*roll(?:\\s*ideas?)?|ide\\s*b-?\\s*roll'],
  ['mainPoints', 'main\\s*points?|poin\\s*(?:utama|pokok)|poin-poin(?:\\s*utama)?'],
  ['scriptStatus', 'script\\s*status|status(?:\\s*script)?'],
  ['hook', 'hook'],
  ['cta', 'cta|call\\s*to\\s*action'],
  ['video', 'video'],
];

const SHORTS_LABELS = [
  ['promo', '(?:teks\\s*)?promo(?:si)?(?:\\s*(?:text|teks))?|on-?\\s*screen(?:\\s*text)?|teks\\s*(?:di\\s*)?layar|overlay(?:\\s*text)?'],
  ['timing', 'timestamps?|durasi(?:\\s*potongan)?|waktu|timing'],
  ['dialogue', 'dialog(?:ue)?|script|cuplikan|potongan|kutipan|narasi'],
];

const META_LABELS = [
  ['description', 'deskripsi(?:\\s*youtube)?|description'],
  ['timestamps', 'timestamps?|chapters?|daftar\\s*waktu'],
  ['hashtags', 'hashtags?'],
  ['tags', '(?:youtube\\s*)?tags?(?:\\s*youtube)?|tag\\s*youtube'],
];

function parseShorts(sec) {
  const { fields, preamble } = parseFields(sec.lines, SHORTS_LABELS, { single: ['promo', 'timing'], cues: true });
  const dialogue = cleanScriptBody(fields.dialogue || preamble.join('\n'));
  return { dialogue, promoText: unquote(fields.promo || ''), timing: unquote(fields.timing || '') };
}

function parseSfx(sec) {
  const kept = [];
  for (const raw of [sec.inline, ...sec.lines]) {
    let t = String(raw).trim().replace(/^>\s?/, '').replace(BULLET, '');
    t = cleanInline(t);
    if (!t || /^```/.test(t) || /^[-=_]{3,}$/.test(t) || /:\s*$/.test(t)) continue;
    const labelled = t.match(/^([^:,]{1,25}):\s*(.+)$/); // "Footsteps: wood floor steps, door creak"
    kept.push(labelled ? labelled[2] : t);
  }
  return splitList(kept.join('\n').replace(/["“”`]/g, ''), 50).filter((k) => k.length <= 80 && !isTimestampOrHeadingCue(k));
}

const CHAPTER_RE = /^(?:[-•]\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*[-–—:)]?\s*(.+)$/;

function parseChapters(text) {
  const chapters = [];
  for (const raw of String(text).split('\n')) {
    const m = cleanInline(raw).match(CHAPTER_RE);
    if (!m) continue;
    const seconds = toSeconds(m[1], m[2], m[3]);
    chapters.push({ seconds, time: formatTime(seconds), title: unquote(m[4]) });
  }
  return chapters;
}

function parseMetadata(sec) {
  const { fields, preamble } = parseFields(sec.lines, META_LABELS, { keepBlank: ['description'] });
  const whole = sec.lines.join('\n');

  const description = (fields.description ?? preamble.join('\n')).replace(/\n{3,}/g, '\n\n').trim();

  const chapters = parseChapters(fields.timestamps ?? whole);

  const hashSource = fields.hashtags ?? whole;
  let hashtags = (hashSource.match(/#[\p{L}\p{N}_]+/gu) || []).join(' ');
  if (!hashtags && fields.hashtags) {
    hashtags = splitList(fields.hashtags.split(/[\s,]+/)).map((h) => `#${h}`).join(' ');
  }

  const tags = splitList((fields.tags || '').split('\n').map((l) => l.replace(BULLET, '')).join('\n'));

  return { description, chapters, hashtags, tags };
}

// ---------------------------------------------------------------------------
// SCRIPT AUDIO ROLEPLAY: FASE 1..5 -> Acts 1..5
// ---------------------------------------------------------------------------

function phaseTitle(heading) {
  return heading
    .replace(/^fase\s*[1-5]\s*[:.\-–—]?\s*/i, '')
    .replace(RANGE_PAREN_RE, '')
    .replace(SINGLE_PAREN_RE, '')
    .replace(/\(\s*\)/g, '')
    .replace(/^[\s:.\-–—|]+|[\s:.\-–—|]+$/g, '')
    .trim();
}

const TARGET_LINE = /^(?:target|durasi|timestamps?|waktu|estimasi)\b/i;

// ---------------------------------------------------------------------------
// Cue helpers and production line tags
// ---------------------------------------------------------------------------

// Combined production tag: "[REGISTER • 125 WPM | SFX: ... | PAUSE 2s]" (· is accepted as the separator too).
// Global on purpose: use with matchAll only, never .test()/.exec().
const PRODUCTION_TAG_RE = /\[\s*([^\[\]|•·]+?)\s*[•·]\s*(\d{2,3})\s*WPM\b([^\[\]]*)\]/gi;
const PAUSE_RE = /^(?:pause|jeda)\s*:?\s*(\d+(?:[.,]\d+)?)\s*(?:s|sec|secs|second|seconds|detik|dtk)?$/i;
const SFX_GROUP = /^sfx\s*:\s*(.+)$/i;
const INLINE_SFX_RE = /\[\s*sfx\s*:\s*([^\]]+)\]/gi;
const toNum = (v) => Number(String(v).replace(',', '.')) || 0;

/** Stored cue ("a", or "[a] [b]" for several groups) -> ["a", "b"]. */
function cueGroups(cue) {
  const c = String(cue || '').trim();
  if (!c) return [];
  if (c.includes('[')) {
    const groups = [...c.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1].trim()).filter(Boolean);
    if (groups.length) return groups;
  }
  return [c];
}

/** ["a", "b"] -> "[a] [b]"; one group stays bare, which is how schema.js stores a single cue. */
function buildCue(groups) {
  const g = groups.map((x) => String(x).trim()).filter(Boolean);
  return g.length > 1 ? g.map((x) => `[${x}]`).join(' ') : g[0] || '';
}

// "| SFX: a | PAUSE 2s | RETAKE | CUE: bisik" -> { cue, pauseSeconds, retakeFlag }
function parseTagParts(rest) {
  const sfx = [];
  const vocal = [];
  let pauseSeconds = 0;
  let retakeFlag = false;
  for (const part of String(rest || '').split('|').map((s) => s.trim()).filter(Boolean)) {
    let m;
    if ((m = part.match(SFX_GROUP))) {
      const val = m[1].trim();
      if (val && !isTimestampOrHeadingCue(val)) sfx.push(val);
    } else if ((m = part.match(PAUSE_RE))) pauseSeconds += toNum(m[1]);
    else if (/^retake$/i.test(part)) retakeFlag = true;
    else if ((m = part.match(/^(?:cue|vocal)\s*:\s*(.+)$/i))) {
      const val = m[1].trim();
      if (val && !isTimestampOrHeadingCue(val)) vocal.push(val);
    } else if (!isTimestampOrHeadingCue(part)) {
      vocal.push(part); // unknown part: kept as a vocal cue so nothing is lost
    }
  }
  return { cue: buildCue([...vocal, ...(sfx.length ? [`SFX: ${sfx.join(', ')}`] : [])]), pauseSeconds, retakeFlag };
}

// Untagged text (V2.1 SOP output): one line per non-empty text line. Leading [cue] groups go to the line.
// A cue-only line waits for the next dialogue line. A [PAUSE 2s] group is a pause after the previous line.
function parseLegacyLines(text) {
  const out = [];
  let pending = [];
  const addPause = (sec) => {
    if (!sec) return;
    if (out.length) out[out.length - 1].pauseSeconds += sec;
    else out.push({ register: '', cue: '', dialog: '', pauseSeconds: sec });
  };
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^((?:\[[^\]]*\]\s*)+)/);
    const groups = m ? [...m[1].matchAll(/\[([^\]]*)\]/g)].map((x) => x[1].trim()) : [];
    const rest = line.slice(m ? m[0].length : 0).trim();
    const cues = [];
    for (const g of groups) {
      const pm = g.match(PAUSE_RE);
      if (pm) addPause(toNum(pm[1]));
      else if (g && !isTimestampOrHeadingCue(g)) cues.push(g);
    }
    if (!rest) {
      pending.push(...cues);
      continue;
    }
    out.push({ register: guessRegisterFromText(rest), cue: buildCue([...pending, ...cues]), dialog: rest, pauseSeconds: 0 });
    pending = [];
  }
  if (pending.length) out.push({ register: '', cue: buildCue(pending), dialog: '', pauseSeconds: 0 });
  return out;
}

// One phase body -> raw line objects. Production tags start a new line; text before the first tag is read as legacy.
function parsePhaseBody(text) {
  const body = String(text).replace(/\\\|/g, '|');
  const tags = [...body.matchAll(PRODUCTION_TAG_RE)];
  if (!tags.length) return parseLegacyLines(body);
  const lines = parseLegacyLines(body.slice(0, tags[0].index));
  tags.forEach((m, i) => {
    const end = i + 1 < tags.length ? tags[i + 1].index : body.length;
    lines.push({ register: m[1].trim(), dialog: body.slice(m.index + m[0].length, end).trim(), ...parseTagParts(m[3]) });
  });
  return lines;
}

// ---------------------------------------------------------------------------
// SCRIPT AUDIO ROLEPLAY: FASE 1..5 -> 5 phases of structured lines
// ---------------------------------------------------------------------------

function buildPhaseDraft(act, title, targetTime, rawLines) {
  const def = PHASE_DEFINITIONS[act - 1];
  // A custom act title from an imported SOP becomes the beat summary (same rule as phasesFromBlocks).
  const custom =
    title && title.toLowerCase() !== def.title.toLowerCase() && !DEFAULT_ACT_TITLES.includes(title) ? title : '';
  return {
    key: def.key,
    act,
    beatSummary: custom,
    status: 'drafted',
    lines: rawLines.map((l, i) => createPhaseLine({ ...l, kind: 'core', targetTime: i === 0 ? targetTime : '' })),
  };
}

function parseScript(sec, warnings) {
  const drafts = [];
  let cur = null;
  for (const raw of sec.lines) {
    const h = headingText(raw);
    const m = h.length > 0 && h.length <= 160 && h.match(/^fase\s*([1-5])\b/i);
    if (m) {
      cur = { act: Number(m[1]), heading: h, lines: [] };
      drafts.push(cur);
      continue;
    }
    if (cur) cur.lines.push(raw);
  }

  if (!drafts.length) {
    const body = cleanScriptBody(sec.lines.join('\n'));
    if (!body) return [];
    warnings.push('No "FASE 1" to "FASE 5" headings were found in the script section. Imported as Phase 1 (Open Loop).');
    const lines = parsePhaseBody(body);
    return lines.length ? [buildPhaseDraft(1, '', '', lines)] : [];
  }

  const byAct = new Map();
  for (const ph of drafts) {
    let targetTime = findTarget(ph.heading);

    // A target line right under the heading ("Target: 00:00 - 02:00") belongs to the heading.
    let i = 0;
    let consumed = 0;
    while (i < ph.lines.length && consumed < 3) {
      const t = cleanInline(ph.lines[i]);
      if (!t) {
        i += 1;
      } else if (TARGET_LINE.test(t) && findTarget(t)) {
        targetTime = targetTime || findTarget(t);
        i += 1;
        consumed += 1;
      } else {
        break;
      }
    }

    const text = cleanScriptBody(ph.lines.slice(i).join('\n'));
    const lines = text ? parsePhaseBody(text) : [];
    if (!lines.length) {
      warnings.push(`FASE ${ph.act} has no script text, so it was skipped.`);
      continue;
    }
    const draft = buildPhaseDraft(ph.act, phaseTitle(ph.heading), targetTime, lines);
    const prev = byAct.get(ph.act);
    if (prev) prev.lines.push(...draft.lines);
    else byAct.set(ph.act, draft);
  }

  for (let n = 1; n <= 5; n++) if (!byAct.has(n)) warnings.push(`FASE ${n} was not found in the script section.`);
  return [...byAct.values()].sort((a, b) => a.act - b.act);
}

// ---------------------------------------------------------------------------
// V3 release package sections: Step 2A, 2B, 3, 4, 5
// ---------------------------------------------------------------------------

const isMdHeading = (raw) => /^\s{0,3}#{1,6}\s+\S/.test(raw);
const isBoldOnly = (raw) => /^\s*\*\*[^*\n]{1,100}\*\*\s*:?\s*$/.test(raw);

// Splits section lines into chunks at "###" headings (or bold-only lines that look like one of `names`).
function splitByHeadings(lines, names) {
  const chunks = [{ heading: '', lines: [] }];
  for (const raw of lines) {
    if (isMdHeading(raw) || (isBoldOnly(raw) && names.test(headingText(raw)))) {
      chunks.push({ heading: headingText(raw).replace(/[:\s]+$/, ''), lines: [] });
    } else {
      chunks[chunks.length - 1].lines.push(raw);
    }
  }
  return chunks;
}

// Free-text block cleanup: keeps underscores and line breaks, drops html, fences, quotes marks and rules.
const cleanBlock = (lines) =>
  (Array.isArray(lines) ? lines.join('\n') : String(lines))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/^\s*```.*$/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const TITLE_LETTERS = 'ABCDEFGHIJ'.split('');
const STEP2A_LABELS = [
  ['fileName', 'nama\\s*file|file\\s*name'],
  ['selected', 'judul\\s*(?:terpilih|dipilih)|selected\\s*title'],
  ['locked', 'status\\s*judul|judul\\s*terkunci|title\\s*(?:status|locked)'],
  ...TITLE_LETTERS.map((L) => [`title${L}`, `(?:judul|title|opsi|option)\\s*${L}`]),
];
const STEP2B_LABELS = [
  ['top', 'lapisan\\s*atas|top\\s*layer|teks\\s*atas'],
  ['middle', 'hook\\s*tengah|lapisan\\s*tengah|middle\\s*hook|teks\\s*tengah'],
  ['pink', 'kata\\s*pink(?:\\s*menyala)?|hot\\s*pink(?:\\s*words?)?'],
  ['bottom', 'lapisan\\s*bawah|bottom\\s*layer|teks\\s*bawah'],
  ['prompt', 'prompt\\s*visual\\s*anime|anime\\s*visual\\s*prompt|prompt\\s*anime|visual\\s*prompt'],
];
const allSingle = (labels) => labels.map(([key]) => key);

function parseStep2A(sec) {
  const { fields } = parseFields(sec.lines, STEP2A_LABELS, { single: allSingle(STEP2A_LABELS) });
  const out = {};
  const fileName = unquote(fields.fileName || '');
  if (fileName) out.fileName = fileName;

  const letters = [];
  const titles = [];
  TITLE_LETTERS.forEach((L) => {
    const v = unquote(fields[`title${L}`] || '');
    if (v) {
      letters.push(L);
      titles.push(v);
    }
  });
  if (titles.length) {
    out.titles = titles;
    const sel = String(fields.selected || '').match(/\b([A-J])\b|(\d{1,2})/i);
    let idx = 0;
    if (sel) idx = sel[1] ? Math.max(0, letters.indexOf(sel[1].toUpperCase())) : Math.max(0, Number(sel[2]) - 1);
    out.selectedTitleIndex = Math.min(idx, titles.length - 1);
  }
  if (fields.locked) {
    const v = fields.locked;
    out.isTitleLocked = !/\b(?:belum|tidak|not|unlocked|no|false)\b/i.test(v) && /terkunci|dikunci|locked|\b(?:ya|yes|true)\b/i.test(v);
  }
  return out;
}

function parseStep2B(sec) {
  const slots = [null, null, null];
  for (const c of splitByHeadings(sec.lines, /^(?:thumbnail|varian|variant|konsep)\s*[A-C]\b/i)) {
    const m = c.heading.match(/^(?:thumbnail|varian|variant|konsep)\s*([A-C])\b/i);
    if (!m) continue;
    const { fields } = parseFields(c.lines, STEP2B_LABELS, { single: allSingle(STEP2B_LABELS) });
    slots[m[1].toUpperCase().charCodeAt(0) - 65] = {
      topLayer: unquote(fields.top || ''),
      middleHook: unquote(fields.middle || ''),
      hotPinkWords: splitList(String(fields.pink || '').replace(/["“”]/g, '')),
      bottomLayer: unquote(fields.bottom || ''),
      animeVisualPrompt: unquote(oneLine(fields.prompt || '')),
    };
  }
  const last = slots.map(Boolean).lastIndexOf(true);
  return { thumbnails: slots.slice(0, last + 1).map((t) => t || {}) };
}

const parseStep3 = (sec) => parseFields(sec.lines, NOTION_LABELS, { single: ['scriptStatus', 'video'] }).fields;

function parseStep4(sec) {
  const out = {};
  for (const c of splitByHeadings(sec.lines, /^(?:blok|block)\s*[1-7]\b/i)) {
    const m = c.heading.match(/^(?:blok|block)\s*([1-7])\b/i);
    if (!m) continue;
    const body = cleanBlock(c.lines);
    switch (Number(m[1])) {
      case 1:
        out.openingQuote = unquote(body);
        break;
      case 2:
        out.synopsis = body;
        break;
      case 3:
        out.headphoneNote = body;
        break;
      case 4:
        out.timestamps = body;
        break;
      case 5:
        out.socialLinks = body;
        break;
      case 6: {
        const { fields } = parseFields(c.lines, [
          ['contentType', 'jenis\\s*konten|content\\s*type|tipe\\s*konten'],
          ['disclaimer', 'disclaimer|catatan'],
        ], { single: ['contentType'] });
        if (fields.contentType === undefined && fields.disclaimer === undefined) {
          out.disclaimer = body;
        } else {
          out.contentType = unquote(fields.contentType || '');
          out.disclaimer = cleanBlock(fields.disclaimer || '');
        }
        break;
      }
      default:
        out.hashtags = (body.match(/#[\p{L}\p{N}_]+/gu) || []).join(' ') || oneLine(body);
    }
  }
  return out;
}

function parseStep5(sec) {
  const out = {};
  const replies = [];
  const names = /^(?:postingan\s*komunitas|community\s*post|saved\s*repl|balasan)/i;
  for (const c of splitByHeadings(sec.lines, names)) {
    if (/^(?:postingan\s*komunitas|community\s*post|premiere\s*post)/i.test(c.heading)) {
      out.premierePost = cleanBlock(c.lines);
      continue;
    }
    const m = c.heading.match(/^(?:saved\s*repl(?:y|ies)|balasan(?:\s*tersimpan)?)\s*(\d+)\b\s*[:.\-–—]?\s*(.*)$/i);
    if (m) {
      const text = cleanBlock(c.lines);
      if (text) replies.push({ label: unquote(m[2]), text });
    }
  }
  if (replies.length) out.savedReplies = replies;
  return out;
}

// The full YouTube description as one pasteable text, built from the 7 Step 4 blocks.
function composeDescription(d) {
  const parts = [];
  if (d.openingQuote) parts.push(`"${d.openingQuote}"`);
  for (const key of ['synopsis', 'headphoneNote', 'timestamps', 'socialLinks']) if (d[key]) parts.push(d[key]);
  const typeBlock = [d.contentType ? `Jenis konten: ${d.contentType}` : '', d.disclaimer || ''].filter(Boolean).join('\n');
  if (typeBlock) parts.push(typeBlock);
  if (d.hashtags) parts.push(d.hashtags);
  return parts.join('\n\n');
}

// ---------------------------------------------------------------------------
// Public API: parse and apply
// ---------------------------------------------------------------------------

const prepare = (input) => String(input || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
const hasAny = (obj) => Object.values(obj).some((v) => String(v).trim());

/** True when the text contains at least 3 SOP sections (the 8 classic ones or the V3 Step 2A to 5 ones). */
export function looksLikeSopOutput(input) {
  return Object.keys(splitSections(prepare(input).split('\n'))).length >= 3;
}

/**
 * Parses the full SOP output: the classic "execute sesuai format" layout and the V3 production document made by
 * exportProductionSopMarkdown. options.loreRules (optional, from loadLoreRules) lets the parser warn when an
 * imported positive prompt breaks the ear canon (one tiny black dot stud only).
 * Returns {
 *   episode:  fields ready for the episode schema (fileName, title, description, hashtags, tags, seoTags,
 *             thumbnail, abPackets, activePacketIndex, notionProps, shortsCut, sfxKeywords, chapters,
 *             blocks, phases, releasePackage),
 *             `phases` holds only the phases the SOP contained; `releasePackage` only the steps it contained,
 *   warnings: English messages about anything missing or odd,
 *   found:    { fileNaming, youtubeTitle, abTest, notion, script, shorts, sfx, metadata } booleans (a V3 step
 *             counts for the classic section it replaces),
 *   foundRelease: { step2A, step2B, step3, step4, step5 } booleans,
 *   matchedSections: number of classic sections found (0 to 8)
 * }
 */
export function parseSopOutput(input, { loreRules = [] } = {}) {
  const warnings = [];
  const sections = splitSections(prepare(input).split('\n'));
  const found = Object.fromEntries(SECTIONS.map(([key]) => [key, Boolean(sections[key] || sections[COVERED_BY[key]])]));
  const foundRelease = Object.fromEntries(STEP_SECTIONS.map(([key]) => [key, Boolean(sections[key])]));
  const matchedSections = Object.values(found).filter(Boolean).length;

  if (!matchedSections && !Object.values(foundRelease).some(Boolean)) {
    warnings.push('No SOP sections were recognized. Paste the full "execute sesuai format" output, including its section headings.');
  } else {
    for (const [key, label] of SECTIONS.map(([k, l]) => [k, l])) {
      if (!found[key]) warnings.push(`Section not found: ${label}.`);
    }
  }

  // --- classic sections ---
  const fileName = sections.fileNaming ? parseFileName(sections.fileNaming) : '';
  const titles = sections.youtubeTitle ? parseTitles(sections.youtubeTitle) : { main: '', byOption: {} };
  const abPackets = sections.abTest ? parseAbTest(sections.abTest, titles, warnings) : [];
  const shortsCut = sections.shorts ? parseShorts(sections.shorts) : { dialogue: '', promoText: '', timing: '' };
  const sfxKeywords = sections.sfx ? parseSfx(sections.sfx) : [];
  const meta = sections.metadata ? parseMetadata(sections.metadata) : { description: '', chapters: [], hashtags: '', tags: [] };

  // --- V3 steps ---
  const step2A = sections.step2A ? parseStep2A(sections.step2A) : null;
  const step2B = sections.step2B ? parseStep2B(sections.step2B) : null;
  const step4 = sections.step4 ? parseStep4(sections.step4) : null;
  const step5 = sections.step5 ? parseStep5(sections.step5) : null;
  if (step2A && !Object.keys(step2A).length) warnings.push('Step 2A: no file name or titles were found.');
  if (step2B && !step2B.thumbnails.length) warnings.push('Step 2B: no "Thumbnail A/B/C" concepts were found.');
  if (step4 && !Object.keys(step4).length) warnings.push('Step 4: no "Blok 1" to "Blok 7" description blocks were found.');
  if (step5 && !step5.premierePost && !step5.savedReplies) warnings.push('Step 5: no community post or saved replies were found.');

  // Step 3 reads the same 6 properties as the classic Notion section.
  const notion = sections.notion
    ? parseFields(sections.notion.lines, NOTION_LABELS, { single: ['scriptStatus', 'video'] }).fields
    : sections.step3
      ? parseStep3(sections.step3)
      : {};
  const notionProps = {
    video: notion.video || '',
    bRollIdeas: notion.bRollIdeas || '',
    cta: notion.cta || '',
    hook: notion.hook || '',
    mainPoints: notion.mainPoints || '',
    scriptStatus: notion.scriptStatus || '',
  };

  // --- script: phases first, legacy blocks derived from them so both stay in sync ---
  const phases = sections.script ? parseScript(sections.script, warnings) : [];
  const blocks = blocksFromPhases(phases);

  // --- classic fields, falling back to V3 steps when the classic section is absent ---
  const v3Titles = step2A?.titles || [];
  const v3Title = v3Titles[step2A?.selectedTitleIndex ?? 0] || '';
  let packets = abPackets;
  let activeIndex = 0;
  if (!packets.length && step2B?.thumbnails.length) {
    packets = step2B.thumbnails.map((t, i) => ({
      optionName: `Option ${THUMBNAIL_VARIANTS[i]}`,
      youtubeTitle: v3Titles[i] || '',
      topTag: t.topLayer || '',
      mainHook: t.middleHook || '',
      bottomTag: t.bottomLayer || '',
      fontStyle: '',
      positivePrompt: t.animeVisualPrompt || '',
      negativePrompt: '',
    }));
    activeIndex = Math.min(step2A?.selectedTitleIndex ?? 0, packets.length - 1);
  }
  const metaEff =
    !sections.metadata && step4 && Object.keys(step4).length
      ? { description: composeDescription(step4), hashtags: step4.hashtags || '', chapters: parseChapters(step4.timestamps || '') }
      : { description: meta.description, hashtags: meta.hashtags, chapters: meta.chapters };

  // Imported text is never edited, but a prompt that breaks the ear canon is flagged (v1.5.0: one tiny black dot stud only).
  packets.forEach((p, i) => {
    const [tone, detail] = checkDioPrompts(p.positivePrompt, p.negativePrompt);
    if (tone === 'bad') warnings.push(`Option ${i + 1}: ${detail}`);
  });

  if (sections.shorts && !shortsCut.dialogue) warnings.push('Shorts section: no dialogue snippet was found.');
  if (sections.sfx && !sfxKeywords.length) warnings.push('SFX section: no keywords were found.');
  if (sections.metadata) {
    if (!meta.description) warnings.push('Metadata: no description was found.');
    if (!meta.chapters.length) warnings.push('Metadata: no timestamps were found.');
    if (!meta.tags.length) warnings.push('Metadata: no tags were found.');
  }

  // --- release package: only the steps the SOP contained (V3 steps win, classic sections seed the rest) ---
  const release = {};
  if (step2A && Object.keys(step2A).length) {
    release.step2A = step2A;
  } else if (sections.fileNaming || sections.youtubeTitle || sections.abTest) {
    const list = [...new Set((abPackets.length ? abPackets.map((p) => p.youtubeTitle) : [titles.main]).filter(Boolean))];
    const a = {};
    if (fileName) a.fileName = fileName;
    if (list.length) Object.assign(a, { titles: list, selectedTitleIndex: 0 });
    if (Object.keys(a).length) release.step2A = a;
  }
  if (step2B?.thumbnails.length) {
    release.step2B = step2B;
  } else if (sections.abTest && abPackets.length) {
    release.step2B = {
      thumbnails: abPackets.map((p) => ({
        topLayer: p.topTag,
        middleHook: p.mainHook,
        bottomLayer: p.bottomTag,
        animeVisualPrompt: p.positivePrompt,
      })),
    };
  }
  if ((sections.notion || sections.step3) && hasAny(notionProps)) release.step3Notion = notionProps;
  if (step4 && Object.keys(step4).length) {
    release.step4Description = step4;
  } else if (sections.metadata) {
    const d = {};
    if (meta.description) d.synopsis = meta.description;
    if (meta.hashtags) d.hashtags = meta.hashtags;
    const ts = meta.chapters.map((c) => `${c.time} ${c.title}`).join('\n');
    if (ts) d.timestamps = ts;
    if (Object.keys(d).length) release.step4Description = d;
  }
  if (step5 && (step5.premierePost || step5.savedReplies?.length)) release.step5Community = step5;

  const active = packets[activeIndex];
  const episode = {
    fileName: fileName || step2A?.fileName || '',
    // Title: the selected Step 2A title, else the active A/B option, else the Judul YouTube section.
    title: v3Title || active?.youtubeTitle || titles.main || titles.byOption[1] || '',
    description: metaEff.description,
    hashtags: metaEff.hashtags,
    tags: meta.tags,
    seoTags: meta.tags.join(', '),
    thumbnail: active
      ? { topTag: active.topTag, mainHook: active.mainHook, bottomTag: active.bottomTag }
      : { topTag: '', mainHook: '', bottomTag: '' },
    abPackets: packets,
    activePacketIndex: activeIndex,
    notionProps,
    shortsCut,
    sfxKeywords,
    chapters: metaEff.chapters,
    blocks,
    phases,
    releasePackage: release,
  };

  return { episode, warnings, found, foundRelease, matchedSections };
}

// Merges the release steps the SOP contained into the episode's current release package.
function mergeRelease(cur, inc) {
  const out = { ...cur };
  const keep = (next, old) => (isEmpty(next) ? old : next);

  if (inc.step2A) {
    const a = inc.step2A;
    const locked = cur.step2A.isTitleLocked && cur.step2A.titles.length > 0; // a locked title is never replaced
    out.step2A = {
      ...cur.step2A,
      fileName: keep(a.fileName, cur.step2A.fileName),
      ...(!locked && a.titles?.length ? { titles: a.titles, selectedTitleIndex: a.selectedTitleIndex ?? 0 } : {}),
      ...(!locked && a.isTitleLocked !== undefined ? { isTitleLocked: a.isTitleLocked } : {}),
    };
  }
  if (inc.step2B?.thumbnails?.length) out.step2B = inc.step2B;
  if (inc.step3Notion) {
    out.step3Notion = Object.fromEntries(Object.entries(cur.step3Notion).map(([k, v]) => [k, keep(inc.step3Notion[k], v)]));
  }
  if (inc.step4Description) out.step4Description = { ...cur.step4Description, ...inc.step4Description };
  if (inc.step5Community) {
    out.step5Community = {
      premierePost: keep(inc.step5Community.premierePost, cur.step5Community.premierePost),
      savedReplies: keep(inc.step5Community.savedReplies, cur.step5Community.savedReplies),
    };
  }
  return out;
}

/**
 * Merges a parse result into an existing episode and returns a new normalized episode.
 * Only what the SOP actually contained is replaced; empty parts keep the episode's current values.
 * Phases the SOP contained replace the matching phases (other phases stay), and legacy `blocks` are rebuilt from
 * the merged phases. Release steps the SOP contained are merged into `releasePackage`; a locked Step 2A title is kept.
 * options.replaceBlocks (default true): false keeps the current script (phases and blocks).
 */
export function applySopToEpisode(episode, parsed, { replaceBlocks = true } = {}) {
  const base = normalizeEpisode(episode);
  const p = parsed.episode;
  const keep = (next, old) => (isEmpty(next) ? old : next);
  const hasPackets = p.abPackets.length > 0;
  const incomingPhases = (p.phases || []).filter((ph) => ph.lines?.length);
  const titleLocked = base.releasePackage.step2A.isTitleLocked && base.releasePackage.step2A.titles.length > 0;

  let { phases, blocks, blocksSyncHash, phasesSyncHash } = base;
  if (replaceBlocks && incomingPhases.length) {
    const byKey = new Map(incomingPhases.map((ph) => [ph.key, ph]));
    phases = base.phases.map((old) => {
      const inc = byKey.get(old.key);
      if (!inc) return old;
      return { ...old, beatSummary: inc.beatSummary || old.beatSummary, status: 'drafted', lines: inc.lines };
    });
    blocks = blocksFromPhases(phases);
    // Cleared fingerprints make normalizeEpisode treat the phases as the source of truth.
    blocksSyncHash = '';
    phasesSyncHash = '';
  }

  return normalizeEpisode({
    ...base,
    fileName: keep(p.fileName, base.fileName),
    title: titleLocked ? base.title : keep(p.title, base.title),
    description: keep(p.description, base.description),
    hashtags: keep(p.hashtags, base.hashtags),
    tags: keep(p.tags, base.tags),
    seoTags: keep(p.seoTags, base.seoTags),
    thumbnail: hasPackets ? p.thumbnail : base.thumbnail,
    abPackets: hasPackets ? p.abPackets : base.abPackets,
    activePacketIndex: hasPackets ? p.activePacketIndex ?? 0 : base.activePacketIndex,
    notionProps: hasAny(p.notionProps) ? p.notionProps : base.notionProps,
    shortsCut: hasAny(p.shortsCut) ? p.shortsCut : base.shortsCut,
    sfxKeywords: keep(p.sfxKeywords, base.sfxKeywords),
    chapters: keep(p.chapters, base.chapters),
    phases,
    blocks,
    blocksSyncHash,
    phasesSyncHash,
    releasePackage: mergeRelease(base.releasePackage, p.releasePackage || {}),
    updatedAt: new Date().toISOString(),
  });
}

// ---------------------------------------------------------------------------
// Timeline: cumulative timing from register WPM + pauses
// ---------------------------------------------------------------------------
// A line lasts (spoken words / register WPM) * 60 seconds, then its PAUSE as silence. [SFX] cues and (stage
// directions) are not spoken. Lines excluded from the cut (isEnabled === false) take no time and are not exported.
// A line's SFX cue starts with the line; an inline [SFX: ...] inside the dialogue sits at its word position.

function buildTimeline(ep) {
  let t = 0;
  const phases = ep.phases.map((phase, index) => {
    const start = t;
    const lines = [];
    phase.lines
      .filter((l) => l.isEnabled !== false)
      .forEach((line, li) => {
        const wpm = resolveRegister(line.register).wpm;
        const speech = (countSpokenWords(line.dialog) / wpm) * 60;
        const pause = Number(line.pauseSeconds) || 0;
        const sfx = [];
        for (const g of cueGroups(line.cue)) {
          const m = g.match(SFX_GROUP);
          if (m) sfx.push({ text: m[1].trim(), at: t });
        }
        for (const m of String(line.dialog).matchAll(INLINE_SFX_RE)) {
          const before = countSpokenWords(String(line.dialog).slice(0, m.index));
          sfx.push({ text: m[1].trim(), at: t + (before / wpm) * 60 });
        }
        lines.push({ line, number: li + 1, start: t, end: t + speech + pause, sfx });
        t += speech + pause;
      });
    return { phase, index, start, end: t, lines };
  });
  return { phases, total: t };
}

const MARKER_ORDER = { phase: 0, sfx: 1, retake: 2 };

/**
 * Timeline markers in time order: { seconds, type: 'phase' | 'sfx' | 'retake', color, name, note }.
 * Phase entry points are Blue, [SFX] cues Green, lines with retakeFlag Red (named RETAKE).
 */
export function buildTimelineMarkers(episode) {
  const { phases } = buildTimeline(normalizeEpisode(episode));
  const markers = [];
  for (const { phase, index, start, lines } of phases) {
    markers.push({
      seconds: start,
      type: 'phase',
      color: 'Blue',
      name: `Phase ${index + 1}: ${phase.title}`,
      note: phase.beatSummary || (lines.length ? '' : 'Empty phase'),
    });
    for (const item of lines) {
      for (const s of item.sfx) {
        markers.push({ seconds: s.at, type: 'sfx', color: 'Green', name: `SFX: ${s.text}`, note: `${phase.title}, line ${item.number}` });
      }
      if (item.line.retakeFlag) {
        const snippet = String(item.line.dialog).replace(/\s+/g, ' ').trim().slice(0, 60);
        markers.push({
          seconds: item.start,
          type: 'retake',
          color: 'Red',
          name: 'RETAKE',
          note: `${phase.title}, line ${item.number}${snippet ? `: ${snippet}` : ''}`,
        });
      }
    }
  }
  return markers
    .map((m, i) => ({ m, i }))
    .sort((a, b) => a.m.seconds - b.m.seconds || MARKER_ORDER[a.m.type] - MARKER_ORDER[b.m.type] || a.i - b.i)
    .map(({ m }) => m);
}

const pad = (n, w = 2) => String(n).padStart(w, '0');

/** Seconds -> "HH:MM:SS:FF" at an integer frame rate. Works on whole frames so FF never reaches the frame rate. */
function toTimecode(seconds, fps) {
  const frames = Math.max(0, Math.round(seconds * fps));
  const secs = Math.floor(frames / fps);
  return `${pad(Math.floor(secs / 3600))}:${pad(Math.floor(secs / 60) % 60)}:${pad(secs % 60)}:${pad(frames % fps)}`;
}

/** Seconds -> "HH:MM:SS,mmm". */
function toSrtTime(ms) {
  const t = Math.max(0, Math.round(ms));
  return `${pad(Math.floor(t / 3600000))}:${pad(Math.floor(t / 60000) % 60)}:${pad(Math.floor(t / 1000) % 60)},${pad(t % 1000, 3)}`;
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * DaVinci Resolve marker list as CSV: #, Timecode (HH:MM:SS:FF), Name, Color, Duration (1 frame), Notes.
 * options.fps (default 30, whole numbers) and options.startOffsetSeconds (default 0, for example 3600 for a
 * timeline that starts at 01:00:00:00).
 */
export function exportDaVinciMarkersCsv(episode, { fps = 30, startOffsetSeconds = 0 } = {}) {
  const rate = Math.max(1, Math.round(Number(fps)) || 30);
  const offset = Number(startOffsetSeconds) || 0;
  const rows = buildTimelineMarkers(episode).map((m, i) => [
    i + 1,
    toTimecode(m.seconds + offset, rate),
    m.name,
    m.color,
    toTimecode(1 / rate, rate),
    m.note,
  ]);
  return [['#', 'Timecode', 'Name', 'Color', 'Duration', 'Notes'], ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

/**
 * The same markers as an SRT file (HH:MM:SS,mmm). SRT has no colors, so each cue starts with [BLUE], [GREEN]
 * or [RED]. Markers at the same moment share one cue, and cues never overlap.
 */
export function exportDaVinciMarkersSrt(episode, { startOffsetSeconds = 0 } = {}) {
  const offset = Number(startOffsetSeconds) || 0;
  const groups = [];
  for (const m of buildTimelineMarkers(episode)) {
    const ms = Math.round((m.seconds + offset) * 1000);
    const text = `[${m.color.toUpperCase()}] ${m.name}${m.type === 'retake' && m.note ? ` (${m.note})` : ''}`;
    const last = groups[groups.length - 1];
    if (last && last.ms === ms) last.lines.push(text);
    else groups.push({ ms, lines: [text] });
  }
  return (
    groups
      .map((g, i) => {
        const next = groups[i + 1];
        const end = Math.max(g.ms + 1, Math.min(g.ms + 1000, next ? next.ms : Infinity));
        return `${i + 1}\n${toSrtTime(g.ms)} --> ${toSrtTime(end)}\n${g.lines.join('\n')}`;
      })
      .join('\n\n') + (groups.length ? '\n' : '')
  );
}

// ---------------------------------------------------------------------------
// Pixabay SFX keywords
// ---------------------------------------------------------------------------

function normalizeSfxPhrase(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^\s*(?:sfx|sound effects?|sounds? of)\s*[:\-]?\s*/, '')
    .replace(/'/g, '')
    .replace(/[^a-z0-9 -]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:a|an|the|some)\s+/, '');
}

/**
 * Every [SFX: ...] cue of the episode (the cue of each line and inline cues inside dialogue, lines in the cut
 * only), merged with episode.sfxKeywords, as a clean list of lowercase English search keywords with no duplicates,
 * in script order. A cue with several sounds ("rain, thunder" or "rain and thunder") becomes one keyword per sound,
 * and a keyword is cut to its first 5 words because Pixabay needs short queries.
 * Usage: extractPixabaySfxKeywords(ep).join(', ')
 */
export function extractPixabaySfxKeywords(episode) {
  const ep = normalizeEpisode(episode);
  const raw = [];
  for (const phase of ep.phases) {
    for (const line of phase.lines) {
      if (line.isEnabled === false) continue;
      for (const g of cueGroups(line.cue)) {
        const m = g.match(SFX_GROUP);
        if (m) raw.push(m[1]);
      }
      for (const m of String(line.dialog).matchAll(INLINE_SFX_RE)) raw.push(m[1]);
    }
  }
  raw.push(...ep.sfxKeywords);

  const seen = new Set();
  const out = [];
  for (const phrase of raw) {
    for (const part of String(phrase).split(/\s*(?:,|;|\/|\+|&|\band\b)\s*/i)) {
      const kw = normalizeSfxPhrase(part).split(' ').slice(0, 5).join(' ');
      if (kw.length < 2 || !/[a-z]/.test(kw) || seen.has(kw)) continue;
      seen.add(kw);
      out.push(kw);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Production Markdown export (re-importable with parseSopOutput)
// ---------------------------------------------------------------------------

// "[REGISTER • 125 WPM | SFX: ... | PAUSE 2s]" in gray. Only parts that apply are written.
function productionTag(line) {
  const reg = resolveRegister(line.register);
  const clean = (s) => String(s).replace(/[\[\]|]+/g, ' ').replace(/\s+/g, ' ').trim();
  const sfx = [];
  const vocal = [];
  for (const g of cueGroups(line.cue)) {
    const m = g.match(SFX_GROUP);
    if (m) sfx.push(clean(m[1]));
    else vocal.push(clean(g));
  }
  const parts = [`${clean(reg.name)} • ${reg.wpm} WPM`];
  if (sfx.length) parts.push(`SFX: ${sfx.join(', ')}`);
  vocal.filter(Boolean).forEach((v) => parts.push(`CUE: ${v}`));
  const pause = Number(line.pauseSeconds) || 0;
  if (pause > 0) parts.push(`PAUSE ${+pause.toFixed(1)}s`);
  if (line.retakeFlag) parts.push('RETAKE');
  return `<span style="color:#888888">[${parts.join(' | ')}]</span>`;
}

const clockLabel = (sec) => formatTime(Math.max(0, Math.round(sec)));

// "- **Label:** value"; a multi-line value goes on the lines below the label.
function bullet(label, value) {
  const v = String(value ?? '').trim();
  if (v.includes('\n')) return `- **${label}:**\n${v}`;
  return `- **${label}:** ${v}`.trimEnd();
}

/**
 * Complete production document in Markdown (Bahasa Indonesia content). Contains, in SOP order:
 *   Step 2A (file name, titles A/B/C), Step 2B (3-layer thumbnails and anime prompts), Step 3 (Notion, 6 properties),
 *   the script (5 phases; every line preceded by its gray [REGISTER • WPM | SFX | PAUSE] tag), the Shorts cut,
 *   the Pixabay keywords, Step 4 (7-block YouTube description with the 100% human voice acting disclaimer) and
 *   Step 5 (community post and saved replies).
 * "PAUSE Xs" is silence after the line. Lines with retakeFlag carry "| RETAKE". parseSopOutput reads this
 * document back, so exporting and re-importing keeps the script and the release package.
 */
export function exportProductionSopMarkdown(episode) {
  const ep = normalizeEpisode(episode);
  const rp = ep.releasePackage;
  const timeline = buildTimeline(ep);
  const lineCount = timeline.phases.reduce((a, p) => a + p.lines.length, 0);
  const title = rp.step2A.titles[rp.step2A.selectedTitleIndex] || ep.title || 'Tanpa Judul';
  const out = [];

  out.push(`# PRODUKSI: ${title}`, '');
  out.push(
    '> Dokumen produksi VScript. Tag abu-abu `[REGISTER • WPM | SFX | PAUSE]` adalah arahan vokal per baris: register suara, kecepatan bicara, efek suara, dan jeda. PAUSE Xs berarti diam selama X detik setelah baris itu. Baris dengan RETAKE harus direkam ulang.',
    `> Estimasi durasi: ${clockLabel(timeline.total)} | ${lineCount} baris | 5 fase`,
    ''
  );

  // Step 2A
  out.push('## STEP 2A: FILE NAMING & JUDUL A/B/C', '');
  out.push(bullet('Nama File', rp.step2A.fileName || ep.fileName));
  for (let i = 0; i < Math.max(3, rp.step2A.titles.length); i++) {
    out.push(bullet(`Judul ${TITLE_LETTERS[i]}`, rp.step2A.titles[i] || ''));
  }
  out.push(bullet('Judul Terpilih', TITLE_LETTERS[rp.step2A.selectedTitleIndex] || 'A'));
  out.push(bullet('Status Judul', rp.step2A.isTitleLocked ? 'Terkunci' : 'Belum dikunci'), '');

  // Step 2B
  out.push('## STEP 2B: KONSEP THUMBNAIL 3 LAPISAN & PROMPT ANIME', '');
  const thumbs = rp.step2B.thumbnails.length
    ? rp.step2B.thumbnails
    : THUMBNAIL_VARIANTS.map((variant) => ({ variant, topLayer: '', middleHook: '', hotPinkWords: [], bottomLayer: '', animeVisualPrompt: '' }));
  for (const t of thumbs) {
    out.push(`### Thumbnail ${t.variant}`);
    out.push(
      bullet('Lapisan Atas', t.topLayer),
      bullet('Hook Tengah', t.middleHook),
      bullet('Kata Pink Menyala', t.hotPinkWords.join(', ')),
      bullet('Lapisan Bawah', t.bottomLayer),
      bullet('Prompt Visual Anime (English)', t.animeVisualPrompt),
      ''
    );
  }

  // Step 3
  const n = rp.step3Notion;
  out.push('## STEP 3: ISIAN NOTION (6 PROPERTIES)', '');
  out.push(
    bullet('Video', n.video),
    bullet('B-Roll Ideas', n.bRollIdeas),
    bullet('CTA', n.cta),
    bullet('Hook', n.hook),
    bullet('Main Points', n.mainPoints),
    bullet('Script Status', n.scriptStatus),
    ''
  );

  // Script
  out.push('## SCRIPT AUDIO ROLEPLAY', '');
  for (const { phase, index, start, end, lines } of timeline.phases) {
    out.push(`### FASE ${index + 1}: ${phase.beatSummary || phase.title}`);
    if (lines.length) {
      out.push(`Target: ${lines[0].line.targetTime || `${clockLabel(start)} - ${clockLabel(end)}`}`, '');
      for (const { line } of lines) {
        out.push(productionTag(line));
        if (line.dialog.trim()) out.push('', line.dialog.trim());
        out.push('');
      }
    } else {
      out.push('');
    }
  }

  // Shorts
  const s = ep.shortsCut;
  if (s.dialogue || s.promoText) {
    out.push('## POTONGAN UNTUK TIKTOK/SHORTS', '');
    if (s.promoText) out.push(bullet('Teks Promo', s.promoText));
    if (s.timing) out.push(bullet('Timestamp', s.timing));
    out.push('', s.dialogue, '');
  }

  // Pixabay
  const sfx = extractPixabaySfxKeywords(ep);
  if (sfx.length) {
    out.push('## REKOMENDASI KEYWORD SFX DI PIXABAY', '');
    sfx.forEach((k) => out.push(`- ${k}`));
    out.push('');
  }

  // Step 4
  const d = rp.step4Description;
  const timestamps =
    d.timestamps || ep.chapters.map((c) => `${c.time || clockLabel(c.seconds)} ${c.title}`).join('\n');
  out.push('## STEP 4: DESKRIPSI YOUTUBE (7 BLOK)', '');
  out.push('### Blok 1: Kutipan Pembuka', d.openingQuote ? `> "${d.openingQuote.replace(/\n/g, '\n> ')}"` : '', '');
  out.push('### Blok 2: Sinopsis', d.synopsis, '');
  out.push('### Blok 3: Catatan Headphone', d.headphoneNote, '');
  out.push('### Blok 4: Timestamps', timestamps, '');
  out.push('### Blok 5: Link Sosial Media', d.socialLinks, '');
  out.push('### Blok 6: Jenis Konten & Disclaimer');
  out.push(bullet('Jenis Konten', d.contentType), bullet('Disclaimer', d.disclaimer || DEFAULT_DISCLAIMER), '');
  out.push('### Blok 7: Hashtag', d.hashtags || ep.hashtags, '');

  // Step 5
  const c = rp.step5Community;
  out.push('## STEP 5: POSTINGAN KOMUNITAS & SAVED REPLIES', '');
  out.push('### Postingan Komunitas', c.premierePost, '');
  c.savedReplies.forEach((r, i) => {
    out.push(`### Saved Reply ${i + 1}${r.label ? `: ${r.label}` : ''}`, r.text, '');
  });

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

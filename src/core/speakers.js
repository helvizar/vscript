// VScript v1.8.0 - multi-character dialogue helpers.
// A speaker line looks like:  [DIO]: Malam ini aku cerita pelan-pelan.
// Pure module with no imports, so schema.js, the Recording Studio and Live Studio can all use it.
//
// Rules:
//   - The tag must sit at the start of a line: [NAME]: dialogue. NAME is 1-24 characters, starts with a letter.
//   - Production cues are never speakers: [PAUSE 2s], [SFX: ...], [VOCAL: ...], [WHISPER], [WARM], [SOFT], [DEEP], [LOW VOICE].
//   - The tag itself is never spoken, so it is excluded from spoken word counts.
//   - A speaker stays active on the lines that follow it until the next tag or a blank line.
//   - Scripts without tags behave exactly as before (single speaker).

const NAME = String.raw`[A-Za-z][A-Za-z0-9 ._'\-]{0,23}`;
const LINE_START = new RegExp(String.raw`^([ \t]*)\[(${NAME})\][ \t]*:[ \t]*`);

const RESERVED = /^(?:PAUSE|SFX|VOCAL|DEEP|WARM|WHISPER|SOFT|LOW\s*VOICE|FASE|ACT|BABAK|CATATAN|EDITING|NOTE|EQ|MIX|AMBIENCE)\b/i;

export const DEFAULT_STORY_CHARACTERS = Object.freeze(['DIO', 'JULIAN']);

/** Display colors. DIO is always the first (signature rose), then ice sky blue, soft mint, soft lavender, and muted sand. */
export const SPEAKER_COLORS = Object.freeze([
  { key: 'rose', hex: '#F0789E', label: 'signature rose' },
  { key: 'sky', hex: '#7DD3FC', label: 'ice sky blue' },
  { key: 'mint', hex: '#6EE7B7', label: 'soft mint' },
  { key: 'lavender', hex: '#C4B5FD', label: 'soft lavender' },
  { key: 'sand', hex: '#D4A359', label: 'muted sand' },
]);

export const cleanSpeakerName = (name) =>
  String(name || '')
    .replace(/[[\]:\n\r]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24)
    .toUpperCase();

/** True for a name that can be used as a speaker tag. */
export const isSpeakerName = (name) => {
  const n = cleanSpeakerName(name);
  return /^[A-Z]/.test(n) && !RESERVED.test(n);
};

/** "[DIO]: halo" -> { speaker: 'DIO', rest: 'halo', indent: '' }. null when the line has no speaker tag. */
export function parseSpeakerLine(line) {
  const m = String(line ?? '').match(LINE_START);
  if (!m) return null;
  const speaker = cleanSpeakerName(m[2]);
  if (!isSpeakerName(speaker)) return null;
  return { speaker, rest: String(line).slice(m[0].length), indent: m[1] };
}

/** Removes every [NAME]: prefix at the start of a line. Everything else is untouched. */
export function stripSpeakerTags(text) {
  return String(text ?? '')
    .split('\n')
    .map((line) => {
      const p = parseSpeakerLine(line);
      return p ? `${p.indent}${p.rest}` : line;
    })
    .join('\n');
}

/** Speakers in order of first appearance, with their line counts: [{ name, lines }]. */
export function collectSpeakers(text) {
  const order = [];
  const counts = new Map();
  for (const line of String(text ?? '').split('\n')) {
    const p = parseSpeakerLine(line);
    if (!p) continue;
    if (!counts.has(p.speaker)) order.push(p.speaker);
    counts.set(p.speaker, (counts.get(p.speaker) || 0) + 1);
  }
  return order.map((name) => ({ name, lines: counts.get(name) }));
}

/**
 * name -> { hex, key, slot } for every speaker in `text`.
 * DIO always takes slot 0 (amber). Other speakers fill slots 1, 2, 3... in order of first appearance
 * (the 2nd character is sky-cyan, the 3rd soft emerald). Without DIO, the first speaker takes the amber slot.
 * `extra` lets the editor pre-assign colors to characters that have no line yet.
 */
export function buildSpeakerMap(text, extra = []) {
  const names = collectSpeakers(text).map((s) => s.name);
  for (const n of extra.map(cleanSpeakerName)) if (n && !names.includes(n)) names.push(n);
  const hasDio = names.includes('DIO');
  const ordered = hasDio ? ['DIO', ...names.filter((n) => n !== 'DIO')] : names;
  const map = new Map();
  ordered.forEach((name, i) => {
    const slot = i % SPEAKER_COLORS.length;
    map.set(name, { ...SPEAKER_COLORS[slot], slot });
  });
  return map;
}

export const hasSpeakerTags = (text) => String(text ?? '').split('\n').some((l) => parseSpeakerLine(l));

/** Inserts "[NAME]: " at the caret (on a new line when the caret is not at a line start). Returns { value, caret }. */
export function insertSpeakerAt(value, caret, name) {
  const n = cleanSpeakerName(name);
  const tag = `[${n}]: `;
  const text = String(value ?? '');
  const at = Math.min(Math.max(Number.isFinite(caret) ? caret : text.length, 0), text.length);
  const before = text.slice(0, at);
  const after = text.slice(at);
  const lineStart = before === '' || before.endsWith('\n');
  const lead = lineStart ? '' : '\n';
  const out = `${before}${lead}${tag}${after}`;
  return { value: out, caret: before.length + lead.length + tag.length };
}

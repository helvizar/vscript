// VScript - YouTube release text helpers (pure: no network, no storage).
//   buildActTimestamps()      chapter lines synced to the CURRENT 5-Act durations in the editor
//   composeDescription()      the 7-block @diovesper description, always in the same order
//   buildReleasePrompt()      one prompt: opening quote + synopsis + hashtags + premiere post
//   buildReplyPrompt()        one prompt: a comment reply
//   normalizeReleaseJson()    AI/pasted JSON -> clean fields (quote lines verified against the script)
//   lowercaseCommunity()      community text is 100% lowercase
//   communityWarnings()       crowd words, bro slang, spoiler-ish leftovers

import { DEFAULT_ACT_TITLES, DEFAULT_HEADPHONE_NOTE } from './schema.js';
import { isInCut } from './retentionEngine.js';

export const SOCIAL_LINKS = [
  'YouTube: https://www.youtube.com/@diovesper',
  'TikTok: https://www.tiktok.com/@diovesper',
  'Instagram: https://www.instagram.com/diovesper',
  'X / Twitter: https://x.com/diovesper',
].join('\n');

export const DISCLAIMER_TEXT =
  'Ini adalah karya fiksi audio roleplay M4F. Seluruh cerita dan karakter bersifat fiktif, dan seluruh suara 100% akting suara manusia (human voice acting), bukan AI.';

// v1.6.0: always MM:SS ("00:00", "02:15"); H:MM:SS from one hour.
const clock = (sec) => {
  const t = Math.max(0, Math.round(sec));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
};

/**
 * One chapter per Act that has blocks, timed from the blocks currently in the cut.
 * Returns [{ act, seconds, time, title }]. The first chapter is always 0:00.
 */
export function buildActTimestamps(blocks) {
  const active = (blocks || []).filter(isInCut);
  const out = [];
  let elapsed = 0;
  for (let act = 1; act <= 5; act++) {
    const inAct = active.filter((b) => b.act === act);
    if (!inAct.length) continue;
    const title = inAct.find((b) => b.actTitle)?.actTitle || DEFAULT_ACT_TITLES[act - 1] || `Act ${act}`;
    out.push({ act, seconds: out.length ? Math.round(elapsed) : 0, time: out.length ? clock(elapsed) : '00:00', title });
    const seconds = inAct.reduce((s, b) => s + (b.seconds || 0), 0);
    out[out.length - 1].words = inAct.reduce((s, b) => s + (b.words || 0), 0);
    out[out.length - 1].length = Math.round(seconds);
    elapsed += seconds;
  }
  return out;
}

/** Auto-Chapters: one start timestamp per Act, from each Act's spoken words over its WPM plus pauses. Alias of buildActTimestamps. */
export const buildAutoChapters = buildActTimestamps;

/** Plain-English YouTube chapter warnings: needs 3+ chapters, each at least 10 seconds. */
export function chapterWarnings(blocks) {
  const rows = buildActTimestamps(blocks);
  const w = [];
  if (rows.length && rows.length < 3) w.push('YouTube needs at least 3 chapters. Write more Acts.');
  if (rows.some((r) => r.length < 10)) w.push('Each chapter must be at least 10 seconds long.');
  return w;
}

export const timestampText = (blocks) => {
  const rows = buildActTimestamps(blocks);
  return rows.length ? rows.map((r) => `${r.time} ${r.title}`).join('\n') : '00:00 Pembukaan';
};

/** Hashtags -> "#a #b" with 3-5 items. Accepts an array or a string. */
export function cleanHashtags(v) {
  const list = (Array.isArray(v) ? v : String(v || '').split(/[\s,]+/))
    .map((t) => String(t).trim().replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, ''))
    .filter(Boolean);
  return [...new Set(list)].slice(0, 5).map((t) => `#${t}`).join(' ');
}

/** The 7 blocks, in this exact order. Empty blocks are skipped so no empty paragraph is left behind. */
export function composeDescription(parts, blocks) {
  const quote = String(parts.openingQuote || '').trim();
  const out = [
    quote ? quote.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => `"${l.replace(/^["“”]+|["“”]+$/g, '')}"`).join('\n') : '',
    String(parts.synopsis || '').trim(),
    `🎧 ${String(parts.headphoneNote || '').trim() || DEFAULT_HEADPHONE_NOTE}`,
    ['📌 TIMESTAMPS / CHAPTERS:', parts.timestamps?.trim() || timestampText(blocks)].join('\n'),
    ['📱 CONNECT WITH @diovesper:', parts.socialLinks?.trim() || SOCIAL_LINKS].join('\n'),
    `⚠️ ${String(parts.disclaimer || '').trim() || DISCLAIMER_TEXT}`,
    cleanHashtags(parts.hashtags),
  ];
  return out.filter(Boolean).join('\n\n');
}

// ---------------------------------------------------------------------------
// Prompts (shared by the Gemini call and the Copy Prompt button)
// ---------------------------------------------------------------------------

const COMMUNITY_RULES = `COMMUNITY TEXT RULES (strict):
- Write in Bahasa Indonesia, 100% lowercase (no capital letters anywhere, including the first letter of a sentence).
- Voice of Dio Vesper: warm, caring, subtly teasing, romantically exclusive.
- Talk to ONE listener, always as "kamu". Never address a crowd: no "guys", "semua", "kalian", "teman-teman", "gaes".
- No bro-like slang ("bro", "sob", "cuy"). No spoilers about the story.
- Short: 2-5 sentences. At most 2 emoji. Pronouns: aku - kamu.`;

/** One prompt, one call: opening quote + synopsis + hashtags + premiere post. */
export function buildReleasePrompt({ title, script, loreText, seriesContext, regulars = [], includeSystem = false }) {
  const check = regulars.filter(Boolean);
  return `${includeSystem ? 'You are the release-copy writer for Dio Vesper (@diovesper), a voice-acted Indonesian M4F ASMR roleplay channel. Reply with ONLY valid JSON.\n\n' : ''}Write YouTube release text for this episode.${title ? `\nEpisode title: ${title}` : ''}

Return JSON exactly in this shape:
{
  "openingQuote": [string, string],   // 2-3 teaser lines copied VERBATIM from the script (same words, same order, no edits, no tags)
  "synopsis": string,                 // 2-3 natural, casual Bahasa Indonesia sentences that set up the premise. NO spoilers. No hard-sell words.
  "hashtags": [string],               // 3-5 relevant Indonesian ASMR / roleplay hashtags, e.g. "#asmrindonesia"
  "premierePost": string              // community post announcing the premiere
}

${COMMUNITY_RULES}${check.length ? `\n- Add one short, warm check-in line for these regular viewers (one name each, still lowercase): ${check.join(', ')}.` : ''}

CANON (never contradict):
${loreText || '(none)'}
${seriesContext ? `\nSERIES CONTINUITY:\n${seriesContext}\n` : ''}
SCRIPT:
${String(script || '').slice(0, 24000)}`;
}

/** One prompt, one call: a reply to one comment. */
export function buildReplyPrompt({ comment, viewerName = '', title = '', loreText = '', includeSystem = false }) {
  return `${includeSystem ? 'You are Dio Vesper (@diovesper), replying to a comment on your own ASMR roleplay video. Reply with ONLY valid JSON.\n\n' : ''}Write ONE reply to this YouTube comment.${title ? `\nEpisode title: ${title}` : ''}${viewerName ? `\nViewer name: ${viewerName} (a regular: add a warm check-in, e.g. asking how their day or week went)` : ''}

COMMENT:
${comment}

Return JSON exactly: { "reply": string }

${COMMUNITY_RULES}

CANON (never contradict):
${loreText || '(none)'}`;
}

// ---------------------------------------------------------------------------
// Cleaning
// ---------------------------------------------------------------------------

export const lowercaseCommunity = (t) => String(t || '').trim().toLocaleLowerCase('id-ID');

const CROWD_RE = /\b(guys|gaes|gais|semua(?:nya)?|kalian|temen-temen|teman-teman|bestie|netizen)\b/i;
const BRO_RE = /\b(bro|sis|cuy|sob|bre|gan|bosque)\b/i;
const SPOILER_RE = /\b(spoiler|ending|akhirnya ternyata|ternyata dia)\b/i;

/** Plain-English warnings for the UI. Empty array when the text is fine. */
export function communityWarnings(text) {
  const t = String(text || '');
  const w = [];
  if (CROWD_RE.test(t)) w.push('Talks to a crowd. Address one listener as "kamu".');
  if (BRO_RE.test(t)) w.push('Bro-like slang found.');
  if (SPOILER_RE.test(t)) w.push('Possible spoiler wording.');
  if (/[A-Z]/.test(t)) w.push('Contains capital letters. Community text must be lowercase.');
  return w;
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Keeps only quote lines that really appear in the script. Falls back to the first spoken lines. */
export function verifyQuotes(lines, script) {
  const hay = norm(String(script || '').replace(/\[[^\]]*\]/g, ' '));
  const ok = (Array.isArray(lines) ? lines : String(lines || '').split('\n'))
    .map((l) => String(l).replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l && hay.includes(norm(l)))
    .slice(0, 3);
  if (ok.length >= 2) return { lines: ok, fallback: false };
  const spoken = String(script || '')
    .split('\n')
    .map((l) => l.replace(/\[[^\]]*\]|<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.split(' ').length >= 4)
    .slice(0, 2);
  const filled = [...ok, ...spoken.filter((l) => !ok.includes(l))].slice(0, 2);
  return { lines: filled, fallback: true };
}

/** AI or pasted JSON -> { openingQuote, synopsis, hashtags, premierePost } with the community rules enforced. */
export function normalizeReleaseJson(json, script) {
  const j = json && typeof json === 'object' ? json : {};
  const q = verifyQuotes(j.openingQuote, script);
  return {
    openingQuote: q.lines.join('\n'),
    quoteFallback: q.fallback,
    synopsis: String(j.synopsis || '').trim(),
    hashtags: cleanHashtags(j.hashtags),
    premierePost: lowercaseCommunity(j.premierePost),
  };
}

/** Pasted text from a web chat -> object. Throws a readable Error. */
export function parseLooseJson(input) {
  if (input && typeof input === 'object') return input;
  const text = String(input || '').replace(/```json|```/gi, '').trim();
  if (!text) throw new Error('Nothing to apply. Paste the JSON the AI returned.');
  try {
    return JSON.parse(text);
  } catch (e) {
    const a = text.indexOf('{');
    const b = text.lastIndexOf('}');
    if (a !== -1 && b > a) {
      try {
        return JSON.parse(text.slice(a, b + 1));
      } catch (e2) {
        throw new Error(`Invalid JSON: ${e2.message}. Paste the whole block, from the first { to the last }.`);
      }
    }
    throw new Error(`Invalid JSON: ${e.message}. Paste the whole block, from the first { to the last }.`);
  }
}

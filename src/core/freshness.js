// VScript v1.8.0 - Cross-Episode Repetition & Freshness Check. 100% local, 0 API quota.
//
// Compares the active episode's spoken dialogue with every other saved episode that has a script:
//   1. Opening lines   the first ~30 seconds of Act 1 (word budget from the Act 1 WPM): exact and near-identical sentences
//   2. Recurring phrases   3-4 word phrases anywhere in the script that other episodes already used
// Indonesian stopwords and standard pronoun greetings (aku, kamu, halo, ...) never count as a repeat on their own:
// a phrase only counts when it carries at least 2 content words.
//
// Freshness Score (0-100) = 100 - 45 x repeated-opening-line share - 30 x opening-phrase similarity - 25 x phrase overlap
//   80+ Fresh | 55-79 Minor Overlap | under 55 Repetitive Hook

import { isTitleLine, parsePhaseHeader } from './phaseParser.js';
import { stripSpeakerTags } from './speakers.js';

const STOP = new Set(
  `yang dan di ke dari ini itu untuk dengan pada adalah juga tidak ga gak ngga nggak enggak aja saja sih dong deh kok ya yah nih tuh
lagi udah sudah bisa mau ada karena jadi kalo kalau atau tapi tetapi sama masih belum akan bukan saat pas buat kan lah pun sini situ
sana apa siapa gimana bagaimana kenapa emang memang banget bgt sangat sekali cuma hanya lebih telah pernah harus perlu boleh dulu
nanti tadi besok sekarang dalam oleh bagi antara seperti kayak kaya biar supaya agar soalnya makanya terus trus lalu habis setelah
sebelum sambil ayo yuk ah eh oh hmm hm em mm ok oke
aku kamu halo hai hei hey gue gua lu lo saya anda kita dia kami mereka kalian ku mu nya malam selamat pagi siang sore`
    .split(/\s+/)
    .filter(Boolean)
);

const OPENING_SECONDS = 30;
const DEFAULT_WPM = 140;
const MIN_LINE_TOKENS = 4;
const FUZZY_LINE = 0.75;

export const FRESHNESS_BANDS = Object.freeze([
  { min: 80, label: 'Fresh', tone: 'ok' },
  { min: 55, label: 'Minor Overlap', tone: 'warn' },
  { min: 0, label: 'Repetitive Hook', tone: 'bad' },
]);
export const bandOf = (score) => FRESHNESS_BANDS.find((b) => score >= b.min) || FRESHNESS_BANDS[FRESHNESS_BANDS.length - 1];

const inCut = (b) => b.kind !== 'expansion' || b.isEnabled !== false;
const stripHtml = (t) => String(t || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^<>]*>/gi, '');
const tokensOf = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}'\s]/gu, ' ').split(/\s+/).filter(Boolean);
const normOf = (s) => tokensOf(s).join(' ');
const isContent = (t) => !STOP.has(t) && t.length > 1 && !/^\d+$/.test(t);

/** Spoken lines of a text: no HTML, speaker tags, [cues], (stage directions), headers or the script title. */
export function spokenLines(text) {
  return stripSpeakerTags(stripHtml(text))
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l && !parsePhaseHeader(l) && !isTitleLine(l) && /[\p{L}\p{N}]/u.test(l));
}

const sentencesOf = (lines) => lines.flatMap((l) => l.split(/(?<=[.!?\u2026])\s+/)).map((s) => s.trim()).filter(Boolean);

const act1Blocks = (episode) => (episode.blocks || []).filter((b) => b.act === 1 && b.kind === 'core' && inCut(b));

/** First ~30 seconds of Act 1, as whole sentences: [{ text, tokens }]. */
export function openingSentences(episode, seconds = OPENING_SECONDS) {
  const blocks = act1Blocks(episode);
  if (!blocks.length) return [];
  const budget = Math.max(12, Math.round((seconds * (blocks[0].wpm || DEFAULT_WPM)) / 60));
  const out = [];
  let words = 0;
  for (const s of sentencesOf(blocks.flatMap((b) => spokenLines(b.text)))) {
    const tokens = tokensOf(s);
    if (!tokens.length) continue;
    out.push({ text: s, tokens });
    words += tokens.length;
    if (words >= budget) break;
  }
  return out;
}

/** The opening ~30 seconds of Act 1 as plain text ('' when the episode has no Act 1 script). Used by the Swipe File. */
export const openingText = (episode, seconds = OPENING_SECONDS) => openingSentences(episode, seconds).map((s) => s.text).join(' ').slice(0, 900);

function gramsOf(tokens, n) {
  const out = [];
  for (let i = 0; i + n <= tokens.length; i++) {
    const g = tokens.slice(i, i + n);
    if (g.filter(isContent).length >= 2) out.push(g.join(' '));
  }
  return out;
}

// Per-episode signature, cached on the episode object (episodes are immutable, so an edit makes a new object).
const CACHE = new WeakMap();
function signatureOf(episode) {
  let sig = CACHE.get(episode);
  if (sig) return sig;
  const lines = (episode.blocks || []).filter(inCut).flatMap((b) => spokenLines(b.text));
  const sentences = sentencesOf(lines);
  const allTokens = lines.flatMap(tokensOf);
  const opening = openingSentences(episode);
  const openTokens = opening.flatMap((s) => s.tokens);
  sig = {
    title: (episode.title || '').trim() || 'Untitled episode',
    hasScript: allTokens.length >= 12,
    sentenceSet: new Set(sentences.map(normOf).filter((n) => n.split(' ').length >= MIN_LINE_TOKENS)),
    opening,
    openGrams3: new Set(gramsOf(openTokens, 3)),
    grams3: new Set(gramsOf(allTokens, 3)),
    grams4: new Set(gramsOf(allTokens, 4)),
  };
  CACHE.set(episode, sig);
  return sig;
}

const jaccard = (a, b) => {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
};

/**
 * Returns { status: 'empty' | 'alone' | 'ok', score, label, tone, compared, repeats, detail }.
 *   repeats: up to 3 of { kind: 'opening' | 'phrase', text, episodeTitle, count } (opening lines first)
 *   detail:  { lineShare, openingSimilarity, phraseOverlap } (0-1)
 */
export function analyzeFreshness(active, episodes = []) {
  const mine = signatureOf(active);
  if (!mine.hasScript) return { status: 'empty', score: null, label: '', tone: 'idle', compared: 0, repeats: [], detail: null };
  const others = episodes.filter((e) => e.id !== active.id).map((e) => signatureOf(e)).filter((s) => s.hasScript);
  if (!others.length) return { status: 'alone', score: 100, label: 'Fresh', tone: 'ok', compared: 0, repeats: [], detail: { lineShare: 0, openingSimilarity: 0, phraseOverlap: 0 } };

  // 1. Opening lines: exact match against any sentence of another episode, near match against its opening.
  const eligible = mine.opening.filter((s) => s.tokens.length >= MIN_LINE_TOKENS);
  const lineHits = [];
  for (const s of eligible) {
    const norm = s.tokens.join(' ');
    const set = new Set(s.tokens);
    let best = null;
    for (const o of others) {
      let sim = o.sentenceSet.has(norm) ? 1 : 0;
      if (sim < 1) for (const os of o.opening) sim = Math.max(sim, jaccard(set, new Set(os.tokens)));
      if (sim >= FUZZY_LINE && (!best || sim > best.sim)) best = { sim, title: o.title };
    }
    if (best) lineHits.push({ kind: 'opening', text: s.text, episodeTitle: best.title, count: 1 });
  }
  const lineShare = eligible.length ? lineHits.length / eligible.length : 0;

  // Opening-phrase similarity with the closest other opening.
  let openingSimilarity = 0;
  for (const o of others) openingSimilarity = Math.max(openingSimilarity, jaccard(mine.openGrams3, o.openGrams3));

  // 2. Recurring 3-4 word phrases anywhere in the script.
  const union3 = new Set();
  for (const o of others) for (const g of o.grams3) union3.add(g);
  let shared3 = 0;
  for (const g of mine.grams3) if (union3.has(g)) shared3 += 1;
  const phraseOverlap = mine.grams3.size ? shared3 / mine.grams3.size : 0;

  const used = new Set(); // 3-grams already explained by a listed opening line or phrase
  for (const h of lineHits) for (const g of gramsOf(tokensOf(h.text), 3)) used.add(g);
  const phrases = [];
  const collect = (grams, field) => {
    for (const g of grams) {
      const hit = others.filter((o) => o[field].has(g));
      if (hit.length) phrases.push({ kind: 'phrase', text: g, episodeTitle: hit[0].title, count: hit.length, n: g.split(' ').length });
    }
  };
  collect(mine.grams4, 'grams4');
  collect(mine.grams3, 'grams3');
  phrases.sort((a, b) => b.count - a.count || b.n - a.n);
  const listed = [];
  for (const p of phrases) {
    const parts = gramsOf(p.text.split(' '), 3);
    const three = p.n === 3 ? [p.text] : parts.length ? parts : [p.text];
    if (three.some((g) => used.has(g))) continue;
    three.forEach((g) => used.add(g));
    listed.push(p);
    if (listed.length >= 3) break;
  }

  const penalty = 45 * lineShare + 30 * openingSimilarity + 25 * Math.min(1, phraseOverlap * 5);
  const score = Math.max(0, Math.min(100, Math.round(100 - penalty)));
  const band = bandOf(score);
  const repeats = [...lineHits.sort((a, b) => b.text.length - a.text.length), ...listed].slice(0, 3).map((r) => ({ kind: r.kind, text: r.text, episodeTitle: r.episodeTitle, count: r.count }));
  return { status: 'ok', score, label: band.label, tone: band.tone, compared: others.length, repeats, detail: { lineShare, openingSimilarity, phraseOverlap } };
}

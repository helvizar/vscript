// VScript v1.8.0 - Winning Hook & Title Swipe File. Pure helpers; storage lives in storageAdapter.js.
// An entry holds any mix of: a winning YouTube title, a 30-second open-loop hook and a 3-layer thumbnail formula,
// filed under one trope. Dashboard > Swipe File manages them, Dashboard > Analytics saves new ones in one click,
// and Episode Studio > Packaging & SEO inserts them into the active episode.

import { makeId } from './schema.js';
import { openingText } from './freshness.js';

export const SWIPE_TROPES = Object.freeze(['Boyfriend POV', 'Comfort', 'Militer / Action', 'Yandere / Possessive', 'Slice of Life']);
export const MAX_SWIPES = 400;

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const squash = (s) => str(s).toLowerCase().replace(/\s+/g, ' ');
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function normalizeSwipe(s) {
  const x = s && typeof s === 'object' ? s : {};
  const t = x.thumbnail && typeof x.thumbnail === 'object' ? x.thumbnail : {};
  return {
    id: str(x.id) || makeId('swipe'),
    trope: SWIPE_TROPES.includes(x.trope) ? x.trope : 'Slice of Life',
    title: str(x.title).slice(0, 200),
    hook: str(x.hook).slice(0, 900),
    thumbnail: { topTag: str(t.topTag).slice(0, 80), mainHook: str(t.mainHook).slice(0, 80), bottomTag: str(t.bottomTag).slice(0, 80) },
    note: str(x.note).slice(0, 200),
    source: x.source === 'analytics' ? 'analytics' : 'manual',
    videoId: str(x.videoId),
    views: num(x.views),
    hookRetention: num(x.hookRetention), // percent at 30s, 0-100
    savedAt: str(x.savedAt) || new Date().toISOString(),
  };
}

export const hasContent = (s) => Boolean(s.title || s.hook || s.thumbnail.topTag || s.thumbnail.mainHook || s.thumbnail.bottomTag);

export const normalizeSwipeFile = (list) => (Array.isArray(list) ? list.map(normalizeSwipe).filter(hasContent) : []).slice(0, MAX_SWIPES);

/** Duplicate key: the same video, else the same title + hook (case and spacing ignored). */
export const swipeKey = (s) => (s.videoId ? `v:${s.videoId}` : `t:${squash(s.title)}|${squash(s.hook)}|${squash(s.thumbnail?.mainHook)}`);

/** Returns { list, added, item }. A duplicate leaves the list untouched and returns the existing item. */
export function addSwipe(list, input) {
  const item = normalizeSwipe(input);
  if (!hasContent(item)) return { list, added: false, item: null };
  const key = swipeKey(item);
  const existing = list.find((x) => swipeKey(x) === key);
  if (existing) return { list, added: false, item: existing };
  return { list: [item, ...list].slice(0, MAX_SWIPES), added: true, item };
}

export const hasVideoSwipe = (list, video) => list.some((x) => x.videoId && x.videoId === video?.id);

// Order matters: the first rule that matches wins.
const TROPE_RULES = [
  ['Militer / Action', /\b(militer|tentara|prajurit|komandan|kapten|letnan|sersan|perang|misi|action|pasukan|soldier|army)\b/i],
  ['Yandere / Possessive', /\b(yandere|posesif|possessive|obsesi|obsessed|cemburu|jealous|ga rela|nggak rela|milikku|punyaku)\b/i],
  ['Comfort', /\b(comfort|menenangkan|nenangin|hibur|healing|capek|lelah|tidur|sleep|insomnia|peluk|nemenin|temenin)\b/i],
  ['Boyfriend POV', /\b(pov|pacar|boyfriend|kekasih|bf|pacarmu|sayang)\b/i],
];

/** Best-guess trope from a title. Defaults to Slice of Life. */
export function guessTrope(title) {
  const t = String(title || '');
  return TROPE_RULES.find(([, re]) => re.test(t))?.[0] || 'Slice of Life';
}

/**
 * Entry from a synced YouTube video (Dashboard > Analytics). The title and the stats always come along.
 * When the video is linked to an episode, the first 30 seconds of its Act 1 become the hook and its thumbnail layers
 * become the 3-layer formula. Otherwise those stay empty and can be filled in later in Dashboard > Swipe File.
 */
export function swipeFromVideo(video, episodes = []) {
  const ep = episodes.find((e) => e.youtube?.videoId === video.id);
  const hook = ep ? openingText(ep, 30) : '';
  const t = ep?.thumbnail || {};
  const ratio = video.retention?.audienceWatchRatio30s;
  return normalizeSwipe({
    trope: guessTrope(video.title),
    title: video.title,
    hook,
    thumbnail: { topTag: t.topTag, mainHook: t.mainHook, bottomTag: t.bottomTag },
    source: 'analytics',
    videoId: video.id,
    views: video.views,
    hookRetention: ratio == null ? null : ratio * 100,
    note: ep ? `Linked episode: ${ep.title || 'Untitled episode'}` : 'Not linked to an episode: add the hook by hand.',
  });
}

export const groupByTrope = (list) => Object.fromEntries(SWIPE_TROPES.map((t) => [t, list.filter((s) => s.trope === t)]));

/** Text for the Copy button of one entry. */
export function swipeCopyText(s) {
  const layers = [s.thumbnail.topTag, s.thumbnail.mainHook, s.thumbnail.bottomTag].filter(Boolean);
  return [s.title && `TITLE: ${s.title}`, s.hook && `HOOK (30s): ${s.hook}`, layers.length && `THUMBNAIL: ${layers.join(' / ')}`].filter(Boolean).join('\n');
}

import { DEFAULT_ACT_TITLES } from './schema.js';
import { buildChapters } from './retentionEngine.js';

// Pure episode transforms shared by App and the Studio views.

export const withBlocks = (episode, blocks) => ({ ...episode, blocks, chapters: buildChapters(blocks) });

export const actTitleOf = (blocks, act) => blocks.find((b) => b.act === act && b.actTitle)?.actTitle || DEFAULT_ACT_TITLES[act - 1];

/** Title and thumbnail edits also go to the active A/B packet, so switching options never loses them. */
export function withPackaging(episode, { title, thumbnail }) {
  const next = { ...episode };
  if (title !== undefined) next.title = title;
  if (thumbnail) next.thumbnail = { ...episode.thumbnail, ...thumbnail };
  if (episode.abPackets.length) {
    next.abPackets = episode.abPackets.map((p, i) =>
      i === episode.activePacketIndex ? { ...p, ...(title !== undefined ? { youtubeTitle: title } : {}), ...(thumbnail || {}) } : p
    );
  }
  return next;
}

// cur/incoming objects of strings. onlyEmpty keeps what is already there.
const mergeObj = (cur, incoming, onlyEmpty) =>
  Object.fromEntries(Object.keys(cur).map((k) => [k, onlyEmpty ? cur[k] || incoming[k] || '' : incoming[k] || cur[k]]));

/**
 * Merges AI packaging into an episode. Offline results (no key or failed request) only fill empty fields,
 * so basic placeholder text never overwrites what the user wrote. The description is only filled when empty:
 * the 7-block Release Package has its own generator.
 */
export function applySeo(episode, r) {
  const fill = r.offline;
  const pick = (cur, incoming) => (fill ? cur || incoming : incoming || cur);
  const tags = fill ? (episode.tags.length ? episode.tags : r.tags) : r.tags.length ? r.tags : episode.tags;

  let next = withPackaging(episode, {
    title: pick(episode.title, r.title),
    thumbnail: {
      topTag: pick(episode.thumbnail.topTag, r.thumbnail.topTag),
      mainHook: pick(episode.thumbnail.mainHook, r.thumbnail.mainHook),
      bottomTag: pick(episode.thumbnail.bottomTag, r.thumbnail.bottomTag),
    },
  });
  next = {
    ...next,
    description: episode.description || r.description,
    hashtags: pick(episode.hashtags, r.hashtags),
    tags,
    seoTags: tags.join(', '),
    notionProps: mergeObj(episode.notionProps, r.notionProps, fill),
    shortsCut: mergeObj(episode.shortsCut, r.shortsCut, fill),
    sfxKeywords: fill ? (episode.sfxKeywords.length ? episode.sfxKeywords : r.sfxKeywords) : r.sfxKeywords.length ? r.sfxKeywords : episode.sfxKeywords,
  };
  return next;
}

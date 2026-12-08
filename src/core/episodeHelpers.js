import { DEFAULT_ACT_TITLES, applyWpmToBlocks, createEpisode, pipelineFields } from './schema.js';
import { buildChapters } from './retentionEngine.js';

// Pure episode transforms shared by App and the Studio views.

export const TITLE_MOBILE_LIMIT = 56;
export const TITLE_DESKTOP_LIMIT = 68;
export const TITLE_MAX_LIMIT = 100;

/**
 * Shared YouTube title length check used by both Packaging & Canon checklist and YouTube Feed CTR Simulator.
 * Mobile safe <= 56 chars, Desktop safe <= 68 chars, YouTube hard limit = 100 chars.
 */
export function evaluateTitleLength(rawTitle) {
  const title = String(rawTitle || '').trim();
  const len = title.length;
  const mobileCut = Math.max(0, len - TITLE_MOBILE_LIMIT);
  const desktopCut = Math.max(0, len - TITLE_DESKTOP_LIMIT);

  if (len === 0) {
    return { len: 0, tone: 'idle', status: 'empty', mobileCut: 0, desktopCut: 0, detail: 'Write a title' };
  }
  if (len <= TITLE_MOBILE_LIMIT) {
    return {
      len,
      tone: 'ok',
      status: 'safe',
      mobileCut: 0,
      desktopCut: 0,
      detail: `${len} chars · shows fully on mobile (≤${TITLE_MOBILE_LIMIT}) & desktop (≤${TITLE_DESKTOP_LIMIT})`,
    };
  }
  if (len <= TITLE_DESKTOP_LIMIT) {
    return {
      len,
      tone: 'warn',
      status: 'mobile-truncated',
      mobileCut,
      desktopCut: 0,
      detail: `${len} chars · Truncates on mobile (${mobileCut} hidden after ${TITLE_MOBILE_LIMIT}; fits desktop ≤${TITLE_DESKTOP_LIMIT})`,
    };
  }
  if (len <= TITLE_MAX_LIMIT) {
    return {
      len,
      tone: 'warn',
      status: 'desktop-mobile-truncated',
      mobileCut,
      desktopCut,
      detail: `${len} chars · Truncates on desktop & mobile (${desktopCut} hidden desktop · ${mobileCut} hidden mobile)`,
    };
  }
  return {
    len,
    tone: 'bad',
    status: 'over-limit',
    mobileCut,
    desktopCut,
    detail: `${len} chars · over YouTube ${TITLE_MAX_LIMIT}-char limit (Truncates on desktop & mobile)`,
  };
}

// v1.9.0: blocks are re-timed at the episode's calibrated WPM (if any), so runtime and chapters always follow the real voice-over pace.
export function withBlocks(episode, blocks) {
  const timed = applyWpmToBlocks(blocks, episode.wpmCalibration);
  return { ...episode, blocks: timed, chapters: buildChapters(timed) };
}

/** "<Title> (Part 2)" for a series episode (next number when it already ends in "(Part N)"), else "<Title> (Copy)". */
export function duplicateTitle(episode) {
  const title = (episode.title || '').trim() || 'Untitled episode';
  const m = title.match(/^(.*?)\s*\(Part\s+(\d+)\)\s*$/i);
  if (m) return `${m[1] || 'Untitled episode'} (Part ${Number(m[2]) + 1})`;
  return episode.continuityPresetId ? `${title} (Part 2)` : `${title} (Copy)`;
}

/**
 * v1.7.0 Duplicate Episode: a NEW Draft with the same setup (Series / Universe preset, pronoun register, pillar, scene,
 * tags, thumbnail tags, release-description boilerplate). No script, no metrics, no video link.
 */
export function duplicateEpisode(episode) {
  const d = episode.releasePackage?.step4Description || {};
  return createEpisode({
    title: duplicateTitle(episode),
    ...pipelineFields(1, false),
    pronounRegister: episode.pronounRegister,
    continuityPresetId: episode.continuityPresetId,
    pillar: episode.pillar,
    sceneSetting: episode.sceneSetting,
    tags: episode.tags,
    hashtags: episode.hashtags,
    thumbnail: { topTag: episode.thumbnail?.topTag || '', bottomTag: episode.thumbnail?.bottomTag || '' },
    thumbArt: episode.thumbArt,
    releasePackage: { step4Description: { headphoneNote: d.headphoneNote || '', socialLinks: d.socialLinks || '', disclaimer: d.disclaimer || '', hashtags: d.hashtags || '' } },
  });
}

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

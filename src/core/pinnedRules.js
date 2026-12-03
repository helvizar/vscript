// VScript - pinned next-episode director rules. Pure helpers, no storage.
// The Episode Review writes 3 rules; "Pin Rules to Next Episode" saves them in the global studio state
// (storageAdapter.savePinnedRules). Every AI prompt for a DIFFERENT episode then receives them.

/** { rules, episodeId, episodeTitle, pinnedAt } from the review of one episode. null when it has no rules. */
export function makePinned(episode) {
  const rules = (episode?.review?.rules || []).map((r) => String(r).trim()).filter(Boolean).slice(0, 3);
  if (!rules.length) return null;
  return { rules, episodeId: episode.id, episodeTitle: episode.title || '', pinnedAt: new Date().toISOString() };
}

/** True when the pinned set is exactly the current rules of that episode. */
export const isPinnedFrom = (pinned, episode) =>
  Boolean(pinned) && pinned.episodeId === episode.id && pinned.rules.join('\n') === (episode.review?.rules || []).join('\n');

/** Prompt block for any episode except the one the rules came from. '' when nothing applies. */
export function buildPinnedRulesBlock(pinned, currentEpisodeId) {
  if (!pinned || !pinned.rules.length || pinned.episodeId === currentEpisodeId) return '';
  return `PINNED DIRECTOR RULES FOR THIS EPISODE (from the review of "${pinned.episodeTitle || 'previous episode'}", highest priority, follow all):\n${pinned.rules.map((r) => `- ${r}`).join('\n')}`;
}

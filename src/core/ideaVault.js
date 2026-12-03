// VScript v1.6.0 - Comment-to-Idea Vault. Pure helpers; storage lives in storageAdapter.js.
// Episode Review > Comment Radar saves a viewer comment here; Dashboard > Idea Vault turns it into a Draft episode.

import { makeId } from './schema.js';

export const IDEA_TAGS = Object.freeze(['Sequel', 'Trope', 'Skenario', 'Karakter', 'Audio']);
const MAX_IDEAS = 300;
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const squash = (s) => str(s).toLowerCase().replace(/\s+/g, ' ');

/** Duplicate key: same video and same comment text (case and spacing ignored). */
export const ideaKey = ({ videoId, episodeId, text }) => `${str(videoId) || str(episodeId)}|${squash(text)}`;

export function normalizeIdea(i) {
  const x = i && typeof i === 'object' ? i : {};
  return {
    id: str(x.id) || makeId('idea'),
    text: str(x.text).slice(0, 600),
    author: str(x.author).slice(0, 80),
    videoId: str(x.videoId),
    videoTitle: str(x.videoTitle).slice(0, 200),
    episodeId: str(x.episodeId),
    likes: Number.isFinite(Number(x.likes)) ? Number(x.likes) : 0,
    commentedAt: str(x.commentedAt),
    savedAt: str(x.savedAt) || new Date().toISOString(),
    note: str(x.note).slice(0, 120),
    usedEpisodeId: str(x.usedEpisodeId),
  };
}

export const normalizeIdeaVault = (list) => (Array.isArray(list) ? list.map(normalizeIdea).filter((i) => i.text) : []).slice(0, MAX_IDEAS);

/** Returns { list, added, idea }. A duplicate leaves the list untouched and returns the existing idea. */
export function addIdea(list, input) {
  const idea = normalizeIdea(input);
  const key = ideaKey(idea);
  const existing = list.find((x) => ideaKey(x) === key);
  if (!idea.text) return { list, added: false, idea: null };
  if (existing) return { list, added: false, idea: existing };
  return { list: [idea, ...list].slice(0, MAX_IDEAS), added: true, idea };
}

export const hasIdea = (list, input) => list.some((x) => ideaKey(x) === ideaKey(input));

export const ideaEpisodeTitle = (idea) => {
  const t = idea.text.replace(/\s+/g, ' ');
  return `Ide: ${t.length > 52 ? `${t.slice(0, 52).trimEnd()}...` : t}`;
};

/** Value stored in episode.ideaSeed. */
export const ideaSeedOf = (idea) => ({ text: idea.text, author: idea.author, videoTitle: idea.videoTitle, ideaId: idea.id, seededAt: new Date().toISOString() });

/** Prompt block for AI calls on an episode that came from the Idea Vault. '' otherwise. */
export function buildIdeaSeedBlock(episode) {
  const s = episode?.ideaSeed;
  if (!s || !s.text) return '';
  return `VIEWER IDEA THIS EPISODE IS BUILT FROM (comment${s.author ? ` by ${s.author}` : ''}${s.videoTitle ? ` on "${s.videoTitle}"` : ''}):\n"${s.text}"\nTurn the idea into the premise. Do not quote the commenter in the script.`;
}

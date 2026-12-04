// VScript v1.6.0 - Comment-to-Idea Vault. Pure helpers; storage lives in storageAdapter.js.
// Episode Review > Comment Radar saves a viewer comment here; Dashboard > Idea Vault turns it into a Draft episode.

import { makeId } from './schema.js';

export const IDEA_TAGS = Object.freeze(['Sequel', 'Trope', 'Skenario', 'Karakter', 'Audio']);
export const IDEA_CATEGORIES = Object.freeze(['Boyfriend POV', 'Comfort', 'Militer / Action', 'Yandere / Possessive', 'Slice of Life']);
export const IDEA_REGISTERS = Object.freeze(['aku - kamu', 'gue - lu', 'saya - kamu']);
export const IDEA_SOURCES = Object.freeze(['Discord', 'SidegigX', 'Self-idea']);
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
    category: IDEA_CATEGORIES.includes(x.category) ? x.category : '', // v1.7.0 trope / category
    register: IDEA_REGISTERS.includes(x.register) ? x.register : '', // v1.7.0 pronoun register ('' = episode default)
    source: x.source === 'manual' ? 'manual' : 'comment',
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

/** Manual Quick-Add: a premise typed in Dashboard > Idea Vault. */
export const manualIdea = ({ text, category = '', register = '', note = '' }) => normalizeIdea({ text, category, register, note, source: 'manual', author: 'Manual' });

export const ideaEpisodeTitle = (idea) => {
  const t = idea.text.replace(/\s+/g, ' ');
  return `Ide: ${t.length > 52 ? `${t.slice(0, 52).trimEnd()}...` : t}`;
};

/** Value stored in episode.ideaSeed. */
export const ideaSeedOf = (idea) => ({ text: idea.text, author: idea.author, videoTitle: idea.videoTitle, ideaId: idea.id, seededAt: new Date().toISOString(), category: idea.category, register: idea.register });

/** Prompt block for AI calls on an episode that came from the Idea Vault. '' otherwise. */
export function buildIdeaSeedBlock(episode) {
  const s = episode?.ideaSeed;
  if (!s || !s.text) return '';
  const from = s.videoTitle ? `viewer comment${s.author ? ` by ${s.author}` : ''} on "${s.videoTitle}"` : 'a saved story idea';
  return `IDEA THIS EPISODE IS BUILT FROM (${from}):\n"${s.text}"${s.category ? `\nTrope / category: ${s.category}` : ''}\nTurn the idea into the premise. Do not quote the commenter in the script.`;
}

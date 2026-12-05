// VScript v1.9.0 - Live Studio: Google Forms Q&A Deck + Regular Supporters & Inside Jokes cheat-sheet. Pure helpers.
// Storage lives in storageAdapter.js (vscript_qa_deck_v1, vscript_supporters_v1) and both are part of the Full Workspace Backup.
//   Question  { id, text, sender, answered, createdAt, answeredAt }
//   Sheet     { supporters: [{ id, name, handle, note }], jokes, reminders }

import { makeId } from './schema.js';

export const MAX_QUESTIONS = 500;
export const MAX_SUPPORTERS = 60;

const str = (v) => (typeof v === 'string' ? v.trim() : '');

export function normalizeQuestion(q) {
  const x = q && typeof q === 'object' ? q : {};
  const answered = x.answered === true;
  return {
    id: str(x.id) || makeId('qa'),
    text: str(x.text).slice(0, 600),
    sender: str(x.sender).slice(0, 60),
    answered,
    createdAt: str(x.createdAt) || new Date().toISOString(),
    answeredAt: answered ? str(x.answeredAt) || new Date().toISOString() : '',
  };
}

export const normalizeQaDeck = (list) => (Array.isArray(list) ? list.map(normalizeQuestion).filter((q) => q.text) : []).slice(0, MAX_QUESTIONS);

const looksLikeTimestamp = (s) => /^\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}/.test(s) || /^\d{1,2}:\d{2}/.test(s);
const looksLikeName = (s) => s.length > 0 && s.length <= 30 && !/[?!]/.test(s) && s.split(/\s+/).length <= 3;
const stripBullet = (l) => l.replace(/^\s*(?:[-*•]|\d{1,3}[.)])\s+/, '');

/**
 * One pasted line -> { text, sender }.
 * Understands: "Nama | pertanyaan", "Nama: pertanyaan", "[Nama] pertanyaan" and tab-separated Google Sheets rows
 * (timestamp, name, question in any order: the longest cell is the question, the first short non-date cell the sender).
 */
export function parseQuestionLine(line) {
  const raw = stripBullet(String(line || '')).trim();
  if (!raw) return { text: '', sender: '' };
  if (raw.includes('\t')) {
    const cells = raw.split('\t').map((c) => c.trim()).filter(Boolean);
    const text = [...cells].sort((a, b) => b.length - a.length)[0] || '';
    const sender = cells.find((c) => c !== text && !looksLikeTimestamp(c) && looksLikeName(c)) || '';
    return { text, sender };
  }
  let m = raw.match(/^\[([^\]]{1,30})\]\s*(.+)$/);
  if (m) return { sender: m[1].trim(), text: m[2].trim() };
  m = raw.match(/^([^|]{1,30})\|\s*(.+)$/);
  if (m && looksLikeName(m[1].trim())) return { sender: m[1].trim(), text: m[2].trim() };
  m = raw.match(/^([^:]{1,30}):\s+(.+)$/);
  if (m && looksLikeName(m[1].trim())) return { sender: m[1].trim(), text: m[2].trim() };
  return { text: raw, sender: '' };
}

/**
 * Adds pasted text (one question per line) to the deck. A single line with an explicit sender works too.
 * Returns { list, added, skipped } where skipped counts empty lines and exact duplicates.
 */
export function addQuestions(list, pasted, defaultSender = '') {
  const lines = String(pasted || '').split(/\r?\n/);
  const seen = new Set(list.map((q) => `${q.sender.toLowerCase()}|${q.text.toLowerCase()}`));
  const fresh = [];
  let skipped = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    const p = parseQuestionLine(line);
    const q = normalizeQuestion({ text: p.text, sender: p.sender || (lines.filter((l) => l.trim()).length === 1 ? defaultSender : '') });
    const key = `${q.sender.toLowerCase()}|${q.text.toLowerCase()}`;
    if (!q.text || seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    fresh.push(q);
  }
  return { list: [...list, ...fresh].slice(0, MAX_QUESTIONS), added: fresh.length, skipped };
}

export const setAnswered = (list, id, answered) =>
  list.map((q) => (q.id === id ? normalizeQuestion({ ...q, answered, answeredAt: answered ? new Date().toISOString() : '' }) : q));
export const removeQuestion = (list, id) => list.filter((q) => q.id !== id);
export const clearAnswered = (list) => list.filter((q) => !q.answered);

/** filter: 'all' | 'unanswered' | 'answered'. */
export const filterQuestions = (list, filter) => (filter === 'answered' ? list.filter((q) => q.answered) : filter === 'unanswered' ? list.filter((q) => !q.answered) : list);

// ---------------------------------------------------------------------------
// Regular supporters & inside jokes
// ---------------------------------------------------------------------------

export function normalizeSupporter(s) {
  const x = s && typeof s === 'object' ? s : {};
  const handle = str(x.handle).slice(0, 50);
  return { id: str(x.id) || makeId('sup'), name: str(x.name).slice(0, 60), handle: handle && !handle.startsWith('@') ? `@${handle}` : handle, note: typeof x.note === 'string' ? x.note.slice(0, 600) : '' };
}

export function normalizeSupporterSheet(v) {
  const x = v && typeof v === 'object' ? v : {};
  const supporters = (Array.isArray(x.supporters) ? x.supporters : []).map(normalizeSupporter).filter((s) => s.name || s.handle).slice(0, MAX_SUPPORTERS);
  return { supporters, jokes: typeof x.jokes === 'string' ? x.jokes.slice(0, 4000) : '', reminders: typeof x.reminders === 'string' ? x.reminders.slice(0, 4000) : '' };
}

/** Starter sheet: the two regulars named in the v1.9.0 brief. Notes are left empty for the creator to fill in. */
export const starterSupporterSheet = () =>
  normalizeSupporterSheet({
    supporters: [
      { name: 'Selena', handle: '@selinabhumi', note: '' },
      { name: 'Eryn', handle: '@erynnaè', note: '' },
    ],
    jokes: '',
    reminders: '',
  });

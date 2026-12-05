// VScript v1.9.0 - Focus Sprint Timer (Pomodoro) and Daily Word Target. Pure helpers; the TopBar widget owns the React state.
// Both are device-local (localStorage) and intentionally NOT part of the workspace backup: they describe today only.
//
// Timer state:  { mode 'focus' | 'break', status 'idle' | 'running' | 'paused', endAt (ms, running), remainingMs, sessions, date, sound }
// Daily words:  { date, baseline { [itemId]: words }, goal }

import { todayYmd } from './schedule.js';

export const FOCUS_MS = 25 * 60 * 1000;
export const BREAK_MS = 5 * 60 * 1000;
export const DEFAULT_GOAL = 1500;
export const MIN_GOAL = 100;
export const MAX_GOAL = 20000;

export const modeMs = (mode) => (mode === 'break' ? BREAK_MS : FOCUS_MS);
export const MODE_LABELS = Object.freeze({ focus: '25m Focus', break: '5m Break' });

export function freshTimer(mode = 'focus', sessions = 0, sound = true, date = todayYmd()) {
  return { mode, status: 'idle', endAt: 0, remainingMs: modeMs(mode), sessions, date, sound };
}

/** Reads a saved timer. A timer that ran out while the app was closed is reported as `finishedWhileAway`. */
export function normalizeTimer(v, now = Date.now(), today = todayYmd()) {
  const x = v && typeof v === 'object' ? v : {};
  const mode = x.mode === 'break' ? 'break' : 'focus';
  const sound = x.sound !== false;
  const sameDay = x.date === today;
  const sessions = sameDay && Number.isInteger(x.sessions) && x.sessions >= 0 ? x.sessions : 0; // the counter resets at midnight
  const base = freshTimer(mode, sessions, sound, today);
  if (x.status === 'running' && Number(x.endAt) > 0) {
    const left = Number(x.endAt) - now;
    return left > 0 ? { ...base, status: 'running', endAt: Number(x.endAt), remainingMs: left } : { ...base, finishedWhileAway: true };
  }
  if (x.status === 'paused' && Number(x.remainingMs) > 0) return { ...base, status: 'paused', remainingMs: Math.min(modeMs(mode), Number(x.remainingMs)) };
  return base;
}

export const startTimer = (t, now = Date.now()) => ({ ...t, status: 'running', endAt: now + t.remainingMs });
export const pauseTimer = (t, now = Date.now()) => ({ ...t, status: 'paused', endAt: 0, remainingMs: Math.max(0, t.endAt - now) });
export const resetTimer = (t) => freshTimer(t.mode, t.sessions, t.sound, t.date);
export const switchMode = (t, mode) => freshTimer(mode, t.sessions, t.sound, t.date);
export const msLeft = (t, now = Date.now()) => (t.status === 'running' ? Math.max(0, t.endAt - now) : t.remainingMs);
/** A finished focus sprint counts once; the timer goes idle in the other mode so the next click starts the break (or the next sprint). */
export function completeTimer(t, today = todayYmd()) {
  const sessions = t.mode === 'focus' ? t.sessions + 1 : t.sessions;
  return freshTimer(t.mode === 'focus' ? 'break' : 'focus', sessions, t.sound, today);
}
export const rollTimerDay = (t, today = todayYmd()) => (t.date === today ? t : { ...t, date: today, sessions: 0 });

export function fmtMmSs(ms) {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Daily word target: net NEW spoken words today. Each episode / story is compared with the words it had when it was first
// seen today (its baseline), so old text never counts and deleting text takes words back off the total.
// ---------------------------------------------------------------------------

export const clampGoal = (n) => Math.min(MAX_GOAL, Math.max(MIN_GOAL, Math.round(Number(n)) || DEFAULT_GOAL));

export function normalizeDailyWords(v, today = todayYmd()) {
  const x = v && typeof v === 'object' ? v : {};
  const goal = clampGoal(x.goal ?? DEFAULT_GOAL);
  const baseline = {};
  if (x.date === today && x.baseline && typeof x.baseline === 'object') {
    for (const [k, n] of Object.entries(x.baseline)) if (Number.isFinite(Number(n)) && Number(n) >= 0) baseline[k] = Number(n);
  }
  return { date: today, baseline, goal, fresh: x.date !== today };
}

/**
 * counts: { [itemId]: { words, createdToday } }. Items not in the baseline yet are added: items created today start at 0,
 * older ones start at their current words. A new day (or the very first run) snapshots every older item at its current size.
 * Returns { state, written }.
 */
export function updateDailyWords(state, counts, today = todayYmd()) {
  let s = state;
  if (s.date !== today) s = { date: today, baseline: {}, goal: s.goal, fresh: true };
  let changed = s !== state;
  const baseline = { ...s.baseline };
  for (const [id, c] of Object.entries(counts)) {
    if (baseline[id] === undefined) {
      baseline[id] = c.createdToday ? 0 : c.words;
      changed = true;
    }
  }
  let written = 0;
  for (const [id, c] of Object.entries(counts)) written += c.words - (baseline[id] ?? c.words);
  return { state: changed ? { ...s, baseline, fresh: false } : s, written: Math.max(0, written) };
}

export const fmtWords = (n) => Math.round(n).toLocaleString('en-US');

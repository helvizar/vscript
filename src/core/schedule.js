// VScript v1.9.0 (from v1.8.0) - Release Schedule & Batch Queue (Dashboard > Schedule). Pure helpers, local dates only.
// Episodes carry their target date + format in episode.schedule ({ date, format }); live sessions carry session.date.
// Calendar weeks run Monday to Sunday.

import { normalizeSchedule } from './schema.js';

export { normalizeSchedule };

export const RELEASE_FORMATS = Object.freeze([
  { id: 'youtube', label: 'YouTube Long-Form', short: 'YT', hex: '#F0789E' },
  { id: 'tiktok', label: 'TikTok / IG Reels', short: 'Reels', hex: '#A78BFA' },
  { id: 'live', label: 'Live Stream', short: 'Live', hex: '#34D399' },
]);
export const formatOf = (id) => RELEASE_FORMATS.find((f) => f.id === id) || RELEASE_FORMATS[0];

export const UPLOADS_PER_WEEK = Object.freeze([1, 2, 3]);

export function normalizeSchedulePrefs(v) {
  const n = Number(v && typeof v === 'object' ? v.perWeek : NaN);
  return { perWeek: UPLOADS_PER_WEEK.includes(n) ? n : 1 };
}

// ---------------------------------------------------------------------------
// Local dates (never toISOString: it shifts the day in UTC+7)
// ---------------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => new Date(`${s}T00:00:00`);
export const todayYmd = (now = new Date()) => ymd(now);
export const addDays = (s, n) => {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
/** Monday of the week that contains `s`. */
export const weekStart = (s) => {
  const d = parseYmd(s);
  return addDays(s, -((d.getDay() + 6) % 7));
};

export const MONTH_NAMES = Object.freeze(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);
export const WEEKDAYS = Object.freeze(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);

/** Whole weeks (Mon-Sun) that cover the month: [{ start, days: [{ date, day, inMonth }] }]. month is 0-11. */
export function monthGrid(year, month) {
  const first = ymd(new Date(year, month, 1));
  const last = ymd(new Date(year, month + 1, 0));
  const weeks = [];
  for (let start = weekStart(first); start <= last; start = addDays(start, 7)) {
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(start, i);
      const d = parseYmd(date);
      return { date, day: d.getDate(), inMonth: d.getMonth() === month && d.getFullYear() === year };
    });
    weeks.push({ start, days });
  }
  return weeks;
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

const untitled = (e) => !e.title.trim() || e.title.trim() === 'Untitled episode';
const isPristine = (e) => untitled(e) && !e.blocks.length && !e.rawScript;

export const stageOf = (episode) => (episode.pipelineStep >= 5 ? 'Published' : episode.pipelineStep >= 2 ? 'In Production' : episode.pipelineStep === 1 ? 'Ready to Record' : 'Draft');

/** Every dated item: [{ key, type 'episode' | 'live' | 'plan', id, title, date, format, stage }]. Plans are v1.9.0 standalone calendar plans. */
export function scheduledItems(episodes, sessions = [], plans = []) {
  const out = [];
  for (const e of episodes) {
    const s = normalizeSchedule(e.schedule);
    if (s.date) out.push({ key: `ep:${e.id}`, type: 'episode', id: e.id, title: e.title.trim() || 'Untitled episode', date: s.date, format: s.format, stage: stageOf(e) });
  }
  for (const s of sessions) if (s.date) out.push({ key: `live:${s.id}`, type: 'live', id: s.id, title: s.title, date: s.date, format: 'live', stage: s.status === 'done' ? 'Done' : 'Planned' });
  for (const p of plans) if (p.date) out.push({ key: `plan:${p.id}`, type: 'plan', id: p.id, title: p.title, date: p.date, format: p.format, stage: 'Planned' });
  return out;
}

export function groupByDate(items) {
  const map = new Map();
  for (const it of items) map.set(it.date, [...(map.get(it.date) || []), it]);
  return map;
}

/** Weeks of the grid with no item at all, from the current week on. Past empty weeks are not flagged. */
export function gapWeeks(weeks, byDate, today = todayYmd()) {
  return new Set(weeks.filter((w) => addDays(w.start, 6) >= today && w.days.every((d) => !byDate.has(d.date))).map((w) => w.start));
}

/** First day after `from` with no scheduled item. */
export function nextFreeDate(items, from = todayYmd()) {
  const taken = new Set(items.map((i) => i.date));
  let d = addDays(from, 1);
  for (let i = 0; i < 400 && taken.has(d); i++) d = addDays(d, 1);
  return d;
}

/**
 * Unscheduled and upcoming work: unfinished episodes and planned live sessions.
 * Rows: { key, type, id, title, date, format, stage, overdue }. Unscheduled rows come first, then by date.
 */
export function batchQueue(episodes, sessions = [], today = todayYmd()) {
  const rows = [];
  for (const e of episodes) {
    if (e.pipelineStep >= 5 || isPristine(e)) continue;
    const s = normalizeSchedule(e.schedule);
    rows.push({ key: `ep:${e.id}`, type: 'episode', id: e.id, title: e.title.trim() || 'Untitled episode', date: s.date, format: s.format, stage: stageOf(e), overdue: Boolean(s.date) && s.date < today });
  }
  for (const s of sessions) {
    if (s.status === 'done') continue;
    rows.push({ key: `live:${s.id}`, type: 'live', id: s.id, title: s.title, date: s.date, format: 'live', stage: 'Planned', overdue: Boolean(s.date) && s.date < today });
  }
  return rows.sort((a, b) => (a.date ? 1 : 0) - (b.date ? 1 : 0) || a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

// ---------------------------------------------------------------------------
// Content runway
// ---------------------------------------------------------------------------

const halfWeeks = (n) => Math.round(n * 2) / 2;
export const fmtWeeks = (n) => `${halfWeeks(n)}`;

/**
 * { ready, inProduction, drafts, published, bufferWeeks, scheduledThrough, text }
 * Buffer = episodes with a finished script that are not published yet, divided by uploads per week.
 */
export function contentRunway(episodes, items, perWeek = 1, today = todayYmd()) {
  let ready = 0;
  let inProduction = 0;
  let drafts = 0;
  let published = 0;
  for (const e of episodes) {
    if (isPristine(e)) continue;
    if (e.pipelineStep >= 5) published += 1;
    else if (e.pipelineStep >= 2) inProduction += 1;
    else if (e.pipelineStep === 1) ready += 1;
    else drafts += 1;
  }
  const bufferWeeks = halfWeeks((ready + inProduction) / Math.max(1, perWeek));
  const upcoming = items.filter((i) => i.date >= today).map((i) => i.date).sort();
  const scheduledThrough = upcoming.length ? upcoming[upcoming.length - 1] : '';
  return { ready, inProduction, drafts, published, bufferWeeks, scheduledThrough, text: `${ready} Ready to Record · ${drafts} ${drafts === 1 ? 'Draft' : 'Drafts'} · ~${fmtWeeks(bufferWeeks)} ${bufferWeeks === 1 ? 'week' : 'weeks'} buffer` };
}

/** Long readable date: "Sat, 5 Dec 2026". */
export const prettyDate = (s) => parseYmd(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

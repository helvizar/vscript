// VScript v1.8.0 - Live Studio sessions: timed live stream rundown + 2-character bedtime story.
// Pure helpers. Storage lives in storageAdapter.js (key vscript_live_sessions_v1, included in the Full Workspace Backup).
//
// Session shape:
//   { id, title, date 'YYYY-MM-DD' | '', startTime 'HH:MM' | '', status 'planned' | 'done',
//     segments: [{ id, name, minutes, notes, kind }],
//     story: { characters: ['DIO', 'JULIAN'], premise, trope, register, outline, script },
//     createdAt, updatedAt }

import { makeId } from './schema.js';
import { DEFAULT_STORY_CHARACTERS, cleanSpeakerName, isSpeakerName } from './speakers.js';

export const LIVE_SEGMENT_KINDS = Object.freeze(['intro', 'chat', 'qna', 'story', 'outro', 'custom']);
export const MAX_LIVE_SESSIONS = 60;
export const MAX_SEGMENTS = 20;
export const STORY_TROPES = Object.freeze(['Comfort', 'Boyfriend POV', 'Slice of Life', 'Militer / Action', 'Yandere / Possessive']);
export const STORY_WPM = 130; // slow bedtime pace, used for the length estimate

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00`).getTime());
const isTime = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** Starter ~65-minute rundown for @diovesper. Notes are Bahasa Indonesia creator content. */
export const defaultRundown = () => [
  {
    id: makeId('seg'),
    name: 'Parking Intro',
    minutes: 5,
    kind: 'intro',
    notes: 'Sapa chat satu per satu, cek suara dan OBS, kasih tahu rundown malam ini. Pelan dulu biar penonton sempat masuk.',
  },
  {
    id: makeId('seg'),
    name: 'Casual Chit-Chat',
    minutes: 15,
    kind: 'chat',
    notes: 'Cerita ringan soal hari ini, motor dan perjalanan malam. Baca chat, jawab santai. Kalau ada yang minta nyanyi, tolak dengan lucu.',
  },
  {
    id: makeId('seg'),
    name: 'Google Forms Q&A',
    minutes: 20,
    kind: 'qna',
    notes: 'Buka pertanyaan dari Google Forms. Pilih yang paling hangat dan lucu dulu, sisakan satu pertanyaan serius untuk penutup.',
  },
  {
    id: makeId('seg'),
    name: '2-Character Bedtime Story',
    minutes: 20,
    kind: 'story',
    notes: 'Bacakan Bedtime Story dua karakter dari editor di sebelah kanan. Suara pelan, ambience tipis, jangan bales chat sampai selesai.',
  },
  {
    id: makeId('seg'),
    name: 'Outro & Wrap-Up',
    minutes: 5,
    kind: 'outro',
    notes: 'Terima kasih, umumkan jadwal upload berikutnya, ucapkan selamat tidur. Matikan ambience pelan-pelan.',
  },
];

export const SEGMENT_PRESETS = Object.freeze([
  { name: 'Casual Chit-Chat', minutes: 10, kind: 'chat' },
  { name: 'Google Forms Q&A', minutes: 15, kind: 'qna' },
  { name: '2-Character Bedtime Story', minutes: 20, kind: 'story' },
  { name: 'Custom Segment', minutes: 5, kind: 'custom' },
]);

export function normalizeSegment(s) {
  const x = s && typeof s === 'object' ? s : {};
  const m = Number(x.minutes);
  return {
    id: str(x.id) || makeId('seg'),
    name: str(x.name).slice(0, 80) || 'Segment',
    minutes: Number.isFinite(m) ? clamp(Math.round(m), 1, 240) : 5,
    kind: LIVE_SEGMENT_KINDS.includes(x.kind) ? x.kind : 'custom',
    notes: typeof x.notes === 'string' ? x.notes.slice(0, 2000) : '',
  };
}

export function normalizeStory(s) {
  const x = s && typeof s === 'object' ? s : {};
  const raw = Array.isArray(x.characters) ? x.characters : DEFAULT_STORY_CHARACTERS;
  const characters = [...new Set(raw.map(cleanSpeakerName).filter(isSpeakerName))].slice(0, 5);
  return {
    characters: characters.length ? characters : [...DEFAULT_STORY_CHARACTERS],
    premise: typeof x.premise === 'string' ? x.premise.slice(0, 600) : '',
    trope: STORY_TROPES.includes(x.trope) ? x.trope : 'Comfort',
    outline: typeof x.outline === 'string' ? x.outline.slice(0, 8000) : '',
    script: typeof x.script === 'string' ? x.script.slice(0, 60000) : '',
  };
}

export function normalizeLiveSession(s) {
  const x = s && typeof s === 'object' ? s : {};
  const segments = (Array.isArray(x.segments) ? x.segments : defaultRundown()).slice(0, MAX_SEGMENTS).map(normalizeSegment);
  const now = new Date().toISOString();
  return {
    id: str(x.id) || makeId('livess'),
    title: str(x.title).slice(0, 120) || 'Live @diovesper',
    date: isDate(str(x.date)) ? str(x.date) : '',
    startTime: isTime(str(x.startTime)) ? str(x.startTime) : '',
    status: x.status === 'done' ? 'done' : 'planned',
    segments,
    story: normalizeStory(x.story),
    createdAt: str(x.createdAt) || now,
    updatedAt: str(x.updatedAt) || now,
  };
}

export const normalizeLiveSessions = (list) => (Array.isArray(list) ? list.map(normalizeLiveSession) : []).slice(0, MAX_LIVE_SESSIONS);

export const createLiveSession = (partial = {}) => normalizeLiveSession({ segments: defaultRundown(), ...(partial && typeof partial === 'object' ? partial : {}) });

/** New session with the same rundown and story setup but no date, no script text. */
export function duplicateLiveSession(session) {
  return createLiveSession({
    title: `${session.title} (Copy)`,
    segments: session.segments.map((s) => ({ ...s, id: makeId('seg') })),
    story: { ...session.story, script: '', outline: '' },
  });
}

export const totalMinutes = (segments) => segments.reduce((n, s) => n + s.minutes, 0);

export function moveItem(list, index, delta) {
  const to = index + delta;
  if (to < 0 || to >= list.length || index < 0 || index >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item);
  return next;
}

/** "H:MM:SS" at one hour or more, else "MM:SS". Negative values (overrun) get a leading "+". */
export function formatClock(sec, { overrun = false } = {}) {
  const s = Math.round(Number(sec) || 0);
  const abs = Math.abs(s);
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const r = abs % 60;
  const body = h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return overrun && s < 0 ? `+${body}` : body;
}

/** Clock time a segment should start, from the session start time: "20:00" + 5 min -> "20:05". '' when no start time. */
export function clockAt(startTime, minutesFromStart) {
  if (!isTime(startTime)) return '';
  const [h, m] = startTime.split(':').map(Number);
  const total = (h * 60 + m + minutesFromStart) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Live countdown timer. State: { idx, segElapsed, total }. All values in seconds.
// ---------------------------------------------------------------------------

export const freshTimer = () => ({ idx: 0, segElapsed: 0, total: 0 });

/** Advances the clock by dt seconds. With autoAdvance, a finished segment moves on to the next one. */
export function tickTimer(state, dt, segments, autoAdvance) {
  if (!segments.length) return state;
  let { idx, segElapsed } = state;
  segElapsed += dt;
  const total = state.total + dt;
  idx = clamp(idx, 0, segments.length - 1);
  while (autoAdvance && idx < segments.length - 1 && segElapsed >= segments[idx].minutes * 60) {
    segElapsed -= segments[idx].minutes * 60;
    idx += 1;
  }
  return { idx, segElapsed, total };
}

/** Jump to a segment (clamped). The stream clock keeps running; only the segment clock restarts. */
export const gotoSegment = (state, idx, segments) => ({ ...state, idx: clamp(idx, 0, Math.max(0, segments.length - 1)), segElapsed: 0 });

/** { segRemaining (negative = over), plannedRemaining, over } for the HUD. */
export function timerView(state, segments) {
  const seg = segments[clamp(state.idx, 0, Math.max(0, segments.length - 1))];
  const segRemaining = seg ? seg.minutes * 60 - state.segElapsed : 0;
  const later = segments.slice(state.idx + 1).reduce((n, s) => n + s.minutes * 60, 0);
  return { seg, segRemaining, plannedRemaining: Math.max(0, segRemaining) + later, over: segRemaining < 0 };
}

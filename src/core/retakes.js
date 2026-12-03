// VScript v1.6.0 - Retake Log helpers for the Recording Studio. Pure.
// A mark = { id, take, sec, note }. `sec` is the teleprompter's elapsed recording time, so marks line up with the
// audio file in BandLab / DaVinci Resolve as long as recording starts together with Play.

export const RETAKE_TAGS = Object.freeze(['Keseleo', 'Noise motor', 'Napas', 'Salah baca', 'Volume', 'Ulang kalimat']);

/** 222 -> "03:42", 3725 -> "1:02:05". */
export function mmss(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s % 60)}` : `${p(m)}:${p(s % 60)}`;
}

export const makeMark = (sec, take = 1) => ({ id: `rt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, take, sec: Math.max(0, Math.floor(sec || 0)), note: '' });

/** Marks sorted by take, then time. */
export const sortMarks = (marks) => [...marks].sort((a, b) => a.take - b.take || a.sec - b.sec);

/** Clean text for the audio editor: one line per mark, "03:42 - Keseleo / noise motor". */
export function formatRetakeList(title, marks) {
  const list = sortMarks(marks);
  const takes = new Set(list.map((m) => m.take));
  const multi = takes.size > 1;
  const lines = list.map((m) => `${multi ? `[Take ${m.take}] ` : ''}${mmss(m.sec)}${m.note ? ` - ${m.note}` : ''}`);
  return [`RETAKE LIST: ${title || 'Untitled episode'}`, `${list.length} ${list.length === 1 ? 'mark' : 'marks'}`, '', ...lines].join('\n');
}

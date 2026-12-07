import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MODE_LABELS, clampGoal, completeTimer, fmtMmSs, fmtWords, modeMs, msLeft, pauseTimer, resetTimer, rollTimerDay, startTimer, switchMode, updateDailyWords } from '../core/focusTimer.js';
import { todayYmd } from '../core/schedule.js';
import { storyStats } from '../core/storyScript.js';
import { loadDailyWords, loadFocusTimer, saveDailyWords, saveFocusTimer } from '../core/storageAdapter.js';

// Focus Sprint Timer (Pomodoro) + Daily Word Target, shown in the top bar. Device-local, no API calls.
// Timer: 25m Focus / 5m Break, Start / Pause / Reset, soft completion alert (chime + tab title + toast), sessions counter (resets at midnight).
//        Based on a wall-clock end time, so it stays accurate in a background tab and survives a reload.
// Words: net NEW spoken words today (episodes' 5-Act scripts and Live Studio bedtime stories) against an editable goal (default 1,500).
//        Resets at midnight. Old text never counts; deleting text takes words back off.
// Props: episodes, liveSessions, notify, startSignal (number: increment to start a focus sprint, used by the Ctrl+K palette)

const BTN = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-40';
const Icon = ({ d, fill }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const PLAY = 'M7 4l13 8-13 8z';
const PAUSE = 'M7 4h3v16H7zM14 4h3v16h-3z';
const RESET = 'M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5';
const SPEAKER = 'M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13';
const MUTE = 'M11 5L6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6';

/** Soft two-note chime from WebAudio (no audio files). */
function chime(ctx) {
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;
    [[660, 0], [880, 0.22]].forEach(([freq, at]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(0.07, now + at + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.55);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + at);
      osc.stop(now + at + 0.6);
    });
  } catch {
    // Audio blocked: the visual alert still shows.
  }
}

const localDay = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Words per episode / story, cached per object so typing in one episode does not recount the others.
const epCache = new WeakMap();
const epWords = (e) => {
  if (!epCache.has(e)) epCache.set(e, (e.blocks || []).filter((b) => b.kind === 'core' || b.isEnabled !== false).reduce((n, b) => n + (b.words || 0), 0));
  return epCache.get(e);
};
const storyCache = new WeakMap();
const storyWords = (s) => {
  if (!storyCache.has(s)) storyCache.set(s, storyStats(s.story?.script || '').words);
  return storyCache.get(s);
};

const FocusWidget = memo(function FocusWidget({ episodes, liveSessions, notify, startSignal = 0 }) {
  const [timer, setTimer] = useState(loadFocusTimer);
  const [now, setNow] = useState(() => Date.now());
  const [today, setToday] = useState(() => todayYmd());
  const [daily, setDaily] = useState(loadDailyWords);
  const [editing, setEditing] = useState(false);
  const [goalDraft, setGoalDraft] = useState('');
  const [alerting, setAlerting] = useState(false);
  const audioRef = useRef(null);
  const timerRef = useRef(timer);
  useEffect(() => {
    timerRef.current = timer;
  }, [timer]);

  const commit = useCallback((t) => {
    setTimer(t);
    saveFocusTimer(t);
  }, []);

  // Tick while running. The remaining time comes from the end timestamp, never from counting ticks.
  useEffect(() => {
    if (timer.status !== 'running') return undefined;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [timer.status]);

  const left = msLeft(timer, now);

  const finish = useCallback(() => {
    const t = timerRef.current;
    const wasFocus = t.mode === 'focus';
    const next = completeTimer(t, todayYmd());
    commit(next);
    setAlerting(true);
    if (t.sound) chime(audioRef.current);
    notify?.('ok', wasFocus ? `Focus sprint done. Session ${next.sessions} today. Take a 5 minute break.` : 'Break is over. Ready for the next focus sprint?');
    document.title = wasFocus ? 'Sprint done - VScript' : 'Break over - VScript';
  }, [commit, notify]);

  useEffect(() => {
    if (timer.status === 'running' && left <= 0) finish();
  }, [timer.status, left, finish]);

  // A sprint that ended while the tab was closed.
  useEffect(() => {
    if (timer.finishedWhileAway) {
      notify?.('warn', 'A focus sprint finished while VScript was closed.');
      commit({ ...timer, finishedWhileAway: undefined });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tab title shows the countdown while it runs, so you can see it from another tab.
  useEffect(() => {
    if (timer.status === 'running') document.title = `${fmtMmSs(left)} ${timer.mode === 'focus' ? 'Focus' : 'Break'} - VScript`;
    else if (!alerting) document.title = 'VScript';
  }, [timer.status, timer.mode, left, alerting]);
  useEffect(() => () => { document.title = 'VScript'; }, []);

  // Any interaction with the page clears the completion alert.
  useEffect(() => {
    if (!alerting) return undefined;
    const clear = () => { setAlerting(false); document.title = 'VScript'; };
    const t = setTimeout(clear, 12000);
    window.addEventListener('pointerdown', clear, { once: true });
    return () => { clearTimeout(t); window.removeEventListener('pointerdown', clear); };
  }, [alerting]);

  const ensureAudio = () => {
    if (!audioRef.current) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioRef.current = new AC();
    }
    audioRef.current?.resume?.();
  };

  const start = useCallback(() => {
    ensureAudio(); // created inside a click so the browser allows the chime later
    setAlerting(false);
    commit(startTimer(timerRef.current));
    setNow(Date.now());
  }, [commit]);
  const toggle = () => (timer.status === 'running' ? commit(pauseTimer(timer)) : start());
  const reset = () => { setAlerting(false); commit(resetTimer(timer)); };
  const changeMode = (mode) => timer.status !== 'running' && commit(switchMode(timer, mode));

  // Ctrl+K palette: "Start Focus Sprint".
  const lastSignal = useRef(startSignal);
  useEffect(() => {
    if (startSignal === lastSignal.current) return;
    lastSignal.current = startSignal;
    const t = timerRef.current;
    if (t.status === 'running' && t.mode === 'focus') return;
    ensureAudio();
    setAlerting(false);
    commit(startTimer(t.mode === 'focus' ? t : switchMode(t, 'focus')));
    setNow(Date.now());
  }, [startSignal, commit]);

  // Midnight: the date can change while the app stays open.
  useEffect(() => {
    const check = () => setToday(todayYmd());
    const id = setInterval(check, 30000);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', check); };
  }, []);
  useEffect(() => {
    if (timer.date !== today) commit(rollTimerDay(timer, today));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today]);

  // ----- Daily words -----
  const counts = useMemo(() => {
    const c = {};
    for (const e of episodes) c[e.id] = { words: epWords(e), createdToday: localDay(e.createdAt) === today };
    for (const s of liveSessions) c[`live:${s.id}`] = { words: storyWords(s), createdToday: localDay(s.createdAt) === today };
    return c;
  }, [episodes, liveSessions, today]);
  const r = useMemo(() => updateDailyWords(daily, counts, today), [daily, counts, today]);
  useEffect(() => {
    if (r.state !== daily) {
      setDaily(r.state);
      saveDailyWords(r.state);
    }
  }, [r, daily]);

  const goal = r.state.goal;
  const pct = Math.min(100, Math.round((r.written / goal) * 100));
  const hit = r.written >= goal;

  const saveGoal = (e) => {
    e.preventDefault();
    const next = { ...r.state, goal: clampGoal(goalDraft) };
    setDaily(next);
    saveDailyWords(next);
    setEditing(false);
  };

  const running = timer.status === 'running';
  const total = modeMs(timer.mode);
  const modeCls = (m) => `rounded-full px-2 py-0.5 text-[12px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed ${timer.mode === m ? (m === 'focus' ? 'bg-amber-500 text-zinc-950' : 'bg-emerald-500 text-zinc-950') : 'text-zinc-400 hover:text-zinc-100 disabled:hover:text-zinc-400'}`;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <div role="group" aria-label="Focus sprint timer" className={`flex items-center gap-0.5 rounded-full border bg-[#121215] py-0.5 pl-1 pr-1 transition-colors xl:gap-1 xl:pl-1.5 ${alerting ? 'border-amber-400 ring-2 ring-amber-400/40' : running ? (timer.mode === 'focus' ? 'border-amber-500/50' : 'border-emerald-500/50') : 'border-[#27272a]'}`}>
        <span className="hidden items-center gap-0.5 xl:flex" role="group" aria-label="Timer mode">
          <button type="button" onClick={() => changeMode('focus')} disabled={running} aria-pressed={timer.mode === 'focus'} title={running ? 'Pause or reset to change mode' : 'Focus sprint: 25 minutes'} className={modeCls('focus')}>{MODE_LABELS.focus}</button>
          <button type="button" onClick={() => changeMode('break')} disabled={running} aria-pressed={timer.mode === 'break'} title={running ? 'Pause or reset to change mode' : 'Short break: 5 minutes'} className={modeCls('break')}>{MODE_LABELS.break}</button>
        </span>
        <span role="timer" aria-label={`${timer.mode === 'focus' ? 'Focus' : 'Break'} time left`} className="min-w-[2.9rem] text-center font-mono text-[13px] font-semibold tabular-nums text-zinc-50 xl:min-w-[3.1rem] xl:text-[15px]" title={`${Math.round((1 - left / total) * 100)}% done`}>{fmtMmSs(left)}</span>
        <button type="button" onClick={toggle} aria-label={running ? 'Pause timer' : 'Start timer'} title={running ? 'Pause' : timer.status === 'paused' ? 'Resume' : 'Start'} className={`${BTN} ${running ? '' : 'bg-amber-500 !text-zinc-950 hover:!bg-amber-400'}`}><Icon d={running ? PAUSE : PLAY} fill /></button>
        <button type="button" onClick={reset} aria-label="Reset timer" title="Reset" className={BTN} disabled={timer.status === 'idle' && left === total}><Icon d={RESET} /></button>
        <button type="button" onClick={() => commit({ ...timer, sound: !timer.sound })} aria-pressed={timer.sound} aria-label={timer.sound ? 'Mute completion chime' : 'Unmute completion chime'} title={timer.sound ? 'Chime on' : 'Chime off'} className={`${BTN} hidden xl:inline-flex`}><Icon d={timer.sound ? SPEAKER : MUTE} /></button>
        <span className="hidden rounded-full bg-zinc-800 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-zinc-300 xl:inline-block xl:px-2 xl:text-[12px]" title={`${timer.sessions} focus ${timer.sessions === 1 ? 'sprint' : 'sprints'} finished today`} aria-label={`${timer.sessions} sprints finished today`}>×{timer.sessions}</span>
      </div>

      <div className="relative">
        {editing ? (
          <form onSubmit={saveGoal} className="flex items-center gap-1.5 rounded-full border border-amber-500/50 bg-[#121215] py-0.5 pl-3 pr-1" onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setEditing(false))}>
            <label htmlFor="daily-goal" className="text-[12px] text-zinc-400">Goal</label>
            <input id="daily-goal" type="number" min="100" max="20000" step="50" value={goalDraft} onChange={(e) => setGoalDraft(e.target.value)} autoFocus className="w-20 rounded bg-[#09090b] px-1.5 py-0.5 text-[13px] tabular-nums text-zinc-100 focus:outline-none focus:ring-1 focus:ring-amber-500/60" />
            <span className="text-[12px] text-zinc-500">kata</span>
            <button type="submit" className="rounded-full bg-amber-500 px-2.5 py-0.5 text-[12px] font-semibold text-zinc-950 hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300">Save</button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => { setGoalDraft(String(goal)); setEditing(true); }}
            title="Net new words written or structured today. Click to change the daily goal. Resets at midnight."
            aria-label={`Daily word target: ${fmtWords(r.written)} of ${fmtWords(goal)} words today. Click to edit the goal`}
            className={`flex flex-col rounded-full border bg-[#121215] px-2.5 py-1 text-left transition-colors hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 xl:px-3 ${hit ? 'border-emerald-500/50' : 'border-[#27272a]'}`}
          >
            <span className={`whitespace-nowrap text-[12px] font-medium tabular-nums xl:text-[13px] ${hit ? 'text-emerald-300' : 'text-zinc-200'}`}>{hit && '✓ '}{fmtWords(r.written)} / {fmtWords(goal)} kata</span>
            <span role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Daily word progress" className="mt-0.5 block h-0.5 w-full overflow-hidden rounded-full bg-[#27272a]">
              <span className={`block h-full ${hit ? 'bg-emerald-400' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
            </span>
          </button>
        )}
      </div>
    </div>
  );
});

export default FocusWidget;


import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MODE_LABELS, clampGoal, completeTimer, fmtMmSs, fmtWords, modeMs, msLeft, pauseTimer, resetTimer, rollTimerDay, startTimer, switchMode, updateDailyWords } from '../core/focusTimer.js';
import { todayYmd } from '../core/schedule.js';
import { storyStats } from '../core/storyScript.js';
import { loadDailyWords, loadFocusTimer, saveDailyWords, saveFocusTimer } from '../core/storageAdapter.js';

// Focus Sprint Timer (Pomodoro) + Daily Word Target, shown in the top bar. Device-local, no API calls.

const BTN =
  'vs-spring inline-flex h-6 w-6 xl:h-7 xl:w-7 shrink-0 items-center justify-center rounded-full text-zinc-300 hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.95] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:bg-[#16161B] disabled:text-[#52525B] disabled:opacity-100';
const Icon = ({ d, fill }) => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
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

  useEffect(() => {
    if (timer.finishedWhileAway) {
      notify?.('warn', 'A focus sprint finished while VScript was closed.');
      commit({ ...timer, finishedWhileAway: undefined });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (timer.status === 'running') document.title = `${fmtMmSs(left)} ${timer.mode === 'focus' ? 'Focus' : 'Break'} - VScript`;
    else if (!alerting) document.title = 'VScript';
  }, [timer.status, timer.mode, left, alerting]);
  useEffect(() => () => { document.title = 'VScript'; }, []);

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
    ensureAudio();
    setAlerting(false);
    commit(startTimer(timerRef.current));
    setNow(Date.now());
  }, [commit]);
  const toggle = () => (timer.status === 'running' ? commit(pauseTimer(timer)) : start());
  const reset = () => { setAlerting(false); commit(resetTimer(timer)); };
  const changeMode = (mode) => timer.status !== 'running' && commit(switchMode(timer, mode));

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
    notify?.('saved', `Daily word goal saved: ${fmtWords(next.goal)} kata.`);
  };

  const running = timer.status === 'running';
  const total = modeMs(timer.mode);
  const modeCls = (m) => {
    const active = timer.mode === m;
    return `vs-spring inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium tabular-nums active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed ${
      active
        ? 'bg-[#1E1E26] text-[#FAFAFA] ring-1 ring-inset ring-white/[0.10]'
        : 'text-zinc-400 hover:text-zinc-100 disabled:hover:text-zinc-400'
    }`;
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <div
        role="group"
        aria-label="Focus sprint timer"
        className={`flex items-center gap-0.5 rounded-full border bg-[#111114] py-0.5 pl-1 pr-1 vs-smooth xl:gap-1 xl:pl-1.5 ${
          alerting
            ? 'border-[#F0789E] ring-2 ring-[#F0789E]/40'
            : running
              ? timer.mode === 'focus'
                ? 'border-[#F0789E]/50'
                : 'border-[#34D399]/50'
              : 'border-white/[0.08]'
        }`}
      >
        <span className="hidden items-center gap-0.5 xl:flex" role="group" aria-label="Timer mode">
          <button type="button" onClick={() => changeMode('focus')} disabled={running} aria-pressed={timer.mode === 'focus'} title={running ? 'Pause or reset to change mode' : 'Focus sprint: 25 minutes'} className={modeCls('focus')}>
            {timer.mode === 'focus' && <span className="h-1.5 w-1.5 rounded-full bg-[#F0789E]" aria-hidden="true" />}
            <span>{MODE_LABELS.focus}</span>
          </button>
          <button type="button" onClick={() => changeMode('break')} disabled={running} aria-pressed={timer.mode === 'break'} title={running ? 'Pause or reset to change mode' : 'Short break: 5 minutes'} className={modeCls('break')}>
            {timer.mode === 'break' && <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" aria-hidden="true" />}
            <span>{MODE_LABELS.break}</span>
          </button>
        </span>
        <span role="timer" aria-label={`${timer.mode === 'focus' ? 'Focus' : 'Break'} time left`} className="min-w-[2.8rem] text-center font-mono text-[13px] font-semibold tabular-nums text-[#FAFAFA] xl:min-w-[3.1rem] xl:text-[14px]" title={`${Math.round((1 - left / total) * 100)}% done`}>{fmtMmSs(left)}</span>
        <button type="button" onClick={toggle} aria-label={running ? 'Pause timer' : 'Start timer'} title={running ? 'Pause' : timer.status === 'paused' ? 'Resume' : 'Start'} className={`${BTN} ${running ? 'bg-[#1E1E26] text-[#FAFAFA]' : 'bg-[#FAFAFA] !text-[#09090B] hover:!bg-[#E4E4E7] active:!bg-[#D4D4D8]'}`}><Icon d={running ? PAUSE : PLAY} fill /></button>
        <button type="button" onClick={reset} aria-label="Reset timer" title="Reset" className={BTN} disabled={timer.status === 'idle' && left === total}><Icon d={RESET} /></button>
        <button type="button" onClick={() => commit({ ...timer, sound: !timer.sound })} aria-pressed={timer.sound} aria-label={timer.sound ? 'Mute completion chime' : 'Unmute completion chime'} title={timer.sound ? 'Chime on' : 'Chime off'} className={`${BTN} hidden xl:inline-flex`}><Icon d={timer.sound ? SPEAKER : MUTE} /></button>
        <span className="hidden rounded-full border border-white/[0.08] bg-[#18181D] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-zinc-200 xl:inline-block xl:px-2 xl:text-[12px]" title={`${timer.sessions} focus ${timer.sessions === 1 ? 'sprint' : 'sprints'} finished today`} aria-label={`${timer.sessions} sprints finished today`}>×{timer.sessions}</span>
      </div>

      <div className="relative">
        {editing ? (
          <form onSubmit={saveGoal} className="vs-pop-in flex items-center gap-1.5 rounded-full border border-[#F0789E]/50 bg-[#111114] py-0.5 pl-3 pr-1" onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setEditing(false))}>
            <label htmlFor="daily-goal" className="text-[12px] text-zinc-300">Goal</label>
            <input id="daily-goal" name="daily-goal" type="number" min="100" max="20000" step="50" value={goalDraft} onChange={(e) => setGoalDraft(e.target.value)} autoFocus className="w-20 rounded bg-[#18181D] px-1.5 py-0.5 text-[13px] tabular-nums text-[#FAFAFA] focus:outline-none focus:ring-1 focus:ring-[#F0789E]/60" />
            <span className="text-[12px] text-zinc-400">kata</span>
            <button type="submit" className="vs-spring rounded-full bg-[#FAFAFA] px-2.5 py-0.5 text-[12px] font-semibold text-[#09090B] hover:bg-[#E4E4E7] active:bg-[#D4D4D8] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/70">Save</button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => { setGoalDraft(String(goal)); setEditing(true); }}
            title="Net new words written or structured today. Click to change the daily goal. Resets at midnight."
            aria-label={`Daily word target: ${fmtWords(r.written)} of ${fmtWords(goal)} words today. Click to edit the goal`}
            className={`vs-spring flex flex-col rounded-full border bg-[#111114] px-2.5 py-1 text-left hover:border-white/[0.14] hover:bg-[#18181D] active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 xl:px-3 ${hit ? 'border-[#34D399]/50' : 'border-white/[0.08]'}`}
          >
            <span className={`whitespace-nowrap text-[12px] font-medium tabular-nums xl:text-[13px] ${hit ? 'text-[#34D399]' : 'text-zinc-200'}`}>{hit && '✓ '}{fmtWords(r.written)} / {fmtWords(goal)} kata</span>
            <span role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Daily word progress" className="mt-0.5 block h-0.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <span className={`block h-full vs-smooth ${hit ? 'bg-[#34D399]' : 'bg-[#F0789E]'}`} style={{ width: `${pct}%` }} />
            </span>
          </button>
        )}
      </div>
    </div>
  );
});

export default FocusWidget;

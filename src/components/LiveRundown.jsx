import { useEffect, useRef, useState } from 'react';
import { SEGMENT_PRESETS, clockAt, formatClock, freshTimer, gotoSegment, moveItem, normalizeSegment, tickTimer, timerView, totalMinutes } from '../core/liveStudio.js';
import { BTN, BTN_AMBER, BTN_SMALL, INPUT, Panel, Pill } from './ui.jsx';

// Live Studio > Timed Live Stream Rundown Builder (left 60%).
// Editable segments (name, target minutes, notes, order) and a live countdown timer for the stream.
// Props: session, onChange(changes), notify

const TARGET_MINUTES = 65;
const KIND_TONE = { intro: 'idle', chat: 'ok', qna: 'warn', story: 'ok', outro: 'idle', custom: 'idle' };

const ArrowIcon = ({ dir }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={dir === 'up' ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
  </svg>
);
const TrashIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  </svg>
);
const ICON_BTN = 'vs-spring inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.08] bg-[#18181D] text-zinc-300 hover:border-white/[0.14] hover:bg-[#202027] hover:text-[#FAFAFA] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:opacity-100';

function TimerHud({ segments, timer, setTimer, running, setRunning, auto, setAuto, startTime }) {
  const v = timerView(timer, segments);
  const done = !segments.length;
  const pct = v.seg ? Math.min(100, (timer.segElapsed / (v.seg.minutes * 60)) * 100) : 0;
  const warn = !v.over && v.segRemaining <= 60 && running;
  const tone = v.over ? 'text-[#FB7185]' : warn ? 'text-[#D4A359]' : 'text-[#FAFAFA]';
  const last = timer.idx >= segments.length - 1;

  return (
    <Panel
      title="Live countdown"
      hint={v.seg ? `Segment ${timer.idx + 1} of ${segments.length}` : 'Add a segment to start the timer.'}
      action={
        <label htmlFor="live-rundown-autoadvance" className="flex cursor-pointer items-center gap-2 text-[13px] text-zinc-400">
          <input id="live-rundown-autoadvance" name="live-rundown-autoadvance" type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="accent-[#F0789E]" />
          Auto-advance
        </label>
      }
    >
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-[#F0789E]">{v.seg ? v.seg.name : 'No segment'}</p>
          <p role="timer" aria-live="off" aria-label="Segment time remaining" className={`font-mono text-5xl font-semibold leading-none tabular-nums ${tone}`}>
            {formatClock(v.segRemaining, { overrun: true })}
          </p>
          <p className={`mt-1 text-[13px] ${v.over ? 'text-[#FB7185]' : 'text-zinc-500'}`}>{v.over ? 'Over this segment. Move on when ready.' : 'left in this segment'}</p>
        </div>
        <dl className="ml-auto grid grid-cols-2 gap-x-5 gap-y-0.5 text-sm">
          <dt className="text-zinc-500">Stream clock</dt>
          <dd className="text-right font-mono tabular-nums text-zinc-100">{formatClock(timer.total)}</dd>
          <dt className="text-zinc-500">Planned left</dt>
          <dd className="text-right font-mono tabular-nums text-zinc-100">{formatClock(v.plannedRemaining)}</dd>
          {startTime && (
            <>
              <dt className="text-zinc-500">Planned end</dt>
              <dd className="text-right font-mono tabular-nums text-zinc-100">{clockAt(startTime, totalMinutes(segments))}</dd>
            </>
          )}
        </dl>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#18181D]" aria-hidden="true">
        <div className={`h-full rounded-full ${v.over ? 'bg-[#E11D48]' : 'bg-[#F0789E]'}`} style={{ width: `${v.over ? 100 : pct}%` }} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setRunning((r) => !r)} disabled={done} className={BTN_AMBER}>
          {running ? 'Pause' : timer.total > 0 ? 'Resume' : 'Start stream clock'}
        </button>
        <button type="button" onClick={() => setTimer((t) => gotoSegment(t, t.idx - 1, segments))} disabled={done || timer.idx === 0} className={BTN}>
          Previous
        </button>
        <button type="button" onClick={() => setTimer((t) => gotoSegment(t, t.idx + 1, segments))} disabled={done || last} className={BTN}>
          Next segment
        </button>
        <button
          type="button"
          onClick={() => {
            setRunning(false);
            setTimer(freshTimer());
          }}
          disabled={done || (timer.total === 0 && timer.idx === 0)}
          className={BTN}
        >
          Reset
        </button>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {v.seg ? `Now on ${v.seg.name}` : ''}
      </p>
    </Panel>
  );
}

function SegmentRow({ seg, index, count, startMin, startTime, active, running, open, onToggle, onEdit, onMove, onRemove, onJump }) {
  const clock = clockAt(startTime, startMin);
  return (
    <li className={`rounded-xl border p-3 transition-colors ${active ? 'border-[#F0789E]/45 bg-[#1E1E26]/80' : 'border-white/[0.06] bg-[#111114]'}`} aria-current={active ? 'step' : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${active ? 'border border-[#F0789E]/40 bg-[#F0789E]/15 text-[#F0789E]' : 'bg-[#18181D] text-zinc-400'}`}>{index + 1}</span>
        <label className="sr-only" htmlFor={`seg-name-${seg.id}`}>Segment name</label>
        <input id={`seg-name-${seg.id}`} value={seg.name} onChange={(e) => onEdit({ name: e.target.value })} className={`${INPUT} min-w-[9rem] flex-1 !py-1.5 font-medium`} />
        <div className="flex items-center gap-1" role="group" aria-label={`Target minutes for ${seg.name}`}>
          <button type="button" onClick={() => onEdit({ minutes: Math.max(1, seg.minutes - 1) })} aria-label="One minute less" className={ICON_BTN} disabled={seg.minutes <= 1}>
            <span aria-hidden="true">−</span>
          </button>
          <label className="sr-only" htmlFor={`seg-min-${seg.id}`}>Minutes</label>
          <input id={`seg-min-${seg.id}`} type="number" min="1" max="240" value={seg.minutes} onChange={(e) => onEdit({ minutes: e.target.value })} className={`${INPUT} !w-14 !px-1 !py-1.5 text-center tabular-nums`} />
          <button type="button" onClick={() => onEdit({ minutes: Math.min(240, seg.minutes + 1) })} aria-label="One minute more" className={ICON_BTN}>
            <span aria-hidden="true">+</span>
          </button>
          <span className="text-[13px] text-zinc-500">min</span>
        </div>
        {clock && <Pill title="Planned start time">{clock}</Pill>}
        <Pill tone={KIND_TONE[seg.kind]}>{seg.kind === 'qna' ? 'Q&A' : seg.kind}</Pill>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={onToggle} aria-expanded={open} className={BTN_SMALL}>
          {open ? 'Hide notes' : seg.notes ? 'Notes / topics' : 'Add notes'}
        </button>
        <button type="button" onClick={onJump} className={BTN_SMALL} title="Make this the current segment on the countdown">
          {active ? (running ? 'Live now' : 'Current') : 'Go to'}
        </button>
        <span className="ml-auto flex items-center gap-1">
          <button type="button" onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Move ${seg.name} up`} className={ICON_BTN}>
            <ArrowIcon dir="up" />
          </button>
          <button type="button" onClick={() => onMove(1)} disabled={index === count - 1} aria-label={`Move ${seg.name} down`} className={ICON_BTN}>
            <ArrowIcon dir="down" />
          </button>
          <button type="button" onClick={onRemove} aria-label={`Delete ${seg.name}`} className={`${ICON_BTN} hover:!border-rose-500/50 hover:!text-rose-300`}>
            <TrashIcon />
          </button>
        </span>
      </div>
      {open ? (
        <div className="mt-2">
          <label htmlFor={`seg-notes-${seg.id}`} className="text-[13px] font-medium text-zinc-300">Notes and topics</label>
          <textarea id={`seg-notes-${seg.id}`} value={seg.notes} onChange={(e) => onEdit({ notes: e.target.value })} rows={3} placeholder="Topik, pertanyaan chat, hal yang mau diumumkan..." className={`${INPUT} mt-1 resize-y`} />
        </div>
      ) : (
        seg.notes && <p className="mt-2 line-clamp-1 text-[13px] text-zinc-500">{seg.notes}</p>
      )}
    </li>
  );
}

export default function LiveRundown({ session, onChange, notify }) {
  const segments = session.segments;
  const [timer, setTimer] = useState(freshTimer);
  const [running, setRunning] = useState(false);
  const [auto, setAuto] = useState(false);
  const [open, setOpen] = useState(() => new Set());
  const segRef = useRef(segments);
  const autoRef = useRef(auto);
  useEffect(() => {
    segRef.current = segments;
    autoRef.current = auto;
  }, [segments, auto]);

  // A different session starts with a fresh clock.
  useEffect(() => {
    setRunning(false);
    setTimer(freshTimer());
    setOpen(new Set());
  }, [session.id]);

  // Wall-clock based, so a throttled background tab never loses time.
  useEffect(() => {
    if (!running) return undefined;
    let last = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const dt = (now - last) / 1000;
      last = now;
      setTimer((t) => tickTimer(t, dt, segRef.current, autoRef.current));
    }, 250);
    return () => clearInterval(id);
  }, [running]);

  const setSegments = (fn) => onChange({ segments: fn(segments) });
  const edit = (id, changes) => setSegments((list) => list.map((s) => (s.id === id ? normalizeSegment({ ...s, ...changes, minutes: changes.minutes !== undefined ? Number(changes.minutes) || 1 : s.minutes }) : s)));
  const total = totalMinutes(segments);
  const starts = segments.map((_, i) => segments.slice(0, i).reduce((n, s) => n + s.minutes, 0));
  const toggle = (id) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const remove = (seg) => {
    if (seg.notes.trim() && !window.confirm(`Delete "${seg.name}" and its notes?`)) return;
    setSegments((list) => list.filter((s) => s.id !== seg.id));
    notify?.('deleted', `Segment “${seg.name}” removed.`);
  };
  const add = (preset) => {
    if (segments.length >= 20) return notify('warn', 'A rundown holds at most 20 segments.');
    const seg = normalizeSegment({ ...preset, notes: '' });
    setSegments((list) => [...list, seg]);
    notify?.('created', `Segment “${seg.name}” added to rundown.`);
  };

  return (
    <div className="min-w-0 space-y-3.5">
      <TimerHud segments={segments} timer={timer} setTimer={setTimer} running={running} setRunning={setRunning} auto={auto} setAuto={setAuto} startTime={session.startTime} />

      <Panel
        title="Live stream rundown"
        hint={`${segments.length} ${segments.length === 1 ? 'segment' : 'segments'} · ${total} min planned (target about ${TARGET_MINUTES} min)`}
        action={<Pill tone={Math.abs(total - TARGET_MINUTES) <= 10 ? 'ok' : 'warn'}>{total} min</Pill>}
      >
        {!segments.length ? (
          <p className="rounded-lg border border-dashed border-[#27272a] p-4 text-sm text-zinc-500">The rundown is empty. Add a segment below, or create a new session to get the 65-minute template back.</p>
        ) : (
          <ol className="space-y-2.5" aria-label="Rundown segments">
            {segments.map((seg, i) => (
              <SegmentRow
                key={seg.id}
                seg={seg}
                index={i}
                count={segments.length}
                startMin={starts[i]}
                startTime={session.startTime}
                active={timer.idx === i}
                running={running}
                open={open.has(seg.id)}
                onToggle={() => toggle(seg.id)}
                onEdit={(c) => edit(seg.id, c)}
                onMove={(d) => setSegments((list) => moveItem(list, i, d))}
                onRemove={() => remove(seg)}
                onJump={() => setTimer((t) => gotoSegment(t, i, segments))}
              />
            ))}
          </ol>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#27272a] pt-3">
          <span className="text-[13px] text-zinc-500">Add segment</span>
          {SEGMENT_PRESETS.map((p) => (
            <button key={p.name} type="button" onClick={() => add(p)} className={BTN_SMALL}>
              + {p.name}
            </button>
          ))}
        </div>
      </Panel>
    </div>
  );
}

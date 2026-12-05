import { useMemo, useState } from 'react';
import { MONTH_NAMES, RELEASE_FORMATS, UPLOADS_PER_WEEK, WEEKDAYS, batchQueue, contentRunway, formatOf, gapWeeks, groupByDate, monthGrid, nextFreeDate, normalizeSchedule, parseYmd, scheduledItems, todayYmd } from '../core/schedule.js';
import { BTN_SMALL, CARD, GRID_60_40, INPUT, Panel, Pill, Stat } from './ui.jsx';

// Dashboard > Schedule: Release Schedule & Batch Queue (60% / 40%). Channel-wide: no active-episode dropdown.
//   Left   pure-CSS monthly calendar, releases color-coded by format, upload-gap badge on empty weeks
//   Right  Content Runway summary + Batch Queue (assign a date and a format in one click)
// Props: episodes, sessions, prefs { perWeek }, onPrefs(prefs), onEpisodeFields(id, changes), onSessionUpdate(id, changes), notify

const MAX_CHIPS = 3;
const STAGE_TONE = { Draft: 'idle', 'Ready to Record': 'ok', 'In Production': 'warn', Published: 'ok', Planned: 'idle', Done: 'ok' };

const ChevronBtn = ({ dir, onClick, label }) => (
  <button type="button" onClick={onClick} aria-label={label} className="vs-touch inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#27272a] bg-[#09090b] text-zinc-300 transition-colors hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === 'prev' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
    </svg>
  </button>
);

/** Format tag: a colored dot, the short code and (optionally) the full label, so color is never the only signal. */
function FormatTag({ id, full = false }) {
  const f = formatOf(id);
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold" style={{ color: f.hex }}>
      <span className="h-2 w-2 shrink-0 rounded-sm" style={{ backgroundColor: f.hex }} aria-hidden="true" />
      {full ? f.label : f.short}
    </span>
  );
}

function Calendar({ view, setView, items, today }) {
  const weeks = useMemo(() => monthGrid(view.year, view.month), [view]);
  const byDate = useMemo(() => groupByDate(items), [items]);
  const gaps = useMemo(() => gapWeeks(weeks, byDate, today), [weeks, byDate, today]);
  const shift = (n) => setView(({ year, month }) => { const d = new Date(year, month + n, 1); return { year: d.getFullYear(), month: d.getMonth() }; });
  const inMonth = items.filter((i) => { const d = parseYmd(i.date); return d.getMonth() === view.month && d.getFullYear() === view.year; }).length;

  return (
    <Panel
      title={`${MONTH_NAMES[view.month]} ${view.year}`}
      hint={`${inMonth} ${inMonth === 1 ? 'release' : 'releases'} scheduled this month`}
      action={
        <span className="flex items-center gap-1.5">
          <ChevronBtn dir="prev" onClick={() => shift(-1)} label="Previous month" />
          <button type="button" onClick={() => setView({ year: parseYmd(today).getFullYear(), month: parseYmd(today).getMonth() })} className={BTN_SMALL}>Today</button>
          <ChevronBtn dir="next" onClick={() => shift(1)} label="Next month" />
        </span>
      }
    >
      <ul className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1" aria-label="Format legend">
        {RELEASE_FORMATS.map((f) => (
          <li key={f.id}><FormatTag id={f.id} full /></li>
        ))}
        <li className="inline-flex items-center gap-1 text-xs font-medium text-amber-300/90">
          <span className="rounded border border-dashed border-amber-500/50 px-1 py-px">Upload gap</span>
          <span className="text-zinc-500">a week with no release</span>
        </li>
      </ul>

      <div className="overflow-x-auto">
        <div className="min-w-[40rem]" role="group" aria-label={`${MONTH_NAMES[view.month]} ${view.year} release calendar`}>
          <div className="grid grid-cols-7 gap-1 pb-1 text-center text-xs font-medium uppercase tracking-wide text-zinc-500" aria-hidden="true">
            {WEEKDAYS.map((d) => <span key={d}>{d}</span>)}
          </div>
          <div className="space-y-1">
            {weeks.map((w) => (
              <div key={w.start}>
                {gaps.has(w.start) && (
                  <p className="mb-0.5 text-right">
                    <span className="inline-block rounded border border-dashed border-amber-500/50 bg-amber-500/5 px-1.5 py-px text-[11px] font-medium text-amber-300" title="No release is scheduled in this week">
                      Upload gap · week of {parseYmd(w.start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    </span>
                  </p>
                )}
                <div className="grid grid-cols-7 gap-1">
                  {w.days.map((d) => {
                    const list = byDate.get(d.date) || [];
                    const isToday = d.date === today;
                    return (
                      <div
                        key={d.date}
                        role="group"
                        aria-label={`${parseYmd(d.date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${isToday ? ', today' : ''}: ${list.length ? list.map((i) => `${formatOf(i.format).label} ${i.title}`).join('; ') : 'nothing scheduled'}`}
                        className={`min-h-[4.5rem] rounded-lg border p-1 ${isToday ? 'border-amber-500/70' : 'border-[#27272a]'} ${d.inMonth ? 'bg-[#09090b]' : 'bg-[#0d0d10]'} ${gaps.has(w.start) && d.inMonth ? 'border-dashed' : ''}`}
                      >
                        <span className={`flex h-5 w-5 items-center justify-center rounded-full text-xs tabular-nums ${isToday ? 'bg-amber-500 font-semibold text-zinc-950' : d.inMonth ? 'text-zinc-300' : 'text-zinc-600'}`}>{d.day}</span>
                        <ul className="mt-0.5 space-y-0.5">
                          {list.slice(0, MAX_CHIPS).map((i) => {
                            const f = formatOf(i.format);
                            return (
                              <li key={i.key} title={`${f.label}: ${i.title} (${i.stage})`} className="flex items-center gap-1 overflow-hidden rounded px-1 py-px text-[11px] leading-tight" style={{ backgroundColor: `${f.hex}22`, color: f.hex }}>
                                <span className="shrink-0 font-bold">{f.short}</span>
                                <span className="truncate text-zinc-200">{i.title}</span>
                              </li>
                            );
                          })}
                          {list.length > MAX_CHIPS && <li className="px-1 text-[11px] text-zinc-500">+{list.length - MAX_CHIPS} more</li>}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Panel>
  );
}

function QueueRow({ row, allItems, today, onSchedule }) {
  const isLive = row.type === 'live';
  return (
    <li className="rounded-xl border border-[#27272a] bg-[#09090b] p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <p className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-100" title={row.title}>{row.title}</p>
        <Pill tone="idle">{isLive ? 'Live session' : 'Episode'}</Pill>
        <Pill tone={STAGE_TONE[row.stage] || 'idle'}>{row.stage}</Pill>
        {row.overdue && <Pill tone="bad">Overdue</Pill>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor={`due-${row.key}`}>Release date for {row.title}</label>
        <input id={`due-${row.key}`} type="date" value={row.date} onChange={(e) => onSchedule(row, { date: e.target.value })} className={`${INPUT} !w-auto !py-1.5`} />
        <button type="button" onClick={() => onSchedule(row, { date: nextFreeDate(allItems, row.date && row.date >= today ? row.date : today) })} className={BTN_SMALL} title="Pick the first day with no release after today">
          Next free day
        </button>
        {row.date && <button type="button" onClick={() => onSchedule(row, { date: '' })} className={BTN_SMALL}>Clear</button>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={`Format for ${row.title}`}>
        {isLive ? (
          <FormatTag id="live" full />
        ) : (
          RELEASE_FORMATS.map((f) => {
            const on = row.format === f.id;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={on}
                onClick={() => onSchedule(row, { format: f.id })}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
                style={on ? { borderColor: `${f.hex}99`, backgroundColor: `${f.hex}22`, color: f.hex } : { borderColor: '#27272a', color: '#a1a1aa' }}
              >
                <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: on ? f.hex : '#52525b' }} aria-hidden="true" />
                {f.label}
              </button>
            );
          })
        )}
      </div>
    </li>
  );
}

export default function ScheduleTab({ episodes, sessions, prefs, onPrefs, onEpisodeFields, onSessionUpdate, notify }) {
  const today = todayYmd();
  const [view, setView] = useState(() => ({ year: parseYmd(today).getFullYear(), month: parseYmd(today).getMonth() }));
  const items = useMemo(() => scheduledItems(episodes, sessions), [episodes, sessions]);
  const queue = useMemo(() => batchQueue(episodes, sessions, today), [episodes, sessions, today]);
  const runway = useMemo(() => contentRunway(episodes, items, prefs.perWeek, today), [episodes, items, prefs.perWeek, today]);

  const schedule = (row, changes) => {
    if (row.type === 'live') {
      onSessionUpdate(row.id, changes);
    } else {
      const ep = episodes.find((e) => e.id === row.id);
      if (!ep) return;
      onEpisodeFields(row.id, { schedule: normalizeSchedule({ ...ep.schedule, ...changes }) });
    }
    if (changes.date) {
      const d = parseYmd(changes.date);
      setView({ year: d.getFullYear(), month: d.getMonth() });
      notify('ok', `"${row.title}" scheduled for ${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}.`);
    }
  };

  return (
    <section className={GRID_60_40} aria-label="Release schedule">
      <div className="min-w-0 space-y-3.5">
        <Calendar view={view} setView={setView} items={items} today={today} />
      </div>

      <div className="min-w-0 space-y-3.5">
        <Panel title="Content runway" hint="How far ahead the channel is stocked" className="border-amber-500/30">
          <p className="text-[15px] font-semibold text-amber-300" aria-live="polite">{runway.text}</p>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
            <Stat label="Ready to Record" value={runway.ready} />
            <Stat label="In Production" value={runway.inProduction} />
            <Stat label="Drafts" value={runway.drafts} />
            <Stat label="Buffer" value={`~${runway.bufferWeeks}w`} sub="at your pace" />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-zinc-400">
            <label htmlFor="uploads-per-week">Upload pace</label>
            <select id="uploads-per-week" value={prefs.perWeek} onChange={(e) => onPrefs({ perWeek: Number(e.target.value) })} className="rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-1 text-[13px] text-zinc-200 focus:border-amber-500/60 focus:outline-none">
              {UPLOADS_PER_WEEK.map((n) => <option key={n} value={n}>{n} per week</option>)}
            </select>
            {runway.scheduledThrough && <span>Scheduled through {parseYmd(runway.scheduledThrough).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}
          </div>
          <p className="mt-2 text-[13px] text-zinc-500">Buffer counts episodes with a finished script that are not published yet, divided by your upload pace.</p>
        </Panel>

        <Panel title="Batch queue" hint={`${queue.length} unscheduled or upcoming`} action={queue.length > 0 && <button type="button" onClick={() => { const rows = queue.filter((r) => !r.date); if (!rows.length) return notify('warn', 'Everything in the queue already has a date.'); let taken = [...items]; rows.forEach((r) => { const date = nextFreeDate(taken, today); taken = [...taken, { date }]; schedule({ ...r }, { date }); }); }} className={BTN_SMALL} title="Give every undated row the next free day, one per day">Fill free days</button>}>
          {!queue.length ? (
            <p className="rounded-lg border border-dashed border-[#27272a] p-3 text-sm text-zinc-500">Nothing waiting. Create a Draft in Episode Studio or a session in Live Studio and it shows up here.</p>
          ) : (
            <ul className="max-h-[34rem] space-y-2 overflow-y-auto pr-0.5" aria-label="Batch queue">
              {queue.map((row) => <QueueRow key={row.key} row={row} allItems={items} today={today} onSchedule={schedule} />)}
            </ul>
          )}
        </Panel>
        <div className={`${CARD} px-4 py-3 text-[13px] text-zinc-500`}>
          Dates live on each episode and live session, so they are included in the Full Workspace Backup. Past weeks are never flagged; only the current and upcoming weeks get an Upload gap badge.
        </div>
      </div>
    </section>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { addPlan, removePlan, updatePlan } from '../core/calendarPlans.js';
import { MONTH_NAMES, RELEASE_FORMATS, UPLOADS_PER_WEEK, WEEKDAYS, batchQueue, contentRunway, formatOf, gapWeeks, groupByDate, monthGrid, nextFreeDate, normalizeSchedule, parseYmd, prettyDate, scheduledItems, todayYmd } from '../core/schedule.js';
import { BTN_AMBER, BTN_SMALL, CARD, GRID_60_40, INPUT, Panel, Pill, Stat, segmentCls } from './ui.jsx';

// Dashboard > Schedule: Release Schedule & Batch Queue (60% / 40%). Channel-wide: no active-episode dropdown.
//   Left   pure-CSS monthly calendar, releases color-coded by format, upload-gap badge on empty weeks
//   Right  Content Runway summary + Batch Queue (assign a date and a format in one click)
// v1.9.0: click any date to open "Plan for <date>": add an existing episode / live session or a standalone plan (YouTube Long-Form,
// TikTok / IG Reels, Live Stream). Click any badge to edit (title, date, format) or delete it.
// Props: episodes, sessions, plans, onPlans(list), prefs { perWeek }, onPrefs(prefs), onEpisodeFields(id, changes), onSessionUpdate(id, changes), notify

const MAX_CHIPS = 3;
const STAGE_TONE = { Draft: 'idle', 'Ready to Record': 'ok', 'In Production': 'warn', Published: 'ok', Planned: 'idle', Done: 'ok' };

const ChevronBtn = ({ dir, onClick, label }) => (
  <button type="button" onClick={onClick} aria-label={label} className="vs-touch vs-spring inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#18181D] text-zinc-300 hover:border-white/[0.14] hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === 'prev' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
    </svg>
  </button>
);

/** Format tag: balanced Tinted Pill with colored dot, short code or full label. */
function FormatTag({ id, full = false }) {
  const f = formatOf(id);
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium"
      style={{ color: f.hex, borderColor: `${f.hex}40`, backgroundColor: `${f.hex}1A` }}
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: f.hex }} aria-hidden="true" />
      {full ? f.label : f.short}
    </span>
  );
}

function Calendar({ view, setView, items, today, selected, onSelect, onEditItem }) {
  const weeks = useMemo(() => monthGrid(view.year, view.month), [view]);
  const byDate = useMemo(() => groupByDate(items), [items]);
  const gaps = useMemo(() => gapWeeks(weeks, byDate, today), [weeks, byDate, today]);
  const shift = (n) => setView(({ year, month }) => { const d = new Date(year, month + n, 1); return { year: d.getFullYear(), month: d.getMonth() }; });
  const inMonth = items.filter((i) => { const d = parseYmd(i.date); return d.getMonth() === view.month && d.getFullYear() === view.year; }).length;

  return (
    <Panel
      title={`${MONTH_NAMES[view.month]} ${view.year}`}
      hint={`${inMonth} ${inMonth === 1 ? 'plan' : 'plans'} this month · click a date to add a plan, click a badge to edit it`}
      action={
        <span className="flex items-center gap-1.5">
          <ChevronBtn dir="prev" onClick={() => shift(-1)} label="Previous month" />
          <button type="button" onClick={() => setView({ year: parseYmd(today).getFullYear(), month: parseYmd(today).getMonth() })} className={BTN_SMALL}>Today</button>
          <ChevronBtn dir="next" onClick={() => shift(1)} label="Next month" />
        </span>
      }
    >
      <ul className="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5" aria-label="Format legend">
        {RELEASE_FORMATS.map((f) => (
          <li key={f.id}><FormatTag id={f.id} full /></li>
        ))}
        <li className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F4A5BE]">
          <span className="rounded-full border border-dashed border-[#F0789E]/25 bg-[#F0789E]/10 px-2 py-0.5 text-[#F4A5BE]">Upload gap</span>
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
                    <span className="inline-block rounded-full border border-dashed border-[#F0789E]/25 bg-[#F0789E]/10 px-2 py-px text-[11px] font-medium text-[#F4A5BE]" title="No release is scheduled in this week">
                      Upload gap · week of {parseYmd(w.start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    </span>
                  </p>
                )}
                <div className="grid grid-cols-7 gap-1">
                  {w.days.map((d) => {
                    const list = byDate.get(d.date) || [];
                    const isToday = d.date === today;
                    const isSel = d.date === selected;
                    return (
                      <div
                        key={d.date}
                        className={`group relative min-h-[4.5rem] rounded-lg border p-1 transition-colors hover:border-white/[0.16] ${isSel ? 'border-[#F0789E] ring-1 ring-[#F0789E]/45' : isToday ? 'border-[#F0789E]/60' : 'border-white/[0.06]'} ${d.inMonth ? 'bg-[#09090B]' : 'bg-[#0D0D11]'} ${gaps.has(w.start) && d.inMonth && !isSel ? 'border-dashed border-[#F0789E]/20' : ''}`}
                      >
                        {/* The date button stretches over the whole cell; badges sit above it. */}
                        <button
                          type="button"
                          onClick={() => onSelect(d.date)}
                          aria-pressed={isSel}
                          aria-label={`Plan for ${parseYmd(d.date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${isToday ? ', today' : ''}: ${list.length ? `${list.length} planned` : 'nothing planned, click to add'}`}
                          className="flex h-5 w-5 items-center justify-center rounded-full text-xs tabular-nums after:absolute after:inset-0 after:rounded-lg after:content-[''] focus:outline-none focus-visible:after:ring-2 focus-visible:after:ring-[#F0789E]/60"
                        >
                          <span className={`flex h-5 w-5 items-center justify-center rounded-full ${isToday ? 'bg-[#FAFAFA] font-semibold text-[#09090B]' : d.inMonth ? 'text-zinc-300' : 'text-zinc-600'}`}>{d.day}</span>
                        </button>
                        <span className="pointer-events-none absolute right-1.5 top-1 text-sm font-semibold leading-none text-zinc-600 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true">+</span>
                        <ul className="relative z-10 mt-0.5 space-y-0.5">
                          {list.slice(0, MAX_CHIPS).map((i) => {
                            const f = formatOf(i.format);
                            return (
                              <li key={i.key}>
                                <button
                                  type="button"
                                  onClick={() => onEditItem(i)}
                                  title={`${f.label}: ${i.title} (${i.stage}). Click to edit or delete`}
                                  aria-label={`Edit ${f.label}: ${i.title}`}
                                  className="flex w-full items-center gap-1 overflow-hidden rounded border px-1 py-px text-left text-[11px] leading-tight transition-[filter] hover:brightness-125 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
                                  style={{ backgroundColor: `${f.hex}1A`, borderColor: `${f.hex}40`, color: f.hex }}
                                >
                                  <span className="shrink-0 font-bold">{f.short}</span>
                                  <span className="truncate text-zinc-200">{i.title}</span>
                                </button>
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

const LABEL = 'text-[13px] font-medium text-zinc-300';

/** Edit form for one item: title, date, format. Episodes and live sessions edit the real record; plans edit the plan. */
function EditForm({ item, onSave, onCancel }) {
  const [title, setTitle] = useState(item.title);
  const [date, setDate] = useState(item.date);
  const [format, setFormat] = useState(item.format);
  const fixedFormat = item.type === 'live';
  const ok = title.trim() && date;
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (ok) onSave({ title: title.trim(), date, format }); }}
      className="mt-2 space-y-2.5 rounded-lg border border-white/[0.10] bg-[#09090B] p-3"
      aria-label={`Edit ${item.title}`}
    >
      <div>
        <label htmlFor={`ed-title-${item.key}`} className={LABEL}>Title</label>
        <input id={`ed-title-${item.key}`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} autoFocus className={`${INPUT} mt-1`} />
      </div>
      <div>
        <label htmlFor={`ed-date-${item.key}`} className={LABEL}>Date</label>
        <input id={`ed-date-${item.key}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${INPUT} mt-1 !w-auto`} />
      </div>
      <FormatPicker value={format} onChange={setFormat} disabled={fixedFormat} label={`Format for ${item.title}`} />
      <div className="flex gap-2">
        <button type="submit" disabled={!ok} className={BTN_AMBER}>Save changes</button>
        <button type="button" onClick={onCancel} className={BTN_SMALL}>Cancel</button>
      </div>
    </form>
  );
}

function FormatPicker({ value, onChange, disabled = false, label = 'Format' }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      {RELEASE_FORMATS.map((f) => {
        const on = value === f.id;
        return (
          <button
            key={f.id}
            type="button"
            aria-pressed={on}
            disabled={disabled && !on}
            onClick={() => onChange(f.id)}
            className="vs-spring inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:opacity-100"
            style={on ? { borderColor: `${f.hex}40`, backgroundColor: `${f.hex}1A`, color: f.hex } : { borderColor: 'rgba(255,255,255,0.08)', color: '#A1A1AA' }}
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: on ? f.hex : '#52525B' }} aria-hidden="true" />
            {f.label}
          </button>
        );
      })}
    </div>
  );
}

/** "Plan for <date>" drawer: what is on that day (edit / delete) and two ways to add. */
function DatePlanPanel({ date, items, episodes, sessions, editingKey, setEditingKey, onClose, onAddExisting, onAddNew, onSaveItem, onDeleteItem }) {
  const [mode, setMode] = useState('new'); // new | existing
  const [title, setTitle] = useState('');
  const [format, setFormat] = useState('youtube');
  const [pick, setPick] = useState('');
  const onDay = items.filter((i) => i.date === date);
  const onDayKeys = new Set(onDay.map((i) => i.key));

  // Existing work that is not already on this day. Unscheduled first.
  const options = [
    ...episodes.filter((e) => e.pipelineStep < 5 && (e.title.trim() || e.blocks.length)).map((e) => ({ key: `ep:${e.id}`, label: `Episode: ${e.title.trim() || 'Untitled episode'}`, date: normalizeSchedule(e.schedule).date })),
    ...sessions.map((s) => ({ key: `live:${s.id}`, label: `Live session: ${s.title}`, date: s.date })),
  ].filter((o) => !onDayKeys.has(o.key)).sort((a, b) => (a.date ? 1 : 0) - (b.date ? 1 : 0));
  const picked = options.find((o) => o.key === pick);

  const submitNew = (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAddNew({ title: title.trim(), format, date });
    setTitle('');
  };

  return (
    <Panel
      title={`Plan for ${prettyDate(date)}`}
      hint={onDay.length ? `${onDay.length} planned` : 'Nothing planned yet'}
      className="border-[#F0789E]/35"
      action={<button type="button" onClick={onClose} className={BTN_SMALL} aria-label="Close plan panel">Close</button>}
    >
      {onDay.length > 0 && (
        <ul className="mb-3 space-y-2" aria-label={`Plans on ${prettyDate(date)}`}>
          {onDay.map((i) => (
            <li key={i.key} className="rounded-xl border border-white/[0.06] bg-[#09090B] p-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <FormatTag id={i.format} />
                <p className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-100" title={i.title}>{i.title}</p>
                <Pill tone="idle">{i.type === 'plan' ? 'Plan' : i.type === 'live' ? 'Live session' : 'Episode'}</Pill>
                <button type="button" onClick={() => setEditingKey(editingKey === i.key ? '' : i.key)} className={BTN_SMALL} aria-expanded={editingKey === i.key}>Edit</button>
                <button
                  type="button"
                  onClick={() => onDeleteItem(i)}
                  title={i.type === 'plan' ? 'Delete this plan' : 'Remove from the calendar. The episode or live session itself is kept'}
                  className={`${BTN_SMALL} hover:!border-[#FB7185]/50 hover:!text-[#FB7185]`}
                >
                  {i.type === 'plan' ? 'Delete' : 'Unschedule'}
                </button>
              </div>
              {editingKey === i.key && <EditForm item={i} onSave={(c) => onSaveItem(i, c)} onCancel={() => setEditingKey('')} />}
            </li>
          ))}
        </ul>
      )}

      <div role="group" aria-label="Add a plan" className="mb-2.5 inline-flex overflow-hidden rounded-lg border border-white/[0.08]">
        {[['new', 'New plan'], ['existing', 'Existing episode / live']].map(([id, label]) => (
          <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)} className={`${segmentCls(mode === id)} !py-1.5 !text-[13px]`}>
            {label}
          </button>
        ))}
      </div>

      {mode === 'new' ? (
        <form onSubmit={submitNew} className="space-y-2.5">
          <div>
            <label htmlFor="plan-title" className={LABEL}>Plan title</label>
            <input id="plan-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} placeholder="Mis. Teaser Reels: Pacar Pulang Malam" className={`${INPUT} mt-1`} />
          </div>
          <FormatPicker value={format} onChange={setFormat} label="Format of the new plan" />
          <button type="submit" disabled={!title.trim()} className={BTN_AMBER}>+ Add plan</button>
        </form>
      ) : (
        <div className="space-y-2.5">
          {!options.length ? (
            <p className="rounded-lg border border-dashed border-white/[0.08] p-3 text-sm text-zinc-500">Every unfinished episode and live session is already on this day. Create a Draft in Episode Studio or a session in Live Studio first.</p>
          ) : (
            <>
              <div>
                <label htmlFor="plan-existing" className={LABEL}>Episode or live session</label>
                <select id="plan-existing" value={pick} onChange={(e) => setPick(e.target.value)} className={`${INPUT} mt-1`}>
                  <option value="">Choose one...</option>
                  {options.map((o) => <option key={o.key} value={o.key}>{o.label}{o.date ? ` (now ${o.date})` : ''}</option>)}
                </select>
              </div>
              {picked?.date && <p className="text-[13px] text-[#F4A5BE]">This moves it from {prettyDate(picked.date)} to {prettyDate(date)}.</p>}
              <button type="button" disabled={!pick} onClick={() => { onAddExisting(pick); setPick(''); }} className={BTN_AMBER}>Schedule on this date</button>
            </>
          )}
        </div>
      )}
    </Panel>
  );
}

function QueueRow({ row, allItems, today, onSchedule }) {
  const isLive = row.type === 'live';
  return (
    <li className="rounded-xl border border-white/[0.06] bg-[#09090B] p-3">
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
                className="vs-spring inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
                style={on ? { borderColor: `${f.hex}40`, backgroundColor: `${f.hex}1A`, color: f.hex } : { borderColor: 'rgba(255,255,255,0.08)', color: '#A1A1AA' }}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: on ? f.hex : '#52525B' }} aria-hidden="true" />
                {f.label}
              </button>
            );
          })
        )}
      </div>
    </li>
  );
}

export default function ScheduleTab({ episodes, sessions, plans, onPlans, prefs, onPrefs, onEpisodeFields, onSessionUpdate, onPickIdea, notify }) {
  const today = todayYmd();
  const [view, setView] = useState(() => ({ year: parseYmd(today).getFullYear(), month: parseYmd(today).getMonth() }));
  const [selected, setSelected] = useState(''); // YYYY-MM-DD of the open "Plan for" panel
  const [editingKey, setEditingKey] = useState('');
  const [undo, setUndo] = useState(null); // last deleted standalone plan
  const panelRef = useRef(null);
  const undoTimer = useRef(null);
  const items = useMemo(() => scheduledItems(episodes, sessions, plans), [episodes, sessions, plans]);
  const queue = useMemo(() => batchQueue(episodes, sessions, today), [episodes, sessions, today]);
  const runway = useMemo(() => contentRunway(episodes, items, prefs.perWeek, today), [episodes, items, prefs.perWeek, today]);

  useEffect(() => () => clearTimeout(undoTimer.current), []);

  // On a narrow screen the panel sits below the calendar: bring it into view when a date is picked.
  useEffect(() => {
    if (!selected || !panelRef.current || window.matchMedia('(min-width: 1024px)').matches) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    panelRef.current.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  }, [selected]);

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
      notify('saved', `"${row.title}" scheduled for ${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}.`);
    }
  };

  const selectDate = (date) => {
    setSelected(date);
    setEditingKey('');
    const d = parseYmd(date);
    if (d.getMonth() !== view.month || d.getFullYear() !== view.year) setView({ year: d.getFullYear(), month: d.getMonth() });
  };
  const editItem = (item) => {
    selectDate(item.date);
    setEditingKey(item.key);
  };

  const addExisting = (key) => {
    const [type, id] = key.split(':');
    if (type === 'live') {
      const s = sessions.find((x) => x.id === id);
      if (s) schedule({ type: 'live', id, title: s.title }, { date: selected });
    } else {
      const e = episodes.find((x) => x.id === id);
      if (e) schedule({ type: 'episode', id, title: e.title.trim() || 'Untitled episode' }, { date: selected });
    }
  };
  const addNew = (input) => {
    const r = addPlan(plans, input);
    if (!r.plan) return;
    onPlans(r.list);
    notify('created', `Plan "${r.plan.title}" added to ${prettyDate(r.plan.date)}.`);
  };
  const saveItem = (item, { title, date, format }) => {
    if (item.type === 'plan') onPlans(updatePlan(plans, item.id, { title, date, format }));
    else if (item.type === 'live') onSessionUpdate(item.id, { title, date });
    else {
      const ep = episodes.find((e) => e.id === item.id);
      if (ep) onEpisodeFields(item.id, { title, schedule: normalizeSchedule({ ...ep.schedule, date, format }) });
    }
    setEditingKey('');
    if (date !== selected) selectDate(date);
    notify('saved', `Saved "${title}".`);
  };
  const deleteItem = (item) => {
    setEditingKey('');
    if (item.type === 'plan') {
      const plan = plans.find((p) => p.id === item.id);
      onPlans(removePlan(plans, item.id));
      clearTimeout(undoTimer.current);
      setUndo(plan || null);
      undoTimer.current = setTimeout(() => setUndo(null), 9000);
      notify('deleted', `Plan "${plan?.title || item.title}" deleted.`);
    } else {
      schedule(item, { date: '' });
      notify('deleted', `"${item.title}" removed from the calendar. The ${item.type === 'live' ? 'live session' : 'episode'} itself is kept.`);
    }
  };
  const undoDelete = () => {
    if (!undo) return;
    onPlans([...plans, undo]);
    setUndo(null);
  };

  return (
    <section className={GRID_60_40} aria-label="Release schedule">
      <div className="min-w-0 space-y-3.5">
        <Calendar view={view} setView={setView} items={items} today={today} selected={selected} onSelect={selectDate} onEditItem={editItem} />
      </div>

      <div className="min-w-0 space-y-3.5">
        {undo && (
          <div role="status" className={`${CARD} flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm text-zinc-300`}>
            <span className="min-w-0 flex-1 truncate">Plan "{undo.title}" deleted.</span>
            <button type="button" onClick={undoDelete} className={BTN_SMALL}>Undo</button>
          </div>
        )}
        <div ref={panelRef} className="scroll-mt-20">
          {selected ? (
            <DatePlanPanel
              key={selected}
              date={selected}
              items={items}
              episodes={episodes}
              sessions={sessions}
              editingKey={editingKey}
              setEditingKey={setEditingKey}
              onClose={() => { setSelected(''); setEditingKey(''); }}
              onAddExisting={addExisting}
              onAddNew={addNew}
              onSaveItem={saveItem}
              onDeleteItem={deleteItem}
            />
          ) : (
            <div className={`${CARD} px-4 py-3 text-[13px] text-zinc-400`}>
              <span className="font-medium text-[#F0789E]">Tip:</span> click any date on the calendar to add a plan for that day. Click a colored badge to edit or delete it.
            </div>
          )}
        </div>
        <Panel
          title="Content runway"
          hint="How far ahead the channel is stocked"
          action={
            onPickIdea && (
              <button
                type="button"
                onClick={onPickIdea}
                title="Pick a saved idea from the Idea Vault to turn into a Draft episode"
                className={`${BTN_SMALL} !border-white/[0.12] !text-[#FAFAFA] hover:!border-[#F0789E]/45`}
              >
                + From Idea
              </button>
            )
          }
        >
          <p className="text-[15px] font-semibold text-[#FAFAFA]" aria-live="polite">{runway.text}</p>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
            <Stat label="Ready to Record" value={runway.ready} />
            <Stat label="In Production" value={runway.inProduction} />
            <Stat label="Drafts" value={runway.drafts} />
            <Stat label="Buffer" value={`~${runway.bufferWeeks}w`} sub="at your pace" />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-zinc-400">
            <label htmlFor="uploads-per-week">Upload pace</label>
            <select id="uploads-per-week" value={prefs.perWeek} onChange={(e) => onPrefs({ perWeek: Number(e.target.value) })} className="rounded-lg border border-white/[0.08] bg-[#18181D] px-2 py-1 text-[13px] text-zinc-200 focus:border-[#F0789E]/55 focus:outline-none">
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
          Dates live on each episode and live session, and standalone plans are saved in this workspace, so all of them are included in the Full Workspace Backup. Past weeks are never flagged; only the current and upcoming weeks get an Upload gap badge.
        </div>
      </div>
    </section>
  );
}

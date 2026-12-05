import { useState } from 'react';
import { SWIPE_TROPES, groupByTrope } from '../core/swipeFile.js';
import { BTN_AMBER, CopyButton, GRID_60_40, INPUT, Panel, Pill, STICKY_COL } from './ui.jsx';

// Dashboard > Swipe File (60% / 40%): winning titles, 30-second open-loop hooks and 3-layer thumbnail formulas by trope.
//   Left   entries grouped by trope with a trope filter and copy buttons
//   Right  manual "+ Add to Swipe File" form (sticky)
// Props: items, onAdd(fields) -> true | false (duplicate), onDelete(id), notify

const EMPTY = { trope: SWIPE_TROPES[0], title: '', hook: '', topTag: '', mainHook: '', bottomTag: '', note: '' };

function Entry({ s, onDelete, notify }) {
  const layers = [s.thumbnail.topTag, s.thumbnail.mainHook, s.thumbnail.bottomTag].filter(Boolean);
  return (
    <li className="rounded-xl border border-[#27272a] bg-[#09090b] p-3">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          {s.title && <p className="text-sm font-semibold text-zinc-100">{s.title}</p>}
          {s.hook && <p className="mt-1 text-[13px] leading-relaxed text-zinc-300"><span className="font-medium text-amber-300">Hook · </span>{s.hook}</p>}
          {layers.length > 0 && (
            <p className="mt-1 flex flex-wrap items-center gap-1 text-[13px] text-zinc-300">
              <span className="font-medium text-amber-300">Thumbnail · </span>
              {layers.map((l, i) => <span key={i} className="rounded border border-[#27272a] px-1.5 py-px">{l}</span>)}
            </p>
          )}
          {s.note && <p className="mt-1 text-xs text-zinc-500">{s.note}</p>}
        </div>
        <button type="button" onClick={() => onDelete(s.id)} aria-label={`Delete swipe entry ${s.title || s.hook.slice(0, 30)}`} className="rounded-md px-2 py-1 text-zinc-500 hover:text-rose-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">
          <span aria-hidden="true">✕</span>
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {s.source === 'analytics' && <Pill tone="ok">From Analytics</Pill>}
        {s.views != null && <Pill>{s.views.toLocaleString()} views</Pill>}
        {s.hookRetention != null && <Pill tone={s.hookRetention >= 65 ? 'ok' : 'idle'}>{Math.round(s.hookRetention)}% @30s</Pill>}
        <span className="ml-auto flex flex-wrap gap-1.5">
          {s.title && <CopyButton value={s.title} label="Copy title" notify={notify} />}
          {s.hook && <CopyButton value={s.hook} label="Copy hook" notify={notify} />}
          {layers.length > 0 && <CopyButton value={layers.join(' / ')} label="Copy formula" notify={notify} />}
        </span>
      </div>
    </li>
  );
}

export default function SwipeFileTab({ items, onAdd, onDelete, notify }) {
  const [form, setForm] = useState(EMPTY);
  const [filter, setFilter] = useState('all');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const groups = groupByTrope(items);
  const shown = SWIPE_TROPES.filter((t) => (filter === 'all' || filter === t) && groups[t].length);

  const submit = (e) => {
    e.preventDefault();
    const ok = onAdd({ trope: form.trope, title: form.title, hook: form.hook, thumbnail: { topTag: form.topTag, mainHook: form.mainHook, bottomTag: form.bottomTag }, note: form.note });
    if (ok === 'empty') return notify('warn', 'Fill at least a title, a hook or one thumbnail layer.');
    if (ok === 'duplicate') return notify('warn', 'This entry is already in the Swipe File.');
    setForm((f) => ({ ...EMPTY, trope: f.trope }));
  };
  const canAdd = [form.title, form.hook, form.topTag, form.mainHook, form.bottomTag].some((v) => v.trim());

  return (
    <section className={GRID_60_40} aria-label="Swipe file">
      <div className="min-w-0 space-y-3.5">
        <Panel
          title="Winning hooks & titles"
          hint={`${items.length} saved`}
          action={
            <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by trope" className="rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-1 text-[13px] text-zinc-200 focus:border-amber-500/60 focus:outline-none">
              <option value="all">All tropes</option>
              {SWIPE_TROPES.map((t) => <option key={t} value={t}>{t} ({groups[t].length})</option>)}
            </select>
          }
        >
          {!items.length ? (
            <p className="text-sm text-zinc-500">Nothing saved yet. Add one with the form, or press + Save to Swipe File on a video in Dashboard &gt; Analytics.</p>
          ) : !shown.length ? (
            <p className="text-sm text-zinc-500">No entries for this trope yet.</p>
          ) : (
            <div className="space-y-4">
              {shown.map((t) => (
                <div key={t}>
                  <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">{t} <span className="text-zinc-600">· {groups[t].length}</span></h4>
                  <ul className="space-y-2">{groups[t].map((s) => <Entry key={s.id} s={s} onDelete={onDelete} notify={notify} />)}</ul>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <aside className={STICKY_COL} aria-label="Add to swipe file">
        <Panel title="+ Add to Swipe File" hint="Title, hook and thumbnail layers are all optional, but add at least one.">
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label htmlFor="sw-trope" className="text-sm font-medium text-zinc-200">Trope</label>
              <select id="sw-trope" value={form.trope} onChange={set('trope')} className={`${INPUT} mt-1`}>{SWIPE_TROPES.map((t) => <option key={t}>{t}</option>)}</select>
            </div>
            <div>
              <label htmlFor="sw-title" className="text-sm font-medium text-zinc-200">Winning YouTube title</label>
              <input id="sw-title" value={form.title} onChange={set('title')} maxLength={200} className={`${INPUT} mt-1`} />
            </div>
            <div>
              <label htmlFor="sw-hook" className="text-sm font-medium text-zinc-200">30-second open-loop hook</label>
              <textarea id="sw-hook" value={form.hook} onChange={set('hook')} rows={3} maxLength={900} placeholder="Kalimat pembuka yang bikin penasaran..." className={`${INPUT} mt-1 resize-y`} />
            </div>
            <fieldset>
              <legend className="text-sm font-medium text-zinc-200">3-layer thumbnail formula</legend>
              <div className="mt-1 grid gap-2">
                <input aria-label="Top tag" value={form.topTag} onChange={set('topTag')} placeholder="Top tag, e.g. Romance Comedy / POV" maxLength={80} className={INPUT} />
                <input aria-label="Main hook" value={form.mainHook} onChange={set('mainHook')} placeholder="Main hook, 6 words or fewer" maxLength={80} className={INPUT} />
                <input aria-label="Bottom tag" value={form.bottomTag} onChange={set('bottomTag')} placeholder="Bottom tag, e.g. [Slice of Life]" maxLength={80} className={INPUT} />
              </div>
            </fieldset>
            <div>
              <label htmlFor="sw-note" className="text-sm font-medium text-zinc-200">Note <span className="font-normal text-zinc-500">(optional)</span></label>
              <input id="sw-note" value={form.note} onChange={set('note')} maxLength={200} className={`${INPUT} mt-1`} />
            </div>
            <button type="submit" disabled={!canAdd} className={`${BTN_AMBER} w-full`}>+ Add to Swipe File</button>
          </form>
        </Panel>
      </aside>
    </section>
  );
}

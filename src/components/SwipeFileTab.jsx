import { useState } from 'react';
import { SWIPE_CATEGORIES, SWIPE_TROPES, groupByCategory } from '../core/swipeFile.js';
import { BTN_AMBER, CopyButton, GRID_60_40, INPUT, Panel, Pill, STICKY_COL } from './ui.jsx';

// Dashboard > Hook & Title Bank (60% / 40%). Formerly "Swipe File".
// Your personal vault of high-performing video titles, 30s opening hooks and thumbnail text formulas, ready to reuse.
//   Left   entries grouped by category (Title Formula / 30s Hook / Thumbnail Text), then by trope, with category + trope filters
//   Right  "+ Add to Hook Bank" form (sticky). The fields shown follow the chosen category.
// Props: items, onAdd(fields) -> true | 'empty' | 'duplicate', onDelete(id), notify

const EMPTY = { category: SWIPE_CATEGORIES[0], trope: SWIPE_TROPES[0], title: '', hook: '', topTag: '', mainHook: '', bottomTag: '', note: '' };
const CAT_HINT = {
  'Title Formula': 'A YouTube title that worked, or a fill-in-the-blank title pattern.',
  '30s Hook': 'The first 30 seconds of the script: an open loop that makes people stay.',
  'Thumbnail Text': 'The 3 layers on the thumbnail: top tag, main hook (6 words or fewer), bottom tag.',
};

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
        <button type="button" onClick={() => onDelete(s.id)} aria-label={`Delete Hook Bank entry ${s.title || s.hook.slice(0, 30) || s.thumbnail.mainHook}`} className="rounded-md px-2 py-1 text-zinc-500 hover:text-rose-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">
          <span aria-hidden="true">✕</span>
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Pill>{s.trope}</Pill>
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
  const [catFilter, setCatFilter] = useState('all');
  const [tropeFilter, setTropeFilter] = useState('all');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const byCat = groupByCategory(items);
  const cats = SWIPE_CATEGORIES.filter((c) => (catFilter === 'all' || catFilter === c) && byCat[c].some((s) => tropeFilter === 'all' || s.trope === tropeFilter));

  const submit = (e) => {
    e.preventDefault();
    const ok = onAdd({ category: form.category, trope: form.trope, title: form.title, hook: form.hook, thumbnail: { topTag: form.topTag, mainHook: form.mainHook, bottomTag: form.bottomTag }, note: form.note });
    if (ok === 'empty') return notify('warn', 'Fill in the field for this category first.');
    if (ok === 'duplicate') return notify('warn', 'This entry is already in the Hook Bank.');
    setForm((f) => ({ ...EMPTY, category: f.category, trope: f.trope }));
  };
  const canAdd = form.category === 'Title Formula' ? form.title.trim() : form.category === '30s Hook' ? form.hook.trim() : [form.topTag, form.mainHook, form.bottomTag].some((v) => v.trim());
  const selectCls = 'rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-1 text-[13px] text-zinc-200 focus:border-amber-500/60 focus:outline-none';

  return (
    <section className={GRID_60_40} aria-label="Hook and Title Bank">
      <div className="min-w-0 space-y-3.5">
        <Panel
          title="Hook & Title Bank"
          hint="Your personal vault of high-performing video titles, 30s opening hooks, and thumbnail text formulas ready to reuse"
          action={
            <span className="flex flex-wrap items-center gap-2">
              <select id="sw-filter-cat" name="sw-filter-cat" value={catFilter} onChange={(e) => setCatFilter(e.target.value)} aria-label="Filter by category" className={selectCls}>
                <option value="all">All categories</option>
                {SWIPE_CATEGORIES.map((c) => <option key={c} value={c}>{c} ({byCat[c].length})</option>)}
              </select>
              <select id="sw-filter-trope" name="sw-filter-trope" value={tropeFilter} onChange={(e) => setTropeFilter(e.target.value)} aria-label="Filter by trope" className={selectCls}>
                <option value="all">All tropes</option>
                {SWIPE_TROPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </span>
          }
        >
          {!items.length ? (
            <p className="text-sm text-zinc-500">The bank is empty. Add an entry with the form, or press + Save to Hook Bank on a video in Dashboard &gt; Analytics.</p>
          ) : !cats.length ? (
            <p className="text-sm text-zinc-500">No entries match these filters.</p>
          ) : (
            <div className="space-y-5">
              {cats.map((c) => (
                <div key={c}>
                  <h4 className="mb-2 flex items-baseline gap-2 text-sm font-semibold text-zinc-100">{c} <span className="text-xs font-normal text-zinc-500">{byCat[c].length} saved</span></h4>
                  <div className="space-y-3">
                    {SWIPE_TROPES.filter((t) => (tropeFilter === 'all' || tropeFilter === t) && byCat[c].some((s) => s.trope === t)).map((t) => (
                      <div key={t}>
                        <h5 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">{t}</h5>
                        <ul className="space-y-2">{byCat[c].filter((s) => s.trope === t).map((s) => <Entry key={s.id} s={s} onDelete={onDelete} notify={notify} />)}</ul>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <aside className={STICKY_COL} aria-label="Add to Hook Bank">
        <Panel title="+ Add to Hook Bank" hint={CAT_HINT[form.category]}>
          <form onSubmit={submit} className="space-y-3">
            <div role="group" aria-label="Category" className="inline-flex w-full overflow-hidden rounded-lg border border-[#27272a]">
              {SWIPE_CATEGORIES.map((c) => (
                <button key={c} type="button" aria-pressed={form.category === c} onClick={() => setForm((f) => ({ ...f, category: c }))} className={`flex-1 px-2 py-1.5 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F5A6BA]/60 ${form.category === c ? 'bg-[#1E1E26] text-[#FAFAFA] shadow-[inset_0_-2px_0_0_#F5A6BA]' : 'bg-[#09090b] text-zinc-300 hover:bg-zinc-900'}`}>
                  {c}
                </button>
              ))}
            </div>
            <div>
              <label htmlFor="sw-trope" className="text-sm font-medium text-zinc-200">Trope</label>
              <select id="sw-trope" name="sw-trope" value={form.trope} onChange={set('trope')} className={`${INPUT} mt-1`}>{SWIPE_TROPES.map((t) => <option key={t}>{t}</option>)}</select>
            </div>
            {form.category === 'Title Formula' && (
              <div>
                <label htmlFor="sw-title" className="text-sm font-medium text-zinc-200">Winning YouTube title</label>
                <input id="sw-title" name="sw-title" value={form.title} onChange={set('title')} maxLength={200} className={`${INPUT} mt-1`} />
              </div>
            )}
            {form.category === '30s Hook' && (
              <div>
                <label htmlFor="sw-hook" className="text-sm font-medium text-zinc-200">30-second open-loop hook</label>
                <textarea id="sw-hook" name="sw-hook" value={form.hook} onChange={set('hook')} rows={4} maxLength={900} placeholder="Kalimat pembuka yang bikin penasaran..." className={`${INPUT} mt-1 resize-y`} />
              </div>
            )}
            {form.category === 'Thumbnail Text' && (
              <fieldset>
                <legend className="text-sm font-medium text-zinc-200">3-layer thumbnail formula</legend>
                <div className="mt-1 grid gap-2">
                  <input id="sw-top-tag" name="sw-top-tag" aria-label="Top tag" value={form.topTag} onChange={set('topTag')} placeholder="Top tag, e.g. Romance Comedy / POV" maxLength={80} className={INPUT} />
                  <input id="sw-main-hook" name="sw-main-hook" aria-label="Main hook" value={form.mainHook} onChange={set('mainHook')} placeholder="Main hook, 6 words or fewer" maxLength={80} className={INPUT} />
                  <input id="sw-bottom-tag" name="sw-bottom-tag" aria-label="Bottom tag" value={form.bottomTag} onChange={set('bottomTag')} placeholder="Bottom tag, e.g. [Slice of Life]" maxLength={80} className={INPUT} />
                </div>
              </fieldset>
            )}
            <div>
              <label htmlFor="sw-note" className="text-sm font-medium text-zinc-200">Note <span className="font-normal text-zinc-500">(optional)</span></label>
              <input id="sw-note" name="sw-note" value={form.note} onChange={set('note')} maxLength={200} className={`${INPUT} mt-1`} />
            </div>
            <button type="submit" disabled={!canAdd} className={`${BTN_AMBER} w-full`}>+ Add to Hook Bank</button>
          </form>
        </Panel>
      </aside>
    </section>
  );
}

import { useState } from 'react';
import { withPackaging } from '../core/episodeHelpers.js';
import { SWIPE_TROPES } from '../core/swipeFile.js';
import { BTN_AMBER, BTN_SMALL, Chevron, CopyButton, INPUT, Pill } from './ui.jsx';

// Episode Studio > Packaging & SEO: collapsible "Insert from Hook Bank" drawer.
// Browse saved winning titles and thumbnail formulas by trope, adapt the wording, then insert into the active episode.
// Props: items (Hook & Title Bank), episode, patch(fn), notify

export default function SwipeInsertDrawer({ items, episode, patch, notify }) {
  const [open, setOpen] = useState(false);
  const [trope, setTrope] = useState('all');
  const [picked, setPicked] = useState(null); // { id, title, topTag, mainHook, bottomTag } editable copy
  const list = items.filter((s) => (trope === 'all' || s.trope === trope) && (s.title || s.thumbnail.mainHook || s.thumbnail.topTag || s.thumbnail.bottomTag));

  const pick = (s) => setPicked(picked?.id === s.id ? null : { id: s.id, hook: s.hook, title: s.title, ...s.thumbnail });
  const setField = (k) => (e) => setPicked((p) => ({ ...p, [k]: e.target.value }));

  const insertTitle = () => {
    if (!picked.title.trim()) return;
    patch((e) => withPackaging(e, { title: picked.title.trim() }));
    notify('ok', 'Title inserted. Edit it in Episode title above.');
  };
  const insertLayers = () => {
    const thumbnail = { topTag: picked.topTag.trim(), mainHook: picked.mainHook.trim(), bottomTag: picked.bottomTag.trim() };
    if (!Object.values(thumbnail).some(Boolean)) return;
    // Empty layers keep what the episode already has.
    patch((e) => withPackaging(e, { thumbnail: Object.fromEntries(Object.entries(thumbnail).filter(([, v]) => v)) }));
    notify('ok', 'Thumbnail layers inserted. Check them in Thumbnail text below.');
  };
  const hasLayers = picked && [picked.topTag, picked.mainHook, picked.bottomTag].some((v) => v.trim());

  return (
    <section className="rounded-xl border border-[#27272a] bg-[#121215]">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="swipe-drawer" className="flex w-full items-center gap-2 px-4 py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-500/60">
        <Chevron open={open} />
        <span className="text-[15px] font-semibold text-zinc-100">Insert from Hook Bank</span>
        <Pill>{items.length} saved</Pill>
        <span className="ml-auto text-[13px] text-zinc-500">{open ? 'Hide' : 'Browse saved titles and thumbnail text'}</span>
      </button>
      {open && (
        <div id="swipe-drawer" className="space-y-3 border-t border-[#27272a] p-4">
          {!items.length ? (
            <p className="text-sm text-zinc-500">The Hook Bank is empty. Save winners from Dashboard &gt; Analytics or add them in Dashboard &gt; Hook &amp; Title Bank.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by trope">
                {['all', ...SWIPE_TROPES].map((t) => (
                  <button key={t} type="button" aria-pressed={trope === t} onClick={() => setTrope(t)} className={`rounded-full border px-2.5 py-1 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${trope === t ? 'border-amber-500/60 bg-amber-500/10 text-amber-300' : 'border-[#27272a] text-zinc-400 hover:text-zinc-200'}`}>
                    {t === 'all' ? 'All' : t}
                  </button>
                ))}
              </div>
              {!list.length ? (
                <p className="text-sm text-zinc-500">No titles or thumbnail formulas for this trope.</p>
              ) : (
                <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
                  {list.map((s) => {
                    const on = picked?.id === s.id;
                    return (
                      <li key={s.id}>
                        <button type="button" onClick={() => pick(s)} aria-pressed={on} className={`w-full rounded-lg border px-3 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${on ? 'border-amber-500/60 bg-amber-500/5' : 'border-[#27272a] bg-[#09090b] hover:border-zinc-600'}`}>
                          <span className="block truncate text-sm text-zinc-100">{s.title || s.thumbnail.mainHook}</span>
                          <span className="block truncate text-xs text-zinc-500">{s.trope}{s.thumbnail.mainHook && s.title ? ` · ${s.thumbnail.mainHook}` : ''}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {picked && (
                <div className="space-y-2.5 rounded-lg border border-amber-500/30 bg-[#09090b] p-3">
                  <p className="text-[13px] text-zinc-400">Adapt the wording first, then insert. The saved entry is not changed.</p>
                  <div>
                    <label htmlFor="swipe-title" className="text-[13px] font-medium text-zinc-300">Title</label>
                    <input id="swipe-title" value={picked.title} onChange={setField('title')} className={`${INPUT} mt-1`} />
                  </div>
                  <div className="grid gap-2 md:grid-cols-3">
                    {[['topTag', 'Top tag'], ['mainHook', 'Main hook'], ['bottomTag', 'Bottom tag']].map(([k, label]) => (
                      <div key={k}>
                        <label htmlFor={`swipe-${k}`} className="text-[13px] font-medium text-zinc-300">{label}</label>
                        <input id={`swipe-${k}`} value={picked[k]} onChange={setField(k)} className={`${INPUT} mt-1`} />
                      </div>
                    ))}
                  </div>
                  {picked.hook && <p className="text-[13px] text-zinc-400"><span className="font-medium text-amber-300">30s hook · </span>{picked.hook}</p>}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={insertTitle} disabled={!picked.title.trim()} className={BTN_AMBER}>Insert as title</button>
                    <button type="button" onClick={insertLayers} disabled={!hasLayers} className={BTN_AMBER}>Insert 3 thumbnail layers</button>
                    {picked.hook && <CopyButton value={picked.hook} label="Copy hook" notify={notify} />}
                    <button type="button" onClick={() => setPicked(null)} className={BTN_SMALL}>Close</button>
                  </div>
                  <p className="text-[13px] text-zinc-500">Replacing: {episode.title ? `current title "${episode.title.slice(0, 60)}"` : 'the title is empty'}.</p>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

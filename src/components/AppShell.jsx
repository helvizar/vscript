import { useEffect, useState } from 'react';

// Layout pieces for the 3-pane Monochrome Pro workstation:
//   SideNav        ~220px left rail: CHANNEL HUB (all episodes) vs EPISODE STUDIO (active episode). Becomes a scroll strip on phones.
//   ContextPanel   ~320px right panel: sticky on desktop with a collapse toggle, a slide-over drawer below 1280px.

export const HUB_VIEWS = Object.freeze([
  { id: 'analytics', label: 'Analytics', hint: 'Channel stats and video connections' },
  { id: 'lore', label: 'Lore', hint: 'Character & world canon' },
  { id: 'series', label: 'Series', hint: 'Multi-part arcs' },
]);
export const STUDIO_VIEWS = Object.freeze([
  { id: 'script', label: '5-Act Script & Pacing', hint: 'Write and time the episode' },
  { id: 'packaging', label: 'Packaging & SEO', hint: 'Title, thumbnail, release text' },
  { id: 'review', label: 'Episode Review', hint: 'Retention audit' },
]);
export const isStudioView = (id) => STUDIO_VIEWS.some((v) => v.id === id);

/** True while the viewport matches the query. Safe on first render (no flash for desktop users). */
export function useMediaQuery(query) {
  const get = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false);
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return matches;
}

function NavButton({ item, active, index, onSelect }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      aria-current={active ? 'page' : undefined}
      title={item.hint}
      className={`vs-spring group flex w-full items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm font-medium active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 ${
        active
          ? 'bg-[#1E1E26] text-[#FAFAFA] shadow-[inset_2px_0_0_0_#F0789E]'
          : 'text-zinc-400 hover:bg-[#18181D] hover:text-zinc-200'
      }`}
    >
      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-xs tabular-nums ${active ? 'bg-[#F0789E]/20 text-[#F0789E]' : 'bg-[#18181D] text-zinc-400'}`}>{index}</span>
      <span className="truncate">{item.label}</span>
    </button>
  );
}

function Group({ title, caption, items, start, view, onSelect }) {
  return (
    <div>
      <p className="px-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">{title}</p>
      <p className="mb-1.5 px-3 text-xs text-zinc-500">{caption}</p>
      <div className="space-y-0.5">
        {items.map((it, i) => <NavButton key={it.id} item={it} index={start + i} active={view === it.id} onSelect={onSelect} />)}
      </div>
    </div>
  );
}

/** Props: view, onSelect(id), episodeTitle (shown under EPISODE STUDIO). */
export function SideNav({ view, onSelect, episodeTitle }) {
  return (
    <>
      <nav aria-label="Workspace" className="hidden w-[220px] shrink-0 md:block">
        <div className="sticky top-[var(--vs-header,3.5rem)] max-h-[calc(100vh-var(--vs-header,3.5rem))] space-y-6 overflow-y-auto py-6 pr-3">
          <Group title="Channel Hub" caption="All episodes" items={HUB_VIEWS} start={1} view={view} onSelect={onSelect} />
          <Group title="Episode Studio" caption={episodeTitle ? `Active: ${episodeTitle}` : 'Active episode'} items={STUDIO_VIEWS} start={4} view={view} onSelect={onSelect} />
        </div>
      </nav>

      <nav aria-label="Workspace" className="-mx-4 flex gap-1 overflow-x-auto border-b border-white/[0.06] px-4 pb-2 md:hidden">
        {[...HUB_VIEWS, ...STUDIO_VIEWS].map((it, i) => (
          <button
            key={it.id}
            type="button"
            onClick={() => onSelect(it.id)}
            aria-current={view === it.id ? 'page' : undefined}
            className={`vs-spring whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 ${
              view === it.id ? 'bg-[#1E1E26] text-[#FAFAFA] shadow-[inset_0_-2px_0_0_#F0789E]' : 'text-zinc-400'
            } ${i === HUB_VIEWS.length ? 'ml-2 border-l border-white/[0.06] pl-4' : ''}`}
          >
            {it.label}
          </button>
        ))}
      </nav>
    </>
  );
}

/**
 * Right context panel.
 * Desktop (>= 1280px): sticky column, collapses to a slim rail.
 * Below 1280px: hidden drawer that slides over the page. The toggle button lives in the top bar (PanelToggle).
 * Props: title, open, onOpenChange, drawer (true below 1280px), children
 */
export function ContextPanel({ title, open, onOpenChange, drawer, children }) {
  useEffect(() => {
    if (!drawer || !open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onOpenChange(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer, open, onOpenChange]);

  const head = (
    <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3">
      <h2 className="text-sm font-semibold text-[#FAFAFA]">{title}</h2>
      <button type="button" onClick={() => onOpenChange(false)} aria-label="Close context panel" className="vs-spring ml-auto rounded-md p-1 text-zinc-400 hover:bg-[#18181D] hover:text-[#FAFAFA] active:scale-[0.95] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">{drawer ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M9 6l6 6-6 6" />}</svg>
      </button>
    </div>
  );

  if (drawer) {
    return (
      <>
        {open && <div className="fixed inset-0 z-40 bg-black/60" onClick={() => onOpenChange(false)} aria-hidden="true" />}
        <aside aria-label={title} aria-hidden={!open} className={`vs-smooth fixed inset-y-0 right-0 z-50 flex w-[min(22rem,92vw)] flex-col border-l border-white/[0.06] bg-[#09090B] shadow-2xl ${open ? 'translate-x-0' : 'pointer-events-none translate-x-full'}`}>
          {head}
          <div className="flex-1 space-y-4 overflow-y-auto p-4">{open && children}</div>
        </aside>
      </>
    );
  }

  if (!open) {
    return (
      <aside aria-label={title} className="hidden w-9 shrink-0 xl:block">
        <div className="sticky top-[var(--vs-header,3.5rem)] py-6">
          <button type="button" onClick={() => onOpenChange(true)} aria-label={`Show ${title}`} title={`Show ${title}`} className="vs-spring rounded-lg border border-white/[0.06] bg-[#111114] p-2 text-zinc-400 hover:border-white/[0.12] hover:bg-[#18181D] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside aria-label={title} className="hidden w-[320px] shrink-0 xl:block">
      <div className="sticky top-[var(--vs-header,3.5rem)] flex max-h-[calc(100vh-var(--vs-header,3.5rem))] flex-col border-l border-white/[0.06] bg-[#09090B]">
        {head}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">{children}</div>
      </div>
    </aside>
  );
}

/** Top-bar button that opens or closes the context panel. Always visible when the view has a panel. */
export function PanelToggle({ open, onClick, label = 'Context' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={open}
      className={`vs-touch vs-spring inline-flex min-h-[2.25rem] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 ${
        open
          ? 'border-[#F0789E]/45 bg-[#1E1E26] text-[#FAFAFA]'
          : 'border-white/[0.06] bg-[#18181D] text-zinc-300 hover:border-white/[0.12] hover:bg-[#202027]'
      }`}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M15 4v16" /></svg>
      {label}
    </button>
  );
}

export function PanelSection({ title, action, children }) {
  return (
    <section className="rounded-xl border border-white/[0.06] bg-[#111114] p-3">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[13px] font-semibold uppercase tracking-wide text-zinc-400">{title}</h3>
        {action && <span className="ml-auto">{action}</span>}
      </div>
      {children}
    </section>
  );
}

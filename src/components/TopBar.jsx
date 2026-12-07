import { memo, useEffect, useRef } from 'react';
import { APP_VERSION } from '../core/version.js';
import FocusWidget from './FocusWidget.jsx';
import { Dot } from './ui.jsx';

// Top header bar: brand + version, Dashboard / Episode Studio / Live Studio switcher, Focus widget, shortcuts, status pills, settings.
// Syncs --vs-header on documentElement via ResizeObserver so sticky sidebars never collide with the header at any viewport width.

const MODES = [
  ['dashboard', 'Dashboard'],
  ['studio', 'Episode Studio'],
  ['live', 'Live Studio'],
];

const GearIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
  </svg>
);

/** Props: mode, onMode(id), gemini {tone,label}, yt {tone,label}, onSettings(), onPalette(), episodes, liveSessions, notify, focusSignal */
const TopBar = memo(function TopBar({ mode, onMode, gemini, yt, onSettings, onPalette, episodes, liveSessions, notify, focusSignal }) {
  const headerRef = useRef(null);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return undefined;
    const sync = () => {
      document.documentElement.style.setProperty('--vs-header', `${el.offsetHeight}px`);
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pill =
    'hidden xl:inline-flex items-center gap-1.5 rounded-full border border-[#27272a] bg-[#121215] px-2.5 py-1 text-[13px] text-zinc-300 transition-colors hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60';

  return (
    <header ref={headerRef} className="sticky top-0 z-30 border-b border-[#27272a] bg-[#09090b]/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-[1760px] flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3 py-2 sm:px-4">
        <div className="flex shrink-0 items-center gap-1.5">
          <h1 className="text-base font-semibold tracking-tight text-amber-400 sm:text-lg">VScript</h1>
          <span className="hidden rounded-md border border-[#27272a] bg-[#121215] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-zinc-500 sm:inline-block" title="Version">
            v{APP_VERSION}
          </span>
        </div>

        <div role="group" aria-label="Workspace mode" className="inline-flex shrink-0 overflow-hidden rounded-lg border border-[#27272a]">
          {MODES.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              onClick={() => onMode(id)}
              className={`whitespace-nowrap px-2.5 py-1 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-300 xl:px-3.5 xl:py-1.5 xl:text-sm ${
                mode === id ? 'bg-amber-500 text-zinc-950' : 'bg-[#121215] text-zinc-300 hover:bg-zinc-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          <FocusWidget episodes={episodes} liveSessions={liveSessions} notify={notify} startSignal={focusSignal} />
          <button
            type="button"
            onClick={onPalette}
            aria-label="Open command palette and keyboard shortcuts (Ctrl+K)"
            aria-keyshortcuts="Control+K Meta+K"
            title="Command palette and keyboard shortcuts (Ctrl+K)"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#27272a] bg-[#121215] px-2.5 py-1 text-[12px] font-medium text-zinc-200 transition-all duration-150 active:scale-[0.97] hover:border-amber-500/50 hover:text-amber-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 xl:px-3 xl:text-[13px]"
          >
            <span className="hidden 2xl:inline">Shortcuts</span>
            <span className="font-mono text-zinc-400">Ctrl+K</span>
          </button>

          {/* Compact status dots below xl so 1024px-1279px stays single-row without clipping */}
          <button
            type="button"
            onClick={onSettings}
            title={`Gemini: ${gemini.label} · YouTube: ${yt.label}. Click to open Settings`}
            aria-label={`Gemini: ${gemini.label}. YouTube: ${yt.label}. Open settings`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#27272a] bg-[#121215] px-2 py-1 text-xs text-zinc-300 transition-colors hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 xl:hidden"
          >
            <Dot tone={gemini.tone} />
            <Dot tone={yt.tone} />
          </button>

          <button type="button" onClick={onSettings} className={pill} aria-label={`Gemini model: ${gemini.label}. Open settings`}>
            <Dot tone={gemini.tone} />
            <span className="max-w-[9.5rem] truncate">{gemini.label}</span>
          </button>
          <button type="button" onClick={onSettings} className={pill} aria-label={`YouTube: ${yt.label}. Open settings`}>
            <Dot tone={yt.tone} />
            <span className="max-w-[8rem] truncate">{yt.label}</span>
          </button>
          <button
            type="button"
            onClick={onSettings}
            aria-label="Settings"
            title="Settings"
            className="vs-touch inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#27272a] bg-[#121215] text-zinc-400 transition-all duration-150 active:scale-[0.97] hover:border-zinc-600 hover:text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
          >
            <GearIcon />
          </button>
        </div>
      </div>
    </header>
  );
});

export default TopBar;

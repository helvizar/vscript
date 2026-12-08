import { memo, useEffect, useRef } from 'react';
import { APP_VERSION } from '../core/version.js';
import BrandMark from './BrandMark.jsx';
import FocusWidget from './FocusWidget.jsx';
import { Dot } from './ui.jsx';

// Top header bar: VScript brand mark + version, Dashboard / Episode Studio / Live Studio switcher,
// Focus widget, shortcuts, explicit AI & YT status badges (< xl) / full pills (>= xl), settings.
// Syncs --vs-header on documentElement via ResizeObserver so sticky sidebars never collide with the header.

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
    'vs-spring hidden xl:inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#18181D] px-2.5 py-1 text-[13px] text-zinc-200 hover:border-white/[0.14] hover:bg-[#202027] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60';
  const compactBadge =
    'vs-spring inline-flex shrink-0 items-center gap-1 rounded-md border border-white/[0.08] bg-[#18181D] px-1.5 py-1 text-[11px] font-semibold tracking-wide text-zinc-200 hover:border-white/[0.14] hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 xl:hidden';

  return (
    <header ref={headerRef} className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#09090B]/95 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-[1760px] flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3 py-1.5 sm:px-4">
        <div className="flex shrink-0 items-center gap-2">
          <BrandMark size={26} />
          <h1 className="text-base font-semibold tracking-tight text-[#FAFAFA] sm:text-[17px]">VScript</h1>
          <span
            className="hidden rounded-md border border-white/[0.08] bg-[#18181D] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-zinc-300 sm:inline-block"
            title={`VScript v${APP_VERSION}`}
          >
            v{APP_VERSION}
          </span>
        </div>

        <div
          role="group"
          aria-label="Workspace mode"
          className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-white/[0.06] bg-[#111114] p-0.5"
        >
          {MODES.map(([id, label]) => {
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => onMode(id)}
                className={`vs-spring inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-[13px] font-medium active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 xl:px-3 xl:py-1.5 xl:text-sm ${
                  active
                    ? 'bg-[#1E1E26] text-[#FAFAFA] shadow-[inset_0_-1.5px_0_0_#F0789E]'
                    : 'text-zinc-400 hover:bg-[#18181D] hover:text-zinc-200'
                }`}
              >
                {active && <span className="h-1.5 w-1.5 rounded-full bg-[#F0789E]" aria-hidden="true" />}
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          <FocusWidget episodes={episodes} liveSessions={liveSessions} notify={notify} startSignal={focusSignal} />
          <button
            type="button"
            onClick={onPalette}
            aria-label="Open command palette and keyboard shortcuts (Ctrl+K)"
            aria-keyshortcuts="Control+K Meta+K"
            title="Command palette and keyboard shortcuts (Ctrl+K)"
            className="vs-spring inline-flex shrink-0 items-center gap-1 rounded-full border border-white/[0.08] bg-[#18181D] px-2.5 py-1 text-[12px] font-medium text-zinc-200 hover:border-[#F0789E]/50 hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 xl:px-3 xl:text-[13px]"
          >
            <span className="hidden 2xl:inline">Shortcuts</span>
            <span className="font-mono text-zinc-300">Ctrl+K</span>
          </button>

          {/* Clear labeled AI & YT status badges below xl (replaces the old 2-dot pill that looked like a toggle switch) */}
          {(() => {
            const safeAiLabel = /hydrogen|neon|carbon|argon|gemini-3\.[78]-flash/i.test(gemini.label || '')
              ? String(gemini.label || '').replace(/[^\s·]*(?:hydrogen|neon|carbon|argon|gemini-3\.[78]-flash)[^\s·]*/gi, 'gemini-2.5-flash')
              : gemini.label;
            const safeAiTooltip = /hydrogen|neon|carbon|argon|gemini-3\.[78]-flash/i.test(gemini.tooltip || '')
              ? `Gemini AI: ${safeAiLabel} · Click to open Settings`
              : gemini.tooltip || `Gemini AI: ${safeAiLabel} · Click to open Settings`;
            return (
              <>
                <button
                  type="button"
                  onClick={onSettings}
                  title={safeAiTooltip}
                  aria-label={`Gemini AI status: ${safeAiLabel}. Click to open settings`}
                  className={compactBadge}
                >
                  <Dot tone={gemini.tone} />
                  <span>AI</span>
                </button>
                <button
                  type="button"
                  onClick={onSettings}
                  title={`YouTube: ${yt.label} · Click to open Settings`}
                  aria-label={`YouTube status: ${yt.label}. Click to open settings`}
                  className={compactBadge}
                >
                  <Dot tone={yt.tone} />
                  <span>YT</span>
                </button>

                <button
                  type="button"
                  onClick={onSettings}
                  title={safeAiTooltip}
                  className={pill}
                  aria-label={`Gemini model: ${safeAiLabel}. Open settings`}
                >
                  <Dot tone={gemini.tone} />
                  <span className="max-w-[10.5rem] truncate">{safeAiLabel}</span>
                </button>
              </>
            );
          })()}
          <button type="button" onClick={onSettings} title={`YouTube: ${yt.label} · Click to open Settings`} className={pill} aria-label={`YouTube: ${yt.label}. Open settings`}>
            <Dot tone={yt.tone} />
            <span className="max-w-[8rem] truncate">{yt.label}</span>
          </button>
          <button
            type="button"
            onClick={onSettings}
            aria-label="Settings"
            title="Open Settings"
            className="vs-touch vs-spring inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#18181D] text-zinc-300 hover:border-white/[0.14] hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
          >
            <GearIcon />
          </button>
        </div>
      </div>
    </header>
  );
});

export default TopBar;

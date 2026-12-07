import { memo } from 'react';
import { APP_VERSION } from '../core/version.js';
import FocusWidget from './FocusWidget.jsx';
import { Dot } from './ui.jsx';

// Top header bar: brand + version, Dashboard / Episode Studio / Live Studio switcher, status pills, settings.

const MODES = [
  ['dashboard', 'Dashboard'],
  ['studio', 'Episode Studio'],
  ['live', 'Live Studio'],
];

const GearIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
  </svg>
);

/** Props: mode, onMode(id), gemini {tone,label}, yt {tone,label}, onSettings(), onPalette(), episodes, liveSessions, notify, focusSignal */
const TopBar = memo(function TopBar({ mode, onMode, gemini, yt, onSettings, onPalette, episodes, liveSessions, notify, focusSignal }) {
  const pill = 'hidden items-center gap-1.5 rounded-full border border-[#27272a] bg-[#121215] px-2.5 py-1 text-[13px] text-zinc-300 transition-colors hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60';
  return (
    <header className="sticky top-0 z-30 border-b border-[#27272a] bg-[#09090b]/90 backdrop-blur">
      <div className="mx-auto flex w-[96%] max-w-[1760px] flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-semibold tracking-tight text-amber-400">VScript</h1>
          <span className="rounded-md border border-[#27272a] bg-[#121215] px-1.5 py-0.5 text-xs font-medium tabular-nums text-zinc-500" title="Version">v{APP_VERSION}</span>
        </div>

        <div role="group" aria-label="Workspace mode" className="inline-flex overflow-hidden rounded-lg border border-[#27272a]">
          {MODES.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              onClick={() => onMode(id)}
              className={`px-3.5 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-300 ${
                mode === id ? 'bg-amber-500 text-zinc-950' : 'bg-[#121215] text-zinc-300 hover:bg-zinc-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <FocusWidget episodes={episodes} liveSessions={liveSessions} notify={notify} startSignal={focusSignal} />
          <button
            type="button"
            onClick={onPalette}
            aria-label="Open command palette and keyboard shortcuts (Ctrl+K)"
            aria-keyshortcuts="Control+K Meta+K"
            title="Command palette and keyboard shortcuts"
            className="inline-flex items-center gap-1.5 rounded-full border border-[#27272a] bg-[#121215] px-3 py-1 text-[13px] font-medium text-zinc-200 transition-colors hover:border-amber-500/50 hover:text-amber-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
          >
            Shortcuts <span className="font-mono text-zinc-500">(Ctrl+K)</span>
          </button>
          <button type="button" onClick={onSettings} className={`${pill} sm:flex`} aria-label={`Gemini model: ${gemini.label}. Open settings`}>
            <Dot tone={gemini.tone} />
            <span className="max-w-[11rem] truncate">{gemini.label}</span>
          </button>
          <button type="button" onClick={onSettings} className={`${pill} md:flex`} aria-label={`YouTube: ${yt.label}. Open settings`}>
            <Dot tone={yt.tone} />
            <span className="max-w-[9rem] truncate">{yt.label}</span>
          </button>
          <button
            type="button"
            onClick={onSettings}
            aria-label="Settings"
            title="Settings"
            className="vs-touch inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#27272a] bg-[#121215] text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
          >
            <GearIcon />
          </button>
        </div>
      </div>
    </header>
  );
});

export default TopBar;

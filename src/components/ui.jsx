import { useCallback, useRef, useState } from 'react';

// Shared dark-workstation pieces. Compact density: p-4 cards, gap-3.5 / gap-4 grids.

export const CARD = 'rounded-xl border border-[#27272a] bg-[#121215]';
export const INPUT =
  'w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 ' +
  'focus:border-amber-500/60 focus:outline-none focus:ring-1 focus:ring-amber-500/40';
export const BTN =
  'vs-touch inline-flex min-h-[2.25rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';
export const BTN_SMALL =
  'rounded-md border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-[13px] font-medium text-zinc-300 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';
export const BTN_AMBER =
  'vs-touch inline-flex min-h-[2.25rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-500 px-3.5 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-60';

/** 65 / 35 workstation grid. The right column is sticky below the top bar on desktop. */
export const GRID_65_35 = 'grid items-start gap-4 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]';
export const GRID_60_40 = 'grid items-start gap-4 lg:grid-cols-[minmax(0,60fr)_minmax(0,40fr)]';
export const GRID_50_50 = 'grid items-start gap-4 lg:grid-cols-2';
export const STICKY_COL = 'min-w-0 space-y-3.5 lg:sticky lg:top-[calc(var(--vs-header,3.25rem)+0.75rem)] lg:max-h-[calc(100vh-var(--vs-header,3.25rem)-1.5rem)] lg:overflow-y-auto lg:pr-0.5';

const DOT_TONES = { ok: 'bg-emerald-400', warn: 'bg-amber-400', bad: 'bg-rose-400', idle: 'bg-zinc-600' };
export const Dot = ({ tone }) => <span className={`h-2 w-2 shrink-0 rounded-full ${DOT_TONES[tone]}`} aria-hidden="true" />;

export const segmentCls = (active) =>
  `px-3 py-2 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-40 ${
    active ? 'bg-amber-500 text-zinc-950' : 'bg-[#09090b] text-zinc-300 hover:bg-zinc-900'
  }`;

const TONE_BADGE = {
  ok: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  warn: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
  bad: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
  idle: 'border-zinc-700 bg-zinc-800/50 text-zinc-400',
};
export const Pill = ({ tone = 'idle', children, title }) => (
  <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums ${TONE_BADGE[tone]}`}>
    {children}
  </span>
);

export const Chevron = ({ open }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-zinc-500 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true">
    <path d="M9 6l6 6-6 6" />
  </svg>
);

/** Compact titled card. */
export function Panel({ title, hint, action, children, className = '' }) {
  return (
    <section className={`${CARD} min-w-0 p-4 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-semibold text-zinc-100">{title}</h3>
            {hint && <p className="mt-0.5 text-[13px] text-zinc-500">{hint}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function useCopy(notify) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  const copy = useCallback(
    async (value) => {
      try {
        await navigator.clipboard.writeText(String(value));
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1500);
      } catch {
        notify?.('error', 'Could not copy. Select the text and copy it by hand.');
      }
    },
    [notify]
  );
  return [copied, copy];
}

export function CopyButton({ value, label = 'Copy', notify }) {
  const [copied, copy] = useCopy(notify);
  const empty = !value || !String(value).trim();
  return (
    <button type="button" onClick={() => copy(value)} disabled={empty} className={BTN_SMALL}>
      {copied ? 'Copied' : label}
    </button>
  );
}

/** A labelled box with its text and a 1-click Copy button. */
export function CopyBox({ label, value, notify, hint, mono = false }) {
  const empty = !value || !String(value).trim();
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-zinc-200">{label}</span>
        <CopyButton value={value} notify={notify} />
      </div>
      <pre className={`mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-[#27272a] bg-[#09090b] p-2.5 ${mono ? 'font-mono text-[13px]' : 'font-sans text-sm'} ${empty ? 'text-zinc-600' : 'text-zinc-300'}`}>
        {empty ? 'Empty' : value}
      </pre>
      {hint && <p className="mt-1 text-[13px] text-zinc-500">{hint}</p>}
    </div>
  );
}

/** Which model wrote an AI result. `Offline` when no model answered; `Fallback` when another model stepped in. */
export function ModelBadge({ modelUsed, fellBack }) {
  const base = 'rounded border px-1.5 py-0.5 text-[13px]';
  if (!modelUsed) return <span className={`${base} border-zinc-700 text-zinc-400`}>Offline</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`${base} border-[#27272a] text-zinc-500`}>Model: {modelUsed.replace('models/', '')}</span>
      {fellBack && <span className={`${base} border-amber-500/30 text-amber-400`}>Fallback</span>}
    </span>
  );
}

export const Stat = ({ label, value, sub }) => (
  <div className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2">
    <p className="text-xs text-zinc-500">{label}</p>
    <p className="mt-0.5 text-xl font-semibold leading-tight tabular-nums text-zinc-100">{value}</p>
    {sub && <p className="text-xs text-zinc-500">{sub}</p>}
  </div>
);

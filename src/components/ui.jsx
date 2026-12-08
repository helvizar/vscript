import { useCallback, useRef, useState } from 'react';

// Shared Monochrome Pro + Refined Rose workstation primitives (v1.11.1).
// Surfaces: canvas #09090B, elevated panel #111114, interactive/input #18181D (hover #202027), quiet active nav #1E1E26.
// Primary CTA: Crisp White (#FAFAFA, hover #E4E4E7, active #D4D4D8) with Matte Obsidian (#09090B) font-semibold text.
// Disabled buttons: neutral dark grey (#16161B) with #52525B text and subtle hairline border — never faded pink/white.

const DISABLED_BTN =
  'disabled:cursor-not-allowed disabled:border disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100 disabled:hover:border-white/[0.06] disabled:hover:bg-[#16161B] disabled:hover:text-[#52525B] disabled:active:scale-100';

export const CARD = 'rounded-xl border border-white/[0.06] bg-[#111114]';
export const INPUT =
  'w-full rounded-lg border border-white/[0.06] bg-[#18181D] px-3 py-2 text-sm text-[#FAFAFA] placeholder:text-zinc-500 vs-smooth ' +
  'hover:border-white/[0.12] hover:bg-[#202027] focus:border-[#F0789E]/55 focus:bg-[#18181D] focus:outline-none focus:ring-1 focus:ring-[#F0789E]/35';
export const BTN =
  'vs-touch vs-spring inline-flex min-h-[2.25rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.06] bg-[#18181D] px-3 py-2 text-sm font-medium text-zinc-200 ' +
  'hover:border-white/[0.12] hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/55 ' +
  DISABLED_BTN;
export const BTN_SMALL =
  'vs-spring rounded-md border border-white/[0.06] bg-[#18181D] px-2.5 py-1 text-[13px] font-medium text-zinc-200 ' +
  'hover:border-white/[0.12] hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/55 ' +
  DISABLED_BTN;
export const BTN_AMBER =
  'vs-touch vs-spring inline-flex min-h-[2.25rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-transparent bg-[#FAFAFA] px-3.5 py-2 text-sm font-semibold text-[#09090B] shadow-[0_1px_2px_rgba(0,0,0,0.35)] ' +
  'hover:bg-[#E4E4E7] active:bg-[#D4D4D8] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/70 ' +
  DISABLED_BTN;
export const BTN_DANGER =
  'vs-touch vs-spring inline-flex min-h-[2.25rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#FB7185]/40 bg-[#E11D48]/15 px-3 py-2 text-sm font-semibold text-[#FB7185] ' +
  'hover:border-[#FB7185]/60 hover:bg-[#E11D48] hover:text-white active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FB7185]/60 ' +
  DISABLED_BTN;

/** 65 / 35 workstation grid. The right column is sticky below the top bar on desktop. */
export const GRID_65_35 = 'grid items-start gap-4 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]';
export const GRID_60_40 = 'grid items-start gap-4 lg:grid-cols-[minmax(0,60fr)_minmax(0,40fr)]';
export const GRID_50_50 = 'grid items-start gap-4 lg:grid-cols-2';
export const STICKY_COL = 'min-w-0 space-y-3 lg:sticky lg:top-[calc(var(--vs-header,3.25rem)+0.75rem)] lg:max-h-[calc(100vh-var(--vs-header,3.25rem)-1.5rem)] lg:overflow-y-auto lg:pr-0.5';

const DOT_TONES = {
  ok: 'bg-[#34D399]',
  warn: 'bg-[#D4A359]',
  bad: 'bg-[#FB7185]',
  sakura: 'bg-[#F0789E]',
  idle: 'bg-zinc-500',
};
export const Dot = ({ tone = 'idle' }) => <span className={`h-2 w-2 shrink-0 rounded-full ${DOT_TONES[tone] || DOT_TONES.idle}`} aria-hidden="true" />;

export const segmentCls = (active) =>
  `vs-spring px-3 py-2 text-sm font-medium active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/55 disabled:cursor-not-allowed disabled:bg-[#16161B] disabled:text-[#52525B] disabled:opacity-100 ${
    active
      ? 'bg-[#1E1E26] text-[#FAFAFA] shadow-[inset_0_-2px_0_0_#F0789E]'
      : 'bg-[#111114] text-zinc-400 hover:bg-[#18181D] hover:text-zinc-200'
  }`;

const TONE_BADGE = {
  ok: 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]',
  warn: 'border-[#D4A359]/30 bg-[#D4A359]/10 text-[#D4A359]',
  bad: 'border-[#FB7185]/30 bg-[#E11D48]/15 text-[#FB7185]',
  sakura: 'border-[#F0789E]/35 bg-[#F0789E]/10 text-[#F0789E]',
  idle: 'border-white/[0.10] bg-[#18181D] text-zinc-300',
};
export const Pill = ({ tone = 'idle', children, title }) => (
  <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums ${TONE_BADGE[tone] || TONE_BADGE.idle}`}>
    {children}
  </span>
);

export const Chevron = ({ open }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-zinc-400 vs-smooth ${open ? 'rotate-90' : ''}`} aria-hidden="true">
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
            <h3 className="text-[15px] font-semibold text-[#FAFAFA]">{title}</h3>
            {hint && <p className="mt-0.5 text-[13px] text-zinc-400">{hint}</p>}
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
    async (value, toastMessage = 'Copied to clipboard.') => {
      try {
        await navigator.clipboard.writeText(String(value));
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1500);
        if (toastMessage) notify?.('copied', toastMessage);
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
    <button
      type="button"
      onClick={() => copy(value, `${label === 'Copy' ? 'Text' : label.replace(/^Copy\s+/i, '')} copied to clipboard.`)}
      disabled={empty}
      className={`${BTN_SMALL} ${copied ? '!border-[#34D399]/45 !text-[#34D399]' : ''}`}
    >
      {copied ? 'Copied ✓' : label}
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
      <pre className={`mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-white/[0.06] bg-[#09090B] p-2.5 ${mono ? 'font-mono text-[13px]' : 'font-sans text-sm'} ${empty ? 'text-zinc-500' : 'text-zinc-300'}`}>
        {empty ? 'Empty' : value}
      </pre>
      {hint && <p className="mt-1 text-[13px] text-zinc-400">{hint}</p>}
    </div>
  );
}

/** Which model wrote an AI result. `Offline` when no model answered; `Fallback` when another model stepped in. */
export function ModelBadge({ modelUsed, fellBack }) {
  const base = 'rounded border px-1.5 py-0.5 text-xs font-medium';
  if (!modelUsed) return <span className={`${base} border-white/[0.10] bg-[#18181D] text-zinc-300`}>Offline</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`${base} border-white/[0.08] bg-[#18181D] text-zinc-300`}>Model: {modelUsed.replace('models/', '')}</span>
      {fellBack && <span className={`${base} border-[#D4A359]/30 bg-[#D4A359]/10 text-[#D4A359]`}>Fallback</span>}
    </span>
  );
}

export const Stat = ({ label, value, sub }) => (
  <div className="rounded-lg border border-white/[0.06] bg-[#18181D]/70 px-3 py-2">
    <p className="text-xs text-zinc-400">{label}</p>
    <p className="mt-0.5 text-xl font-semibold leading-tight tabular-nums text-[#FAFAFA]">{value}</p>
    {sub && <p className="text-xs tabular-nums text-zinc-400">{sub}</p>}
  </div>
);

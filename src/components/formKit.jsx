import { useState } from 'react';

// Shared dark-card form pieces for the Lore and Series tabs.

export const INPUT =
  'w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 ' +
  'focus:border-amber-500/60 focus:outline-none focus:ring-1 focus:ring-amber-500/40 disabled:cursor-not-allowed disabled:opacity-50';

export const BUTTON_GHOST =
  'vs-touch rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';

export const BUTTON_PRIMARY =
  'vs-touch rounded-lg bg-amber-500 px-3 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-60';

export const CARD = 'rounded-xl border border-[#27272a] bg-[#121215]';

const TONES = {
  ok: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  warn: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
  bad: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
  idle: 'border-zinc-700 bg-zinc-800/50 text-zinc-400',
};
const DOTS = { ok: 'bg-emerald-400', warn: 'bg-amber-400', bad: 'bg-rose-400', idle: 'bg-zinc-500' };

export function Badge({ tone, children }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[13px] font-medium ${TONES[tone]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${DOTS[tone]}`} aria-hidden="true" />
      {children}
    </span>
  );
}

export function Field({ id, label, badge, hint, children }) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-zinc-200">
          {label}
        </label>
        {badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
      </div>
      {children}
      {hint && <p className="text-[13px] leading-relaxed text-zinc-500">{hint}</p>}
    </div>
  );
}

/** Copies `text`; button shows "Copied!" for 1.5 s. Falls back to execCommand when the Clipboard API is blocked. */
export function CopyButton({ text, label = 'Copy', copiedLabel = 'Copied!', className = '' }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = Boolean(document.execCommand?.('copy'));
      ta.remove();
    }
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button type="button" onClick={copy} aria-live="polite" className={`${BUTTON_GHOST} !px-3 !py-1.5 text-[13px] ${className}`}>
      {copied ? copiedLabel : label}
    </button>
  );
}

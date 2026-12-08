import { Children, cloneElement, isValidElement, useId, useState } from 'react';

// Shared Monochrome Pro form primitives for Lore, Series, and modals.
// Provides automatic useId() fallback for id & name so Chrome DevTools Issues reports 0 missing id/name warnings.

export const INPUT =
  'w-full rounded-lg border border-white/[0.06] bg-[#18181D] px-3 py-2 text-sm text-[#FAFAFA] placeholder:text-zinc-500 vs-smooth ' +
  'hover:border-white/[0.12] hover:bg-[#202027] focus:border-[#F0789E]/50 focus:bg-[#18181D] focus:outline-none focus:ring-1 focus:ring-[#F0789E]/35 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100';

export const BUTTON_GHOST =
  'vs-touch vs-spring rounded-lg border border-white/[0.06] bg-[#18181D] px-3 py-2 text-sm font-medium text-zinc-200 ' +
  'hover:border-white/[0.12] hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/55 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100 disabled:active:scale-100';

export const BUTTON_PRIMARY =
  'vs-touch vs-spring rounded-lg bg-[#FAFAFA] px-3 py-2 text-sm font-semibold text-[#09090B] shadow-[0_1px_2px_rgba(0,0,0,0.35)] ' +
  'hover:bg-[#E4E4E7] active:bg-[#D4D4D8] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/70 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100 disabled:active:scale-100';

export const CARD = 'rounded-xl border border-white/[0.06] bg-[#111114]';

const TONES = {
  ok: 'border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]',
  warn: 'border-[#D4A359]/35 bg-[#D4A359]/10 text-[#D4A359]',
  bad: 'border-[#FB7185]/35 bg-[#E11D48]/15 text-[#FB7185]',
  idle: 'border-white/[0.10] bg-[#18181D] text-zinc-300',
};
const DOTS = { ok: 'bg-[#34D399]', warn: 'bg-[#D4A359]', bad: 'bg-[#FB7185]', idle: 'bg-zinc-400' };

export function Badge({ tone = 'idle', children }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[13px] font-medium tabular-nums ${TONES[tone] || TONES.idle}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${DOTS[tone] || DOTS.idle}`} aria-hidden="true" />
      {children}
    </span>
  );
}

export function Field({ id, name, label, badge, hint, children }) {
  const autoId = useId();
  const fieldId = id || autoId;
  const fieldName = name || fieldId;
  const arr = Children.toArray(children);
  const first = arr[0];
  const isFormControl = isValidElement(first) && (first.type === 'input' || first.type === 'select' || first.type === 'textarea');
  const nextChildren = isFormControl
    ? [
        cloneElement(first, {
          id: first.props.id || fieldId,
          name: first.props.name || fieldName,
        }),
        ...arr.slice(1),
      ]
    : children;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={fieldId} className="text-sm font-medium text-zinc-200">
          {label}
        </label>
        {badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
      </div>
      {nextChildren}
      {hint && <p className="text-[13px] leading-relaxed text-zinc-400">{hint}</p>}
    </div>
  );
}

/** Copies `text`; button shows "Copied!" for 1.5 s. Falls back to execCommand when the Clipboard API is blocked. */
export function CopyButton({ text, label = 'Copy', copiedLabel = 'Copied ✓', className = '' }) {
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
    <button
      type="button"
      onClick={copy}
      aria-live="polite"
      className={`${BUTTON_GHOST} !px-3 !py-1.5 text-[13px] ${copied ? '!border-[#34D399]/45 !text-[#34D399]' : ''} ${className}`}
    >
      {copied ? copiedLabel : label}
    </button>
  );
}

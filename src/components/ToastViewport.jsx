import { createPortal } from 'react-dom';
import { resolveToastTone } from '../core/uiFeedback.js';

// Monochrome Pro + Refined Rose Toast Viewport.
// Rendered via React Portal into document.body at bottom-right (z-[9999]) so ancestor overflow-x-clip,
// sticky panels, or modal stacking contexts can never clip or bury toast notifications.
// Semantic colors: Emerald (#34D399) for Add/Rename/Save, Crimson (#E11D48/#FB7185) for Delete/Error,
// Refined Rose (#F0789E) for Copy/Export/Info, Muted Sand (#D4A359) for Warning.

const STYLES = {
  success: {
    wrap: 'border-[#34D399]/35 bg-[#141419]/95 text-[#FAFAFA]',
    bar: 'bg-[#34D399]',
    iconWrap: 'bg-[#34D399]/15 text-[#34D399]',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 6L9 17l-5-5" />
      </svg>
    ),
  },
  deleted: {
    wrap: 'border-[#FB7185]/40 bg-[#141419]/95 text-[#FAFAFA]',
    bar: 'bg-[#E11D48]',
    iconWrap: 'bg-[#E11D48]/20 text-[#FB7185]',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6h14" />
      </svg>
    ),
  },
  error: {
    wrap: 'border-[#FB7185]/40 bg-[#141419]/95 text-[#FAFAFA]',
    bar: 'bg-[#E11D48]',
    iconWrap: 'bg-[#E11D48]/20 text-[#FB7185]',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path d="M12 8v4m0 4h.01" />
      </svg>
    ),
  },
  warn: {
    wrap: 'border-[#D4A359]/40 bg-[#141419]/95 text-[#FAFAFA]',
    bar: 'bg-[#D4A359]',
    iconWrap: 'bg-[#D4A359]/15 text-[#D4A359]',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4m0 4h.01" />
      </svg>
    ),
  },
  info: {
    wrap: 'border-[#F0789E]/40 bg-[#141419]/95 text-[#FAFAFA]',
    bar: 'bg-[#F0789E]',
    iconWrap: 'bg-[#F0789E]/15 text-[#F0789E]',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="9" y="9" width="13" height="13" rx="2" />
        <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
      </svg>
    ),
  },
};

export default function ToastViewport({ toasts, onDismiss }) {
  if (!toasts?.length || typeof document === 'undefined') return null;

  return createPortal(
    <div
      data-testid="toast-viewport"
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed bottom-5 right-5 z-[9999] flex max-w-[min(24rem,calc(100vw-2.5rem))] flex-col gap-2.5"
    >
      {toasts.map((t) => {
        const tone = resolveToastTone(t.kind, t.message);
        const s = STYLES[tone] || STYLES.success;
        return (
          <div
            key={t.id}
            data-testid="toast-item"
            data-tone={tone}
            role={tone === 'error' ? 'alert' : 'status'}
            className={`vs-toast-in pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-xl border py-3 pl-3.5 pr-2.5 opacity-100 shadow-2xl backdrop-blur-md ${s.wrap}`}
          >
            <span className={`absolute inset-y-0 left-0 w-1 ${s.bar}`} aria-hidden="true" />
            <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${s.iconWrap}`}>
              {s.icon}
            </span>
            <p className="min-w-0 flex-1 text-[13.5px] font-medium leading-snug text-[#FAFAFA]">
              {t.message}
            </p>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="vs-spring shrink-0 rounded-md p-1 text-zinc-400 hover:bg-white/[0.08] hover:text-[#FAFAFA] active:scale-[0.94] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>,
    document.body
  );
}

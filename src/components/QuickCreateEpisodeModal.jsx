import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { nextUntitledEpisodeTitle, useActionLock } from '../core/uiFeedback.js';
import { BTN, BTN_AMBER, INPUT } from './ui.jsx';

// Lightweight Quick Create Episode Modal (v1.11.0).
// Auto-focuses the single title field. Enter or "Create Episode" creates immediately;
// leaving it blank assigns a guaranteed-unique title ("Untitled episode 2", etc.).

export default function QuickCreateEpisodeModal({ open, onClose, episodes = [], onCreate }) {
  const inputId = useId();
  const titleId = useId();
  const inputRef = useRef(null);
  const returnFocusRef = useRef(null);
  const [draft, setDraft] = useState('');
  const [locked, guard] = useActionLock(350);

  const fallbackTitle = useMemo(() => nextUntitledEpisodeTitle(episodes), [episodes]);

  useEffect(() => {
    if (!open) return undefined;
    returnFocusRef.current = document.activeElement;
    const t = requestAnimationFrame(() => inputRef.current?.focus());
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(t);
      window.removeEventListener('keydown', onKey);
      const prev = returnFocusRef.current;
      if (prev && prev.isConnected && typeof prev.focus === 'function') prev.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    guard(() => {
      const finalTitle = draft.trim() || fallbackTitle;
      onCreate?.(finalTitle);
      onClose?.();
    });
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-start justify-center bg-black/75 p-4 pt-[14vh] backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="vs-modal-in w-full max-w-md rounded-xl border border-white/[0.10] bg-[#111114] p-5 shadow-[0_24px_60px_rgba(0,0,0,0.75)]"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-base font-semibold text-[#FAFAFA]">
            New Episode
          </h2>
          <span className="rounded-md border border-white/[0.08] bg-[#18181D] px-2 py-0.5 font-mono text-[11px] text-zinc-300">
            Enter ↵
          </span>
        </div>

        <form onSubmit={handleSubmit} className="mt-3.5 space-y-3.5">
          <div>
            <label htmlFor={inputId} className="mb-1.5 block text-[13px] font-medium text-zinc-300">
              Episode title
            </label>
            <input
              ref={inputRef}
              id={inputId}
              name="quick-episode-title"
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={fallbackTitle}
              maxLength={140}
              autoComplete="off"
              className={INPUT}
            />
            <p className="mt-1.5 text-xs text-zinc-400">
              Leave blank to use <span className="font-medium text-zinc-200">“{fallbackTitle}”</span>.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className={BTN}>
              Cancel
            </button>
            <button type="submit" disabled={locked} className={BTN_AMBER}>
              Create Episode
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

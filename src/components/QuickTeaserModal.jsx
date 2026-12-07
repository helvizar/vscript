import { useEffect, useRef } from 'react';
import ShortFormStudio from './ShortFormStudio.jsx';
import { BTN } from './ui.jsx';

const ACTION_BTN = 'active:scale-[0.97] transition-all duration-150';

export default function QuickTeaserModal({
  open,
  onClose,
  draft,
  setDraft,
  episode,
  notify,
  hasKey,
  onSendToRecording,
}) {
  const closeRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleRecording = (shortEp) => {
    onClose();
    onSendToRecording?.(shortEp);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm transition-opacity duration-150"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-teaser-title"
        className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-[#27272a] bg-[#121215] shadow-2xl"
      >
        <div className="flex flex-wrap items-center gap-3 border-b border-[#27272a] px-5 py-4">
          <div className="min-w-0">
            <h2 id="quick-teaser-title" className="text-lg font-semibold text-zinc-100">
              Quick Short-Form Teaser Studio
            </h2>
            <p className="truncate text-[13px] text-zinc-500">
              Fast script-only companion (no Video Renderer loaded) · synced with TikTok &amp; IG Studio
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close Quick Teaser Studio"
            className={`${BTN} ${ACTION_BTN} ml-auto`}
          >
            Close
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <ShortFormStudio
            draft={draft}
            setDraft={setDraft}
            episode={episode}
            notify={notify}
            hasKey={hasKey}
            onSendToRecording={handleRecording}
          />
        </div>
      </div>
    </div>
  );
}

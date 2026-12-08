import { useEffect, useRef } from 'react';
import { AuditFlagsSection, LorePronounSection, RetentionDiagnosticsSection } from './ContextSections.jsx';
import { BTN } from './ui.jsx';

const ACTION_BTN = 'active:scale-[0.97] transition-all duration-150';

export default function ScriptAuditModal({
  open,
  onClose,
  episode,
  extraIssues = [],
  rawScriptText = '',
  preferRaw = false,
  onPronounChange,
  onOpenLore,
  onAutoFixRetention,
  canUndoRetention = false,
  onUndoRetention,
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm transition-opacity duration-150"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="audit-modal-title"
        className="vs-modal-in flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#27272a] bg-[#121215] shadow-2xl"
      >
        <div className="flex flex-wrap items-center gap-3 border-b border-[#27272a] px-5 py-4">
          <div className="min-w-0">
            <h2 id="audit-modal-title" className="text-lg font-semibold text-zinc-100">
              Full Script Audit &amp; Retention Inspector
            </h2>
            <p className="truncate text-[13px] text-zinc-400">
              AVD retention diagnostics, line-by-line style, pronoun, and Dio canon checks (0 API quota)
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {onOpenLore && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenLore();
                }}
                className={`${BTN} ${ACTION_BTN}`}
              >
                Lore &amp; Visual Prompt
              </button>
            )}
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close audit inspector"
              className={`${BTN} ${ACTION_BTN}`}
            >
              Close
            </button>
          </div>
        </div>

        <div className="grid flex-1 gap-4 overflow-y-auto p-5 lg:grid-cols-[1.35fr_1fr]">
          <div className="space-y-4">
            <div className="overflow-hidden rounded-xl border border-[#27272a] bg-[#09090b]">
              <RetentionDiagnosticsSection
                episode={episode}
                rawScriptText={rawScriptText}
                preferRaw={preferRaw}
                onAutoFixRetention={onAutoFixRetention}
                canUndoRetention={canUndoRetention}
                onUndoRetention={onUndoRetention}
              />
            </div>
            <div className="overflow-hidden rounded-xl border border-[#27272a] bg-[#09090b]">
              <AuditFlagsSection episode={episode} extraIssues={extraIssues} />
            </div>
          </div>
          <div className="overflow-hidden rounded-xl border border-[#27272a] bg-[#09090b]">
            <LorePronounSection pronounRegister={episode.pronounRegister} onPronounChange={onPronounChange} />
          </div>
        </div>
      </div>
    </div>
  );
}

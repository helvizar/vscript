import { useEffect, useRef, useState } from 'react';
import { pipelineLabel } from '../core/schema.js';
import PipelineTracker from './PipelineTracker.jsx';
import { BTN, BTN_AMBER, CARD } from './ui.jsx';

// Episode context sub-bar. Rendered ONLY in Episode Studio, right under the top header.
// Redesigned into 1 clean action row (selector + status badge | + New menu, Export menu, Coach, Recording Studio, More menu)
// above a compact 1-row PipelineTracker so the 5-Act editor stays above the fold at 1024px+.

const BADGE = [
  'bg-zinc-700 text-zinc-100',
  'bg-amber-500 text-zinc-950',
  'bg-amber-500 text-zinc-950',
  'bg-amber-500 text-zinc-950',
  'bg-amber-500 text-zinc-950',
  'bg-emerald-500 text-zinc-950',
];

const ACTION_BTN = 'active:scale-[0.97] transition-all duration-150';
const MENU_PANEL =
  'absolute right-0 top-full z-40 mt-1.5 w-56 rounded-xl border border-[#27272a] bg-[#121215] p-1.5 shadow-2xl';
const MENU_ITEM =
  'flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm text-zinc-200 transition-colors hover:bg-zinc-900 focus:bg-zinc-900 focus:outline-none';

const Caret = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-zinc-400">
    <path d="M6 9l6 6 6-6" />
  </svg>
);

export default function EpisodeBar({
  episodes,
  episode,
  onSelect,
  onStep,
  onPublish,
  onNew,
  onFromIdea,
  onQuickTeaser,
  onImport,
  onDelete,
  onDuplicate,
  onCoach,
  showRecording,
  recordingDisabled,
  onRecording,
  onExport,
  onCopyNotion,
  onCopyVo,
}) {
  const [openMenu, setOpenMenu] = useState(null); // 'new' | 'export' | 'more' | null
  const [confirmDelete, setConfirmDelete] = useState(false);
  const barRef = useRef(null);

  useEffect(() => {
    if (!openMenu) return undefined;
    const onPointerDown = (e) => {
      if (barRef.current && !barRef.current.contains(e.target)) {
        setOpenMenu(null);
        setConfirmDelete(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setConfirmDelete(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const toggleMenu = (id) => {
    setConfirmDelete(false);
    setOpenMenu((cur) => (cur === id ? null : id));
  };

  const runAndClose = (fn) => {
    setOpenMenu(null);
    setConfirmDelete(false);
    fn?.();
  };

  return (
    <div ref={barRef} className={`${CARD} min-w-0 space-y-2 px-3 py-2`} aria-label="Episode context">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-initial">
          <label className="sr-only" htmlFor="episode-select">Active episode</label>
          <select
            id="episode-select"
            value={episode.id}
            onChange={(e) => onSelect(e.target.value)}
            className="vs-touch min-h-[2.1rem] min-w-0 flex-1 rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-sm font-medium text-zinc-100 focus:border-amber-500/60 focus:outline-none sm:w-[17rem] lg:w-[19rem] xl:w-[22rem]"
          >
            {episodes.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title || 'Untitled episode'}
              </option>
            ))}
          </select>
          <span
            className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${BADGE[episode.pipelineStep]}`}
            role="status"
          >
            {pipelineLabel(episode.pipelineStep)}
          </span>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {/* + New dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu('new')}
              aria-haspopup="menu"
              aria-expanded={openMenu === 'new'}
              className={`${BTN} ${ACTION_BTN} !min-h-[2.1rem] !px-2.5 !py-1.5`}
            >
              <span>+ New</span>
              <Caret />
            </button>
            {openMenu === 'new' && (
              <div role="menu" aria-label="Create or import" className={MENU_PANEL}>
                <button type="button" role="menuitem" onClick={() => runAndClose(onNew)} className={MENU_ITEM}>
                  <span>New Blank Episode</span>
                </button>
                {onFromIdea && (
                  <button type="button" role="menuitem" onClick={() => runAndClose(onFromIdea)} className={MENU_ITEM}>
                    <span>+ From Idea Vault</span>
                  </button>
                )}
                <button type="button" role="menuitem" onClick={() => runAndClose(onImport)} className={MENU_ITEM}>
                  <span>Import SOP</span>
                </button>
                {onQuickTeaser && (
                  <button type="button" role="menuitem" onClick={() => runAndClose(onQuickTeaser)} className={MENU_ITEM}>
                    <span>Quick Teaser</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Export dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu('export')}
              aria-haspopup="menu"
              aria-expanded={openMenu === 'export'}
              className={`${BTN} ${ACTION_BTN} !min-h-[2.1rem] !px-2.5 !py-1.5`}
            >
              <span>Export</span>
              <Caret />
            </button>
            {openMenu === 'export' && (
              <div role="menu" aria-label="Copy and export episode" className={MENU_PANEL}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onCopyVo)}
                  title="Only the spoken lines of all 5 Acts: no [SFX], [PAUSE], vocal tags or (stage directions)"
                  className={MENU_ITEM}
                >
                  <span>Copy Clean VO Text</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onCopyNotion)}
                  title="Copies title, status, runtime, auto-chapters and the SFX / EQ sheet as Markdown"
                  className={MENU_ITEM}
                >
                  <span>Copy for Notion</span>
                </button>
                <div className="my-1 border-t border-[#27272a]" role="separator" />
                <button type="button" role="menuitem" onClick={() => runAndClose(() => onExport?.('md'))} className={MENU_ITEM}>
                  <span>Export Episode</span>
                  <span className="font-mono text-xs font-semibold text-amber-300">.md</span>
                </button>
                <button type="button" role="menuitem" onClick={() => runAndClose(() => onExport?.('txt'))} className={MENU_ITEM}>
                  <span>Export Episode</span>
                  <span className="font-mono text-xs font-semibold text-amber-300">.txt</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onCoach}
            title="Pre-Publish Health Check & AI Coach (0-quota offline audit + optional Gemini analysis)"
            className={`${BTN} ${ACTION_BTN} !min-h-[2.1rem] !border-amber-500/40 !px-2.5 !py-1.5 !text-amber-300 hover:!bg-amber-500/10`}
          >
            Coach
          </button>

          {showRecording && (
            <button
              type="button"
              onClick={onRecording}
              disabled={recordingDisabled}
              className={`${BTN_AMBER} ${ACTION_BTN} !min-h-[2.1rem] !px-3 !py-1.5`}
            >
              Recording Studio
            </button>
          )}

          {/* More (⋯) dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu('more')}
              aria-haspopup="menu"
              aria-expanded={openMenu === 'more'}
              aria-label="More episode actions"
              title="More episode actions"
              className={`${BTN} ${ACTION_BTN} !min-h-[2.1rem] !px-2.5 !py-1.5 font-bold tracking-widest`}
            >
              ⋯
            </button>
            {openMenu === 'more' && (
              <div role="menu" aria-label="More episode actions" className={`${MENU_PANEL} w-60`}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onDuplicate)}
                  title="New Draft with the same Series / Universe preset, pronoun register and setup"
                  className={MENU_ITEM}
                >
                  <span>Duplicate Episode</span>
                </button>
                <div className="my-1 border-t border-[#27272a]" role="separator" />
                {confirmDelete ? (
                  <div className="space-y-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5">
                    <p className="text-xs leading-snug text-rose-200">
                      Delete <b className="text-rose-100">“{episode.title || 'Untitled episode'}”</b>? This cannot be undone.
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => runAndClose(() => onDelete?.({ skipConfirm: true }))}
                        className="flex-1 rounded-md bg-rose-500 px-2.5 py-1 text-xs font-semibold text-zinc-950 transition-all duration-150 active:scale-[0.97] hover:bg-rose-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="flex-1 rounded-md border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-900 focus:outline-none"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setConfirmDelete(true)}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium text-rose-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300 focus:bg-rose-500/10 focus:outline-none"
                  >
                    <span>Delete Episode</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="border-t border-[#27272a] pt-1.5">
        <PipelineTracker
          currentStep={episode.currentStep}
          published={episode.published}
          pipelineStep={episode.pipelineStep}
          onStep={onStep}
          onPublish={onPublish}
          hideBadge
        />
      </div>
    </div>
  );
}

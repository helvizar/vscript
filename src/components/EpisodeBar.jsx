import { useEffect, useRef, useState } from 'react';
import { pipelineLabel } from '../core/schema.js';
import { useActionLock } from '../core/uiFeedback.js';
import PipelineTracker from './PipelineTracker.jsx';
import { BTN, BTN_AMBER, CARD, INPUT } from './ui.jsx';

// Episode context sub-bar. Rendered ONLY in Episode Studio, right under the top header.
// Features: Episode selector + 1-click Inline Rename pencil, status pill, + New menu, Export menu,
// Coach, sole primary Sakura CTA ("Recording Studio"), and More (⋯) menu with Rename & safe Crimson Delete.

const BADGE = [
  'border border-white/[0.10] bg-[#18181D] text-zinc-200',
  'border border-[#F0789E]/40 bg-[#F0789E]/12 text-[#F0789E]',
  'border border-[#F0789E]/40 bg-[#F0789E]/12 text-[#F0789E]',
  'border border-[#F0789E]/40 bg-[#F0789E]/12 text-[#F0789E]',
  'border border-[#F0789E]/40 bg-[#F0789E]/12 text-[#F0789E]',
  'border border-[#34D399]/40 bg-[#34D399]/12 text-[#34D399]',
];

const MENU_PANEL =
  'vs-pop-in absolute right-0 top-full z-40 mt-1.5 w-56 rounded-xl border border-white/[0.10] bg-[#111114] p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.75)]';
const MENU_ITEM =
  'vs-smooth flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm text-zinc-200 hover:bg-[#18181D] hover:text-[#FAFAFA] focus:bg-[#18181D] focus:outline-none';

const Caret = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-zinc-400">
    <path d="M6 9l6 6 6-6" />
  </svg>
);

const PencilIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.12 2.12 0 113 3L7 19l-4 1 1-4L16.5 3.5z" />
  </svg>
);

export default function EpisodeBar({
  episodes,
  episode,
  flashKey = '',
  onSelect,
  onRename,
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
  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [exitingId, setExitingId] = useState(null);
  const [deleteLocked, guardDelete] = useActionLock(400);
  const barRef = useRef(null);
  const renameInputRef = useRef(null);
  const cancelRenameRef = useRef(false);

  const renaming = renamingId === episode.id;
  const exiting = exitingId === episode.id;

  useEffect(() => {
    if (!renaming) return undefined;
    cancelRenameRef.current = false;
    const t = requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
    return () => cancelAnimationFrame(t);
  }, [renaming]);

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

  const startRename = () => {
    setOpenMenu(null);
    setConfirmDelete(false);
    setRenameDraft(episode.title || 'Untitled episode');
    setRenamingId(episode.id);
  };

  const commitRename = () => {
    if (cancelRenameRef.current) {
      cancelRenameRef.current = false;
      setRenamingId(null);
      return;
    }
    const trimmed = renameDraft.trim();
    setRenamingId(null);
    if (!trimmed || trimmed === (episode.title || '').trim()) return;
    onRename?.(trimmed);
  };

  const handleConfirmDelete = () => {
    const targetId = episode.id;
    guardDelete(() => {
      setOpenMenu(null);
      setConfirmDelete(false);
      setExitingId(targetId);
      setTimeout(() => {
        setExitingId((cur) => (cur === targetId ? null : cur));
        onDelete?.({ skipConfirm: true });
      }, 150);
    });
  };

  return (
    <div
      key={flashKey || episode.id}
      ref={barRef}
      className={`${CARD} min-w-0 space-y-1.5 px-3 py-2 ${flashKey ? 'vs-flash-new' : ''} ${exiting ? 'vs-item-exit' : ''}`}
      aria-label="Episode context"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-initial">
          {renaming ? (
            <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:w-[19rem] lg:w-[21rem] xl:w-[24rem]">
              <label className="sr-only" htmlFor="episode-rename-input">Rename episode title</label>
              <input
                ref={renameInputRef}
                id="episode-rename-input"
                name="episode-rename"
                type="text"
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    cancelRenameRef.current = true;
                    setRenamingId(null);
                  }
                }}
                maxLength={140}
                aria-label="Episode title"
                className={`${INPUT} !min-h-[2.05rem] !border-[#F0789E]/60 !py-1 font-medium`}
              />
            </div>
          ) : (
            <>
              <label className="sr-only" htmlFor="episode-select">Active episode</label>
              <select
                id="episode-select"
                name="episode-select"
                value={episode.id}
                onChange={(e) => onSelect(e.target.value)}
                className="vs-touch vs-smooth min-h-[2.05rem] min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#18181D] px-2.5 py-1 text-sm font-medium text-[#FAFAFA] hover:border-white/[0.14] hover:bg-[#202027] focus:border-[#F0789E]/50 focus:outline-none focus:ring-1 focus:ring-[#F0789E]/35 sm:w-[16.5rem] lg:w-[18.5rem] xl:w-[21.5rem]"
              >
                {episodes.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title || 'Untitled episode'}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={startRename}
                aria-label="Rename active episode"
                title="Rename episode"
                className={`${BTN} !min-h-[2.05rem] !w-8 shrink-0 !px-0 !py-1 text-zinc-300`}
              >
                <PencilIcon />
              </button>
            </>
          )}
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
              className={`${BTN} !min-h-[2.05rem] !px-2.5 !py-1`}
            >
              <span>+ New</span>
              <Caret />
            </button>
            {openMenu === 'new' && (
              <div role="menu" aria-label="Create or import" className={MENU_PANEL}>
                <button type="button" role="menuitem" onClick={() => runAndClose(onNew)} className={MENU_ITEM}>
                  <span>New Blank Episode</span>
                  <span className="text-xs text-[#34D399]">+</span>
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
              className={`${BTN} !min-h-[2.05rem] !px-2.5 !py-1`}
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
                <div className="my-1 border-t border-white/[0.06]" role="separator" />
                <button type="button" role="menuitem" onClick={() => runAndClose(() => onExport?.('md'))} className={MENU_ITEM}>
                  <span>Export Episode</span>
                  <span className="font-mono text-xs font-semibold text-[#F0789E]">.md</span>
                </button>
                <button type="button" role="menuitem" onClick={() => runAndClose(() => onExport?.('txt'))} className={MENU_ITEM}>
                  <span>Export Episode</span>
                  <span className="font-mono text-xs font-semibold text-[#F0789E]">.txt</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onCoach}
            title="Pre-Publish Health Check & AI Coach (0-quota offline audit + optional Gemini analysis)"
            className={`${BTN} !min-h-[2.05rem] !px-2.5 !py-1`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" aria-hidden="true" />
            <span>Coach</span>
          </button>

          {showRecording && (
            <button
              type="button"
              onClick={onRecording}
              disabled={recordingDisabled}
              className={`${BTN_AMBER} !min-h-[2.05rem] !px-3 !py-1`}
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
              className={`${BTN} !min-h-[2.05rem] !px-2.5 !py-1 font-bold tracking-widest`}
            >
              ⋯
            </button>
            {openMenu === 'more' && (
              <div role="menu" aria-label="More episode actions" className={`${MENU_PANEL} w-60`}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={startRename}
                  className={MENU_ITEM}
                >
                  <span>Rename Episode</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAndClose(onDuplicate)}
                  title="New Draft with the same Series / Universe preset, pronoun register and setup"
                  className={MENU_ITEM}
                >
                  <span>Duplicate Episode</span>
                </button>
                <div className="my-1 border-t border-white/[0.06]" role="separator" />
                {confirmDelete ? (
                  <div className="vs-pop-in space-y-2 rounded-lg border border-[#FB7185]/40 bg-[#E11D48]/15 p-2.5">
                    <p className="text-xs leading-snug text-rose-100">
                      Delete <b className="text-white">“{episode.title || 'Untitled episode'}”</b>? This cannot be undone.
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deleteLocked}
                        onClick={handleConfirmDelete}
                        className="vs-spring flex-1 rounded-md bg-[#E11D48] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#F43F5E] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FB7185] disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="vs-spring flex-1 rounded-md border border-white/[0.10] bg-[#18181D] px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-[#202027] active:scale-[0.96] focus:outline-none"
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
                    className="vs-smooth flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium text-[#FB7185] hover:bg-[#E11D48]/15 hover:text-rose-200 focus:bg-[#E11D48]/15 focus:outline-none"
                  >
                    <span>Delete Episode</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="border-t border-white/[0.06] pt-1.5">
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

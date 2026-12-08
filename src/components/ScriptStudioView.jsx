import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { normalizeBlock, normalizeWpmCalibration, pauseFromText } from '../core/schema.js';
import { withBlocks } from '../core/episodeHelpers.js';
import { calcRuntime, formatDuration } from '../core/retentionEngine.js';
import { PACING_CUES, VOCAL_CUES } from '../core/cues.js';
import CueToolbar, { insertAtCaret } from './CueToolbar.jsx';
import PolishLog from './PolishLog.jsx';
import FullScriptPastePanel from './FullScriptPastePanel.jsx';
import PacingBar from './PacingBar.jsx';
import PhaseEditor from './PhaseEditor.jsx';
import ProductionSheet from './ProductionSheet.jsx';
import ScriptHud from './ScriptHud.jsx';
import { BTN, BTN_SMALL, CARD, GRID_65_35, STICKY_COL } from './ui.jsx';

const ManualAiBridge = lazy(() => import('./ManualAiBridge.jsx'));
const ScriptAuditModal = lazy(() => import('./ScriptAuditModal.jsx'));
const WpmCalibratorModal = lazy(() => import('./WpmCalibratorModal.jsx'));

// Episode Studio > 5-Act Script & Pacing (Writer-First layout + Zen Focus Mode).
// Normal mode: 65% left (Full Script Input, slim 1-row PacingBar, 5-Act Editor) / 35% right (HUD, CueToolbar, ProductionSheet).
// Focus Mode (Zen): hides non-essential side & paste panels so the 5-Act editor spans full width with a slim inline cue bar.

function PinnedBanner({ pinned, onUnpin }) {
  return (
    <div role="note" className="rounded-xl border border-[#F0789E]/30 bg-[#F0789E]/[0.05] px-3.5 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-[#F0789E]">Pinned director rules</h3>
        <span className="text-xs text-zinc-400">from the review of “{pinned.episodeTitle || 'previous episode'}”. Sent to every AI prompt.</span>
        <button type="button" onClick={onUnpin} className="vs-spring ml-auto rounded-md px-2 py-0.5 text-xs text-zinc-400 hover:bg-[#18181D] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">Unpin</button>
      </div>
      <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-[13px] text-zinc-200">
        {pinned.rules.map((r, i) => <li key={i}>{r}</li>)}
      </ol>
    </div>
  );
}

function IdeaSeedBanner({ seed }) {
  return (
    <div role="note" className="rounded-xl border border-sky-500/30 bg-sky-500/5 px-3.5 py-2.5">
      <h3 className="text-sm font-semibold text-sky-300">Idea from the Idea Vault</h3>
      <p className="mt-0.5 text-sm text-zinc-200">“{seed.text}”</p>
      <p className="mt-0.5 text-xs text-zinc-400">{seed.videoTitle ? `${seed.author || 'Unknown viewer'} on ${seed.videoTitle}` : 'Saved story idea'}{seed.category ? ` · ${seed.category}` : ''}{seed.register ? ` · ${seed.register}` : ''}.</p>
    </div>
  );
}

function ZenCueStrip({ target, onInsert }) {
  return (
    <div className={`${CARD} flex flex-wrap items-center gap-1.5 px-3 py-2`} aria-label="Focus Mode quick cues">
      <span className="mr-1 text-xs font-medium text-zinc-400">
        {target ? `Act ${target.act} cues:` : 'Quick cues:'}
      </span>
      {VOCAL_CUES.map((c) => (
        <button
          key={c.key}
          type="button"
          title={c.hint}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsert(c.tag, 0)}
          className="vs-spring rounded-full border px-2 py-0.5 font-mono text-[11.5px] font-medium hover:brightness-125 active:scale-[0.95] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
          style={{ color: c.hex, borderColor: `${c.hex}66`, backgroundColor: `${c.hex}14` }}
        >
          {c.tag}
        </button>
      ))}
      <span className="mx-0.5 hidden h-3.5 w-px bg-white/[0.08] sm:inline-block" aria-hidden="true" />
      {PACING_CUES.map(([label, tag, back]) => (
        <button
          key={label}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsert(tag, back)}
          className={`${BTN_SMALL} !px-2 !py-0.5 font-mono !text-[11.5px]`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function ThumbnailPromiseBar({ episode, refImage, onOpenPackaging }) {
  const [expanded, setExpanded] = useState(false);
  const title = episode.title?.trim() || '';
  const hook = episode.thumbnail?.mainHook?.trim() || '';
  const topTag = episode.thumbnail?.topTag?.trim() || '';
  const hasPromise = Boolean(title || hook || refImage?.dataUrl);

  return (
    <section
      aria-label="Thumbnail Promise"
      data-testid="thumbnail-promise-bar"
      className={`${CARD} overflow-hidden`}
    >
      <div className="flex min-h-[38px] items-center gap-2 px-2.5 py-1">
        <div
          className="relative h-6 w-11 shrink-0 overflow-hidden rounded border border-white/[0.10] bg-[#09090B]"
          aria-hidden="true"
        >
          {refImage?.dataUrl ? (
            <img src={refImage.dataUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#18181D] to-[#09090B] text-[8px] font-semibold text-zinc-500">
              16:9
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded py-0.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
        >
          <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-[#F4A5BE]">
            Thumbnail Promise
          </span>
          <span className="text-zinc-600" aria-hidden="true">·</span>
          <span className={`min-w-0 truncate text-xs ${title ? 'font-medium text-[#FAFAFA]' : 'text-zinc-500'}`}>
            {title || (hook ? `Hook: ${hook}` : 'Belum ada judul / thumbnail — bayar janji klik di 15d pertama Act 1')}
          </span>
          <span className={`ml-auto shrink-0 text-[11px] text-zinc-500 vs-smooth ${expanded ? 'rotate-180' : ''}`} aria-hidden="true">
            ▾
          </span>
        </button>

        {onOpenPackaging && (
          <button
            type="button"
            onClick={onOpenPackaging}
            className={`${BTN_SMALL} !px-2 !py-0.5 !text-[11.5px] shrink-0`}
            title="Buka tab Packaging & SEO untuk atur judul dan thumbnail"
          >
            {hasPromise ? 'Edit Packaging' : 'Packaging & SEO →'}
          </button>
        )}
      </div>

      {expanded && (
        <div className="flex flex-wrap items-center gap-3 border-t border-white/[0.06] bg-[#0D0D11] px-3 py-2 text-xs">
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-zinc-300">
              <span className="font-semibold text-[#FAFAFA]">Janji 15 detik pertama:</span> pastikan baris pembuka Act 1 langsung memvalidasi judul &amp; visual thumbnail agar penonton tidak skip.
            </p>
            {(topTag || hook) && (
              <p className="text-zinc-400">
                {topTag ? `[${topTag}] ` : ''}
                {hook ? `Hook thumbnail: "${hook}"` : ''}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export default function ScriptStudioView({
  episode,
  episodes = [],
  patch,
  notify,
  actions,
  pinned,
  onUnpin,
  paste,
  bridge,
  ai,
  auditIssues,
  onPronounChange,
  onOpenLore,
  refImage = null,
  onOpenPackaging,
}) {
  const runtime = calcRuntime(episode.blocks);
  const fieldRef = useRef(null);
  const [target, setTarget] = useState(null);
  const [zenMode, setZenMode] = useState(false);

  // Escape exits Focus Mode (Zen) when no dialog is open.
  useEffect(() => {
    if (!zenMode) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) {
        setZenMode(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zenMode]);

  const onFocusField = (el, act) => {
    fieldRef.current = el;
    setTarget({ act, blockId: el.dataset.blockId });
  };
  const insertCue = (tag, caretBack) => {
    const el = fieldRef.current;
    if (!el || !el.isConnected) {
      notify('warn', 'Click inside an Act text box first, then press a cue.');
      return;
    }
    const { value, caret } = insertAtCaret(el, tag, caretBack);
    actions.updateBlock(el.dataset.blockId, { text: value, pauseSeconds: pauseFromText(value) });
    requestAnimationFrame(() => {
      if (!el.isConnected) return;
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };
  const hasBlocks = episode.blocks.some((b) => String(b?.text || '').trim().length > 0);
  const hasPhaseLines = (episode.phases || []).some((p) =>
    (p?.lines || []).some((l) => String(l?.dialog || l?.cue || '').trim().length > 0)
  );
  const preferRaw = Boolean(paste?.text?.trim()) && !hasBlocks && !hasPhaseLines;
  const [calOpen, setCalOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);

  const applyCalibration = (cal) => {
    patch((e) => {
      const next = { ...e, wpmCalibration: normalizeWpmCalibration(cal) };
      return withBlocks(next, e.blocks.map(normalizeBlock));
    });
    notify('saved', cal ? `Pacing set to ${cal.wpm} WPM for all 5 Acts.` : 'Calibration cleared. Pacing follows vocal registers again.');
  };

  return (
    <div className={zenMode ? 'mx-auto w-full max-w-5xl space-y-2.5' : GRID_65_35}>
      <div className="min-w-0 space-y-2.5">
        {!zenMode && episode.ideaSeed && <IdeaSeedBanner seed={episode.ideaSeed} />}
        {!zenMode && pinned && <PinnedBanner pinned={pinned} onUnpin={onUnpin} />}

        {!zenMode && <FullScriptPastePanel {...paste} />}
        {!zenMode && bridge.open && (
          <Suspense fallback={<div className="rounded-xl border border-white/[0.06] bg-[#111114] p-4 text-sm text-zinc-400">Loading Manual AI Bridge...</div>}>
            <ManualAiBridge scriptText={paste.text} seriesContext={bridge.seriesContext} onApply={bridge.onApply} onClose={bridge.onClose} />
          </Suspense>
        )}

        <PacingBar
          runtime={runtime}
          onShortCut={() => actions.applyPreset('short')}
          onFullCut={() => actions.applyPreset('full')}
          onCalibrate={() => setCalOpen(true)}
          calibration={episode.wpmCalibration}
        />

        {zenMode && <ZenCueStrip target={target} onInsert={insertCue} />}

        {(ai.undo || (hasBlocks && runtime.isUnderTen)) && (
          <div className="flex flex-wrap items-center gap-2">
            {ai.undo && <button type="button" onClick={ai.onUndo} className={BTN}>Undo polish (Act {ai.undo.act})</button>}
            {hasBlocks && runtime.isUnderTen && (
              <button type="button" onClick={ai.onSuggest} disabled={ai.busy === 'exp'} className={BTN}>
                {ai.busy === 'exp' ? ai.busyText || 'Writing expansions...' : `AI Suggest Expansion (${formatDuration(runtime.missingSeconds)} short of 10:00)`}
              </button>
            )}
          </div>
        )}

        <ThumbnailPromiseBar
          episode={episode}
          refImage={refImage}
          onOpenPackaging={onOpenPackaging}
        />

        <PhaseEditor
          blocks={episode.blocks}
          actions={actions}
          notify={notify}
          polishingAct={ai.polishingAct}
          anyBusy={Boolean(ai.busy) || Boolean(ai.polishingAct)}
          onPolish={ai.onPolish}
          onCopyPrompt={ai.onCopyPrompt}
          onMergeLegacy={ai.onMergeLegacy}
          headers={episode.phaseHeaders}
          formal={/saya|anda/i.test(episode.pronounRegister)}
          onFocusField={onFocusField}
          expandKey={`${episode.id}:${episode.structuredAt}`}
          zenMode={zenMode}
          onToggleZen={() => setZenMode((z) => !z)}
          flashActs={ai.flashActs}
        />
      </div>

      {calOpen && (
        <Suspense fallback={null}>
          <WpmCalibratorModal open onClose={() => setCalOpen(false)} episode={episode} onApply={applyCalibration} />
        </Suspense>
      )}
      {auditOpen && (
        <Suspense fallback={null}>
          <ScriptAuditModal
            open
            onClose={() => setAuditOpen(false)}
            episode={episode}
            extraIssues={auditIssues}
            rawScriptText={paste?.text || ''}
            preferRaw={preferRaw}
            onPronounChange={onPronounChange}
            onOpenLore={onOpenLore}
            onAutoFixRetention={ai.onAutoFixRetention}
            canUndoRetention={ai.canUndoRetention}
            onUndoRetention={ai.onUndoRetention}
          />
        </Suspense>
      )}
      {!zenMode && (
        <aside className={STICKY_COL} aria-label="Script HUD and production sheet">
          <ScriptHud
            episode={episode}
            episodes={episodes}
            extraIssues={auditIssues}
            rawScriptText={paste?.text || ''}
            preferRaw={preferRaw}
            onPronounChange={onPronounChange}
            onOpenAudit={() => setAuditOpen(true)}
            onOpenLore={onOpenLore}
            onAutoFixRetention={ai.onAutoFixRetention}
            canUndoRetention={ai.canUndoRetention}
            onUndoRetention={ai.onUndoRetention}
          />
          <PolishLog polish={episode.polish} onRevert={ai.onRevertPolish} />
          <CueToolbar target={target} onInsert={insertCue} />
          <ProductionSheet episode={episode} patch={patch} notify={notify} />
        </aside>
      )}
    </div>
  );
}

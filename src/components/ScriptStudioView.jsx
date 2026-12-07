import { Suspense, lazy, useRef, useState } from 'react';
import { normalizeBlock, normalizeWpmCalibration, pauseFromText } from '../core/schema.js';
import { withBlocks } from '../core/episodeHelpers.js';
import { calcRuntime, formatDuration } from '../core/retentionEngine.js';
import CueToolbar, { insertAtCaret } from './CueToolbar.jsx';
import PolishLog from './PolishLog.jsx';
import FullScriptPastePanel from './FullScriptPastePanel.jsx';
import PacingBar from './PacingBar.jsx';
import PhaseEditor from './PhaseEditor.jsx';
import ProductionSheet from './ProductionSheet.jsx';
import ScriptHud from './ScriptHud.jsx';
import { BTN, GRID_65_35, STICKY_COL } from './ui.jsx';

const ManualAiBridge = lazy(() => import('./ManualAiBridge.jsx'));
const ScriptAuditModal = lazy(() => import('./ScriptAuditModal.jsx'));
const WpmCalibratorModal = lazy(() => import('./WpmCalibratorModal.jsx'));

// Episode Studio > 5-Act Script & Pacing, 65% / 35%.
//   Left   pinned director rules, Full Script Input (+ inline Manual AI Bridge), 10:00 pacing bar, 5 phase cards
//   Right  Live Script HUD above the compact Production Sheet (sticky)
// All state and AI calls live in App; this file only lays the pieces out.

function PinnedBanner({ pinned, onUnpin }) {
  return (
    <div role="note" className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-amber-300">Pinned director rules</h3>
        <span className="text-[13px] text-zinc-500">from the review of “{pinned.episodeTitle || 'previous episode'}”. Sent to every AI prompt for this episode.</span>
        <button type="button" onClick={onUnpin} className="ml-auto rounded-md px-2 py-0.5 text-[13px] text-zinc-500 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">Unpin</button>
      </div>
      <ol className="mt-1.5 list-decimal space-y-0.5 pl-5 text-sm text-zinc-200">
        {pinned.rules.map((r, i) => <li key={i}>{r}</li>)}
      </ol>
    </div>
  );
}

function IdeaSeedBanner({ seed }) {
  return (
    <div role="note" className="rounded-xl border border-sky-500/30 bg-sky-500/5 px-4 py-3">
      <h3 className="text-sm font-semibold text-sky-300">Idea from the Idea Vault</h3>
      <p className="mt-1 text-sm text-zinc-200">“{seed.text}”</p>
      <p className="mt-0.5 text-[13px] text-zinc-500">{seed.videoTitle ? `${seed.author || 'Unknown viewer'} on ${seed.videoTitle}` : 'Saved story idea'}{seed.category ? ` · ${seed.category}` : ''}{seed.register ? ` · ${seed.register}` : ''}. Sent to every AI prompt for this episode.</p>
    </div>
  );
}

/** Props: see App. `paste` groups the Full Script Input props, `ai` the polish / expansion handlers. */
export default function ScriptStudioView({ episode, episodes = [], patch, notify, actions, pinned, onUnpin, paste, bridge, ai, auditIssues, onPronounChange, onOpenLore }) {
  const runtime = calcRuntime(episode.blocks);
  // Quick Cue Toolbar: remembers the phase text box used last (element kept in a ref, label in state).
  const fieldRef = useRef(null);
  const [target, setTarget] = useState(null);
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
  const hasBlocks = episode.blocks.length > 0;
  const [calOpen, setCalOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  // v1.9.0: apply (or clear) the calibrated WPM. withBlocks re-times every Act, so runtime and Auto-Chapters follow it.
  const applyCalibration = (cal) => {
    patch((e) => {
      const next = { ...e, wpmCalibration: normalizeWpmCalibration(cal) };
      return withBlocks(next, e.blocks.map(normalizeBlock)); // re-time from the register WPM first, then the calibrated override on top
    });
    notify('ok', cal ? `Pacing set to ${cal.wpm} WPM for all 5 Acts. Runtime and chapters now match your real voice-over.` : 'Calibration cleared. Pacing follows the vocal registers again.');
  };

  return (
    <div className={GRID_65_35}>
      <div className="min-w-0 space-y-3.5">
        {episode.ideaSeed && <IdeaSeedBanner seed={episode.ideaSeed} />}
        {pinned && <PinnedBanner pinned={pinned} onUnpin={onUnpin} />}

        <FullScriptPastePanel {...paste} />
        {bridge.open && (
          <Suspense fallback={<div className="rounded-xl border border-[#27272a] bg-[#121215] p-4 text-sm text-zinc-400">Loading Manual AI Bridge...</div>}>
            <ManualAiBridge scriptText={paste.text} seriesContext={bridge.seriesContext} onApply={bridge.onApply} onClose={bridge.onClose} />
          </Suspense>
        )}

        <PacingBar runtime={runtime} onShortCut={() => actions.applyPreset('short')} onFullCut={() => actions.applyPreset('full')} onCalibrate={() => setCalOpen(true)} calibration={episode.wpmCalibration} />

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

        <PhaseEditor
          blocks={episode.blocks}
          actions={actions}
          polishingAct={ai.polishingAct}
          anyBusy={Boolean(ai.busy) || Boolean(ai.polishingAct)}
          onPolish={ai.onPolish}
          onCopyPrompt={ai.onCopyPrompt}
          onMergeLegacy={ai.onMergeLegacy}
          headers={episode.phaseHeaders}
          formal={/saya|anda/i.test(episode.pronounRegister)}
          onFocusField={onFocusField}
          expandKey={`${episode.id}:${episode.structuredAt}`}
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
            onPronounChange={onPronounChange}
            onOpenLore={onOpenLore}
          />
        </Suspense>
      )}
      <aside className={STICKY_COL} aria-label="Script HUD and production sheet">
        <ScriptHud
          episode={episode}
          episodes={episodes}
          extraIssues={auditIssues}
          onPronounChange={onPronounChange}
          onOpenAudit={() => setAuditOpen(true)}
          onOpenLore={onOpenLore}
        />
        <PolishLog polish={episode.polish} onRevert={ai.onRevertPolish} />
        <CueToolbar target={target} onInsert={insertCue} />
        <ProductionSheet episode={episode} patch={patch} notify={notify} />
      </aside>
    </div>
  );
}

import { calcRuntime, formatDuration } from '../core/retentionEngine.js';
import FullScriptPastePanel from './FullScriptPastePanel.jsx';
import ManualAiBridge from './ManualAiBridge.jsx';
import PacingBar from './PacingBar.jsx';
import PhaseEditor from './PhaseEditor.jsx';
import ProductionSheet from './ProductionSheet.jsx';
import ScriptHud from './ScriptHud.jsx';
import { BTN, GRID_65_35, STICKY_COL } from './ui.jsx';

// Episode Studio > 5-Act Script & Pacing, 65% / 35%.
//   Left   pinned director rules, Full Script Input (+ inline Manual AI Bridge), 10:00 pacing bar, 5 phase cards
//   Right  Live Script HUD above the compact Production Sheet (sticky)
// All state and AI calls live in App; this file only lays the pieces out.

function PinnedBanner({ pinned, onUnpin }) {
  return (
    <div role="note" className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-amber-300">Pinned director rules</h3>
        <span className="text-xs text-zinc-500">from the review of “{pinned.episodeTitle || 'previous episode'}”. Sent to every AI prompt for this episode.</span>
        <button type="button" onClick={onUnpin} className="ml-auto rounded-md px-2 py-0.5 text-xs text-zinc-500 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">Unpin</button>
      </div>
      <ol className="mt-1.5 list-decimal space-y-0.5 pl-5 text-[13px] text-zinc-200">
        {pinned.rules.map((r, i) => <li key={i}>{r}</li>)}
      </ol>
    </div>
  );
}

/** Props: see App. `paste` groups the Full Script Input props, `ai` the polish / expansion handlers. */
export default function ScriptStudioView({ episode, patch, notify, actions, pinned, onUnpin, paste, bridge, ai, auditIssues, onPronounChange }) {
  const runtime = calcRuntime(episode.blocks);
  const hasBlocks = episode.blocks.length > 0;

  return (
    <div className={GRID_65_35}>
      <div className="min-w-0 space-y-3.5">
        {pinned && <PinnedBanner pinned={pinned} onUnpin={onUnpin} />}

        <FullScriptPastePanel {...paste} />
        {bridge.open && <ManualAiBridge scriptText={paste.text} seriesContext={bridge.seriesContext} onApply={bridge.onApply} onClose={bridge.onClose} />}

        <PacingBar runtime={runtime} onShortCut={() => actions.applyPreset('short')} onFullCut={() => actions.applyPreset('full')} />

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
        />
      </div>

      <aside className={STICKY_COL} aria-label="Script HUD and production sheet">
        <ScriptHud episode={episode} extraIssues={auditIssues} onPronounChange={onPronounChange} />
        <ProductionSheet episode={episode} patch={patch} notify={notify} />
      </aside>
    </div>
  );
}

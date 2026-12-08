import { useMemo, useState } from 'react';
import { PHASE_DEFINITIONS, countSplitActs } from '../core/schema.js';
import { isInCut } from '../core/retentionEngine.js';
import PhaseCard from './PhaseCard.jsx';

const BTN =
  'vs-touch vs-spring inline-flex min-h-[1.9rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.08] bg-[#18181D] px-2.5 py-1 text-xs font-medium text-zinc-200 ' +
  'hover:border-white/[0.14] hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/55 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100';

/**
 * The 5-Act editor: five collapsible cards, one per phase, plus Focus Mode (Zen) toggle in the toolbar.
 */
export default function PhaseEditor({
  blocks,
  actions,
  notify,
  polishingAct,
  anyBusy,
  onPolish,
  onCopyPrompt,
  onMergeLegacy,
  headers = {},
  formal = false,
  onFocusField,
  expandKey = '',
  zenMode = false,
  onToggleZen,
  flashActs = null,
}) {
  const populated = () => new Set(PHASE_DEFINITIONS.map((_, i) => i + 1).filter((act) => blocks.some((b) => b.act === act && b.text.trim())));
  const [open, setOpen] = useState(() => (populated().size ? populated() : new Set([1])));
  const [seenKey, setSeenKey] = useState(expandKey);
  const [seenFlashSeq, setSeenFlashSeq] = useState(0);
  if (seenKey !== expandKey) {
    setSeenKey(expandKey);
    setOpen(populated().size ? populated() : new Set([1]));
  }
  if (flashActs?.seq && flashActs.seq !== seenFlashSeq) {
    setSeenFlashSeq(flashActs.seq);
    if (Array.isArray(flashActs.acts) && flashActs.acts.length) {
      setOpen((s) => new Set([...s, ...flashActs.acts]));
    }
  }
  const toggle = (act) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(act)) next.delete(act);
      else next.add(act);
      return next;
    });

  const acts = useMemo(() => {
    let t = 0;
    const list = [];
    for (let i = 0; i < PHASE_DEFINITIONS.length; i++) {
      const def = PHASE_DEFINITIONS[i];
      const act = i + 1;
      const mine = blocks.filter((b) => b.act === act);
      const startSec = t;
      t += mine.filter(isInCut).reduce((s, b) => s + b.seconds, 0);
      list.push({
        act,
        title: def.title,
        core: mine.find((b) => b.kind === 'core'),
        scenes: mine.filter((b) => b.kind === 'expansion'),
        range: { startSec, endSec: t },
      });
    }
    return list;
  }, [blocks]);

  const split = countSplitActs(blocks);

  return (
    <div className="space-y-2.5">
      {split > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-[#D4A359]/30 bg-[#D4A359]/5 px-4 py-2.5 text-sm text-[#D4A359]">
          {split} {split === 1 ? 'act is' : 'acts are'} still split into many small beat cards. Merge them into one card per phase. Your text and pauses are kept.
          <button type="button" onClick={onMergeLegacy} className={`${BTN} ml-auto`}>Merge into 5 phase cards</button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[13px] font-semibold uppercase tracking-wider text-zinc-400">5-Act Script</h2>
          {zenMode && (
            <span className="rounded-full border border-[#F0789E]/40 bg-[#F0789E]/12 px-2 py-0.5 text-[11px] font-semibold text-[#F0789E]">
              Zen Active
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onToggleZen && (
            <button
              type="button"
              onClick={onToggleZen}
              aria-pressed={zenMode}
              title={zenMode ? 'Exit Focus Mode and restore HUD & panels' : 'Focus Mode (Zen): hide side panels so the 5-Act editor spans full width'}
              className={`${BTN} ${
                zenMode
                  ? '!border-[#F0789E]/55 !bg-[#1E1E26] !text-[#FAFAFA] shadow-[inset_0_-1.5px_0_0_#F0789E]'
                  : ''
              }`}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {zenMode ? (
                  <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" />
                ) : (
                  <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                )}
              </svg>
              <span>{zenMode ? 'Exit Focus Mode' : 'Focus Mode (Zen)'}</span>
            </button>
          )}
          <button type="button" onClick={() => setOpen(new Set([1, 2, 3, 4, 5]))} className={BTN}>Expand all</button>
          <button type="button" onClick={() => setOpen(new Set())} className={BTN}>Collapse all</button>
        </div>
      </div>
      {acts.map((a) => (
        <PhaseCard
          key={a.act}
          {...a}
          header={headers[PHASE_DEFINITIONS[a.act - 1].key]}
          formal={formal}
          onFocusField={onFocusField}
          open={open.has(a.act)}
          onToggle={() => toggle(a.act)}
          notify={notify}
          flashSeq={flashActs?.acts?.includes(a.act) ? flashActs.seq : 0}
          actions={{
            ...actions,
            addBlock: (act, kind) => {
              actions.addBlock(act, kind);
              setOpen((s) => new Set(s).add(act));
            },
          }}
          polishing={polishingAct?.act === a.act ? polishingAct : null}
          anyBusy={anyBusy}
          onPolish={onPolish}
          onCopyPrompt={onCopyPrompt}
        />
      ))}
    </div>
  );
}

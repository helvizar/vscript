import { useMemo, useState } from 'react';
import { PHASE_DEFINITIONS, countSplitActs } from '../core/schema.js';
import { isInCut } from '../core/retentionEngine.js';
import PhaseCard from './PhaseCard.jsx';

const BTN =
  'vs-touch inline-flex min-h-[2rem] items-center justify-center whitespace-nowrap rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-[13px] font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';

/**
 * The 5-Act editor: exactly five collapsible cards, one per phase. No per-sentence cards.
 * Props: blocks, actions, polishingAct ({ act, text } | null), anyBusy, onPolish, onCopyPrompt, onMergeLegacy
 */
export default function PhaseEditor({ blocks, actions, polishingAct, anyBusy, onPolish, onCopyPrompt, onMergeLegacy, headers = {}, formal = false, onFocusField, expandKey = '' }) {
  const populated = () => new Set(PHASE_DEFINITIONS.map((_, i) => i + 1).filter((act) => blocks.some((b) => b.act === act && b.text.trim())));
  const [open, setOpen] = useState(() => (populated().size ? populated() : new Set([1])));
  // Auto-expand every Act that has script text when an episode is loaded or (re)structured.
  const [seenKey, setSeenKey] = useState(expandKey);
  if (seenKey !== expandKey) {
    setSeenKey(expandKey);
    setOpen(populated().size ? populated() : new Set([1]));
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
    <div className="space-y-3">
      {split > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-amber-200">
          {split} {split === 1 ? 'act is' : 'acts are'} still split into many small beat cards. Merge them into one card per phase. Your text and pauses are kept.
          <button type="button" onClick={onMergeLegacy} className={`${BTN} ml-auto`}>Merge into 5 phase cards</button>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold uppercase tracking-wide text-zinc-400">5-Act script</h2>
        <div className="flex gap-2">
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

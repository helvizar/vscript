import { useMemo, useState } from 'react';
import { PHASE_DEFINITIONS, countSplitActs } from '../core/schema.js';
import { isInCut } from '../core/retentionEngine.js';
import PhaseCard from './PhaseCard.jsx';

const BTN =
  'vs-touch inline-flex min-h-[2rem] items-center justify-center whitespace-nowrap rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';

/**
 * The 5-Act editor: exactly five collapsible cards, one per phase. No per-sentence cards.
 * Props: blocks, actions, polishingAct ({ act, text } | null), anyBusy, onPolish, onCopyPrompt, onMergeLegacy
 */
export default function PhaseEditor({ blocks, actions, polishingAct, anyBusy, onPolish, onCopyPrompt, onMergeLegacy }) {
  const [open, setOpen] = useState(() => new Set([1]));
  const toggle = (act) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(act)) next.delete(act);
      else next.add(act);
      return next;
    });

  const acts = useMemo(() => {
    let t = 0;
    return PHASE_DEFINITIONS.map((def, i) => {
      const act = i + 1;
      const mine = blocks.filter((b) => b.act === act);
      const startSec = t;
      t += mine.filter(isInCut).reduce((s, b) => s + b.seconds, 0);
      return {
        act,
        title: def.title,
        core: mine.find((b) => b.kind === 'core'),
        scenes: mine.filter((b) => b.kind === 'expansion'),
        range: { startSec, endSec: t },
      };
    });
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
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">5-Act script</h2>
        <div className="flex gap-2">
          <button type="button" onClick={() => setOpen(new Set([1, 2, 3, 4, 5]))} className={BTN}>Expand all</button>
          <button type="button" onClick={() => setOpen(new Set())} className={BTN}>Collapse all</button>
        </div>
      </div>
      {acts.map((a) => (
        <PhaseCard
          key={a.act}
          {...a}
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

import { PIPELINE_STEPS, pipelineLabel, toggleStep } from '../core/schema.js';

// Unified 5-Step Production Pipeline Tracker (Episode Studio sub-bar). Replaces the old status toggle.
// Clicking step N completes steps 1..N; clicking the last completed step (or an earlier one) clears it and everything after.
// The status badge is derived from the step count, so status and pipeline can never disagree:
//   0 -> Draft | 1 -> Ready to Record | 2-4 -> In Production | 5 -> Published
// Props: step (0-5), onStep(n)

const BADGE = ['bg-zinc-700 text-zinc-100', 'bg-amber-500 text-zinc-950', 'bg-amber-500 text-zinc-950', 'bg-amber-500 text-zinc-950', 'bg-amber-500 text-zinc-950', 'bg-emerald-500 text-zinc-950'];

export default function PipelineTracker({ step, onStep }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" aria-label="Production pipeline">
      <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${BADGE[step]}`} role="status">{pipelineLabel(step)}</span>
      <ol className="flex min-w-0 flex-wrap items-center gap-1.5">
        {PIPELINE_STEPS.map((label, i) => {
          const n = i + 1;
          const done = step >= n;
          const next = step + 1 === n;
          return (
            <li key={label} className="flex items-center gap-1.5">
              {i > 0 && <span className={`h-px w-3 sm:w-5 ${step >= n ? 'bg-emerald-500/60' : 'bg-[#27272a]'}`} aria-hidden="true" />}
              <button
                type="button"
                aria-pressed={done}
                aria-current={next ? 'step' : undefined}
                onClick={() => onStep(toggleStep(step, n))}
                title={done ? `Click to undo from step ${n}` : `Mark steps 1-${n} as done`}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${
                  done ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : next ? 'border-amber-500/50 text-amber-300 hover:bg-amber-500/10' : 'border-[#27272a] text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <span className={`flex h-4 w-4 items-center justify-center rounded-full text-[11px] font-bold ${done ? 'bg-emerald-500 text-zinc-950' : 'bg-[#27272a] text-zinc-400'}`} aria-hidden="true">{done ? '✓' : n}</span>
                {n}. {label}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

import { PIPELINE_STEPS, pipelineLabel, stepState } from '../core/schema.js';

// 5-Step Production Pipeline Tracker (Episode Studio sub-bar).
// Compact single-row horizontal stepper that fits cleanly at 1024px+ without vertical bloat.
// Props: currentStep (1-5), published (bool), pipelineStep (derived finished-step count), onStep(n), onPublish(bool), hideBadge?

const BADGE = ['bg-zinc-700 text-zinc-100', 'bg-amber-500 text-zinc-950', 'bg-amber-500 text-zinc-950', 'bg-amber-500 text-zinc-950', 'bg-amber-500 text-zinc-950', 'bg-emerald-500 text-zinc-950'];

const STATE_CLS = {
  done: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  active: 'border-amber-500/70 bg-amber-500/15 text-amber-200',
  pending: 'border-[#27272a] text-zinc-500 hover:text-zinc-300',
};
const DOT_CLS = {
  done: 'bg-emerald-500 text-zinc-950',
  active: 'bg-amber-500 text-zinc-950',
  pending: 'bg-[#27272a] text-zinc-400',
};

export default function PipelineTracker({ currentStep, published, pipelineStep, onStep, onPublish, hideBadge = false }) {
  const onFive = currentStep === 5 && !published;
  return (
    <div className="flex min-w-0 items-center gap-2 overflow-x-auto py-0.5" aria-label="Production pipeline">
      {!hideBadge && (
        <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE[pipelineStep]}`} role="status">
          {pipelineLabel(pipelineStep)}
        </span>
      )}
      <ol className="flex min-w-0 flex-nowrap items-center gap-1">
        {PIPELINE_STEPS.map((label, i) => {
          const n = i + 1;
          const st = stepState(currentStep, published, n);
          const isPublishStep = n === 5;
          return (
            <li key={label} className="flex shrink-0 items-center gap-1">
              {i > 0 && <span className={`h-px w-2 xl:w-4 ${n <= currentStep || published ? 'bg-emerald-500/60' : 'bg-[#27272a]'}`} aria-hidden="true" />}
              <button
                type="button"
                aria-current={st === 'active' ? 'step' : undefined}
                aria-label={`Step ${n}, ${label}: ${st === 'done' ? 'done' : st === 'active' ? 'in progress' : 'pending'}`}
                onClick={() => onStep(n)}
                title={st === 'active' ? `In progress: step ${n}` : `Work on step ${n} now (steps before it count as done)`}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium transition-all duration-150 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 xl:px-2.5 xl:py-1 xl:text-[13px] ${STATE_CLS[st]}`}
              >
                <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${DOT_CLS[st]}`} aria-hidden="true">
                  {st === 'done' ? '✓' : n}
                </span>
                <span>{n}. {label}</span>
                {st === 'active' && (
                  <span className="hidden rounded-full bg-amber-500/20 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300 xl:inline">
                    Active
                  </span>
                )}
              </button>
              {isPublishStep && (
                <button
                  type="button"
                  onClick={() => onPublish(!published)}
                  disabled={!onFive && !published}
                  aria-pressed={published}
                  title={published ? 'Published. Click to move step 5 back to In Progress' : onFive ? 'Mark this episode as published' : 'Select step 5 first, then mark it published'}
                  className={`ml-0.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-all duration-150 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60 disabled:cursor-not-allowed disabled:opacity-40 xl:py-1 xl:text-[13px] ${
                    published ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25' : 'border-emerald-500/50 bg-emerald-500 text-zinc-950 hover:bg-emerald-400 disabled:bg-transparent disabled:text-zinc-500'
                  }`}
                >
                  {published ? 'Published ✓' : 'Mark Published ✓'}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

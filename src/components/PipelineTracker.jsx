import { PIPELINE_STEPS, pipelineLabel, stepState } from '../core/schema.js';

// 5-Step Production Pipeline Tracker (Episode Studio sub-bar).
// v1.9.0: the step you click is the one you are working on NOW.
//   step < currentStep  -> green, done (checkmark)
//   step = currentStep  -> yellow, "In Progress"
//   step > currentStep  -> grey, pending
// Step 5 turns green only when you press "Mark Published ✓" (this also sets the status badge to Published).
// Props: currentStep (1-5), published (bool), pipelineStep (derived finished-step count, for the badge), onStep(n), onPublish(bool)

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

export default function PipelineTracker({ currentStep, published, pipelineStep, onStep, onPublish }) {
  const onFive = currentStep === 5 && !published;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" aria-label="Production pipeline">
      <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${BADGE[pipelineStep]}`} role="status">{pipelineLabel(pipelineStep)}</span>
      <ol className="flex min-w-0 flex-wrap items-center gap-1.5">
        {PIPELINE_STEPS.map((label, i) => {
          const n = i + 1;
          const st = stepState(currentStep, published, n);
          const isPublishStep = n === 5;
          return (
            <li key={label} className="flex items-center gap-1.5">
              {i > 0 && <span className={`h-px w-3 sm:w-5 ${n <= currentStep || published ? 'bg-emerald-500/60' : 'bg-[#27272a]'}`} aria-hidden="true" />}
              <button
                type="button"
                aria-current={st === 'active' ? 'step' : undefined}
                aria-label={`Step ${n}, ${label}: ${st === 'done' ? 'done' : st === 'active' ? 'in progress' : 'pending'}`}
                onClick={() => onStep(n)}
                title={st === 'active' ? `You are working on step ${n}` : `Work on step ${n} now (steps before it count as done)`}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${STATE_CLS[st]}`}
              >
                <span className={`flex h-4 w-4 items-center justify-center rounded-full text-[11px] font-bold ${DOT_CLS[st]}`} aria-hidden="true">{st === 'done' ? '✓' : n}</span>
                {n}. {label}
                {st === 'active' && <span className="rounded-full bg-amber-500/20 px-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-300">In progress</span>}
              </button>
              {isPublishStep && (
                <button
                  type="button"
                  onClick={() => onPublish(!published)}
                  disabled={!onFive && !published}
                  aria-pressed={published}
                  title={published ? 'Published. Click to move step 5 back to In Progress' : onFive ? 'Mark this episode as published' : 'Select step 5 first, then mark it published'}
                  className={`rounded-full border px-2.5 py-1 text-[13px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60 disabled:cursor-not-allowed disabled:opacity-40 ${
                    published ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25' : 'border-emerald-500/50 bg-emerald-500 text-zinc-950 hover:bg-emerald-400 disabled:bg-transparent disabled:text-zinc-500'
                  }`}
                >
                  {published ? 'Published ✓ (undo)' : 'Mark Published ✓'}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

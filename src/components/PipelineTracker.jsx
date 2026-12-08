import { PIPELINE_STEPS, pipelineLabel, stepState } from '../core/schema.js';

// 5-Step Production Pipeline Tracker (Episode Studio sub-bar).
// Harmonized Monochrome Pro styling across all steps so no pending step (such as 3. SFX & Mix) ever lights up on its own.

const BADGE = [
  'border border-white/[0.10] bg-[#18181D] text-zinc-200',
  'border border-[#F0789E]/40 bg-[#F0789E]/15 text-[#F0789E]',
  'border border-[#F0789E]/40 bg-[#F0789E]/15 text-[#F0789E]',
  'border border-[#F0789E]/40 bg-[#F0789E]/15 text-[#F0789E]',
  'border border-[#F0789E]/40 bg-[#F0789E]/15 text-[#F0789E]',
  'border border-[#34D399]/40 bg-[#34D399]/15 text-[#34D399]',
];

const STATE_CLS = {
  done: 'border-[#34D399]/35 bg-[#34D399]/[0.08] text-[#34D399] hover:border-[#34D399]/55 hover:bg-[#34D399]/[0.13]',
  active: 'border-[#F0789E]/55 bg-[#1E1E26] text-[#FAFAFA] shadow-[0_0_0_1px_rgba(245,166,186,0.16)]',
  pending: 'border-white/[0.06] bg-[#18181D]/65 text-zinc-500 hover:border-white/[0.12] hover:bg-[#202027] hover:text-zinc-300',
};

export default function PipelineTracker({ currentStep, published, pipelineStep, onStep, onPublish, hideBadge = false }) {
  const onFive = currentStep === 5 && !published;
  return (
    <div className="flex min-w-0 items-center gap-2 overflow-x-auto py-0.5" aria-label="Production pipeline">
      {!hideBadge && (
        <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${BADGE[pipelineStep]}`} role="status">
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
              {i > 0 && (
                <span
                  className={`h-px w-2 xl:w-3.5 ${n <= currentStep || published ? 'bg-[#34D399]/50' : 'bg-white/[0.08]'}`}
                  aria-hidden="true"
                />
              )}
              <button
                type="button"
                aria-current={st === 'active' ? 'step' : undefined}
                aria-label={`Step ${n}, ${label}: ${st === 'done' ? 'done' : st === 'active' ? 'in progress' : 'pending'}`}
                onClick={() => onStep(n)}
                title={st === 'active' ? `In progress: step ${n} (${label})` : `Work on step ${n} now (steps before it count as done)`}
                className={`vs-spring flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 xl:px-3 xl:py-1 xl:text-[13px] ${STATE_CLS[st]}`}
              >
                {st === 'done' ? (
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-[#34D399] text-[10px] font-bold text-[#09090B]" aria-hidden="true">
                    ✓
                  </span>
                ) : st === 'active' ? (
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#F0789E] shadow-[0_0_8px_rgba(240,120,158,0.65)]" aria-hidden="true" />
                ) : (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-600" aria-hidden="true" />
                )}
                <span>{n}. {label}</span>
                {st === 'active' && (
                  <span className="hidden rounded-full bg-[#F0789E]/15 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#F0789E] xl:inline">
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
                  className={`vs-spring ml-0.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100 disabled:active:scale-100 xl:py-1 xl:text-[13px] ${
                    published
                      ? 'border-[#34D399]/50 bg-[#34D399]/15 text-[#34D399] hover:bg-[#34D399]/25'
                      : 'border-[#34D399]/50 bg-[#34D399] text-[#09090B] hover:bg-emerald-300 disabled:border-white/[0.06] disabled:bg-[#18181D]/50 disabled:text-zinc-500'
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

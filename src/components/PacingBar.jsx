import { formatDuration } from '../core/retentionEngine.js';
import { BTN, CARD } from './ui.jsx';

// 10:00 duration pacing bar: Core vs enabled expansions against the 10 minute line.
// v1.9.0: "Calibrate WPM from Audio" opens the True WPM Calibrator; a calibrated episode shows its pace here.
// Props: runtime (calcRuntime result), onShortCut, onFullCut, onCalibrate(), calibration ({ wpm } | null)

const STATUS = {
  short: { text: 'Under 10 minutes', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-400' },
  target: { text: 'Good length, 10 to 15 min', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' },
  long: { text: 'Over 15 minutes', cls: 'border-zinc-600 bg-zinc-800/50 text-zinc-300' },
};

export default function PacingBar({ runtime, onShortCut, onFullCut, onCalibrate, calibration }) {
  const max = Math.max(runtime.longSeconds, 900);
  const pct = (s) => `${(s / max) * 100}%`;
  const status = STATUS[runtime.status];
  return (
    <div className={`${CARD} p-3.5`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-2xl font-semibold tabular-nums text-zinc-100">{formatDuration(runtime.totalSeconds)}</span>
        <span className={`rounded-full border px-2 py-0.5 text-[13px] font-medium ${status.cls}`}>{status.text}</span>
        {calibration && <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[13px] font-medium text-emerald-300" title="Runtime and chapters use your real voice-over pace">Calibrated {calibration.wpm} WPM</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" onClick={onCalibrate} title="Pick your edited voice-over file. Reads only its length, in this browser (0 quota)" className={BTN}>Calibrate WPM from Audio</button>
          <button type="button" onClick={onShortCut} disabled={!runtime.expansionCount} className={BTN}>Short cut (~8 min)</button>
          <button type="button" onClick={onFullCut} disabled={!runtime.expansionCount} className={BTN}>Full cut</button>
        </div>
      </div>
      <div className="relative mt-3 h-2.5 overflow-hidden rounded-full bg-[#27272a]" role="img" aria-label={`Core ${formatDuration(runtime.coreSeconds)}, expansions ${formatDuration(runtime.enabledExpansionSeconds)}, target 10:00`}>
        <div className="absolute inset-y-0 left-0 bg-amber-500" style={{ width: pct(runtime.coreSeconds) }} />
        <div className="absolute inset-y-0 bg-emerald-500" style={{ left: pct(runtime.coreSeconds), width: pct(runtime.enabledExpansionSeconds) }} />
        <div className="absolute inset-y-0 w-px bg-zinc-300" style={{ left: pct(600) }} />
      </div>
      <p className="mt-1.5 text-xs text-zinc-500">
        <span className="text-amber-400">Core {formatDuration(runtime.coreSeconds)}</span> · <span className="text-emerald-400">expansions {formatDuration(runtime.enabledExpansionSeconds)}</span> ({runtime.enabledExpansionCount}/{runtime.expansionCount}) · white line = 10:00
      </p>
    </div>
  );
}

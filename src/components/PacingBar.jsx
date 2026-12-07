import { formatDuration } from '../core/retentionEngine.js';
import { BTN_SMALL, CARD } from './ui.jsx';

// Compact 1-row 10:00 duration pacing strip (v1.11.0 Writer-First Script Studio).
// Keeps runtime, target status, progress meter, WPM calibration, and cut presets in 1 horizontal strip
// so Act 1 starts high above the fold at 1024x904 and 1440px.

const STATUS = {
  short: { label: 'Under 10m', full: 'Under 10 minutes target', cls: 'border-amber-500/35 bg-amber-500/10 text-amber-300' },
  target: { label: '10–15m ✓', full: 'Good length, 10 to 15 minutes', cls: 'border-[#34D399]/35 bg-[#34D399]/10 text-[#34D399]' },
  long: { label: 'Over 15m', full: 'Over 15 minutes', cls: 'border-white/[0.12] bg-[#18181D] text-zinc-300' },
};

export default function PacingBar({ runtime, onShortCut, onFullCut, onCalibrate, calibration }) {
  const max = Math.max(runtime.longSeconds, 900);
  const pct = (s) => `${Math.min(100, (s / max) * 100)}%`;
  const status = STATUS[runtime.status];

  return (
    <div className={`${CARD} flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-3 py-2`} aria-label="Episode pacing strip">
      <span className="text-lg font-semibold leading-none tabular-nums text-[#FAFAFA]">
        {formatDuration(runtime.totalSeconds)}
      </span>
      <span
        title={status.full}
        className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums ${status.cls}`}
      >
        {status.label}
      </span>
      {calibration && (
        <span
          className="whitespace-nowrap rounded-full border border-[#34D399]/35 bg-[#34D399]/10 px-2 py-0.5 text-xs font-medium tabular-nums text-[#34D399]"
          title="Runtime and chapters use your calibrated voice-over pace"
        >
          {calibration.wpm} WPM
        </span>
      )}

      <div className="flex min-w-[7rem] flex-1 items-center gap-2">
        <div
          className="relative h-2 flex-1 overflow-hidden rounded-full bg-[#18181D] ring-1 ring-inset ring-white/[0.06]"
          role="img"
          aria-label={`Core ${formatDuration(runtime.coreSeconds)}, expansions ${formatDuration(runtime.enabledExpansionSeconds)}, target 10:00`}
          title={`Core ${formatDuration(runtime.coreSeconds)} · Expansions ${formatDuration(runtime.enabledExpansionSeconds)} (${runtime.enabledExpansionCount}/${runtime.expansionCount}) · Line = 10:00`}
        >
          <div className="vs-smooth absolute inset-y-0 left-0 bg-[#F5A6BA]" style={{ width: pct(runtime.coreSeconds) }} />
          <div className="vs-smooth absolute inset-y-0 bg-[#34D399]" style={{ left: pct(runtime.coreSeconds), width: pct(runtime.enabledExpansionSeconds) }} />
          <div className="absolute inset-y-0 w-0.5 bg-white/80" style={{ left: pct(600) }} />
        </div>
        <span className="hidden whitespace-nowrap text-[11.5px] tabular-nums text-zinc-400 xl:inline">
          10:00 target
        </span>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onCalibrate}
          title="Calibrate WPM from your edited voice-over file (100% browser-local, 0 quota)"
          className={`${BTN_SMALL} !px-2 !py-1 !text-xs`}
        >
          Calibrate WPM
        </button>
        {runtime.expansionCount > 0 && (
          <>
            <button type="button" onClick={onShortCut} title="Enable expansions up to ~8:00 short cut" className={`${BTN_SMALL} !px-2 !py-1 !text-xs tabular-nums`}>
              ~8m cut
            </button>
            <button type="button" onClick={onFullCut} title="Enable all expansion scenes" className={`${BTN_SMALL} !px-2 !py-1 !text-xs`}>
              Full cut
            </button>
          </>
        )}
      </div>
    </div>
  );
}

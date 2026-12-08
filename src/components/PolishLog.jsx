import { PHASE_DEFINITIONS } from '../core/schema.js';
import { BTN, Panel, Pill } from './ui.jsx';

// AI Polish Log (right HUD). Shows what the AI Script Doctor improved and offers "Revert to Raw Script".
// Props: polish (episode.polish), onRevert()

export default function PolishLog({ polish, onRevert }) {
  const hasRun = polish.log.length > 0 || polish.stats.length > 0 || Boolean(polish.snapshot);
  if (!hasRun) return null;
  const when = polish.applied ? polish.polishedAt : polish.revertedAt || polish.polishedAt;
  return (
    <Panel
      title="AI Polish Log"
      action={
        <span className="flex items-center gap-2">
          <Pill tone={polish.applied ? 'ok' : 'idle'}>{polish.applied ? 'Polished' : 'Raw script'}</Pill>
        </span>
      }
    >
      {polish.stats.length > 0 && (
        <ul className="mb-3 grid grid-cols-5 gap-1.5" aria-label="Words per phase, raw to polished">
          {polish.stats.map((s) => {
            const i = PHASE_DEFINITIONS.findIndex((d) => d.key === s.key);
            const diff = s.rawWords ? Math.round(((s.words - s.rawWords) / s.rawWords) * 100) : 0;
            return (
              <li key={s.key} className="rounded-lg border border-[#27272a] bg-[#09090b] px-1.5 py-1.5 text-center" title={s.kept ? 'Kept the raw text' : 'Polished'}>
                <p className="text-xs text-zinc-500">Act {i + 1}</p>
                <p className="text-sm font-semibold tabular-nums text-zinc-100">{polish.applied ? s.words : s.rawWords}</p>
                <p className={`text-xs tabular-nums ${s.kept ? 'text-zinc-500' : 'text-emerald-400'}`}>{s.kept ? 'raw' : `${diff > 0 ? '+' : ''}${diff}%`}</p>
              </li>
            );
          })}
        </ul>
      )}
      {polish.log.length > 0 && (
        <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-1 text-sm text-zinc-300">
          {polish.log.map((l, i) => (
            <li key={i} className="flex gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#D4A359]" aria-hidden="true" />
              <span>{l}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[13px] text-zinc-500">
        {polish.modelUsed ? `${polish.modelUsed.replace('models/', '')} · ` : ''}
        {when ? new Date(when).toLocaleString() : ''}
      </p>
      <div className="mt-3">
        <button type="button" onClick={onRevert} disabled={!polish.applied} className={`${BTN} w-full`}>
          Revert to Raw Script
        </button>
      </div>
    </Panel>
  );
}

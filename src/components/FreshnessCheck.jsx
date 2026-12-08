import { useDeferredValue, useMemo } from 'react';
import { analyzeFreshness } from '../core/freshness.js';
import { Pill } from './ui.jsx';

// Live Script HUD > Freshness Check. 100% local, 0 API quota.
// Compares Act 1's opening 30 seconds and recurring 3-4 word phrases with every other saved episode.

export default function FreshnessCheck({ episode, episodes }) {
  const ep = useDeferredValue(episode);
  const all = useDeferredValue(episodes);
  const r = useMemo(() => analyzeFreshness(ep, all), [ep, all]);
  const bar = r.tone === 'ok' ? 'bg-[#34D399]' : r.tone === 'warn' ? 'bg-[#D4A359]' : 'bg-[#FB7185]';

  return (
    <section className="mt-2.5 border-t border-white/[0.06] pt-2.5" aria-label="Freshness check">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[13px] font-semibold text-[#FAFAFA]">Freshness Check</h4>
        <span className="rounded border border-white/[0.10] bg-[#18181D] px-1.5 py-0.5 text-[10.5px] font-medium text-zinc-300">
          0 quota
        </span>
        {r.status !== 'empty' && (
          <span className="ml-auto flex items-center gap-1.5">
            <Pill tone={r.tone} title="Freshness Score">{r.score}%</Pill>
            <Pill tone={r.tone}>{r.label}</Pill>
          </span>
        )}
      </div>
      {r.status === 'empty' && <p className="mt-1 text-xs text-zinc-400">Write or structure the script to compare against other episodes.</p>}
      {r.status === 'alone' && <p className="mt-1 text-xs text-zinc-400">First scripted episode in workspace — fresh by default.</p>}
      {r.status === 'ok' && (
        <>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#18181D]" role="img" aria-label={`Freshness ${r.score} percent, ${r.label}`}>
            <div className={`h-full rounded-full vs-smooth ${bar}`} style={{ width: `${r.score}%` }} />
          </div>
          {r.repeats.length === 0 ? (
            <p className="mt-1 text-xs text-[#34D399]">No repeated hooks across {r.compared} {r.compared === 1 ? 'episode' : 'episodes'}.</p>
          ) : (
            <ul className="mt-1.5 space-y-1" aria-label="Repeated lines and phrases">
              {r.repeats.map((x, i) => (
                <li key={i} className="rounded-lg border border-white/[0.06] bg-[#18181D] px-2.5 py-1.5 text-xs">
                  <span className="text-zinc-200">{`“${x.text}”`}</span>
                  <span className="mt-0.5 block text-[11px] text-zinc-400">
                    {x.kind === 'opening' ? 'Opening line' : 'Overused phrase'} · also in <span className="text-[#F0789E]">{x.episodeTitle}</span>
                    {x.count > 1 ? ` +${x.count - 1}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

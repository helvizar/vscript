import { useDeferredValue, useMemo } from 'react';
import { analyzeFreshness } from '../core/freshness.js';
import { Pill } from './ui.jsx';

// Live Script HUD > Freshness Check. 100% local, 0 API quota.
// Compares Act 1's opening 30 seconds and recurring 3-4 word phrases with every other saved episode.
// Props: episode, episodes

export default function FreshnessCheck({ episode, episodes }) {
  const ep = useDeferredValue(episode);
  const all = useDeferredValue(episodes);
  const r = useMemo(() => analyzeFreshness(ep, all), [ep, all]);
  const bar = r.tone === 'ok' ? 'bg-emerald-400' : r.tone === 'warn' ? 'bg-amber-400' : 'bg-rose-400';

  return (
    <section className="mt-3 border-t border-[#27272a] pt-3" aria-label="Freshness check">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold text-zinc-100">Freshness Check</h4>
        <span className="text-xs text-zinc-500">local · 0 quota</span>
        {r.status !== 'empty' && (
          <span className="ml-auto flex items-center gap-1.5">
            <Pill tone={r.tone} title="Freshness Score">{r.score}%</Pill>
            <Pill tone={r.tone}>{r.label}</Pill>
          </span>
        )}
      </div>
      {r.status === 'empty' && <p className="mt-2 text-[13px] text-zinc-600">Write or structure the script to compare it with your other episodes.</p>}
      {r.status === 'alone' && <p className="mt-2 text-[13px] text-zinc-500">No other saved episode has a script yet, so there is nothing to repeat. Fresh by default.</p>}
      {r.status === 'ok' && (
        <>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#09090b]" role="img" aria-label={`Freshness ${r.score} percent, ${r.label}`}>
            <div className={`h-full rounded-full ${bar}`} style={{ width: `${r.score}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">Compared with {r.compared} other {r.compared === 1 ? 'episode' : 'episodes'}. Act 1 opening 30s and 3-4 word phrases; aku, kamu, halo and common stopwords are ignored.</p>
          {r.repeats.length === 0 ? (
            <p className="mt-2 text-[13px] text-emerald-400">No repeated opening lines or overused phrases found.</p>
          ) : (
            <ul className="mt-2 space-y-1.5" aria-label="Repeated lines and phrases">
              {r.repeats.map((x, i) => (
                <li key={i} className="rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1.5 text-[13px]">
                  <span className="text-zinc-200">{`“${x.text}”`}</span>
                  <span className="mt-0.5 block text-xs text-zinc-500">
                    {x.kind === 'opening' ? 'Opening line' : 'Overused phrase'} · also in <span className="text-amber-300">{x.episodeTitle}</span>
                    {x.count > 1 ? ` and ${x.count - 1} more` : ''}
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

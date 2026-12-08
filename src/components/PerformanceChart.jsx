import { useMemo } from 'react';
import { Panel } from './ui.jsx';

// Last 10 Videos Performance: horizontal bars for Views and 30s hook retention, newest first.
// Each bar carries its number, so color is never the only signal. A 65% marker shows the hook benchmark.
// Props: videos (synced channel videos)

const HOOK_TARGET = 65;
const fmt = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K` : String(n));

export default function PerformanceChart({ videos }) {
  const rows = useMemo(
    () => [...videos].sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt))).slice(0, 10),
    [videos]
  );
  const maxViews = Math.max(1, ...rows.map((v) => v.views || 0));
  if (!rows.length) return null;

  return (
    <Panel title="Last 10 videos performance" hint="Views and 30s hook retention, newest first">
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-zinc-400" aria-hidden="true">
        <span className="flex items-center gap-2"><span className="h-2.5 w-5 rounded-sm bg-[#F0789E]" />Views</span>
        <span className="flex items-center gap-2"><span className="h-2.5 w-5 rounded-sm bg-emerald-500" />30s hook retention</span>
        <span className="flex items-center gap-2"><span className="h-3 w-0.5 bg-zinc-300" />{HOOK_TARGET}% target</span>
      </div>
      <ol className="space-y-3">
        {rows.map((v) => {
          const hook = v.retention?.audienceWatchRatio30s == null ? null : v.retention.audienceWatchRatio30s * 100;
          const views = v.views || 0;
          return (
            <li key={v.id}>
              <p className="truncate text-sm text-zinc-200" title={v.title}>{v.title}</p>
              <div className="mt-1 space-y-1">
                <div className="flex items-center gap-2">
                  <div className="h-3 flex-1 overflow-hidden rounded-sm bg-[#09090b]" role="img" aria-label={`${views} views`}>
                    <div className="h-full rounded-sm bg-[#F0789E]" style={{ width: `${Math.max(1.5, (views / maxViews) * 100)}%` }} />
                  </div>
                  <span className="w-14 shrink-0 text-right text-[13px] tabular-nums text-zinc-300">{fmt(views)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative h-3 flex-1 overflow-hidden rounded-sm bg-[#09090b]" role="img" aria-label={hook === null ? 'No 30 second retention data' : `${hook.toFixed(0)} percent still watching at 30 seconds`}>
                    {hook !== null && <div className="h-full rounded-sm bg-emerald-500" style={{ width: `${Math.min(100, Math.max(1.5, hook))}%` }} />}
                    <div className="absolute inset-y-0 w-0.5 bg-zinc-300/80" style={{ left: `${HOOK_TARGET}%` }} />
                  </div>
                  <span className={`w-14 shrink-0 text-right text-[13px] tabular-nums ${hook !== null && hook >= HOOK_TARGET ? 'text-emerald-400' : 'text-zinc-300'}`}>{hook === null ? '—' : `${hook.toFixed(0)}%`}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

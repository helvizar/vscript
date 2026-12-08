import { useMemo, useState } from 'react';
import { formatDuration } from '../core/retentionEngine.js';
import { channelInsights, topPerformers } from '../core/channelInsights.js';
import { connectVideoToEpisode, sameTitle } from '../core/videoLink.js';
import { signOut, syncFromYouTube } from '../core/youtubeService.js';
import { clearYouTubeCache, loadSettings, loadYouTubeCache, saveYouTubeCache } from '../core/storageAdapter.js';
import PerformanceChart from './PerformanceChart.jsx';
import { BTN, BTN_AMBER, CARD, GRID_60_40, Panel, Stat } from './ui.jsx';

// Dashboard > Analytics. Channel-wide only: no episode dropdowns, no Connect Video.
// Video linking lives in Episode Studio > Episode Review. A sync still refreshes the numbers of episodes
// that are already linked (local copy, no AI call).
//   Left 60%   KPI row + channel videos table
//   Right 40%  Top performers + channel content insights

const fmtInt = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString());
const fmtDateTime = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString();
};
const hookPct = (v) => (v.retention?.audienceWatchRatio30s == null ? null : v.retention.audienceWatchRatio30s * 100);
const fmtHook = (v) => (hookPct(v) === null ? '—' : `${hookPct(v).toFixed(0)}%`);

// A cached snapshot is only used when it has the shape the panel reads, so an old or damaged cache cannot crash it.
const isUsableSync = (d) => Boolean(d) && typeof d === 'object' && Boolean(d.channel) && typeof d.channel === 'object' && Array.isArray(d.videos);
function readCachedSync() {
  const cached = loadYouTubeCache();
  return cached && isUsableSync(cached.data) ? cached : null;
}

const SORTS = {
  date: { label: 'Newest', fn: (a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)) },
  views: { label: 'Most views', fn: (a, b) => (b.views || 0) - (a.views || 0) },
  hook: { label: 'Best 30s hook', fn: (a, b) => (hookPct(b) ?? -1) - (hookPct(a) ?? -1) },
};

function SaveSwipeButton({ video, swipe, label = '+ Bank', full = false }) {
  if (!swipe) return null;
  const saved = swipe.has(video);
  return (
    <button type="button" onClick={() => swipe.onSaveVideo(video)} disabled={saved} aria-label={`${saved ? 'Saved to' : 'Save to'} Hook Bank: ${video.title}`} title={saved ? 'Already in the Hook Bank' : 'Save this title (and its hook, when linked to an episode) to the Hook & Title Bank'} className="shrink-0 rounded-md border border-[#27272a] bg-[#09090b] px-2 py-0.5 text-xs font-medium text-[#D4A359] transition-colors hover:border-[#F0789E]/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-default disabled:text-zinc-500 disabled:hover:border-[#27272a]">
      {saved ? 'Saved' : full ? '+ Save to Hook Bank' : label}
    </button>
  );
}

function VideoTable({ videos, swipe }) {
  const [sort, setSort] = useState('date');
  const rows = useMemo(() => [...videos].sort(SORTS[sort].fn), [videos, sort]);
  const grid = 'grid grid-cols-[minmax(0,1fr)_4.5rem_3.25rem_4rem_3.5rem_3.25rem_3.5rem_4.25rem] items-center gap-2';
  return (
    <Panel
      title="Channel videos"
      hint={`${videos.length} synced from @diovesper`}
      action={
        <select id="analytics-video-sort" name="analytics-video-sort" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort videos" className="rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-1 text-[13px] text-zinc-200 focus:border-[#F0789E]/50 focus:outline-none">
          {Object.entries(SORTS).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
        </select>
      }
    >
      {!rows.length ? (
        <p className="text-sm text-zinc-500">No uploads found on this channel.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#27272a]">
          <div className="min-w-[50rem]">
            <div className={`${grid} border-b border-[#27272a] bg-[#09090b] px-3 py-1.5 text-xs font-medium uppercase tracking-wide text-zinc-500`} role="row">
              <span>Title</span><span>Published</span><span className="text-right">Length</span><span className="text-right">Views</span><span className="text-right">Likes</span><span className="text-right">30s</span><span className="text-right">Avg dur.</span><span className="text-right">Bank</span>
            </div>
            <ul className="max-h-[30rem] divide-y divide-[#27272a] overflow-y-auto">
              {rows.map((v) => (
                <li key={v.id} className={`${grid} px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-900/40`}>
                  <span className="truncate text-zinc-100" title={v.title}>{v.title}</span>
                  <span className="text-[13px] text-zinc-500">{new Date(v.publishedAt).toLocaleDateString()}</span>
                  <span className="text-right tabular-nums">{formatDuration(v.durationSec)}</span>
                  <span className="text-right tabular-nums">{fmtInt(v.views)}</span>
                  <span className="text-right tabular-nums">{fmtInt(v.likes)}</span>
                  <span className={`text-right tabular-nums ${hookPct(v) !== null && hookPct(v) >= 65 ? 'text-emerald-400' : ''}`}>{fmtHook(v)}</span>
                  <span className="text-right tabular-nums">{v.retention?.averageViewDuration != null ? formatDuration(v.retention.averageViewDuration) : '—'}</span>
                  <span className="text-right"><SaveSwipeButton video={v} swipe={swipe} /></span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Panel>
  );
}

function RankList({ title, items, metric, swipe }) {
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</h4>
      {items.length ? (
        <ol className="mt-1.5 space-y-1">
          {items.map((v, i) => (
            <li key={v.id} className="flex items-center gap-2 text-sm">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#F0789E]/15 text-xs font-semibold text-[#F0789E]">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-zinc-200" title={v.title}>{v.title}</span>
              <span className="shrink-0 tabular-nums text-zinc-400">{metric(v)}</span>
              <SaveSwipeButton video={v} swipe={swipe} full />
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-1.5 text-[13px] text-zinc-600">No data yet.</p>
      )}
    </div>
  );
}

function InsightRows({ title, rows }) {
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.avgViews), 1);
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</h4>
      <ul className="mt-1.5 space-y-1.5">
        {rows.map((r) => (
          <li key={r.label} className="text-[13px]">
            <div className="flex items-baseline justify-between gap-2 text-zinc-300">
              <span className="truncate">{r.label} <span className="text-zinc-600">· {r.count} {r.count === 1 ? 'video' : 'videos'}</span></span>
              <span className="shrink-0 tabular-nums text-zinc-400">{fmtInt(r.avgViews)} avg{r.avgHook !== null ? ` · ${r.avgHook.toFixed(0)}% @30s` : ''}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#09090b]"><div className="h-full rounded-full bg-[#D4A359]/80" style={{ width: `${Math.max(4, (r.avgViews / max) * 100)}%` }} /></div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Props:
 *   episodes          all normalized episodes (only used to refresh already-linked ones after a sync)
 *   onEpisodeChange   (updatedEpisode) => void, saved by the parent
 *   onOpenSettings    () => void
 */
export default function AnalyticsPanel({ episodes, onEpisodeChange, onOpenSettings, swipe }) {
  const [cache, setCache] = useState(readCachedSync); // { savedAt, data } or null
  const [cacheWarning, setCacheWarning] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');

  const sync = cache ? cache.data : null;
  const lastSyncedAt = cache ? cache.savedAt || cache.data.syncedAt || '' : '';
  const videos = useMemo(() => sync?.videos || [], [sync]);

  const totals = useMemo(() => {
    const views = videos.reduce((s, x) => s + (x.views || 0), 0);
    return { count: videos.length, views, avg: videos.length ? Math.round(views / videos.length) : 0 };
  }, [videos]);
  const top = useMemo(() => topPerformers(videos), [videos]);
  const insights = useMemo(() => channelInsights(videos), [videos]);

  const commitSync = (data) => {
    try {
      setCache(saveYouTubeCache(data));
      setCacheWarning('');
    } catch (e) {
      setCache({ savedAt: new Date().toISOString(), data });
      setCacheWarning(`${e.message} The sync is shown now but will not survive a refresh.`);
    }
  };

  const handleSync = async () => {
    const settings = loadSettings();
    if (!settings.googleClientId) {
      setError('Add your Google OAuth client ID in settings first.');
      onOpenSettings?.();
      return;
    }
    setError('');
    setBusy(true);
    try {
      const data = await syncFromYouTube({ clientId: settings.googleClientId, onProgress: setProgress });
      commitSync(data);
      // Refresh every episode that is already linked (or has the same title). Local only, no AI call.
      data.videos.forEach((v) => {
        const ep = episodes.find((e) => e.youtube.videoId === v.id) || episodes.find((e) => !e.youtube.videoId && e.title && sameTitle(e.title, v.title));
        if (ep) onEpisodeChange(connectVideoToEpisode(ep, v, data.syncedAt));
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const handleDisconnect = () => {
    signOut();
    clearYouTubeCache();
    setCache(null);
    setCacheWarning('');
  };

  return (
    <section className={GRID_60_40} aria-label="Analytics">
      <div className="min-w-0 space-y-3.5">
        <div className={`${CARD} flex flex-wrap items-center gap-x-3 gap-y-2 border-[#D4A359]/30 px-4 py-3`}>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-zinc-100">YouTube channel sync</h2>
            <p className="text-[13px] text-zinc-500">Videos, views, likes, retention. No AI used.{sync && lastSyncedAt ? ` Last synced ${fmtDateTime(lastSyncedAt)}.` : ''}</p>
          </div>
          {sync && <button type="button" onClick={handleDisconnect} disabled={busy} className={BTN}>Disconnect</button>}
          <button type="button" onClick={handleSync} disabled={busy} className={BTN_AMBER}>{busy ? 'Syncing...' : sync ? 'Sync Now' : 'Connect and sync'}</button>
          <div aria-live="polite" className="basis-full text-[13px] empty:hidden">
            {busy && progress && <p className="text-zinc-400">{progress}</p>}
            {error && <p className="text-rose-400" role="alert">{error}</p>}
            {!busy && cacheWarning && <p className="text-[#D4A359]" role="alert">{cacheWarning}</p>}
          </div>
        </div>

        {sync ? (
          <>
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
              <Stat label="Subscribers" value={fmtInt(sync.channel.subscribers)} />
              <Stat label="Synced Videos" value={fmtInt(totals.count)} />
              <Stat label="Total Views" value={fmtInt(totals.views)} />
              <Stat label="Avg Views / Video" value={fmtInt(totals.avg)} />
            </div>
            <VideoTable videos={videos} swipe={swipe} />
            <PerformanceChart videos={videos} />
          </>
        ) : (
          !busy && <div className={`${CARD} p-4 text-sm text-zinc-500`}>Sync your channel to see subscribers, video performance and insights here.</div>
        )}
      </div>

      <div className="min-w-0 space-y-3.5">
        <Panel title="Top performers" hint="Best three by reach and by listener hold">
          <div className="space-y-3">
            <RankList title="Top 3 by views" items={top.byViews} metric={(v) => `${fmtInt(v.views)} views`} swipe={swipe} />
            <RankList title="Top 3 by 30s hook retention" items={top.byHook} metric={(v) => `${fmtHook(v)} @30s`} swipe={swipe} />
          </div>
        </Panel>
        <Panel title="Channel content insights" hint="Themes and formats across @diovesper uploads">
          {!videos.length ? (
            <p className="text-sm text-zinc-500">Sync your channel to see which themes and formats perform best.</p>
          ) : (
            <div className="space-y-3">
              {insights.lines.length > 0 && (
                <ul className="space-y-1 text-sm text-zinc-300">
                  {insights.lines.map((l) => (
                    <li key={l} className="flex gap-2"><span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[#D4A359]" aria-hidden="true" /><span>{l}</span></li>
                  ))}
                </ul>
              )}
              <InsightRows title="Themes by average views" rows={insights.themes} />
              <InsightRows title="Length buckets" rows={insights.lengths} />
              {!insights.themes.length && <p className="text-[13px] text-zinc-600">No known themes in the titles yet. Length buckets above still apply.</p>}
            </div>
          )}
        </Panel>
      </div>
    </section>
  );
}

import { useMemo, useState } from 'react';
import { normalizeEpisode } from '../core/schema.js';
import { formatDuration } from '../core/retentionEngine.js';
import { signOut, syncFromYouTube } from '../core/youtubeService.js';
import { clearYouTubeCache, loadSettings, loadYouTubeCache, saveYouTubeCache } from '../core/storageAdapter.js';

// Channel Hub > Analytics. Channel-wide: sync the channel, see every video, connect a video to an episode.
// Connect Video copies stats, retention and top comments onto the episode in under a second. It never calls Gemini.
// The AI diagnosis lives in Episode Studio > Episode Review.

const CARD = 'rounded-xl border border-[#27272a] bg-[#121215]';
const BTN =
  'vs-touch inline-flex min-h-[2rem] items-center justify-center whitespace-nowrap rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-sm font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';
const BTN_AMBER =
  'vs-touch inline-flex min-h-[2rem] items-center justify-center whitespace-nowrap rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-60';

const fmtInt = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString());
const fmtDateTime = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString();
};

// A cached snapshot is only used when it has the shape the panel reads, so an old or damaged cache cannot crash it.
const isUsableSync = (d) => Boolean(d) && typeof d === 'object' && Boolean(d.channel) && typeof d.channel === 'object' && Array.isArray(d.videos);
function readCachedSync() {
  const cached = loadYouTubeCache();
  return cached && isUsableSync(cached.data) ? cached : null;
}

function Stat({ label, value }) {
  return (
    <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-zinc-100">{value}</p>
    </div>
  );
}

/** Copies a synced video's numbers onto the episode. Keeps old values where YouTube returned nothing new. 0 API calls. */
export function connectVideoToEpisode(episode, video, syncedAt) {
  const r = video.retention || {};
  return normalizeEpisode({
    ...episode,
    metrics: {
      ...episode.metrics,
      views: video.views,
      likes: video.likes,
      commentCount: video.commentCount,
      averageViewDuration: r.averageViewDuration ?? episode.metrics.averageViewDuration,
      averageViewPercentage: r.averageViewPercentage ?? episode.metrics.averageViewPercentage,
      audienceWatchRatio30s: r.audienceWatchRatio30s ?? episode.metrics.audienceWatchRatio30s,
      retentionCurve: r.curve?.length ? r.curve : episode.metrics.retentionCurve,
    },
    youtube: { videoId: video.id, syncedAt, durationSec: video.durationSec, topComments: video.topComments },
  });
}

/** Detaches the video and clears the numbers that came from YouTube. Manual CTR / Impressions stay. */
export function unlinkVideoFromEpisode(episode) {
  return normalizeEpisode({
    ...episode,
    metrics: {
      ...episode.metrics,
      views: null,
      likes: null,
      commentCount: null,
      averageViewDuration: null,
      averageViewPercentage: null,
      audienceWatchRatio30s: null,
      retentionCurve: [],
    },
    youtube: { videoId: '', syncedAt: '', durationSec: null, topComments: [] },
  });
}

const sameTitle = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Props:
 *   episodes            all normalized episodes
 *   onEpisodeChange     (updatedEpisode) => void, saved by the parent
 *   onOpenSettings      () => void
 *   onOpenReview        (episodeId) => void, opens Episode Studio > Episode Review for that episode
 */
export default function AnalyticsPanel({ episodes, onEpisodeChange, onOpenSettings, onOpenReview }) {
  const [cache, setCache] = useState(readCachedSync); // { savedAt, data } or null
  const [cacheWarning, setCacheWarning] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [picked, setPicked] = useState({}); // videoId -> episodeId chosen in the row
  const [justConnected, setJustConnected] = useState(null); // { videoId, episodeId }

  const sync = cache ? cache.data : null;
  const lastSyncedAt = cache ? cache.savedAt || cache.data.syncedAt || '' : '';

  const owner = useMemo(() => {
    const map = new Map();
    episodes.forEach((e) => e.youtube.videoId && map.set(e.youtube.videoId, e));
    return map;
  }, [episodes]);

  const totals = useMemo(() => {
    const v = sync?.videos || [];
    const views = v.reduce((s, x) => s + (x.views || 0), 0);
    const top = [...v].sort((a, b) => (b.views || 0) - (a.views || 0))[0];
    return { count: v.length, views, avg: v.length ? Math.round(views / v.length) : 0, top };
  }, [sync]);

  const defaultEpisodeFor = (video) =>
    owner.get(video.id)?.id || episodes.find((e) => e.title && sameTitle(e.title, video.title))?.id || episodes[0]?.id || '';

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
      // Refresh every episode that is already connected (or has the same title). Local only, no AI call.
      data.videos.forEach((v) => {
        const ep = owner.get(v.id) || episodes.find((e) => !e.youtube.videoId && e.title && sameTitle(e.title, v.title));
        if (ep) onEpisodeChange(connectVideoToEpisode(ep, v, data.syncedAt));
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const connect = (video) => {
    const episodeId = picked[video.id] || defaultEpisodeFor(video);
    const ep = episodes.find((e) => e.id === episodeId);
    if (!ep) return;
    onEpisodeChange(connectVideoToEpisode(ep, video, sync.syncedAt));
    setJustConnected({ videoId: video.id, episodeId });
  };

  const unlink = (video) => {
    const ep = owner.get(video.id);
    if (ep) onEpisodeChange(unlinkVideoFromEpisode(ep));
    setJustConnected(null);
  };

  const handleDisconnect = () => {
    signOut();
    clearYouTubeCache();
    setCache(null);
    setCacheWarning('');
    setJustConnected(null);
  };

  return (
    <section className="space-y-4" aria-label="Analytics">
      <div className={`${CARD} border-amber-500/30 p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-md">
            <h2 className="text-base font-semibold text-zinc-100">Sync from YouTube</h2>
            <p className="mt-1 text-sm text-zinc-500">Imports your recent videos, views, likes, retention and top comments. No AI is used here.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {sync && lastSyncedAt && (
              <span className="rounded-full border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-xs text-zinc-500" title="Saved in this browser until you click Disconnect.">
                Last synced: {fmtDateTime(lastSyncedAt)}
              </span>
            )}
            {sync && <button type="button" onClick={handleDisconnect} disabled={busy} className={BTN}>Disconnect</button>}
            <button type="button" onClick={handleSync} disabled={busy} className={BTN_AMBER}>
              {busy ? 'Syncing...' : sync ? 'Sync Now' : 'Connect and sync YouTube channel'}
            </button>
          </div>
        </div>
        <div aria-live="polite" className="mt-3 min-h-[1.25rem] text-sm">
          {busy && progress && <p className="text-zinc-400">{progress}</p>}
          {error && <p className="text-rose-400" role="alert">{error}</p>}
          {!busy && cacheWarning && <p className="text-amber-400" role="alert">{cacheWarning}</p>}
          {!busy && !error && sync && <p className="text-emerald-400">Synced {sync.channel.title} ({fmtInt(sync.channel.subscribers)} subscribers).</p>}
        </div>
      </div>

      {sync && (
        <div className={`${CARD} p-5`}>
          <h2 className="text-base font-semibold text-zinc-100">Channel overview</h2>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Subscribers" value={fmtInt(sync.channel.subscribers)} />
            <Stat label="Videos synced" value={fmtInt(totals.count)} />
            <Stat label="Views (synced videos)" value={fmtInt(totals.views)} />
            <Stat label="Average views / video" value={fmtInt(totals.avg)} />
          </div>
          {totals.top && <p className="mt-3 text-xs text-zinc-500">Top video: <span className="text-zinc-300">{totals.top.title}</span> ({fmtInt(totals.top.views)} views)</p>}
        </div>
      )}

      {sync && (
        <div className={`${CARD} p-5`}>
          <h2 className="text-base font-semibold text-zinc-100">Videos</h2>
          <p className="mt-1 text-sm text-zinc-500">Connect a video to an episode to attach its stats in one click. Then open Episode Review for the AI diagnosis.</p>
          {!sync.videos.length ? (
            <p className="mt-2 text-sm text-zinc-500">No uploads found on this channel.</p>
          ) : (
            <ul className="mt-3 max-h-[32rem] divide-y divide-[#27272a] overflow-y-auto rounded-lg border border-[#27272a]">
              {sync.videos.map((v) => {
                const ep = owner.get(v.id);
                const choice = picked[v.id] || defaultEpisodeFor(v);
                const fresh = justConnected?.videoId === v.id ? justConnected : null;
                return (
                  <li key={v.id} className="space-y-2 bg-[#09090b] px-3 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-zinc-100">{v.title}</p>
                        <p className="text-xs text-zinc-500">
                          {new Date(v.publishedAt).toLocaleDateString()}, {formatDuration(v.durationSec)}, {fmtInt(v.views)} views, {fmtInt(v.likes)} likes
                          {v.retention?.audienceWatchRatio30s != null && `, ${(v.retention.audienceWatchRatio30s * 100).toFixed(0)}% at 30s`}
                        </p>
                      </div>
                      {ep ? (
                        <div className="flex items-center gap-2">
                          <span className="max-w-[12rem] truncate text-xs text-zinc-500">{ep.title || 'Untitled episode'}</span>
                          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-400">Connected ✓</span>
                          <button type="button" onClick={() => unlink(v)} className="text-xs text-zinc-500 underline-offset-2 hover:text-zinc-300 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">Unlink</button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <select value={choice} onChange={(e) => setPicked((p) => ({ ...p, [v.id]: e.target.value }))} aria-label={`Episode for ${v.title}`} className="max-w-[12rem] rounded-lg border border-[#27272a] bg-[#121215] px-2 py-1.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:outline-none">
                            {episodes.map((e) => <option key={e.id} value={e.id}>{e.title || 'Untitled episode'}</option>)}
                          </select>
                          <button type="button" onClick={() => connect(v)} disabled={!episodes.length} className={BTN}>Connect Video</button>
                        </div>
                      )}
                    </div>
                    {fresh && (
                      <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-300">
                        Stats, retention and {v.topComments?.length || 0} top comments attached. 0 AI calls used.
                        <button type="button" onClick={() => onOpenReview(fresh.episodeId)} className="ml-auto rounded-md bg-amber-500 px-2.5 py-1 font-semibold text-zinc-950 hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300">Review Episode →</button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {!sync && !busy && <div className={`${CARD} p-6 text-sm text-zinc-500`}>Sync your channel to see your videos here.</div>}
    </section>
  );
}

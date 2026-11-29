import { useEffect, useState } from 'react';
import { normalizeEpisode } from '../core/schema.js';
import { analyzeRetention, formatDuration } from '../core/retentionEngine.js';
import { runAiCoach } from '../core/aiCoachEngine.js';
import { signOut, syncFromYouTube } from '../core/youtubeService.js';
import { clearYouTubeCache, loadSettings, loadYouTubeCache, saveYouTubeCache } from '../core/storageAdapter.js';

// Dark Audio Workstation tokens: canvas #09090b, cards #121215, borders #27272a, amber + emerald accents.

const CARD = 'rounded-xl border border-[#27272a] bg-[#121215]';
const BUTTON_GHOST =
  'rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-sm font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';
const INPUT =
  'w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 ' +
  'focus:border-amber-500/60 focus:outline-none focus:ring-1 focus:ring-amber-500/40';

const GRADE_TONES = {
  strong: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  ok: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
  weak: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
  unknown: 'border-zinc-700 bg-zinc-800/50 text-zinc-400',
};
const GRADE_LABELS = { strong: 'Strong', ok: 'Fair', weak: 'Weak', unknown: 'No data' };
const SEVERITY_DOTS = { high: 'bg-rose-400', medium: 'bg-amber-400', low: 'bg-zinc-500', good: 'bg-emerald-400' };

const fmtInt = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString());
const fmtDateTime = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString();
};

// A cached snapshot is only used when it has the shape the panel reads, so an old or damaged cache cannot crash it.
const isUsableSync = (d) => Boolean(d) && typeof d === 'object' && Boolean(d.channel) && typeof d.channel === 'object' && Array.isArray(d.videos);

// Reads the saved YouTube sync once, when the panel first mounts. Returns { savedAt, data } or null.
function readCachedSync() {
  const cached = loadYouTubeCache();
  return cached && isUsableSync(cached.data) ? cached : null;
}

const fmtPct = (n, digits = 0) => (n === null || n === undefined ? '—' : `${Number(n).toFixed(digits)}%`);

function GradeBadge({ grade }) {
  return (
    <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${GRADE_TONES[grade]}`}>{GRADE_LABELS[grade]}</span>
  );
}

function Stat({ label, value, grade }) {
  return (
    <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-zinc-500">{label}</span>
        {grade && <GradeBadge grade={grade} />}
      </div>
      <div className="mt-1 text-xl font-semibold tabular-nums text-zinc-100">{value}</div>
    </div>
  );
}

function RetentionChart({ curve }) {
  if (curve.length < 2) return null;
  const W = 400;
  const H = 100;
  const pts = [{ ratio: 0, watch: 1 }, ...curve];
  const maxWatch = Math.max(1, ...pts.map((p) => p.watch));
  const line = pts.map((p) => `${(p.ratio * W).toFixed(1)},${(H - (p.watch / maxWatch) * H).toFixed(1)}`).join(' ');
  const lastX = (pts[pts.length - 1].ratio * W).toFixed(1);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-28 w-full" role="img" aria-label="Audience retention curve over the video">
        <polygon points={`0,${H} ${line} ${lastX},${H}`} fill="rgba(245,158,11,0.12)" />
        <polyline points={line} fill="none" stroke="#f59e0b" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mt-1 flex justify-between text-xs text-zinc-500">
        <span>Start</span>
        <span>End of video</span>
      </div>
    </div>
  );
}

// Number input that keeps what the user types (like "3.") while saving the parsed value.
function ManualNumber({ id, label, hint, suffix, max, value, resetKey, onCommit }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => {
    setText(value === null ? '' : String(value));
    // Only reset when a different episode loads, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const handleChange = (e) => {
    const v = e.target.value;
    setText(v);
    if (v.trim() === '') return onCommit(null);
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0 && n <= max) onCommit(n);
    return undefined;
  };

  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-zinc-200">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input id={id} type="number" inputMode="decimal" min="0" max={max} step="any" value={text} onChange={handleChange} placeholder="Enter from YouTube Studio" className={INPUT} />
        {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-zinc-500">{suffix}</span>}
      </div>
      <p className="mt-1 text-xs text-zinc-500">{hint}</p>
    </div>
  );
}

// Which model wrote these insights. `Offline` when no model answered (no key, or the request failed);
// `Fallback` when the chosen model was overloaded and another one answered.
function ModelBadge({ modelUsed, fellBack }) {
  const base = 'rounded border px-1.5 py-0.5 text-xs';
  if (!modelUsed) {
    return <span className={`${base} border-zinc-700 text-zinc-400`}>Offline</span>;
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`${base} border-[#27272a] text-zinc-500`}>Model: {modelUsed.replace('models/', '')}</span>
      {fellBack && <span className={`${base} border-amber-500/30 text-amber-400`}>Fallback</span>}
    </span>
  );
}

function InsightList({ title, items }) {
  if (!items?.length) return null;
  return (
    <div>
      <h4 className="text-sm font-medium text-zinc-200">{title}</h4>
      <ul className="mt-1.5 space-y-1 text-sm text-zinc-400">
        {items.map((t, i) => (
          <li key={i} className="flex gap-2">
            <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
            <span>{t}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Picks the synced video that belongs to this episode: same video ID, else same title.
function findMatch(episode, videos) {
  if (episode.youtube.videoId) {
    const byId = videos.find((v) => v.id === episode.youtube.videoId);
    if (byId) return byId;
  }
  const title = episode.title.trim().toLowerCase();
  return title ? videos.find((v) => v.title.trim().toLowerCase() === title) || null : null;
}

/**
 * Props:
 *   episode           normalized episode (schema.js) or null
 *   onEpisodeChange   (updatedEpisode) => void. The parent saves it, for example with upsertEpisode.
 *   onOpenSettings    () => void. Opens IntegrationsModal.
 */
export default function AnalyticsPanel({ episode, onEpisodeChange, onOpenSettings }) {
  // The last YouTube sync is restored from localStorage, so a refresh or restart shows it without syncing again.
  const [cache, setCache] = useState(readCachedSync); // { savedAt, data: { syncedAt, channel, videos } } or null
  const [cacheWarning, setCacheWarning] = useState('');
  const sync = cache ? cache.data : null;
  const lastSyncedAt = cache ? cache.savedAt || cache.data.syncedAt || '' : '';
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null); // { report, analysis } from runAiCoach

  const episodeId = episode?.id;
  useEffect(() => {
    setResult(null);
    setError('');
  }, [episodeId]);

  if (!episode) {
    return (
      <section className={`${CARD} p-6 text-sm text-zinc-500`}>Select or create an episode to see its analytics.</section>
    );
  }

  const analysis = analyzeRetention(episode);
  const m = episode.metrics;
  const hasGeminiKey = Boolean(loadSettings().geminiApiKey);

  const setMetric = (key, value) =>
    onEpisodeChange(normalizeEpisode({ ...episode, metrics: { ...episode.metrics, [key]: value } }));

  // Copies a synced video's numbers onto the episode. Keeps old values where YouTube returned nothing new.
  const linkVideo = (video, syncedAt) => {
    const r = video.retention || {};
    const linked = normalizeEpisode({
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
      youtube: {
        videoId: video.id,
        syncedAt,
        durationSec: video.durationSec,
        topComments: video.topComments,
      },
    });
    onEpisodeChange(linked);
    return linked;
  };

  const analyze = async (linked) => {
    setProgress('Analyzing comments and retention...');
    setResult(await runAiCoach(linked));
  };

  // Keeps a fresh sync on screen and saves it. If storage is full or blocked, the sync still works for this session.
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
      const match = findMatch(episode, data.videos);
      if (match) await analyze(linkVideo(match, data.syncedAt));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const handleLink = async (video) => {
    setError('');
    setBusy(true);
    try {
      await analyze(linkVideo(video, sync.syncedAt));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  // The only place the saved sync is cleared.
  const handleDisconnect = () => {
    signOut();
    clearYouTubeCache();
    setCache(null);
    setCacheWarning('');
  };

  const ai = result?.analysis;
  const coachItems = result?.report.items.slice(0, 4) || [];

  return (
    <section className="space-y-4" aria-label="Analytics">
      {/* Connect and sync */}
      <div className={`${CARD} border-amber-500/30 p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-md">
            <h3 className="text-base font-semibold text-zinc-100">Sync from YouTube</h3>
            <p className="mt-1 text-sm text-zinc-500">
              Imports your recent videos, views, likes and retention, then summarizes viewer comments with Gemini.
            </p>
            {!hasGeminiKey && (
              <p className="mt-1 text-xs text-amber-400">No Gemini key saved. Comments get a basic keyword summary instead.</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {sync && lastSyncedAt && (
              <span
                className="rounded-full border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-xs text-zinc-500"
                title="Saved in this browser. It stays until you click Disconnect."
              >
                Last synced: {fmtDateTime(lastSyncedAt)}
              </span>
            )}
            {sync && (
              <button type="button" onClick={handleDisconnect} disabled={busy} className={BUTTON_GHOST}>
                Disconnect
              </button>
            )}
            <button
              type="button"
              onClick={handleSync}
              disabled={busy}
              className="rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 shadow-lg shadow-amber-500/10 transition-colors hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? 'Syncing...' : sync ? 'Sync Now' : 'Connect and sync YouTube channel'}
            </button>
          </div>
        </div>
        <div aria-live="polite" className="mt-3 min-h-[1.25rem] text-sm">
          {busy && progress && <p className="text-zinc-400">{progress}</p>}
          {error && (
            <p className="text-rose-400" role="alert">
              {error}
            </p>
          )}
          {!busy && cacheWarning && (
            <p className="text-amber-400" role="alert">
              {cacheWarning}
            </p>
          )}
          {!busy && !error && sync && (
            <p className="text-emerald-400">
              Synced {sync.channel.title} ({fmtInt(sync.channel.subscribers)} subscribers).
              {!findMatch(episode, sync.videos) && !episode.youtube.videoId && ' Link this episode to one of the videos below.'}
            </p>
          )}
        </div>
      </div>

      {/* Synced videos */}
      {sync && (
        <div className={`${CARD} p-5`}>
          <h3 className="text-base font-semibold text-zinc-100">Recent videos</h3>
          {!sync.videos.length ? (
            <p className="mt-2 text-sm text-zinc-500">No uploads found on this channel.</p>
          ) : (
            <ul className="mt-3 max-h-72 divide-y divide-[#27272a] overflow-y-auto rounded-lg border border-[#27272a]">
              {sync.videos.map((v) => {
                const linked = episode.youtube.videoId === v.id;
                return (
                  <li key={v.id} className="flex items-center justify-between gap-3 bg-[#09090b] px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-zinc-100">{v.title}</p>
                      <p className="text-xs text-zinc-500">
                        {new Date(v.publishedAt).toLocaleDateString()}, {formatDuration(v.durationSec)}, {fmtInt(v.views)} views, {fmtInt(v.likes)} likes
                      </p>
                    </div>
                    <button type="button" onClick={() => handleLink(v)} disabled={busy || linked} className={BUTTON_GHOST}>
                      {linked ? 'Linked' : 'Link to episode'}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Stats */}
      <div className={`${CARD} p-5`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-base font-semibold text-zinc-100">Performance</h3>
          {episode.youtube.syncedAt && (
            <p className="text-xs text-zinc-500">Last synced {new Date(episode.youtube.syncedAt).toLocaleString()}</p>
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Views" value={fmtInt(m.views)} />
          <Stat label="Likes" value={fmtInt(m.likes)} />
          <Stat label="Comments" value={fmtInt(m.commentCount)} />
          <Stat label="Avg view duration" value={m.averageViewDuration === null ? '—' : formatDuration(m.averageViewDuration)} />
          <Stat label="Avg view percentage" value={fmtPct(m.averageViewPercentage)} grade={analysis.average.status} />
          <Stat label="Still watching at 30s" value={m.audienceWatchRatio30s === null ? '—' : fmtPct(m.audienceWatchRatio30s * 100)} grade={analysis.hook.status} />
          <Stat label="Impressions" value={fmtInt(m.impressions)} />
          <Stat label="Click-through rate" value={fmtPct(m.ctr, 1)} grade={analysis.ctr.status} />
        </div>
        {m.retentionCurve.length > 1 && (
          <div className="mt-4 rounded-lg border border-[#27272a] bg-[#09090b] p-3">
            <p className="mb-1 text-sm font-medium text-zinc-200">Audience retention</p>
            <RetentionChart curve={m.retentionCurve} />
          </div>
        )}
        {m.retentionCurve.length === 0 && m.averageViewPercentage === null && (
          <p className="mt-3 text-sm text-zinc-500">No retention data yet. YouTube Analytics can take 24 to 48 hours to report on a new video.</p>
        )}
      </div>

      {/* Manual inputs */}
      <div className={`${CARD} p-5`}>
        <h3 className="text-base font-semibold text-zinc-100">Enter manually</h3>
        <p className="mt-1 text-sm text-zinc-500">YouTube does not share these two numbers with apps. Copy them from YouTube Studio.</p>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <ManualNumber
            id="manual-impressions"
            label="Impressions"
            hint="Times your thumbnail was shown."
            max={Number.MAX_SAFE_INTEGER}
            value={m.impressions}
            resetKey={episode.id}
            onCommit={(v) => setMetric('impressions', v)}
          />
          <ManualNumber
            id="manual-ctr"
            label="Click-through rate"
            hint="Percent of impressions that became views."
            suffix="%"
            max={100}
            value={m.ctr}
            resetKey={episode.id}
            onCommit={(v) => setMetric('ctr', v)}
          />
        </div>
      </div>

      {/* AI synthesis */}
      {result && (
        <div className={`${CARD} space-y-4 p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-zinc-100">Comment and retention insights</h3>
            {ai && <ModelBadge modelUsed={ai.modelUsed} fellBack={ai.fellBack} />}
          </div>
          {ai?.error && (
            <p className="text-xs text-amber-400" role="alert">
              Gemini failed, showing the basic analysis instead: {ai.error}
            </p>
          )}
          {ai ? (
            <>
              {ai.topRequests.length > 0 && (
                <div>
                  <h4 className="text-sm font-medium text-zinc-200">What viewers ask for</h4>
                  <ul className="mt-1.5 space-y-1.5 text-sm text-zinc-400">
                    {ai.topRequests.map((r, i) => (
                      <li key={i} className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2">
                        <span className="text-zinc-200">{r.request}</span>
                        {r.mentions > 0 && <span className="ml-2 text-xs text-zinc-500">{r.mentions} mentions</span>}
                        {r.example && <p className="mt-0.5 text-xs text-zinc-500">{r.example}</p>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <InsightList title="Mood" items={ai.moodInsights} />
              <InsightList title="Retention" items={ai.retentionInsights} />
              <InsightList title="Ideas for the next episode" items={ai.nextEpisodeIdeas} />
              {!ai.topRequests.length && !ai.moodInsights.length && !ai.retentionInsights.length && (
                <p className="text-sm text-zinc-500">Not enough comments or retention data to summarize yet.</p>
              )}
            </>
          ) : (
            <p className="text-sm text-zinc-500">No comments or retention data to analyze yet.</p>
          )}

          {coachItems.length > 0 && (
            <div>
              <h4 className="text-sm font-medium text-zinc-200">Coach</h4>
              <ul className="mt-1.5 space-y-2">
                {coachItems.map((it) => (
                  <li key={it.id} className="flex gap-2.5 text-sm">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${SEVERITY_DOTS[it.severity]}`} aria-hidden="true" />
                    <span>
                      <span className="text-zinc-200">{it.title}.</span> <span className="text-zinc-500">{it.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

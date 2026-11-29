import { useEffect, useMemo, useState } from 'react';
import { PLAYLIST_PILLARS, normalizeEpisode } from '../core/schema.js';
import {
  UNCLASSIFIED_PILLAR,
  analyzeRetention,
  classifyVideoPillar,
  formatDuration,
  mapRetentionToFivePhases,
  summarizePillarPerformance,
} from '../core/retentionEngine.js';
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

// Checkpoint and phase statuses: strong / watch / drop (or unknown with no data).
const CHECK_TONES = {
  strong: GRADE_TONES.strong,
  watch: GRADE_TONES.ok,
  drop: GRADE_TONES.weak,
  unknown: GRADE_TONES.unknown,
};
const CHECK_LABELS = { strong: 'Strong', watch: 'Watch', drop: 'Drop', unknown: 'No data' };
const CHECK_BARS = { strong: 'bg-emerald-500/70', watch: 'bg-amber-500/70', drop: 'bg-rose-500/70', unknown: 'bg-zinc-700' };

const SELECT =
  'rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-1.5 text-xs text-zinc-200 focus:border-amber-500/60 focus:outline-none ' +
  'focus:ring-1 focus:ring-amber-500/40 disabled:cursor-not-allowed disabled:opacity-50';

// Manual pillar tags are kept in their own localStorage key, so they survive Sync Now and Disconnect.
const PILLAR_OVERRIDES_KEY = 'vscript_pillar_overrides_v1';

function readPillarOverrides() {
  try {
    const raw = JSON.parse(localStorage.getItem(PILLAR_OVERRIDES_KEY) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => PLAYLIST_PILLARS.includes(v)));
  } catch {
    return {};
  }
}

function writePillarOverrides(map) {
  try {
    localStorage.setItem(PILLAR_OVERRIDES_KEY, JSON.stringify(map));
  } catch (e) {
    throw new Error(`Could not save pillar tags (${e?.name || 'error'}). Storage may be full or blocked.`);
  }
}

const fmtWatch = (w) => (w === null || w === undefined ? '—' : `${(w * 100).toFixed(0)}%`);
const fmtClock = (sec) => (sec === null || sec === undefined ? '—' : formatDuration(sec));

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

function CheckBadge({ status, label }) {
  return (
    <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${CHECK_TONES[status] || CHECK_TONES.unknown}`}>
      {label || CHECK_LABELS[status] || CHECK_LABELS.unknown}
    </span>
  );
}

// One pillar in the side-by-side comparison.
function PillarCard({ data, active, leaders }) {
  const empty = data.videoCount === 0;
  return (
    <div className={`rounded-lg border bg-[#09090b] p-3 ${active ? 'border-amber-500/50' : 'border-[#27272a]'}`}>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h4 className="text-sm font-medium text-zinc-100">{data.pillar}</h4>
        <span className="flex gap-1">
          {leaders.views === data.pillar && (
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-400">Most views</span>
          )}
          {leaders.retention === data.pillar && (
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-400">Best retention</span>
          )}
        </span>
      </div>
      {empty ? (
        <p className="mt-2 text-xs text-zinc-500">No synced videos in this pillar yet.</p>
      ) : (
        <dl className="mt-2 grid grid-cols-3 gap-2">
          <div>
            <dt className="text-xs text-zinc-500">Avg views</dt>
            <dd className="text-lg font-semibold tabular-nums text-zinc-100">{data.avgViews === null ? '—' : fmtInt(Math.round(data.avgViews))}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Avg retention</dt>
            <dd className="text-lg font-semibold tabular-nums text-zinc-100">{fmtPct(data.avgRetentionPercent, 1)}</dd>
            <dd className="text-xs text-zinc-500">
              {data.avgViewDurationSec === null ? 'no watch time' : `${formatDuration(data.avgViewDurationSec)} watched`}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Videos</dt>
            <dd className="text-lg font-semibold tabular-nums text-zinc-100">{data.videoCount}</dd>
            <dd className="text-xs text-zinc-500">{data.retentionSampleCount} with retention</dd>
          </div>
        </dl>
      )}
    </div>
  );
}

// Retention curve with the 5 phases drawn as bands, and a status strip underneath.
function PhaseRetentionChart({ curve, phases }) {
  const W = 400;
  const H = 100;
  const pts = [{ ratio: 0, watch: 1 }, ...curve];
  const maxWatch = Math.max(1, ...pts.map((p) => p.watch));
  const y = (w) => (H - (w / maxWatch) * H).toFixed(1);
  const line = pts.map((p) => `${(p.ratio * W).toFixed(1)},${y(p.watch)}`).join(' ');
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-32 w-full" role="img" aria-label="Audience retention curve split into the 5 script phases">
        {phases.map((ph, i) => (
          <rect
            key={ph.key}
            x={(ph.startRatio * W).toFixed(1)}
            y="0"
            width={((ph.endRatio - ph.startRatio) * W).toFixed(1)}
            height={H}
            fill={i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.07)'}
          />
        ))}
        <polyline points={line} fill="none" stroke="#f59e0b" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mt-1 flex gap-px">
        {phases.map((ph) => (
          <div key={ph.key} style={{ width: `${(ph.endRatio - ph.startRatio) * 100}%` }} className="min-w-0">
            <div className={`h-1.5 rounded-sm ${CHECK_BARS[ph.status]}`} />
            <p className="mt-1 truncate text-center text-[11px] text-zinc-500" title={ph.title}>
              {ph.title}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function CheckpointCard({ checkpoint }) {
  return (
    <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
      <div className="flex items-start justify-between gap-2">
        <h4 className="text-sm font-medium text-zinc-100">{checkpoint.label}</h4>
        <CheckBadge status={checkpoint.status} label={checkpoint.statusLabel} />
      </div>
      <p className="mt-1 text-sm text-zinc-300">{checkpoint.headline}</p>
      {checkpoint.stats.length > 0 && (
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
          {checkpoint.stats.map((st) => (
            <div key={st.label} className="flex items-baseline justify-between gap-2 text-xs">
              <dt className="text-zinc-500">{st.label}</dt>
              <dd className="tabular-nums text-zinc-200">{st.text}</dd>
            </div>
          ))}
        </dl>
      )}
      <ul className="mt-2 space-y-1 text-xs text-zinc-400">
        {checkpoint.notes.map((note, i) => (
          <li key={i} className="flex gap-2">
            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
            <span>{note}</span>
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
  const [pillarOverrides, setPillarOverrides] = useState(readPillarOverrides); // { videoId: pillar }
  const [pillarFilter, setPillarFilter] = useState('all'); // 'all' | pillar name | UNCLASSIFIED_PILLAR
  const [phaseSourceId, setPhaseSourceId] = useState(''); // '' = the active episode

  const episodeId = episode?.id;
  useEffect(() => {
    setResult(null);
    setError('');
    setPhaseSourceId('');
  }, [episodeId]);

  // Pillar of every synced video (manual tag first, then title/description keywords) and the per-pillar averages.
  const classified = useMemo(() => {
    const map = new Map();
    if (sync) for (const v of sync.videos) map.set(v.id, classifyVideoPillar(v, pillarOverrides));
    return map;
  }, [sync, pillarOverrides]);
  const pillarSummary = useMemo(
    () => (sync ? summarizePillarPerformance(sync.videos, pillarOverrides) : null),
    [sync, pillarOverrides]
  );

  if (!episode) {
    return (
      <section className={`${CARD} p-6 text-sm text-zinc-500`}>Select or create an episode to see its analytics.</section>
    );
  }

  const analysis = analyzeRetention(episode);
  const m = episode.metrics;

  // 5-phase mapping. The active episode (or its linked video) uses the script's own timing. Another synced video
  // has no script here, so it gets the proportional split.
  const phaseVideo = phaseSourceId && sync ? sync.videos.find((v) => v.id === phaseSourceId) || null : null;
  const phaseUsesScript = !phaseVideo || phaseVideo.id === episode.youtube.videoId;
  const phaseCurve = phaseUsesScript
    ? m.retentionCurve.length || !phaseVideo
      ? m.retentionCurve
      : phaseVideo.retention?.curve || []
    : phaseVideo.retention?.curve || [];
  const phaseMap = phaseUsesScript
    ? mapRetentionToFivePhases(phaseCurve, episode)
    : mapRetentionToFivePhases(phaseCurve, {
        youtube: { durationSec: phaseVideo.durationSec },
        metrics: { audienceWatchRatio30s: phaseVideo.retention?.audienceWatchRatio30s ?? null },
      });
  const curveVideos = sync ? sync.videos.filter((v) => v.retention?.curve?.length) : [];
  const phaseTitle = phaseVideo && !phaseUsesScript ? phaseVideo.title : episode.title.trim() || 'Untitled episode';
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

  // Saves a manual pillar tag. An empty value goes back to automatic detection.
  const handlePillarChange = (videoId, pillar) => {
    const next = { ...pillarOverrides };
    if (PLAYLIST_PILLARS.includes(pillar)) next[videoId] = pillar;
    else delete next[videoId];
    setPillarOverrides(next);
    try {
      writePillarOverrides(next);
      setCacheWarning('');
    } catch (e) {
      setCacheWarning(`${e.message} The tag is applied now but will not survive a refresh.`);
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

      {/* Pillar comparison */}
      {sync && pillarSummary && (
        <div className={`${CARD} p-5`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base font-semibold text-zinc-100">Pillar comparison</h3>
            <p className="text-xs text-zinc-500">Pillars come from title and description keywords. Change one on any video below.</p>
          </div>

          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter videos by pillar">
            {[
              { id: 'all', label: 'All Pillars', count: pillarSummary.total.videoCount },
              ...pillarSummary.pillars
                .filter((p) => PLAYLIST_PILLARS.includes(p.pillar) || p.videoCount > 0)
                .map((p) => ({ id: p.pillar, label: p.pillar, count: p.videoCount })),
            ].map((pill) => {
              const on = pillarFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPillarFilter(pill.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${
                    on
                      ? 'border-amber-500/50 bg-amber-500/10 text-amber-400'
                      : 'border-[#27272a] bg-[#09090b] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                  }`}
                >
                  {pill.label} <span className="tabular-nums text-zinc-500">{pill.count}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {pillarSummary.pillars
              .filter((p, i) => i < 2 || (PLAYLIST_PILLARS.includes(p.pillar) ? p.videoCount > 0 : false))
              .map((p) => (
                <PillarCard key={p.pillar} data={p} active={pillarFilter === p.pillar} leaders={pillarSummary.leaders} />
              ))}
          </div>
          {pillarSummary.pillars.some((p) => p.pillar === UNCLASSIFIED_PILLAR && p.videoCount > 0) && (
            <p className="mt-2 text-xs text-zinc-500">
              {pillarSummary.pillars.find((p) => p.pillar === UNCLASSIFIED_PILLAR).videoCount} video(s) matched no keyword. Tag them below to include them in a pillar.
            </p>
          )}
        </div>
      )}

      {/* Synced videos */}
      {sync && (
        <div className={`${CARD} p-5`}>
          <h3 className="text-base font-semibold text-zinc-100">Recent videos</h3>
          {!sync.videos.length ? (
            <p className="mt-2 text-sm text-zinc-500">No uploads found on this channel.</p>
          ) : (
            (() => {
              const visible = sync.videos.filter((v) => pillarFilter === 'all' || classified.get(v.id)?.pillar === pillarFilter);
              if (!visible.length) {
                return <p className="mt-2 text-sm text-zinc-500">No videos in this pillar. Pick All Pillars or tag a video.</p>;
              }
              return (
                <ul className="mt-3 max-h-72 divide-y divide-[#27272a] overflow-y-auto rounded-lg border border-[#27272a]">
                  {visible.map((v) => {
                    const linked = episode.youtube.videoId === v.id;
                    const cls = classified.get(v.id);
                    const manual = cls?.source === 'override';
                    const auto = classifyVideoPillar(v).pillar;
                    return (
                      <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 bg-[#09090b] px-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-zinc-100">{v.title}</p>
                          <p className="text-xs text-zinc-500">
                            {new Date(v.publishedAt).toLocaleDateString()}, {formatDuration(v.durationSec)}, {fmtInt(v.views)} views, {fmtInt(v.likes)} likes
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            aria-label={`Pillar for ${v.title}`}
                            value={manual ? cls.pillar : ''}
                            onChange={(e) => handlePillarChange(v.id, e.target.value)}
                            className={`${SELECT} ${manual ? 'border-amber-500/40 text-amber-400' : ''}`}
                          >
                            <option value="">Auto: {auto}</option>
                            {PLAYLIST_PILLARS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                          <button type="button" onClick={() => handleLink(v)} disabled={busy || linked} className={BUTTON_GHOST}>
                            {linked ? 'Linked' : 'Link to episode'}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              );
            })()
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

      {/* 5-phase script retention breakdown */}
      <div className={`${CARD} p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-zinc-100">5-Phase Script Retention Breakdown</h3>
            <p className="mt-0.5 truncate text-xs text-zinc-500">{phaseTitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-full border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-xs text-zinc-500"
              title={
                phaseMap.source === 'script'
                  ? 'Phase times are calculated from the script: words divided by register WPM, plus pauses.'
                  : 'Phase times use fixed splits of 15 / 30 / 15 / 28 / 12 percent of the video.'
              }
            >
              {phaseMap.source === 'script' ? 'Script timing' : 'Proportional split'}
            </span>
            {sync && curveVideos.length > 0 && (
              <select aria-label="Retention source" value={phaseSourceId} onChange={(e) => setPhaseSourceId(e.target.value)} className={`${SELECT} max-w-[14rem]`}>
                <option value="">Active episode</option>
                {curveVideos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {!phaseMap.hasData && (
          <p className="mt-3 text-sm text-zinc-500">
            No retention curve for this video yet. Sync from YouTube, or wait 24 to 48 hours after upload.
            {phaseMap.checkpoints.hook.status !== 'unknown' && ' The opening hook below uses the 30-second watch ratio.'}
          </p>
        )}

        {phaseMap.hasData && (
          <div className="mt-4 rounded-lg border border-[#27272a] bg-[#09090b] p-3">
            <PhaseRetentionChart curve={phaseCurve} phases={phaseMap.phases} />
          </div>
        )}

        {(phaseMap.hasData || phaseMap.checkpoints.hook.status !== 'unknown') && (
          <div className="mt-4 grid gap-3 lg:grid-cols-3">
            <CheckpointCard checkpoint={phaseMap.checkpoints.hook} />
            <CheckpointCard checkpoint={phaseMap.checkpoints.reHook} />
            <CheckpointCard checkpoint={phaseMap.checkpoints.klimaks} />
          </div>
        )}

        {phaseMap.hasData && (
          <>
            <div className="mt-4 overflow-x-auto rounded-lg border border-[#27272a]">
              <table className="w-full min-w-[32rem] text-left text-sm">
                <thead className="bg-[#09090b] text-xs text-zinc-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Phase</th>
                    <th className="px-3 py-2 font-medium">Time</th>
                    <th className="px-3 py-2 font-medium">Audience</th>
                    <th className="px-3 py-2 font-medium">Lost</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272a]">
                  {phaseMap.phases.map((ph) => (
                    <tr key={ph.key} className="bg-[#121215]">
                      <td className="px-3 py-2 text-zinc-100">{ph.title}</td>
                      <td className="px-3 py-2 tabular-nums text-zinc-400">
                        {fmtClock(ph.startSec)} to {fmtClock(ph.endSec)}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-zinc-300">
                        {fmtWatch(ph.startWatch)} to {fmtWatch(ph.endWatch)}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-zinc-400">
                        {ph.dropPoints.toFixed(1)} pts{ph.dropPerMinute !== null && ` (${ph.dropPerMinute.toFixed(1)}/min)`}
                      </td>
                      <td className="px-3 py-2">
                        <CheckBadge status={ph.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-zinc-500">
              Phase status compares each phase's loss with this video's average loss. The curve describes the video as published, so toggling
              expansions after upload shifts the phase boundaries.
            </p>
          </>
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

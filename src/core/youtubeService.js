// VScript V2 - YouTube integration via Google Identity Services (OAuth token flow).
// The user's OAuth Client ID is read from localStorage `vscript_settings_v2` (googleClientId).
// No secrets are hardcoded. Tokens stay in memory only.

const GSI_SRC = 'https://accounts.google.com/gsi/client';
const YT_API = 'https://www.googleapis.com/youtube/v3';
const YTA_API = 'https://youtubeanalytics.googleapis.com/v2/reports';
const SETTINGS_KEY = 'vscript_settings_v2';

export const YT_SCOPES = [
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];

let gsiPromise = null;
let token = { value: null, expiresAt: 0 };

function readClientId() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY))?.googleClientId || '';
  } catch {
    return '';
  }
}

function loadGsi() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gsiPromise) {
    gsiPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = GSI_SRC;
      s.async = true;
      s.defer = true;
      s.onload = resolve;
      s.onerror = () => {
        gsiPromise = null;
        reject(new Error('Could not load Google Identity Services.'));
      };
      document.head.appendChild(s);
    });
  }
  return gsiPromise;
}

/**
 * Opens the Google consent popup and resolves with an access token.
 * Call from a click handler, or the browser may block the popup.
 * Reuses the cached token until 60s before it expires.
 */
export async function authenticate(clientId = readClientId(), { force = false } = {}) {
  if (!clientId) {
    throw new Error('Google OAuth Client ID missing. Add it in API & Integrations Settings.');
  }
  if (!force && token.value && Date.now() < token.expiresAt - 60_000) return token.value;

  await loadGsi();
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: YT_SCOPES.join(' '),
      callback: (resp) => {
        if (resp.error) {
          reject(new Error(resp.error_description || resp.error));
          return;
        }
        // Users can untick a scope in the consent screen. Both are needed.
        if (!window.google.accounts.oauth2.hasGrantedAllScopes(resp, ...YT_SCOPES)) {
          reject(new Error('Both YouTube permissions are required. Sign in again and allow both.'));
          return;
        }
        token = {
          value: resp.access_token,
          expiresAt: Date.now() + Number(resp.expires_in || 3600) * 1000,
        };
        resolve(token.value);
      },
      error_callback: (err) => reject(new Error(err?.message || err?.type || 'Google sign-in failed.')),
    });
    client.requestAccessToken({ prompt: token.value ? '' : 'consent' });
  });
}

export function isAuthenticated() {
  return Boolean(token.value) && Date.now() < token.expiresAt - 60_000;
}

export function signOut() {
  if (token.value && window.google?.accounts?.oauth2) {
    window.google.accounts.oauth2.revoke(token.value, () => {});
  }
  token = { value: null, expiresAt: 0 };
}

// ---------------------------------------------------------------------------
// HTTP helper
// ---------------------------------------------------------------------------

const REQUEST_TIMEOUT_MS = 25_000;

async function apiGet(base, params, accessToken, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  let data = null;
  try {
    res = await fetch(`${base}?${new URLSearchParams(params)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: controller.signal,
    });
    try {
      data = await res.json();
    } catch {
      // Non-JSON body; handled below.
    }
  } catch (e) {
    if (e?.name === 'AbortError') {
      const err = new Error(`YouTube request timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`);
      err.kind = 'timeout';
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const err = new Error(`YouTube ${res.status}: ${data?.error?.message || res.statusText}`);
    err.status = res.status;
    err.reason = data?.error?.errors?.[0]?.reason;
    throw err;
  }
  return data;
}

// "PT1H2M3S" -> seconds
function parseIsoDuration(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || '');
  if (!m) return 0;
  const [d, h, min, s] = m.slice(1).map((v) => Number(v || 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

// ---------------------------------------------------------------------------
// Channel, videos, comments
// ---------------------------------------------------------------------------

export async function fetchChannel(accessToken) {
  const data = await apiGet(
    `${YT_API}/channels`,
    { part: 'snippet,contentDetails,statistics', mine: 'true' },
    accessToken
  );
  const ch = data.items?.[0];
  if (!ch) throw new Error('No YouTube channel found on this Google account.');
  return {
    id: ch.id,
    title: ch.snippet.title,
    subscribers: Number(ch.statistics?.subscriberCount || 0),
    uploadsPlaylistId: ch.contentDetails.relatedPlaylists.uploads,
  };
}

/** Recent uploads, newest first, with duration and public statistics. */
export async function fetchRecentVideos(accessToken, uploadsPlaylistId, maxResults = 10) {
  const list = await apiGet(
    `${YT_API}/playlistItems`,
    { part: 'contentDetails', playlistId: uploadsPlaylistId, maxResults: String(Math.min(maxResults, 50)) },
    accessToken
  );
  const ids = (list.items || []).map((i) => i.contentDetails.videoId);
  if (!ids.length) return [];

  const data = await apiGet(
    `${YT_API}/videos`,
    { part: 'snippet,contentDetails,statistics', id: ids.join(',') },
    accessToken
  );
  return (data.items || [])
    .map((v) => ({
      id: v.id,
      title: v.snippet.title,
      publishedAt: v.snippet.publishedAt,
      thumbnail: v.snippet.thumbnails?.medium?.url || v.snippet.thumbnails?.default?.url || '',
      durationSec: parseIsoDuration(v.contentDetails.duration),
      views: Number(v.statistics?.viewCount || 0),
      likes: Number(v.statistics?.likeCount || 0),
      commentCount: Number(v.statistics?.commentCount || 0),
    }))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

/** Top viewer comments by relevance. Returns [] when comments are disabled. */
export async function fetchTopComments(accessToken, videoId, maxResults = 50) {
  try {
    const data = await apiGet(
      `${YT_API}/commentThreads`,
      {
        part: 'snippet',
        videoId,
        order: 'relevance',
        maxResults: String(Math.min(maxResults, 100)),
        textFormat: 'plainText',
      },
      accessToken
    );
    return (data.items || []).map((t) => ({
      text: t.snippet.topLevelComment.snippet.textDisplay,
      likes: Number(t.snippet.topLevelComment.snippet.likeCount || 0),
      author: t.snippet.topLevelComment.snippet.authorDisplayName || '',
      publishedAt: t.snippet.topLevelComment.snippet.publishedAt || '',
    }));
  } catch (e) {
    if (e.reason === 'commentsDisabled') return [];
    throw e;
  }
}

// ---------------------------------------------------------------------------
// YouTube Analytics (retention)
// ---------------------------------------------------------------------------

function rowsToObjects(data) {
  const names = (data.columnHeaders || []).map((h) => h.name);
  return (data.rows || []).map((r) => Object.fromEntries(r.map((v, i) => [names[i], v])));
}

// Linear interpolation on [{ratio, watch}] sorted by ratio.
function interpolateWatch(curve, ratio) {
  if (!curve.length || ratio == null) return null;
  const pts = [{ ratio: 0, watch: 1 }, ...curve]; // everyone is present at 0%
  for (let i = 1; i < pts.length; i++) {
    if (ratio <= pts[i].ratio) {
      const a = pts[i - 1];
      const b = pts[i];
      const t = b.ratio === a.ratio ? 0 : (ratio - a.ratio) / (b.ratio - a.ratio);
      return a.watch + t * (b.watch - a.watch);
    }
  }
  return pts[pts.length - 1].watch;
}

/**
 * Returns { averageViewDuration (s), averageViewPercentage (0-100),
 *           audienceWatchRatio30s (0-1+, null if unknown), curve: [{ratio, watch}] }.
 * Either part can be missing (null / []) with `error` set, e.g. a brand-new video with no data yet.
 */
export async function fetchRetentionMetrics(accessToken, video) {
  const startDate = video.publishedAt.slice(0, 10);
  const endDate = new Date().toISOString().slice(0, 10);
  const base = { ids: 'channel==MINE', startDate, endDate, filters: `video==${video.id}` };

  const [summaryRes, curveRes] = await Promise.allSettled([
    apiGet(YTA_API, { ...base, metrics: 'averageViewDuration,averageViewPercentage' }, accessToken),
    apiGet(YTA_API, { ...base, dimensions: 'elapsedVideoTimeRatio', metrics: 'audienceWatchRatio' }, accessToken),
  ]);

  const summary = summaryRes.status === 'fulfilled' ? rowsToObjects(summaryRes.value)[0] : null;
  const curve =
    curveRes.status === 'fulfilled'
      ? rowsToObjects(curveRes.value)
          .map((r) => ({ ratio: Number(r.elapsedVideoTimeRatio), watch: Number(r.audienceWatchRatio) }))
          .sort((a, b) => a.ratio - b.ratio)
      : [];

  const ratio30 = video.durationSec > 0 ? Math.min(30 / video.durationSec, 1) : null;
  const failed = [summaryRes, curveRes].find((r) => r.status === 'rejected');

  return {
    averageViewDuration: summary ? Number(summary.averageViewDuration) : null,
    averageViewPercentage: summary ? Number(summary.averageViewPercentage) : null,
    audienceWatchRatio30s: interpolateWatch(curve, ratio30),
    curve,
    ...(failed ? { error: failed.reason.message } : {}),
  };
}

// ---------------------------------------------------------------------------
// One-click sync
// ---------------------------------------------------------------------------

/**
 * Sync from YouTube: channel, recent videos, stats, top comments and retention per video.
 * Per-video comment/analytics failures do not abort the sync; they appear as `commentsError` / `retention.error`.
 * Feed `video.topComments` and `video.retention` into geminiService.analyzeCommentsAndRetention.
 * options: { clientId?, maxVideos = 10, commentsPerVideo = 50, onProgress?(msg) }
 */
export async function syncFromYouTube({ clientId, maxVideos = 10, commentsPerVideo = 50, onProgress } = {}) {
  const accessToken = await authenticate(clientId);

  onProgress?.('Fetching channel...');
  const channel = await fetchChannel(accessToken);

  onProgress?.('Fetching recent videos...');
  const videos = await fetchRecentVideos(accessToken, channel.uploadsPlaylistId, maxVideos);

  const enriched = [];
  for (const [i, video] of videos.entries()) {
    onProgress?.(`Fetching comments and retention (${i + 1}/${videos.length})...`);
    const [comments, retention] = await Promise.allSettled([
      fetchTopComments(accessToken, video.id, commentsPerVideo),
      fetchRetentionMetrics(accessToken, video),
    ]);
    enriched.push({
      ...video,
      topComments: comments.status === 'fulfilled' ? comments.value : [],
      ...(comments.status === 'rejected' ? { commentsError: comments.reason.message } : {}),
      retention:
        retention.status === 'fulfilled'
          ? retention.value
          : { averageViewDuration: null, averageViewPercentage: null, audienceWatchRatio30s: null, curve: [], error: retention.reason.message },
    });
  }

  const { uploadsPlaylistId: _uploadsPlaylistId, ...channelInfo } = channel;
  return { syncedAt: new Date().toISOString(), channel: channelInfo, videos: enriched };
}

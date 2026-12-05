import { normalizeEpisode, pipelineFields } from './schema.js';

// Links a synced YouTube video to an episode. Used by Episode Review > Connect Published YouTube Video.
// Local only: it copies numbers already in the sync snapshot and never calls Gemini or YouTube.

/** Copies a synced video's numbers onto the episode. Keeps old values where YouTube returned nothing new. */
export function connectVideoToEpisode(episode, video, syncedAt) {
  const r = video.retention || {};
  return normalizeEpisode({
    ...episode,
    ...pipelineFields(5, true), // a linked video means every pipeline step is done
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
    ...(episode.published ? pipelineFields(4, false) : {}), // unlinking steps back to Thumbnail & SEO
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

export const sameTitle = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

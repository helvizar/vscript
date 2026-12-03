// VScript - Episode Review helpers. Pure: no network, no storage.
//   localAudit(episode)            0-quota numbers: 30s hook vs benchmark, avg view duration vs runtime, weakest act
//   buildReviewPrompt(episode)     one prompt for Gemini or a free web chat (Copy Prompt, 0 quota)
//   normalizeReviewJson(json)      cleans the JSON the AI returns into episode.review
//   buildReviewRulesBlock(...)     the saved "3 next-episode rules" of earlier episodes, ready for any prompt

import { normalizeReview } from './schema.js';
import { analyzeRetention, blockTimeline, calcRuntime, formatDuration } from './retentionEngine.js';

export const HOOK_BENCHMARK_PERCENT = 65; // ASMR roleplay: share still watching at 30 s
export const ACT_LABELS = Object.freeze(['Act 1: Open Loop', 'Act 2: Immersion', 'Act 3: Re-Hook', 'Act 4: Klimaks', 'Act 5: Outro']);

const pct = (n, d = 0) => (n === null || n === undefined ? null : Number(n).toFixed(d));

/** Engagement rate in percent: (likes + comments) / views x 100. null when views are missing or zero. */
export function engagementRate(m) {
  if (!m || !m.views) return null;
  return ((Number(m.likes) || 0) + (Number(m.commentCount) || 0)) / m.views * 100;
}

/** Which act holds a given second of the cut. Returns { act, label } or null. */
export function actAtSecond(blocks, second) {
  const tl = blockTimeline(blocks);
  const byId = new Map(blocks.map((b) => [b.id, b]));
  for (const t of tl) {
    if (second >= t.startSec && second < t.endSec) {
      const act = byId.get(t.id)?.act || 1;
      return { act, label: ACT_LABELS[act - 1] };
    }
  }
  return null;
}

/**
 * Deterministic audit from the numbers already on the episode. No API call.
 * Returns { hook, duration, weakestAct, hasData }.
 */
export function localAudit(episode) {
  const m = episode.metrics;
  const runtime = calcRuntime(episode.blocks).totalSeconds;
  const videoSec = episode.youtube.durationSec || runtime || null;
  const hookPct = m.audienceWatchRatio30s === null ? null : m.audienceWatchRatio30s * 100;

  let hook = { percent: hookPct, target: HOOK_BENCHMARK_PERCENT, status: 'unknown', note: 'No 30s retention yet. Connect the video, YouTube can take 24 to 48 hours to report it.' };
  if (hookPct !== null) {
    const gap = hookPct - HOOK_BENCHMARK_PERCENT;
    const status = gap >= 0 ? 'strong' : gap >= -10 ? 'ok' : 'weak';
    const note =
      gap >= 0
        ? `${pct(hookPct)}% still watching at 30s. That is ${pct(gap)} points above the ${HOOK_BENCHMARK_PERCENT}% target. The opening holds.`
        : `${pct(hookPct)}% still watching at 30s, ${pct(-gap)} points under the ${HOOK_BENCHMARK_PERCENT}% target. The first 30 seconds lose too many listeners: tighten the Open Loop and bring the first emotional beat forward.`;
    hook = { percent: hookPct, target: HOOK_BENCHMARK_PERCENT, status, note };
  }

  let duration = { avgSec: m.averageViewDuration, videoSec, ratio: null, leavingAt: null, note: 'No average view duration yet.' };
  if (m.averageViewDuration !== null && videoSec) {
    const ratio = m.averageViewDuration / videoSec;
    const leavingAt = actAtSecond(episode.blocks, Math.min(m.averageViewDuration, Math.max(0, runtime - 1)));
    duration = {
      avgSec: m.averageViewDuration,
      videoSec,
      ratio,
      leavingAt,
      note: `Listeners stay ${formatDuration(m.averageViewDuration)} of ${formatDuration(videoSec)} (${pct(ratio * 100)}%).${leavingAt ? ` The average listener is gone around ${leavingAt.label}.` : ''}`,
    };
  }

  const steepest = analyzeRetention(episode).steepest;
  const weakestAct = steepest ? { act: steepest.act, label: ACT_LABELS[steepest.act - 1], dropPoints: steepest.dropPoints } : null;
  const hasData = hookPct !== null || m.averageViewDuration !== null || m.retentionCurve.length > 0 || episode.youtube.topComments.length > 0;
  return { hook, duration, weakestAct, hasData };
}

export const REVIEW_SCHEMA = `Return ONE JSON object and nothing else (no markdown fence, no commentary):
{
  "hookAudit": "2-4 sentences. Judge 'still watching at 30s' against the 65% target and say why: pacing, first emotional beat, open loop strength.",
  "dropOffDiagnosis": "2-4 sentences. Compare average view duration with the full runtime. Name the 5-Act transition that loses listeners and what to change.",
  "packagingNote": "1-3 sentences on thumbnail/title packaging using CTR and impressions. Empty string when both are missing.",
  "favoriteMoments": ["moments listeners praised, max 4"],
  "requests": ["sequel, trope or scenario requests from comments, max 4"],
  "audioFeedback": ["comments about voice, volume, SFX, mixing, max 4. Empty array if none"],
  "score": 0-10 (one decimal, honest, not inflated),
  "rules": ["EXACTLY 3 concrete rules for the next episode script, each one actionable sentence"]
}
All text values in natural Bahasa Indonesia.`;

const SYSTEM = `You are an honest retention coach for a voice-acted ASMR roleplay YouTube channel (fictional M4F, Bahasa Indonesia). Be specific and direct. Never invent numbers that are not in the data.`;

/** One prompt for the direct Gemini call and for Copy Prompt (0 Quota). */
export function buildReviewPrompt(episode, { loreText = '', rulesBlock = '', seriesContext = '', includeSystem = false } = {}) {
  const m = episode.metrics;
  const a = localAudit(episode);
  const eng = engagementRate(m);
  const runtime = calcRuntime(episode.blocks).totalSeconds;
  const acts = [1, 2, 3, 4, 5]
    .map((n) => {
      const bs = episode.blocks.filter((b) => b.act === n && (b.kind === 'core' || b.isEnabled !== false));
      return `${ACT_LABELS[n - 1]}: ${formatDuration(bs.reduce((s, b) => s + b.seconds, 0))}, ${bs.reduce((s, b) => s + b.words, 0)} words`;
    })
    .join('\n');
  const curve = m.retentionCurve.length
    ? m.retentionCurve
        .filter((_, i, arr) => i % Math.max(1, Math.floor(arr.length / 12)) === 0)
        .map((p) => `${pct(p.ratio * 100)}%->${pct(p.watch * 100)}%`)
        .join(', ')
    : 'none';
  const comments = episode.youtube.topComments
    .slice(0, 40)
    .map((c, i) => `${i + 1}. ${String(c.text).replace(/\s+/g, ' ').slice(0, 220)}`)
    .join('\n');

  return [
    includeSystem ? `${SYSTEM}\n` : '',
    `Review this episode: "${episode.title || 'Untitled'}".`,
    '',
    'METRICS',
    `Views ${m.views ?? 'n/a'}, likes ${m.likes ?? 'n/a'}, comments ${m.commentCount ?? 'n/a'}, engagement rate ${eng === null ? 'n/a' : `${eng.toFixed(2)}%`} ((likes + comments) / views x 100)`,
    `Still watching at 30s: ${a.hook.percent === null ? 'n/a' : `${pct(a.hook.percent)}%`} (ASMR roleplay target ${HOOK_BENCHMARK_PERCENT}%+)`,
    `Average view duration: ${m.averageViewDuration === null ? 'n/a' : formatDuration(m.averageViewDuration)} of ${formatDuration(a.duration.videoSec || runtime)} runtime; average view percentage ${m.averageViewPercentage === null ? 'n/a' : `${pct(m.averageViewPercentage)}%`}`,
    `YouTube Studio (manual): CTR ${m.ctr === null ? 'n/a' : `${m.ctr}%`}, impressions ${m.impressions === null ? 'n/a' : m.impressions}`,
    `Retention curve (position -> still watching): ${curve}`,
    a.weakestAct ? `Steepest drop: ${a.weakestAct.label} (${pct(a.weakestAct.dropPoints, 1)} points lost)` : '',
    '',
    'PACKAGING',
    `Title: ${episode.title || 'n/a'}`,
    `Thumbnail text: ${[episode.thumbnail.topTag, episode.thumbnail.mainHook, episode.thumbnail.bottomTag].filter(Boolean).join(' / ') || 'n/a'}`,
    '',
    'SCRIPT STRUCTURE (current 5 Acts)',
    acts,
    '',
    'TOP COMMENTS',
    comments || '(none)',
    loreText ? `\nCHANNEL CANON\n${loreText}` : '',
    seriesContext ? `\n${seriesContext}` : '',
    rulesBlock ? `\n${rulesBlock}` : '',
    '',
    REVIEW_SCHEMA,
  ]
    .filter((x) => x !== '')
    .join('\n');
}

/** AI JSON -> episode.review shape. Always exactly 3 rules or fewer, never invented. */
export function normalizeReviewJson(json, { modelUsed = '', offline = false } = {}) {
  const j = json && typeof json === 'object' ? json : {};
  return normalizeReview({ ...j, modelUsed, offline, generatedAt: new Date().toISOString() });
}

/** Local review used when no AI answered: the deterministic audit, clearly marked offline. */
export function offlineReview(episode) {
  const a = localAudit(episode);
  return normalizeReview({
    offline: true,
    generatedAt: new Date().toISOString(),
    hookAudit: a.hook.note,
    dropOffDiagnosis: a.duration.note + (a.weakestAct ? ` Steepest drop: ${a.weakestAct.label}.` : ''),
  });
}

/** Saved rules from other episodes that already have a review. Newest first, capped. */
export function buildReviewRulesBlock(episodes, currentId, max = 9, exclude = []) {
  const rules = [];
  const skip = new Set(exclude.map((r) => String(r).trim().toLowerCase()));
  [...episodes]
    .filter((e) => e.id !== currentId && e.review?.rules?.length)
    .sort((a, b) => String(b.review.generatedAt).localeCompare(String(a.review.generatedAt)))
    .forEach((e) => e.review.rules.filter((r) => !skip.has(String(r).trim().toLowerCase())).forEach((r) => rules.push(`- ${r}`)));
  if (!rules.length) return '';
  return `RULES LEARNED FROM PAST EPISODE REVIEWS (follow them):\n${rules.slice(0, max).join('\n')}`;
}

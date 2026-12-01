// VScript V2 - coach. Two layers:
//   buildCoachReport(episode)  rule-based, instant, works offline, no API key.
//   runAiCoach(episode)        the same report plus Gemini's comment/retention analysis when data exists.
// The report only suggests. `action` objects tell the UI what a one-click fix would do;
// nothing here changes the episode.

import { SHORT_RUNTIME_SECONDS, countWords } from './schema.js';
import { analyzeRetention, calcRuntime, formatDuration, planCut, registerBreakdown } from './retentionEngine.js';
import { analyzeCommentsAndRetention } from './geminiService.js';

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2, good: 3 };
const TARGET_FOR_FILL_SECONDS = 660; // aim for ~11 min when filling a short episode

const item = (id, severity, area, title, detail, action = null) => ({ id, severity, area, title, detail, action });

// ---------------------------------------------------------------------------
// Rule groups
// ---------------------------------------------------------------------------

function runtimeItems(episode, runtime) {
  const items = [];
  if (runtime.isUnderTen) {
    const plan = planCut(episode.blocks, TARGET_FOR_FILL_SECONDS);
    if (plan.totalSeconds >= SHORT_RUNTIME_SECONDS) {
      items.push(
        item(
          'runtime-short-fill',
          'medium',
          'runtime',
          'Episode is under 10 minutes',
          `Runtime is ${formatDuration(runtime.totalSeconds)}. Enabling ${plan.enabledIds.length} expansion(s) brings it to ${formatDuration(plan.totalSeconds)}.`,
          { type: 'applyCut', enabledIds: plan.enabledIds }
        )
      );
    } else {
      items.push(
        item(
          'runtime-short-generate',
          'medium',
          'runtime',
          'Episode is under 10 minutes and has too few expansions',
          `Runtime is ${formatDuration(runtime.totalSeconds)}. Even with every expansion on it reaches only ${formatDuration(runtime.longSeconds)}. Generate more Expansion Modules.`,
          { type: 'generateExpansions' }
        )
      );
    }
  } else if (runtime.status === 'long') {
    items.push(
      item(
        'runtime-long',
        'low',
        'runtime',
        'Episode is over 15 minutes',
        `Runtime is ${formatDuration(runtime.totalSeconds)}. Fine for comfort content; if retention drops, turn off expansions to shorten it.`
      )
    );
  }
  return items;
}

function retentionItems(episode, analysis) {
  const items = [];
  const { hook, average, steepest } = analysis;

  if (hook.status === 'weak') {
    items.push(
      item(
        'hook-weak',
        'high',
        'retention',
        'Viewers leave in the first 30 seconds',
        `Only ${Math.round(hook.ratio * 100)}% are still watching at ~30s. Open with the strongest line or the first interaction, and shorten any setup before it.`
      )
    );
  } else if (hook.status === 'ok') {
    items.push(
      item('hook-ok', 'low', 'retention', 'Hook is acceptable', `${Math.round(hook.ratio * 100)}% are still watching at ~30s. A tighter opening can push this above 80%.`)
    );
  }

  if (average.status === 'weak') {
    items.push(
      item('avg-weak', 'high', 'retention', 'Low average view percentage', `Viewers watch ${Math.round(average.percent)}% of the video on average. Check pacing in the middle Acts.`)
    );
  }

  if (steepest && steepest.dropPoints >= 8) {
    const isExpansion = steepest.kind === 'expansion';
    items.push(
      item(
        'steepest-drop',
        steepest.dropPoints >= 15 ? 'high' : 'medium',
        'retention',
        `Biggest drop-off: "${steepest.title || `Act ${steepest.act} block`}"`,
        `The audience falls by ${Math.round(steepest.dropPoints)} points here (${steepest.register}, ${formatDuration(steepest.seconds)}). ` +
          (isExpansion
            ? 'It is an Expansion: turn it off or shorten it.'
            : 'It is Core: tighten the lines or change the vocal energy.'),
        isExpansion ? { type: 'disableBlock', blockId: steepest.id } : { type: 'focusBlock', blockId: steepest.id }
      )
    );
  }
  return items;
}

function pacingItems(episode) {
  const breakdown = registerBreakdown(episode.blocks);
  const top = breakdown[0];
  if (episode.blocks.length >= 3 && top && top.share > 0.7) {
    return [
      item(
        'register-monotone',
        'low',
        'pacing',
        'One vocal register dominates',
        `${Math.round(top.share * 100)}% of the runtime is "${top.register}". Mixing in another register (for example a playful or whisper beat) keeps long episodes from feeling flat.`
      ),
    ];
  }
  return [];
}

function thumbnailItems(episode, analysis) {
  const items = [];
  const { topTag, mainHook, bottomTag } = episode.thumbnail;

  const missing = [!topTag && 'topTag', !mainHook && 'mainHook', !bottomTag && 'bottomTag'].filter(Boolean);
  if (missing.length) {
    items.push(
      item('thumb-missing', 'medium', 'thumbnail', 'Thumbnail text is incomplete', `Empty layer(s): ${missing.join(', ')}.`, { type: 'generateThumbnail' })
    );
  }
  if (mainHook && (countWords(mainHook) > 6 || mainHook.length > 40)) {
    items.push(
      item('thumb-long-hook', 'low', 'thumbnail', 'Main hook is long', 'Keep mainHook to about 6 words or 40 characters so it stays readable at small sizes.')
    );
  }
  if (analysis.ctr.status === 'weak') {
    items.push(
      item('ctr-weak', 'high', 'thumbnail', 'Low click-through rate', `CTR is ${analysis.ctr.percent}%. Test a shorter mainHook and a title that promises the same feeling as the thumbnail.`, { type: 'generateThumbnail' })
    );
  }
  return items;
}

function seoItems(episode) {
  const items = [];
  const title = episode.title;
  if (title.length > 70) {
    items.push(item('title-long', 'low', 'seo', 'Title may be cut off in search', `The title has ${title.length} characters. Aim for 70 or fewer.`));
  }
  if (countWords(episode.description) < 50) {
    items.push(item('desc-short', 'low', 'seo', 'Description is short', 'Write at least 50 words. Put the main keywords in the first two lines.'));
  }
  if (episode.tags.length < 8) {
    items.push(item('tags-few', 'low', 'seo', 'Few tags', `Only ${episode.tags.length} tag(s). Add 8 or more.`));
  }

  // YouTube only shows chapters when there are 3+, the first is 0:00, and each lasts 10s or more.
  const ch = episode.chapters;
  const validChapters =
    ch.length >= 3 && ch[0].seconds === 0 && ch.every((c, i) => i === 0 || c.seconds - ch[i - 1].seconds >= 10);
  if (!validChapters) {
    items.push(
      item('chapters-invalid', 'medium', 'seo', 'Chapters will not show on YouTube', 'YouTube needs at least 3 chapters, the first at 00:00, each at least 10 seconds long.', { type: 'rebuildChapters' })
    );
  }
  return items;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Rule-based report. Returns { items (most urgent first), runtime, retention }. */
export function buildCoachReport(episode) {
  const runtime = calcRuntime(episode.blocks);
  const retention = analyzeRetention(episode);

  const items = [
    ...runtimeItems(episode, runtime),
    ...retentionItems(episode, retention),
    ...pacingItems(episode),
    ...thumbnailItems(episode, retention),
    ...seoItems(episode),
  ].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  if (!items.length) {
    items.push(item('all-good', 'good', 'overall', 'No issues found', 'Runtime, thumbnail, SEO and available retention data all look fine.'));
  }
  return { items, runtime, retention };
}

/**
 * Rule-based report plus Gemini analysis of synced comments and retention.
 * `analysis` is null when the episode has no synced data. Otherwise it is the result of
 * geminiService.analyzeCommentsAndRetention, which falls back offline by itself.
 * options: { apiKey?, model? } passed to geminiService.
 */
export async function runAiCoach(episode, options = {}) {
  const report = buildCoachReport(episode);
  const { topComments, durationSec } = episode.youtube;
  const m = episode.metrics;

  const hasData = topComments.length > 0 || m.retentionCurve.length > 0 || m.averageViewPercentage !== null;
  if (!hasData) return { report, analysis: null };

  const analysis = await analyzeCommentsAndRetention(
    {
      comments: topComments,
      retention: {
        averageViewDuration: m.averageViewDuration,
        averageViewPercentage: m.averageViewPercentage,
        audienceWatchRatio30s: m.audienceWatchRatio30s,
        curve: m.retentionCurve,
      },
      videoTitle: episode.title,
      durationSec,
    },
    options
  );
  return { report, analysis };
}

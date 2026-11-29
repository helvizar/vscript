// VScript V2 - duration math, Core vs Expansion cut simulation, chapters, retention analysis.
// Pure functions over normalized blocks and episodes from schema.js. No side effects.
// Every function that "changes" blocks returns a new array.

import { SHORT_RUNTIME_SECONDS, LONG_RUNTIME_SECONDS } from './schema.js';

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

/** 125 -> "02:05", 3725 -> "1:02:05". */
export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${String(m).padStart(2, '0')}:${sec}`;
}

/** Badge text for an expansion's runtime impact: "+01:30". */
export const formatImpact = (seconds) => `+${formatDuration(seconds)}`;

// ---------------------------------------------------------------------------
// Duration math
// ---------------------------------------------------------------------------

/** Core is always in the cut. Expansions are in the cut only when isEnabled. */
export const isInCut = (block) => block.kind === 'core' || block.isEnabled !== false;

/** 'short' under 10 min, 'target' from 10 to 15 min, 'long' above 15 min. */
export function runtimeStatus(totalSeconds) {
  if (totalSeconds < SHORT_RUNTIME_SECONDS) return 'short';
  if (totalSeconds <= LONG_RUNTIME_SECONDS) return 'target';
  return 'long';
}

/**
 * Runtime summary for the current cut, plus both extremes:
 *   shortSeconds = Core only, longSeconds = Core + every expansion.
 * Lets the UI show "~8m vs 12m" next to the Include-in-Cut switches.
 */
export function calcRuntime(blocks) {
  let core = 0;
  let enabledExpansion = 0;
  let allExpansion = 0;
  let expansionCount = 0;
  let enabledExpansionCount = 0;

  for (const b of blocks) {
    if (b.kind === 'core') {
      core += b.seconds;
    } else {
      expansionCount += 1;
      allExpansion += b.seconds;
      if (b.isEnabled !== false) {
        enabledExpansion += b.seconds;
        enabledExpansionCount += 1;
      }
    }
  }

  const total = core + enabledExpansion;
  return {
    coreSeconds: core,
    enabledExpansionSeconds: enabledExpansion,
    totalSeconds: total,
    shortSeconds: core,
    longSeconds: core + allExpansion,
    expansionCount,
    enabledExpansionCount,
    status: runtimeStatus(total),
    isUnderTen: total < SHORT_RUNTIME_SECONDS,
    missingSeconds: Math.max(0, SHORT_RUNTIME_SECONDS - total),
  };
}

/** Flip one expansion on or off. Core blocks and unknown ids are left alone. */
export function setBlockEnabled(blocks, id, isEnabled) {
  return blocks.map((b) => (b.id === id && b.kind === 'expansion' ? { ...b, isEnabled: Boolean(isEnabled) } : b));
}

/** Applies a set of enabled expansion ids: those on, all other expansions off. */
export function applyCut(blocks, enabledIds) {
  const on = new Set(enabledIds);
  return blocks.map((b) => (b.kind === 'expansion' ? { ...b, isEnabled: on.has(b.id) } : b));
}

/**
 * Picks expansions, in story order, to land as close to targetSeconds as possible without going over.
 * Core always counts. If Core alone is over the target, no expansion is picked.
 * Greedy, not optimal: it can skip a long expansion and take a later short one.
 */
export function planCut(blocks, targetSeconds) {
  let total = blocks.filter((b) => b.kind === 'core').reduce((s, b) => s + b.seconds, 0);
  const enabledIds = [];
  for (const b of blocks) {
    if (b.kind !== 'expansion') continue;
    if (total + b.seconds <= targetSeconds) {
      enabledIds.push(b.id);
      total += b.seconds;
    }
  }
  return { enabledIds, totalSeconds: total };
}

/** Time per vocal register in the current cut, biggest first. avgWpm is words over speaking time. */
export function registerBreakdown(blocks) {
  const groups = new Map();
  let total = 0;
  for (const b of blocks.filter(isInCut)) {
    const g = groups.get(b.register) || { register: b.register, color: b.color, hex: b.hex, seconds: 0, words: 0 };
    g.seconds += b.seconds;
    g.words += b.words;
    groups.set(b.register, g);
    total += b.seconds;
  }
  return [...groups.values()]
    .map((g) => ({
      ...g,
      share: total ? g.seconds / total : 0,
      avgWpm: g.seconds ? Math.round((g.words / g.seconds) * 60) : 0,
    }))
    .sort((a, b) => b.seconds - a.seconds);
}

// ---------------------------------------------------------------------------
// Timeline + chapters
// ---------------------------------------------------------------------------

/** In-cut blocks with start/end in seconds and as a 0-1 ratio of the cut. */
export function blockTimeline(blocks) {
  const inCut = blocks.filter(isInCut);
  const total = inCut.reduce((s, b) => s + b.seconds, 0);
  let t = 0;
  return inCut.map((b) => {
    const startSec = t;
    t += b.seconds;
    return {
      id: b.id,
      startSec,
      endSec: t,
      startRatio: total ? startSec / total : 0,
      endRatio: total ? t / total : 0,
    };
  });
}

/** One chapter per Act, timed from the current cut. The first chapter is always 00:00. */
export function buildChapters(blocks) {
  const chapters = [];
  const seen = new Set();
  let elapsed = 0;
  for (const b of blocks.filter(isInCut)) {
    if (!seen.has(b.act)) {
      seen.add(b.act);
      chapters.push({ seconds: Math.round(elapsed), time: formatDuration(elapsed), title: b.actTitle || `Act ${b.act}` });
    }
    elapsed += b.seconds;
  }
  return chapters;
}

// ---------------------------------------------------------------------------
// Retention analysis
// ---------------------------------------------------------------------------

// Linear interpolation on [{ratio, watch}] sorted by ratio. Everyone is present at ratio 0.
function interpolateWatch(curve, ratio) {
  if (!curve.length) return null;
  const pts = [{ ratio: 0, watch: 1 }, ...curve];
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

const grade = (value, weakBelow, okBelow) =>
  value === null || value === undefined ? 'unknown' : value < weakBelow ? 'weak' : value < okBelow ? 'ok' : 'strong';

/**
 * Grades hook (watch ratio at ~30s), average view percentage and CTR, and maps the retention curve
 * onto the blocks to find where viewers leave.
 *
 * Caveat: the YouTube curve is relative to the video as published. If you toggle expansions after
 * uploading, the block mapping no longer lines up with the real video.
 *
 * Returns { hook, average, ctr, blocks, steepest }.
 * blocks[i].dropPoints = percentage points of the audience lost during that block.
 * steepest = block with the highest drop per minute (blocks under 10s are ignored).
 */
export function analyzeRetention(episode) {
  const m = episode.metrics;
  const curve = m.retentionCurve;
  const timeline = blockTimeline(episode.blocks);
  const byId = new Map(episode.blocks.map((b) => [b.id, b]));

  const blocks = curve.length
    ? timeline.map((t) => {
        const startWatch = interpolateWatch(curve, t.startRatio);
        const endWatch = interpolateWatch(curve, t.endRatio);
        const dropPoints = (startWatch - endWatch) * 100;
        const minutes = (t.endSec - t.startSec) / 60;
        const b = byId.get(t.id);
        return {
          id: t.id,
          title: b.title,
          act: b.act,
          kind: b.kind,
          register: b.register,
          startWatch,
          endWatch,
          dropPoints,
          dropPerMinute: minutes > 0 ? dropPoints / minutes : 0,
          seconds: t.endSec - t.startSec,
        };
      })
    : [];

  const steepest =
    blocks.filter((b) => b.seconds >= 10).sort((a, b) => b.dropPerMinute - a.dropPerMinute)[0] || null;

  return {
    hook: { ratio: m.audienceWatchRatio30s, status: grade(m.audienceWatchRatio30s, 0.6, 0.8) },
    average: { percent: m.averageViewPercentage, status: grade(m.averageViewPercentage, 30, 50) },
    ctr: { percent: m.ctr, status: grade(m.ctr, 2, 5) },
    blocks,
    steepest,
  };
}

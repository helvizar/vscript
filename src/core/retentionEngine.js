// VScript V2/V3 - duration math, Core vs Expansion cut simulation, chapters, retention analysis,
// plus (Batch 2B) 5-phase retention mapping and pillar classification / performance summaries.
// Pure functions over normalized blocks and episodes from schema.js. No side effects.
// Every function that "changes" blocks returns a new array.

import {
  SHORT_RUNTIME_SECONDS,
  LONG_RUNTIME_SECONDS,
  PHASE_DEFINITIONS,
  PLAYLIST_PILLARS,
  countSpokenWords,
  normalizePhases,
  resolveRegister,
} from './schema.js';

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

// ===========================================================================
// Batch 2B - 5-phase retention mapping
// ===========================================================================
// Maps the YouTube audience retention curve ([{ ratio 0-1, watch 0-1+ }]) onto the 5 script phases
// (open_loop, immersion, re_hook, klimaks, outro) and evaluates three checkpoints:
//   1. Opening hook (watch ratio at 10s and 30s)
//   2. Re-Hook transition (does the decline flatten or rebound?)
//   3. Klimaks peak (sustained retention or replay spike)
// Phase timing comes from the script: each line takes words / register WPM * 60 + pauseSeconds.
// If the script cannot give a time for every phase, fixed proportional splits are used instead.

/** Fallback phase widths: Open Loop 0-15%, Immersion 15-45%, Re-Hook 45-60%, Klimaks 60-88%, Outro 88-100%. */
export const DEFAULT_PHASE_SPLITS = Object.freeze([0.15, 0.3, 0.15, 0.28, 0.12]);

export const HOOK_WINDOW_SECONDS = Object.freeze({ from: 10, to: 30 });

const clamp01 = (n) => Math.min(1, Math.max(0, n));
const pctText = (w, digits = 0) => (w === null || w === undefined || !Number.isFinite(w) ? '—' : `${(w * 100).toFixed(digits)}%`);
const ptsText = (p, digits = 1) => (p === null || p === undefined || !Number.isFinite(p) ? '—' : `${p.toFixed(digits)} pts`);

function cleanCurve(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((p) => ({ ratio: Number(p?.ratio), watch: Number(p?.watch) }))
    .filter((p) => Number.isFinite(p.ratio) && Number.isFinite(p.watch))
    .map((p) => ({ ratio: clamp01(p.ratio), watch: Math.max(0, p.watch) }))
    .sort((a, b) => a.ratio - b.ratio);
}

// Watch values at the start, at the end, and at every curve point strictly between.
function sampleRange(curve, from, to) {
  const values = [interpolateWatch(curve, from)];
  for (const p of curve) if (p.ratio > from && p.ratio < to) values.push(p.watch);
  values.push(interpolateWatch(curve, to));
  return values;
}

const lineInCut = (l) => l.kind !== 'expansion' || l.isEnabled !== false;
const lineSeconds = (l) => {
  const words = countSpokenWords(l.dialog);
  const wpm = resolveRegister(l.register).wpm || 110;
  return (words / wpm) * 60 + Math.max(0, Number(l.pauseSeconds) || 0);
};

// Seconds per phase from the script, or null when any phase has no time.
function scriptPhaseSeconds(episode) {
  const phases = normalizePhases(episode?.phases);
  const fromLines = phases.map((p) => p.lines.filter(lineInCut).reduce((s, l) => s + lineSeconds(l), 0));
  if (fromLines.every((s) => s > 0)) return fromLines;

  // Legacy blocks: phase N = act N.
  const blocks = Array.isArray(episode?.blocks) ? episode.blocks.filter(isInCut) : [];
  const fromBlocks = PHASE_DEFINITIONS.map((_, i) => blocks.filter((b) => b.act === i + 1).reduce((s, b) => s + (b.seconds || 0), 0));
  if (fromBlocks.every((s) => s > 0)) return fromBlocks;

  // Partial script: still report its total so the opening-hook seconds can be placed.
  return null;
}

function buildPhaseTiming(episode) {
  const seconds = scriptPhaseSeconds(episode);
  if (seconds) {
    const total = seconds.reduce((a, b) => a + b, 0);
    return { source: 'script', seconds, totalSeconds: total, widths: seconds.map((s) => s / total) };
  }
  const phases = normalizePhases(episode?.phases);
  const partial = phases.reduce((s, p) => s + p.lines.filter(lineInCut).reduce((a, l) => a + lineSeconds(l), 0), 0);
  return { source: 'proportional', seconds: null, totalSeconds: partial, widths: [...DEFAULT_PHASE_SPLITS] };
}

function statusLabelOf(status) {
  return { strong: 'Strong', watch: 'Watch', drop: 'Drop', unknown: 'No data' }[status] || 'No data';
}

function emptyCheckpoint(id, label, note) {
  return { id, label, status: 'unknown', statusLabel: statusLabelOf('unknown'), headline: 'Not enough data', stats: [], notes: [note] };
}

function evaluateHook(curve, durationSec, episode) {
  const label = '10–30s Opening Hook';
  const { from, to } = HOOK_WINDOW_SECONDS;
  let w10 = null;
  let w30 = null;
  if (curve.length && durationSec > 0) {
    w10 = interpolateWatch(curve, Math.min(1, from / durationSec));
    w30 = interpolateWatch(curve, Math.min(1, to / durationSec));
  } else {
    const reported = episode?.metrics?.audienceWatchRatio30s;
    if (typeof reported === 'number' && Number.isFinite(reported)) w30 = reported;
  }
  if (w30 === null) return emptyCheckpoint('hook', label, 'No retention curve or 30s watch ratio yet. Sync from YouTube once the video has 24 to 48 hours of data.');

  const lossFirst10 = w10 === null ? null : Math.max(0, 1 - w10);
  const lossWindow = w10 === null ? null : w10 - w30;
  let status = w30 >= 0.8 ? 'strong' : w30 >= 0.6 ? 'watch' : 'drop';
  if (status === 'strong' && lossWindow !== null && lossWindow >= 0.1) status = 'watch';

  const notes = [];
  if (status === 'strong') {
    notes.push(`${pctText(w30)} are still watching at 30s. The opening holds, so keep the open-loop question inside the first 10 seconds.`);
  } else if (status === 'watch') {
    notes.push(`${pctText(w30)} are still watching at 30s. Lead with the line that opens the loop and trim pauses before the first story beat.`);
  } else {
    notes.push(`Only ${pctText(w30)} are still watching at 30s. Move the strongest line or question into the first 10 seconds and cut the setup before it.`);
  }
  if (lossFirst10 !== null && lossWindow !== null) {
    if (lossWindow > lossFirst10) {
      notes.push('More viewers leave between 10s and 30s than in the first 10s. The first line works, but the setup after it is too slow: shorten cues and pauses there.');
    } else if (lossFirst10 >= 0.2) {
      notes.push('Most of the loss happens in the first 10s. Check that the title and thumbnail promise matches the first line you speak.');
    }
  }
  if (durationSec > 0 && durationSec / 100 > 5) {
    notes.push('The retention curve has about 100 points, so values inside the first 30s are interpolated.');
  }

  return {
    id: 'hook',
    label,
    status,
    statusLabel: statusLabelOf(status),
    headline: `${pctText(w30)} still watching at 30s`,
    stats: [
      { label: 'Watching at 10s', text: pctText(w10) },
      { label: 'Watching at 30s', text: pctText(w30) },
      { label: 'Lost 10s to 30s', text: ptsText(lossWindow === null ? null : lossWindow * 100) },
    ],
    notes,
    metrics: { watchAt10: w10, watchAt30: w30, lossFirst10, lossWindow },
  };
}

function evaluateReHook(rows, overallRate) {
  const label = 'Re-Hook Transition';
  const imm = rows[1];
  const rh = rows[2];
  if (imm.startWatch === null || rh.startWatch === null) return emptyCheckpoint('reHook', label, 'No retention curve for the Re-Hook phase yet.');

  const baseline = Math.max(imm.dropRate, 0.1);
  const rebound = rh.endWatch - rh.minWatch;
  let outcome;
  if (rebound >= 0.01 || rh.endWatch > rh.startWatch + 0.005) outcome = 'rebound';
  else if (rh.dropRate <= baseline * 0.5) outcome = 'stabilized';
  else if (rh.dropRate <= baseline * 1.25) outcome = 'declining';
  else outcome = 'accelerating';
  const status = outcome === 'rebound' || outcome === 'stabilized' ? 'strong' : outcome === 'declining' ? 'watch' : 'drop';

  const notes = [];
  if (outcome === 'rebound') {
    notes.push(`Viewers came back during the Re-Hook (+${(rebound * 100).toFixed(1)} pts). The pattern interrupt works: keep a new tension or register shift here.`);
  } else if (outcome === 'stabilized') {
    notes.push('The decline flattens during the Re-Hook compared with Immersion. Hold this pacing and protect the beat from added filler.');
  } else if (outcome === 'declining') {
    notes.push('The Re-Hook does not slow the decline. Add a clearer pattern interrupt: a sharper register change (for example WHISPER to INTENSE), a new question, or a plot turn one or two lines earlier.');
  } else {
    notes.push('Viewers leave faster here than in Immersion. Shorten the handoff into the Re-Hook and deliver the twist sooner.');
  }
  if (overallRate > 0 && rh.dropRate > overallRate * 1.5) {
    notes.push('This phase loses audience well above the video average. It is a strong candidate for tightening.');
  }

  return {
    id: 'reHook',
    label,
    status,
    statusLabel: statusLabelOf(status),
    headline: { rebound: 'Audience rebounds', stabilized: 'Decline stabilizes', declining: 'Still declining', accelerating: 'Decline speeds up' }[outcome],
    stats: [
      { label: 'Watching at start', text: pctText(rh.startWatch) },
      { label: 'Watching at end', text: pctText(rh.endWatch) },
      { label: 'Immersion loss', text: ptsText(imm.dropPoints) },
      { label: 'Re-Hook loss', text: ptsText(rh.dropPoints) },
    ],
    notes,
    metrics: { outcome, rebound, immersionDropRate: imm.dropRate, reHookDropRate: rh.dropRate },
  };
}

function evaluateKlimaks(rows, curve, overallRate) {
  const label = 'Klimaks Peak';
  const k = rows[3];
  if (k.startWatch === null) return emptyCheckpoint('klimaks', label, 'No retention curve for the Klimaks phase yet.');

  const values = sampleRange(curve, k.startRatio, k.endRatio);
  let runningMin = values[0];
  let maxRise = 0;
  for (const v of values) {
    runningMin = Math.min(runningMin, v);
    maxRise = Math.max(maxRise, v - runningMin);
  }
  const kept = k.startWatch > 0 ? k.endWatch / k.startWatch : 1;
  const replaySpike = maxRise >= 0.02;

  let status;
  if (overallRate <= 0.0001 || replaySpike || kept >= 0.95 || k.dropRate <= overallRate * 0.5) status = 'strong';
  else if (k.dropRate <= overallRate * 1.25) status = 'watch';
  else status = 'drop';

  const notes = [];
  if (replaySpike) {
    notes.push(`Retention rises by ${(maxRise * 100).toFixed(1)} pts inside the Klimaks. Viewers are replaying or seeking back to this moment: put the thumbnail text, Shorts cut and chapter title on it.`);
  } else if (status === 'strong') {
    notes.push(`${(kept * 100).toFixed(0)}% of the audience who reached the Klimaks stay through it. The climax pays off, so keep its pacing.`);
  } else if (status === 'watch') {
    notes.push('The climax loses viewers at about the video average. Raise the stakes earlier and use INTENSE or longer pauses only on the key lines.');
  } else {
    notes.push('The climax loses viewers faster than the rest of the video. Check for repeated beats or a slow build, and cut lines that restate what the audience already feels.');
  }
  if (k.minWatch < k.startWatch - 0.1 && !replaySpike) {
    notes.push('The deepest drop sits inside the Klimaks. Review the longest pauses and cue-heavy lines in this phase.');
  }

  return {
    id: 'klimaks',
    label,
    status,
    statusLabel: statusLabelOf(status),
    headline: replaySpike ? 'Replay spike detected' : `${(kept * 100).toFixed(0)}% of viewers stay through it`,
    stats: [
      { label: 'Watching at start', text: pctText(k.startWatch) },
      { label: 'Watching at end', text: pctText(k.endWatch) },
      { label: 'Peak in phase', text: pctText(k.maxWatch) },
      { label: 'Largest rebound', text: ptsText(maxRise * 100) },
    ],
    notes,
    metrics: { kept, maxRise, replaySpike },
  };
}

/**
 * Maps a retention curve onto the 5 script phases.
 *
 * @param {Array<{ratio:number, watch:number}>} retentionCurve YouTube curve (ratio 0-1 of the video, watch 0-1+)
 * @param {object} episode normalized episode, or any object with { phases, blocks, youtube: { durationSec }, metrics }.
 *                         An episode with no script gets the proportional split.
 * @returns {{
 *   hasData: boolean, source: 'script'|'proportional', totalSeconds: number, durationSec: number,
 *   phases: Array, checkpoints: { hook, reHook, klimaks }
 * }}
 * Each phase: { key, title, order, startRatio, endRatio, startSec, endSec, startWatch, endWatch, minWatch, maxWatch,
 *   dropPoints, dropRate (points per 1% of runtime), dropPerMinute (null without a duration), status }.
 * Phase status compares a phase's loss with the video's own average loss: this is relative, not absolute.
 * Checkpoint status is 'strong' | 'watch' | 'drop', or 'unknown' with no data.
 */
export function mapRetentionToFivePhases(retentionCurve, episode = {}) {
  const curve = cleanCurve(retentionCurve);
  const timing = buildPhaseTiming(episode);
  const published = Number(episode?.youtube?.durationSec);
  const durationSec = Number.isFinite(published) && published > 0 ? published : timing.totalSeconds;
  const hasData = curve.length > 0;

  let cursor = 0;
  const rows = PHASE_DEFINITIONS.map((def, i) => {
    const startRatio = cursor;
    cursor = i === PHASE_DEFINITIONS.length - 1 ? 1 : cursor + timing.widths[i];
    const endRatio = cursor;
    const width = endRatio - startRatio;
    const row = {
      key: def.key,
      title: def.title,
      order: def.order,
      startRatio,
      endRatio,
      startSec: durationSec > 0 ? startRatio * durationSec : null,
      endSec: durationSec > 0 ? endRatio * durationSec : null,
      startWatch: null,
      endWatch: null,
      minWatch: null,
      maxWatch: null,
      dropPoints: 0,
      dropRate: 0,
      dropPerMinute: null,
      status: 'unknown',
    };
    if (!hasData) return row;
    const values = sampleRange(curve, startRatio, endRatio);
    row.startWatch = values[0];
    row.endWatch = values[values.length - 1];
    row.minWatch = Math.min(...values);
    row.maxWatch = Math.max(...values);
    row.dropPoints = (row.startWatch - row.endWatch) * 100;
    row.dropRate = width > 0 ? row.dropPoints / (width * 100) : 0;
    row.dropPerMinute = durationSec > 0 && width > 0 ? row.dropPoints / ((width * durationSec) / 60) : null;
    return row;
  });

  let overallRate = 0;
  if (hasData) {
    overallRate = Math.max(0, (rows[0].startWatch - rows[rows.length - 1].endWatch) * 100) / 100;
    for (const r of rows) {
      r.status = overallRate <= 0.0001 || r.dropRate <= overallRate * 0.6 ? 'strong' : r.dropRate <= overallRate * 1.25 ? 'watch' : 'drop';
    }
  }

  const checkpoints = hasData
    ? {
        hook: evaluateHook(curve, durationSec, episode),
        reHook: evaluateReHook(rows, overallRate),
        klimaks: evaluateKlimaks(rows, curve, overallRate),
      }
    : {
        hook: evaluateHook(curve, durationSec, episode),
        reHook: emptyCheckpoint('reHook', 'Re-Hook Transition', 'No retention curve yet. Sync from YouTube once the video has 24 to 48 hours of data.'),
        klimaks: emptyCheckpoint('klimaks', 'Klimaks Peak', 'No retention curve yet. Sync from YouTube once the video has 24 to 48 hours of data.'),
      };

  return { hasData, source: timing.source, totalSeconds: timing.totalSeconds, durationSec, phases: rows, checkpoints };
}

// ===========================================================================
// Batch 2B - pillar classification and performance
// ===========================================================================

/** Bucket for videos that match no keyword and have no override. */
export const UNCLASSIFIED_PILLAR = 'Unclassified';

// [keyword, weight]. Matched as whole-start words (so "pov" does not match "spoved"). Bahasa Indonesia and English.
const PILLAR_KEYWORDS = Object.freeze({
  'Boyfriend POV: Drama': [
    ['boyfriend pov', 4], ['drama', 4], ['selingkuh', 4], ['putus', 3], ['breakup', 3], ['break up', 3],
    ['cemburu', 3], ['jealous', 3], ['bertengkar', 3], ['berantem', 3], ['toxic', 3], ['ngambek', 2],
    ['marah', 2], ['minta maaf', 2], ['maafin', 2], ['argument', 2], ['fight', 2], ['angst', 2], ['yandere', 2], ['pacar', 1],
  ],
  'Nemenin Kamu Tidur': [
    ['nemenin kamu tidur', 10], ['nemenin', 5], ['menemani', 3], ['temani', 3], ['sleep aid', 4], ['insomnia', 3],
    ['tidur', 2], ['sleep', 2], ['lelap', 2], ['cuddle', 2], ['comfort', 2], ['good night', 2],
  ],
  'Slice of Life / Romcom POV': [
    ['slice of life', 8], ['romcom', 8], ['rom-com', 8], ['rom com', 8], ['romantic comedy', 8], ['sehari-hari', 3],
    ['gebetan', 3], ['crush', 3], ['baper', 2], ['salah tingkah', 2], ['tsundere', 2], ['kost', 2], ['kampus', 2],
    ['sekolah', 2], ['kantor', 2], ['comedy', 2], ['gemas', 2], ['lucu', 1], ['cafe', 1],
  ],
  'Bedtime Story': [
    ['bedtime story', 10], ['bedtime stories', 10], ['cerita sebelum tidur', 8], ['cerita pengantar tidur', 8],
    ['dongeng', 6], ['fairy tale', 5], ['fairytale', 5], ['pengantar tidur', 4], ['storytime', 4], ['story time', 4],
    ['membacakan', 3], ['read to you', 3], ['audiobook', 3],
  ],
});

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PILLAR_MATCHERS = PLAYLIST_PILLARS.map((pillar) => ({
  pillar,
  rules: (PILLAR_KEYWORDS[pillar] || []).map(([kw, weight]) => ({
    kw,
    weight,
    re: new RegExp(`(^|[^a-z0-9])${escapeRegex(kw)}(?![a-z0-9])`, 'i'),
  })),
}));

const MIN_PILLAR_SCORE = 3;

/** True when the name is one of PLAYLIST_PILLARS. */
export const isKnownPillar = (name) => PLAYLIST_PILLARS.includes(name);

/**
 * Classifies one synced video into a pillar.
 * Order: manual override (overrides[video.id], must be a PLAYLIST_PILLARS value) -> keyword score -> Unclassified.
 * Keyword fields: title (x3), tags (x2), description (x1); each keyword counts once per field.
 * Minimum score is 3; ties go to the pillar listed first in PLAYLIST_PILLARS.
 * Returns { pillar, source: 'override'|'keyword'|'default', score, matched }.
 */
export function classifyVideoPillar(video, overrides = {}) {
  const id = video?.id;
  const forced = id && overrides && typeof overrides === 'object' ? overrides[id] : '';
  if (isKnownPillar(forced)) return { pillar: forced, source: 'override', score: 0, matched: [] };

  const fields = [
    [String(video?.title || ''), 3],
    [Array.isArray(video?.tags) ? video.tags.join(' ') : String(video?.tags || ''), 2],
    [String(video?.description || ''), 1],
  ];

  let best = null;
  for (const { pillar, rules } of PILLAR_MATCHERS) {
    let score = 0;
    const matched = [];
    for (const [text, fieldWeight] of fields) {
      if (!text) continue;
      for (const r of rules) {
        if (r.re.test(text)) {
          score += r.weight * fieldWeight;
          if (!matched.includes(r.kw)) matched.push(r.kw);
        }
      }
    }
    if (score >= MIN_PILLAR_SCORE && (!best || score > best.score)) best = { pillar, score, matched };
  }
  return best ? { pillar: best.pillar, source: 'keyword', score: best.score, matched: best.matched } : { pillar: UNCLASSIFIED_PILLAR, source: 'default', score: 0, matched: [] };
}

/** Average view percentage for a synced video: reported value, else average view duration / duration. Null if unknown. */
export function videoRetentionPercent(video) {
  const r = video?.retention || {};
  if (typeof r.averageViewPercentage === 'number' && Number.isFinite(r.averageViewPercentage)) return r.averageViewPercentage;
  const dur = Number(video?.durationSec);
  if (typeof r.averageViewDuration === 'number' && Number.isFinite(r.averageViewDuration) && dur > 0) {
    return Math.min(100, (r.averageViewDuration / dur) * 100);
  }
  return null;
}

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const finite = (n) => typeof n === 'number' && Number.isFinite(n);

/**
 * Groups synced videos by pillar and averages their numbers.
 * Returns { pillars, total, leaders }:
 *   pillars: one entry for each PLAYLIST_PILLARS value (in that order, even with 0 videos), plus Unclassified if used.
 *     { pillar, videoCount, videoIds, totalViews, avgViews, avgRetentionPercent, avgViewDurationSec, avgHookRatio, retentionSampleCount }
 *     Averages are null when no video in the group has that number.
 *   total: the same numbers for all videos.
 *   leaders: { views, retention } pillar names with the highest average, or null. Needs 2+ pillars with data.
 */
export function summarizePillarPerformance(videos, overrides = {}) {
  const list = Array.isArray(videos) ? videos : [];
  const groups = new Map(PLAYLIST_PILLARS.map((p) => [p, []]));
  for (const v of list) {
    const { pillar } = classifyVideoPillar(v, overrides);
    if (!groups.has(pillar)) groups.set(pillar, []);
    groups.get(pillar).push(v);
  }

  const summarize = (pillar, vids) => {
    const retention = vids.map(videoRetentionPercent).filter(finite);
    const views = vids.map((v) => v?.views).filter(finite);
    return {
      pillar,
      videoCount: vids.length,
      videoIds: vids.map((v) => v.id),
      totalViews: views.reduce((a, b) => a + b, 0),
      avgViews: mean(views),
      avgRetentionPercent: mean(retention),
      avgViewDurationSec: mean(vids.map((v) => v?.retention?.averageViewDuration).filter(finite)),
      avgHookRatio: mean(vids.map((v) => v?.retention?.audienceWatchRatio30s).filter(finite)),
      retentionSampleCount: retention.length,
    };
  };

  const pillars = [...groups.entries()]
    .filter(([name, vids]) => PLAYLIST_PILLARS.includes(name) || vids.length > 0)
    .map(([name, vids]) => summarize(name, vids));

  const best = (key) => {
    const withData = pillars.filter((p) => finite(p[key]));
    if (withData.length < 2) return null;
    return withData.reduce((a, b) => (b[key] > a[key] ? b : a)).pillar;
  };

  return { pillars, total: summarize('All Pillars', list), leaders: { views: best('avgViews'), retention: best('avgRetentionPercent') } };
}

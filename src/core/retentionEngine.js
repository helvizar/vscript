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

// ---------------------------------------------------------------------------
// Local AVD Retention Diagnostics (0 API quota) + Closed-Loop YouTube Overlay
// ---------------------------------------------------------------------------

const DEFAULT_DIAG_WPM = 135;
const MONOTONY_WORD_LIMIT = 95;
const MONOTONY_SEC_LIMIT = 40;

const CUE_TOKEN_RE = /\[\s*(?:WHISPER|DEEP|SOFT|WARM|LOW VOICE|NORMAL|INTENSE|PAUSE[^[\]]*|SFX\s*:[^[\]]*)\s*\]/gi;
const ACT_HEADER_RE = /^\s*(?:#+\s*)?(?:FASE|ACT|BABAK|PHASE)\s*([1-5])\b[^\n]*/i;
const AI_OPENER_RE =
  /\b(halo\s+(?:semua|semuanya|guys|teman(?:-teman)?|pendengar|kamu)|selamat\s+(?:datang|malam\s+semuanya|pagi\s+semuanya)|di\s+video\s+kali\s+ini|kembali\s+lagi|apa\s+kabar(?:\s+kamu)?(?:\s+hari\s+ini)?|hari\s+ini\s+(?:kita|aku\s+mau\s+(?:cerita|bahas|ngobrol))|sebelum\s+(?:mulai|kita\s+mulai)|jangan\s+lupa\s+(?:like|subscribe)|perkenalkan\s+nama\s+aku|terima\s+kasih\s+sudah\s+(?:klik|datang))\b/i;
const HOOK_TRIGGER_RE =
  /(\?|\[\s*(?:SFX\s*:|WHISPER|DEEP|LOW VOICE|INTENSE|PAUSE)|\b(?:kenapa|jangan|takut|marah|sakit|nangis|menangis|bohong|rahasia|tunggu|dengerin|diam|sini|berhenti|capek|kangen|cemburu|maaf|tolong|jujur|pergi|tinggal|gemetar|dingin|hujan|sendiri|pulang|tidur|mimpi|khawatir|panik|peluk|pintu|gelap|jatuh|luka|darah|hilang)\b)/i;

const spokenWordsOf = (text) => {
  const clean = String(text || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .trim();
  return clean ? clean.split(/\s+/).filter((w) => /\p{L}|\p{N}/u.test(w)).length : 0;
};

function parseActsFromRaw(rawText, wpm = DEFAULT_DIAG_WPM) {
  const lines = String(rawText || '').split('\n');
  const buckets = new Map();
  let currentAct = 1;
  let foundHeader = false;

  for (const rawLine of lines) {
    const m = ACT_HEADER_RE.exec(rawLine);
    if (m) {
      currentAct = Number(m[1]);
      foundHeader = true;
      if (!buckets.has(currentAct)) buckets.set(currentAct, { num: currentAct, label: `Act ${currentAct}`, texts: [] });
      continue;
    }
    if (!rawLine.trim()) continue;
    if (!buckets.has(currentAct)) {
      buckets.set(currentAct, { num: currentAct, label: foundHeader ? `Act ${currentAct}` : 'Act 1 (Raw)', texts: [] });
    }
    buckets.get(currentAct).texts.push(rawLine);
  }

  const acts = [...buckets.values()]
    .sort((a, b) => a.num - b.num)
    .map((a) => {
      const text = a.texts.join('\n');
      const words = spokenWordsOf(text);
      const seconds = (words / wpm) * 60;
      return { num: a.num, label: a.label, text, words, seconds };
    })
    .filter((a) => a.words > 0 || a.text.trim().length > 0);

  return { acts, multiAct: foundHeader && acts.length >= 2 };
}

function phaseLineToDiagText(line) {
  const parts = [];
  if (line?.register) parts.push(`[${String(line.register).trim()}]`);
  const cue = String(line?.cue || '').trim();
  if (cue) parts.push(cue.includes('[') ? cue : `[${cue}]`);
  const dialog = String(line?.dialog || '').trim();
  if (dialog) parts.push(dialog);
  if (Number(line?.pauseSeconds) > 0) parts.push(`[PAUSE ${line.pauseSeconds}s]`);
  return parts.join(' ').trim();
}

function extractActsFromPhases(phases, wpm) {
  if (!Array.isArray(phases) || !phases.length) return [];
  const acts = [];
  phases.forEach((p, idx) => {
    const lines = Array.isArray(p?.lines) ? p.lines : [];
    const texts = lines.map(phaseLineToDiagText).filter(Boolean);
    if (!texts.length) return;
    const text = texts.join('\n');
    const words = spokenWordsOf(text);
    const num = Number(p?.act) || idx + 1;
    acts.push({
      num,
      label: `Act ${num}`,
      text,
      words,
      seconds: (words / wpm) * 60,
    });
  });
  return acts.sort((a, b) => a.num - b.num);
}

function extractActsForDiagnostics(episode, rawText) {
  const wpm = episode?.wpmCalibration?.wpm || DEFAULT_DIAG_WPM;
  const inCut = (episode?.blocks || []).filter((b) => isInCut(b) && String(b?.text || '').trim().length > 0);
  const phaseActs = extractActsFromPhases(episode?.phases, wpm);

  // Always prioritize structured 5-Act data whenever at least 1 line/block exists.
  if (inCut.length > 0) {
    const byAct = new Map();
    for (const b of inCut) {
      const num = Number(b.act) || 1;
      const entry = byAct.get(num) || { num, label: `Act ${num}`, texts: [], words: 0, seconds: 0 };
      if (b.text) entry.texts.push(b.text);
      entry.words += b.words || spokenWordsOf(b.text);
      entry.seconds += b.seconds || 0;
      byAct.set(num, entry);
    }
    const acts = [...byAct.values()]
      .sort((a, b) => a.num - b.num)
      .map((a) => ({ num: a.num, label: a.label, text: a.texts.join('\n'), words: a.words, seconds: a.seconds }));

    return { acts, multiAct: acts.length >= 2, source: 'blocks', wpm };
  }

  if (phaseActs.length > 0) {
    return { acts: phaseActs, multiAct: phaseActs.length >= 2, source: 'phases', wpm };
  }

  // Fallback to rawScriptText ONLY when all 5 Acts are completely empty.
  const raw = String(rawText || '').trim();
  if (raw) {
    return { ...parseActsFromRaw(raw, wpm), source: 'raw', wpm };
  }

  return { acts: [], multiAct: false, source: 'none', wpm };
}

function longestMonotonyRun(text, wpm) {
  const chunks = String(text || '').split(CUE_TOKEN_RE);
  let worstWords = 0;
  for (const chunk of chunks) {
    const w = spokenWordsOf(chunk);
    if (w > worstWords) worstWords = w;
  }
  return { words: worstWords, seconds: (worstWords / wpm) * 60 };
}

function buildYouTubeOverlay(acts, totalSeconds, episode, ytVideos = []) {
  const syncedCurves = (Array.isArray(ytVideos) ? ytVideos : [])
    .map((v) => ({
      curve: Array.isArray(v?.retention?.curve) ? v.retention.curve : [],
      hook30s: v?.retention?.audienceWatchRatio30s ?? null,
    }))
    .filter((x) => x.curve.length >= 2);

  if (!syncedCurves.length && episode?.metrics?.retentionCurve?.length >= 2) {
    syncedCurves.push({
      curve: episode.metrics.retentionCurve,
      hook30s: episode.metrics.audienceWatchRatio30s ?? null,
    });
  }

  if (!syncedCurves.length) {
    return {
      connected: false,
      videoCount: 0,
      avgHook30s: null,
      dropZone: null,
      mappedAct: null,
      message: 'Hubungkan YouTube di Dashboard → Analytics untuk overlay zona drop-off Act 1–5.',
    };
  }

  // Average watch ratio at 0%, 10%, ..., 100% across synced channel videos.
  const buckets = [];
  for (let i = 0; i <= 10; i++) {
    const ratio = i / 10;
    const vals = syncedCurves.map((c) => interpolateWatch(c.curve, ratio)).filter((v) => v != null);
    buckets.push({ ratio, watch: vals.length ? vals.reduce((s, n) => s + n, 0) / vals.length : null });
  }

  let worstDrop = null;
  for (let i = 0; i < buckets.length - 1; i++) {
    const a = buckets[i];
    const b = buckets[i + 1];
    if (a.watch == null || b.watch == null) continue;
    const dropPts = (a.watch - b.watch) * 100;
    if (!worstDrop || dropPts > worstDrop.dropPts) {
      worstDrop = {
        startRatio: a.ratio,
        endRatio: b.ratio,
        startPct: Math.round(a.ratio * 100),
        endPct: Math.round(b.ratio * 100),
        dropPts: Math.round(dropPts * 10) / 10,
      };
    }
  }

  const hooks = syncedCurves.map((c) => c.hook30s).filter((v) => v != null);
  const avgHook30s = hooks.length ? Math.round((hooks.reduce((s, n) => s + n, 0) / hooks.length) * 100) : null;

  let mappedAct = null;
  if (worstDrop && acts.length && totalSeconds > 0) {
    const midRatio = (worstDrop.startRatio + worstDrop.endRatio) / 2;
    let elapsed = 0;
    for (const act of acts) {
      const startRatio = elapsed / totalSeconds;
      const endRatio = (elapsed + act.seconds) / totalSeconds;
      if (midRatio >= startRatio && midRatio <= endRatio) {
        mappedAct = { num: act.num, label: act.label, startTime: formatDuration(elapsed), midTime: formatDuration(midRatio * totalSeconds) };
        break;
      }
      elapsed += act.seconds;
    }
    if (!mappedAct) {
      const last = acts[acts.length - 1];
      mappedAct = { num: last.num, label: last.label, startTime: formatDuration(Math.max(0, totalSeconds - last.seconds)), midTime: formatDuration(midRatio * totalSeconds) };
    }
  }

  const message =
    worstDrop && mappedAct
      ? `Drop-off rata-rata channel (${worstDrop.startPct}%–${worstDrop.endPct}%, -${worstDrop.dropPts}pt) jatuh di ${mappedAct.label} (~${mappedAct.midTime}).`
      : worstDrop
        ? `Drop-off rata-rata channel di ${worstDrop.startPct}%–${worstDrop.endPct}% (-${worstDrop.dropPts}pt dari ${syncedCurves.length} video).`
        : `Data retensi dari ${syncedCurves.length} video YouTube aktif.`;

  return {
    connected: true,
    videoCount: syncedCurves.length,
    avgHook30s,
    dropZone: worstDrop,
    mappedAct,
    message,
  };
}

/**
 * Local 0-API-quota AVD Retention Diagnostics for ScriptHud & ScriptAuditModal.
 * Checks:
 *  1. Act 1 Hook Pressure (0-30s)
 *  2. AI Monotony / Wall-of-Text (>95 words or >40s without vocal cue, [PAUSE], or [SFX])
 *  3. Act Pacing Imbalance (Act 1-5 proportions)
 *  4. Closed-Loop YouTube Retention Overlay (maps historical channel drop-off onto Acts 1-5)
 */
export function diagnoseRetention(episode, { rawText = '', ytVideos = [] } = {}) {
  const { acts, multiAct, source, wpm } = extractActsForDiagnostics(episode, rawText);
  const totalWords = acts.reduce((s, a) => s + a.words, 0);
  const totalSeconds = acts.reduce((s, a) => s + a.seconds, 0);
  const ytOverlay = buildYouTubeOverlay(acts, totalSeconds, episode, ytVideos);

  if (!acts.length || totalWords < 15) {
    return {
      hasScript: false,
      source,
      score: 100,
      status: 'strong',
      findings: [],
      ytOverlay,
    };
  }

  const findings = [];

  // 1. Act 1 Hook Pressure (0-30s)
  const act1 = acts.find((a) => a.num === 1) || acts[0];
  if (act1) {
    const firstWords = act1.text.trim().split(/\s+/).slice(0, 75).join(' ');
    const openerMatch = AI_OPENER_RE.exec(firstWords);
    const hasTrigger = HOOK_TRIGGER_RE.test(firstWords);

    if (openerMatch) {
      findings.push({
        id: 'hook-ai-opener',
        category: 'hook',
        severity: 'high',
        act: act1.num,
        actLabel: act1.label,
        title: 'Hook Pressure (0–30d): basa-basi datar khas AI',
        detail: `Pembuka "${openerMatch[0]}" di ${act1.label} berisiko memicu skip sebelum 30 detik.`,
        fixHint: 'Hapus sapaan umum dan buka langsung dengan situasi emosional, pertanyaan, atau [SFX].',
      });
    } else if (act1.words >= 55 && !hasTrigger) {
      findings.push({
        id: 'hook-no-trigger',
        category: 'hook',
        severity: 'high',
        act: act1.num,
        actLabel: act1.label,
        title: 'Hook Pressure (0–30d): belum ada pemicu konflik/emosi',
        detail: `30 detik pertama (${act1.label}) datar tanpa pemicu emosi, pertanyaan, atau cue [SFX]/[WHISPER].`,
        fixHint: 'Tambahkan konflik langsung, pertanyaan ke "kamu", atau [SFX]/[WHISPER] di 2 kalimat pertama.',
      });
    }

    if (multiAct && act1.seconds > 110) {
      findings.push({
        id: 'hook-act1-long',
        category: 'hook',
        severity: 'medium',
        act: act1.num,
        actLabel: act1.label,
        title: `Act 1 terlalu panjang (${formatDuration(act1.seconds)})`,
        detail: 'Open loop di atas 01:50 rawan membuat pendengar bosan sebelum cerita utama bergerak.',
        fixHint: 'Pangkas eksposisi awal dan percepat transisi ke Act 2.',
      });
    }
  }

  // 2. AI Monotony / Wall-of-Text Detector
  for (const act of acts) {
    const run = longestMonotonyRun(act.text, wpm);
    if (run.words > MONOTONY_WORD_LIMIT || run.seconds > MONOTONY_SEC_LIMIT) {
      findings.push({
        id: `monotony-act-${act.num}`,
        category: 'monotony',
        severity: run.words >= 140 || run.seconds >= 60 ? 'high' : 'medium',
        act: act.num,
        actLabel: act.label,
        title: `Monotony / Wall-of-Text di ${act.label}`,
        detail: `${run.words} kata beruntun (~${Math.round(run.seconds)}d) tanpa cue vokal ([WHISPER]/[DEEP]/[SOFT]), [PAUSE], atau [SFX].`,
        fixHint: 'Sisipkan [PAUSE 1.5s], pergantian register vokal, atau [SFX] tiap ~60–80 kata.',
      });
    }
  }

  // 3. Act Pacing Imbalance (only when 2+ Acts and >= 2 minutes)
  if (multiAct && totalSeconds >= 120) {
    const byNum = new Map(acts.map((a) => [a.num, a]));
    const pct = (a) => Math.round((a.seconds / totalSeconds) * 100);
    const a1 = byNum.get(1);
    const a2 = byNum.get(2);
    const a4 = byNum.get(4);
    const a5 = byNum.get(5);

    if (a1 && a1.seconds / totalSeconds > 0.25) {
      findings.push({
        id: 'pacing-act1',
        category: 'pacing',
        severity: 'medium',
        act: 1,
        actLabel: 'Act 1',
        title: `Act Pacing: Act 1 terlalu besar (${pct(a1)}%)`,
        detail: 'Porsi Act 1 melebihi 25% total durasi episode.',
        fixHint: 'Padatkan hook awal agar cepat masuk ke Immersion (Act 2).',
      });
    }
    if (a2 && a2.seconds / totalSeconds > 0.45) {
      findings.push({
        id: 'pacing-act2',
        category: 'pacing',
        severity: 'medium',
        act: 2,
        actLabel: 'Act 2',
        title: `Act Pacing: Act 2 bertele-tele (${pct(a2)}%)`,
        detail: 'Act 2 memakan > 45% durasi; rawan kehilangan momentum sebelum Re-Hook.',
        fixHint: 'Pindahkan sebagian dinamika ke Act 3 (Re-Hook) atau pangkas pengulangan.',
      });
    }
    if (a4 && totalSeconds >= 180 && a4.seconds / totalSeconds < 0.12) {
      findings.push({
        id: 'pacing-act4',
        category: 'pacing',
        severity: 'medium',
        act: 4,
        actLabel: 'Act 4',
        title: `Act Pacing: Act 4 Klimaks terlalu singkat (${pct(a4)}%)`,
        detail: 'Klimaks hanya di bawah 12% durasi — payoff emosional bisa terasa terburu-buru.',
        fixHint: 'Perpanjang beat emosional di Act 4 dengan jeda [PAUSE] dan dialog intim.',
      });
    }
    if (a5 && a5.seconds / totalSeconds > 0.22) {
      findings.push({
        id: 'pacing-act5',
        category: 'pacing',
        severity: 'medium',
        act: 5,
        actLabel: 'Act 5',
        title: `Act Pacing: Act 5 Outro terlalu panjang (${pct(a5)}%)`,
        detail: 'Outro melebihi 22% durasi; penonton cenderung berhenti setelah konflik selesai.',
        fixHint: 'Tutup lebih rapat setelah resolusi untuk menjaga Average View Duration.',
      });
    }
  }

  // 4. Closed-Loop YouTube Retention Overlay warning
  if (ytOverlay.connected && ytOverlay.dropZone && ytOverlay.dropZone.dropPts >= 8 && ytOverlay.mappedAct) {
    findings.push({
      id: `yt-dropoff-act-${ytOverlay.mappedAct.num}`,
      category: 'youtube',
      severity: ytOverlay.dropZone.dropPts >= 15 ? 'high' : 'medium',
      act: ytOverlay.mappedAct.num,
      actLabel: ytOverlay.mappedAct.label,
      title: `YouTube Drop-Off Zone di ${ytOverlay.mappedAct.label} (~${ytOverlay.mappedAct.midTime})`,
      detail: `Kurva historis channel turun -${ytOverlay.dropZone.dropPts}pt di rentang ${ytOverlay.dropZone.startPct}%–${ytOverlay.dropZone.endPct}%.`,
      fixHint: `Tambahkan pattern-interrupt ([SFX] / pergantian nada / re-hook) tepat sebelum ${ytOverlay.mappedAct.midTime}.`,
    });
  }

  const penalty = findings.reduce((sum, f) => sum + (f.severity === 'high' ? 22 : 12), 0);
  const score = Math.max(0, 100 - penalty);
  const status = score >= 80 ? 'strong' : score >= 55 ? 'watch' : 'risk';

  return {
    hasScript: true,
    source,
    score,
    status,
    findings,
    ytOverlay,
  };
}

// ---------------------------------------------------------------------------
// 1-Click Autonomous Retention Doctor (0 API quota, preserves 100% spoken text)
// ---------------------------------------------------------------------------

const CUE_SPLIT_RE = /(\[\s*(?:WHISPER|DEEP|SOFT|WARM|LOW VOICE|NORMAL|INTENSE|PAUSE[^[\]]*|SFX\s*:[^[\]]*)\s*\])/gi;

export function canAutoFixRetention(diagnosis) {
  if (!diagnosis?.hasScript) return false;
  if (diagnosis.source !== 'blocks' && diagnosis.source !== 'phases') return false;
  return Array.isArray(diagnosis.findings) && diagnosis.findings.some((f) => f.category === 'monotony' || f.id === 'hook-no-trigger');
}

function pickContextualVocalCue(snippet, prevVocal) {
  const s = String(snippet || '');
  let pick = '[SOFT]';
  if (/\b(bisik|pelan|dekat|tidur|napas|sini|rahasia|malam|gelap|pejam)\b/i.test(s)) pick = '[WHISPER]';
  else if (/\b(tenang|aman|hangat|teh|kopi|peluk|santai|istirahat|senyum|gapapa|nyaman)\b/i.test(s)) pick = '[WARM]';
  else if (/\b(dengerin|jujur|janji|tarik\s+napas|percaya|jangan\s+takut)\b/i.test(s)) pick = '[DEEP]';
  else if (/\b(capek|lelah|berat|diam|sendiri|hujan)\b/i.test(s)) pick = '[LOW VOICE]';

  if (pick === prevVocal) {
    const fallbackOrder = ['[SOFT]', '[WHISPER]', '[WARM]', '[LOW VOICE]', '[DEEP]'];
    pick = fallbackOrder.find((c) => c !== prevVocal) || '[WHISPER]';
  }
  return pick;
}

function splitLongSpanToUnits(span, targetWords) {
  const rawSentences = span.match(/[^.!?\n…]+(?:[.!?…]+["')”’]*|\n+|$)/g) || [span];
  const units = [];
  for (const s of rawSentences) {
    if (!s) continue;
    if (spokenWordsOf(s) <= targetWords + 12) {
      units.push(s);
      continue;
    }
    // Sub-split run-on sentences at commas first
    const clauses = s.match(/[^,]+(?:,\s*|$)/g) || [s];
    for (const c of clauses) {
      if (spokenWordsOf(c) <= targetWords + 12) {
        units.push(c);
      } else {
        // Fallback for unpunctuated wall-of-text: split cleanly at word boundaries
        const tokens = c.trim().split(/\s+/);
        for (let i = 0; i < tokens.length; i += targetWords) {
          const slice = tokens.slice(i, i + targetWords).join(' ');
          units.push(i + targetWords < tokens.length ? `${slice} ` : slice);
        }
      }
    }
  }
  return units;
}

function fixSpanMonotony(span, { targetWords, maxSafeWords, state }) {
  const total = spokenWordsOf(span);
  if (total <= maxSafeWords) return span;

  const units = splitLongSpanToUnits(span, targetWords);
  const chunks = [];
  let cur = '';
  let curWords = 0;

  for (const u of units) {
    const w = spokenWordsOf(u);
    if (curWords > 0 && curWords + w > targetWords) {
      chunks.push({ text: cur, words: curWords });
      cur = u;
      curWords = w;
    } else {
      cur += u;
      curWords += w;
    }
  }
  if (cur) {
    if (chunks.length > 0 && curWords < 12 && chunks[chunks.length - 1].words + curWords <= maxSafeWords) {
      chunks[chunks.length - 1].text += cur;
      chunks[chunks.length - 1].words += curWords;
    } else {
      chunks.push({ text: cur, words: curWords });
    }
  }

  if (chunks.length <= 1) return span;

  let out = '';
  for (let i = 0; i < chunks.length; i++) {
    const chunkText = chunks[i].text;
    if (i === 0) {
      out += chunkText;
      continue;
    }
    const pauseTag = state.pauses % 2 === 0 ? '[PAUSE 1.5s]' : '[PAUSE 2s]';
    state.pauses += 1;
    // Insert a contextual vocal shift on the first break and every alternate break so variety increases naturally
    let insert = pauseTag;
    if (state.vocals === 0 || i % 2 === 1) {
      const vocal = pickContextualVocalCue(chunkText, state.lastVocal);
      state.lastVocal = vocal;
      state.vocals += 1;
      insert = `${pauseTag} ${vocal}`;
    }
    const endsNewline = /\n\s*$/.test(out);
    const trimmedRight = out.replace(/[ \t]+$/, '');
    const trimmedNext = chunkText.replace(/^[ \t]+/, '');
    out = endsNewline ? `${trimmedRight}${insert} ${trimmedNext}` : `${trimmedRight} ${insert} ${trimmedNext}`;
  }
  return out;
}

function autoFixBlockText(text, { wpm, fixHook = false }) {
  const src = String(text || '');
  if (!src.trim()) return { text: src, pauses: 0, vocals: 0 };

  const maxSafeWords = Math.max(52, Math.min(82, Math.floor((wpm * 35) / 60)));
  const targetWords = Math.max(40, Math.min(58, Math.floor((wpm * 27) / 60)));
  const state = { pauses: 0, vocals: 0, lastVocal: '' };

  let working = src;
  if (fixHook && !/^\s*\[/.test(working)) {
    const hookCue = pickContextualVocalCue(working.slice(0, 220), '');
    state.lastVocal = hookCue;
    state.vocals += 1;
    working = `${hookCue} ${working.trimStart()}`;
    // Also place a short breathing pause after the opening sentence if none exists in the first 45 words
    const firstSent = working.match(/^(\[[^\]]+\]\s*[^.!?\n]{15,180}[.!?])/);
    if (firstSent && !/\[PAUSE/i.test(firstSent[1])) {
      working = `${firstSent[1]} [PAUSE 1.5s]${working.slice(firstSent[1].length)}`;
      state.pauses += 1;
    }
  }

  const parts = working.split(CUE_SPLIT_RE);
  const rebuilt = parts
    .map((part) => {
      if (!part) return '';
      if (CUE_SPLIT_RE.test(part)) {
        CUE_SPLIT_RE.lastIndex = 0;
        if (/^\[(?:WHISPER|DEEP|SOFT|WARM|LOW VOICE)\]/i.test(part.trim())) {
          state.lastVocal = part.trim().toUpperCase();
        }
        return part;
      }
      CUE_SPLIT_RE.lastIndex = 0;
      return fixSpanMonotony(part, { targetWords, maxSafeWords, state });
    })
    .join('');

  return { text: rebuilt, pauses: state.pauses, vocals: state.vocals };
}

/**
 * Deterministically fixes 5-Act monotony / wall-of-text and missing Act 1 vocal/pause hook triggers
 * in 0 API quota without deleting or rewriting a single spoken word.
 * Returns { changed, blocks, actsFixed, pausesAdded, vocalsAdded, summary }.
 */
export function autoFixRetention(episode) {
  const diag = diagnoseRetention(episode);
  const blocks = Array.isArray(episode?.blocks) ? episode.blocks : [];
  if (!blocks.length || !canAutoFixRetention(diag)) {
    return { changed: false, blocks, actsFixed: [], pausesAdded: 0, vocalsAdded: 0, summary: '' };
  }

  const wpm = episode?.wpmCalibration?.wpm || DEFAULT_DIAG_WPM;
  const monotonyActs = new Set(diag.findings.filter((f) => f.category === 'monotony').map((f) => Number(f.act)));
  const fixAct1Hook = diag.findings.some((f) => f.id === 'hook-no-trigger');

  let totalPauses = 0;
  let totalVocals = 0;
  const actsFixedSet = new Set();
  let hookedAct1 = false;

  const nextBlocks = blocks.map((b) => {
    if (!isInCut(b) || !String(b?.text || '').trim()) return b;
    const actNum = Number(b.act) || 1;
    const shouldFixMonotony = monotonyActs.has(actNum);
    const shouldFixHook = fixAct1Hook && actNum === 1 && !hookedAct1;
    if (!shouldFixMonotony && !shouldFixHook) return b;
    if (shouldFixHook) hookedAct1 = true;

    const res = autoFixBlockText(b.text, { wpm, fixHook: shouldFixHook });
    if (res.text === b.text || (res.pauses === 0 && res.vocals === 0)) return b;
    totalPauses += res.pauses;
    totalVocals += res.vocals;
    actsFixedSet.add(actNum);
    return { ...b, text: res.text };
  });

  const actsFixed = [...actsFixedSet].sort((a, b) => a - b);
  if (!actsFixed.length) {
    return { changed: false, blocks, actsFixed: [], pausesAdded: 0, vocalsAdded: 0, summary: '' };
  }

  const actList = actsFixed.map((n) => `Act ${n}`).join(', ');
  const parts = [];
  if (totalPauses > 0) parts.push(`${totalPauses} jeda`);
  if (totalVocals > 0) parts.push(`${totalVocals} variasi vokal`);
  const summary = `Auto-Fix: ${parts.join(' & ')} disisipkan di ${actList}.`;

  return {
    changed: true,
    blocks: nextBlocks,
    actsFixed,
    pausesAdded: totalPauses,
    vocalsAdded: totalVocals,
    summary,
  };
}



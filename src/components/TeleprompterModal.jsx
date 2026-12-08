import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AmbientEngine } from '../core/ambient.js';
import { vocalCueOf } from '../core/cues.js';
import { downloadText } from '../core/episodeExport.js';
import { isTitleLine, parsePhaseHeader } from '../core/phaseParser.js';
import {
  buildAudacityLabelsTxt,
  buildCopyRetakeList,
  buildPremiereMarkersCsv,
  formatRetakeSnippet,
  retakeExportFilename,
  sortRetakeMarks,
} from '../core/retakeExport.js';
import { RETAKE_TAGS, mmss } from '../core/retakes.js';
import { formatDuration, isInCut } from '../core/retentionEngine.js';
import { countSpokenWords, countSplitActs } from '../core/schema.js';
import { buildSpeakerMap, parseSpeakerLine } from '../core/speakers.js';
import AmbientTester from './AmbientTester.jsx';

// Recording Studio (v1.14.0 Precision Overhaul).
// Monochrome Pro + Refined Rose (#F0789E) audio workstation tokens.
// (File name kept as TeleprompterModal.jsx so existing imports keep working.)

const BUTTON =
  'rounded-lg border border-[#27272a] bg-[#121215] px-3 py-1.5 text-sm font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100';

const READ_LINE = 0.4; // vertical reading focal line inside the scroll viewport
const PROGRAMMATIC_LOCK_MS = 850;
const COUNTDOWN_STEP_MS = 650;
const CLIP_THRESHOLD = 0.891; // ~ -1 dBFS
const SILENCE_THRESHOLD = 0.004;
const SILENCE_WARN_MS = 4000;

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const STAGE_DIRECTION = /^(\([^)]*\)|\[[^\]]*\])$/;
const MARK = '\u0000';
const PREFLIGHT = ['OBS & VB-Cable mic routing active', 'Mic gain & distance checked', 'Do Not Disturb / silence room'];

// Retake marks survive closing and re-opening the studio while the workspace is open.
const RETAKE_STORE = new Map();
const AMBIENT_PREFS = { autoMute: true, volume: 0.4 };

// ---------------------------------------------------------------------------
// Reading layer: what the voice actor sees
// ---------------------------------------------------------------------------

/**
 * Removes post-production notes such as "(Catatan Editing: ...)" or "(Editing Note: ...)", including
 * nested brackets. Each removed note leaves a marker so the caller can drop lines that held only a note.
 */
export function stripEditingNotes(text) {
  const start = /[([]\s*(?:catatan\s*editing|editing\s*note)\s*:/gi;
  let out = '';
  let last = 0;
  let m;
  while ((m = start.exec(text))) {
    const open = m[0][0];
    const close = open === '(' ? ')' : ']';
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < text.length && depth > 0; i++) {
      if (text[i] === open) depth += 1;
      else if (text[i] === close) depth -= 1;
    }
    if (depth > 0) {
      const eol = text.indexOf('\n', m.index);
      i = eol === -1 ? text.length : eol;
    }
    out += text.slice(last, m.index) + MARK;
    last = i;
    start.lastIndex = i;
  }
  return out + text.slice(last);
}

/**
 * Strips raw HTML tags while preserving [SFX ...] and [PAUSE Xs] cues.
 */
export function stripHtmlTags(text) {
  return String(text || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function classifyCue(inner) {
  const t = inner.trim();
  const pause = t.match(/^PAUSE\b\s*:?\s*(\d+(?:[.,]\d+)?)?/i);
  if (pause) return { type: 'pause', seconds: pause[1] ? Number(pause[1].replace(',', '.')) : 1 };
  const reg = vocalCueOf(t);
  if (reg) return { type: 'cue', kind: 'register', label: reg.key, hex: reg.hex };
  const vocal = t.match(/^VOCAL\s*[:/-]?\s*(.*)$/i);
  if (vocal) return { type: 'cue', kind: 'vocal', label: vocal[1] || 'Vocal' };
  return { type: 'cue', kind: 'sfx', label: t };
}

export function buildStudioRows(text) {
  const rows = [];
  let current = null;
  for (const rawLine of stripEditingNotes(stripHtmlTags(text)).split('\n')) {
    const hadNote = rawLine.includes(MARK);
    const line = rawLine.split(MARK).join('');
    if (!line.trim()) {
      if (hadNote) continue;
      current = null;
      if (rows.length && rows[rows.length - 1].type !== 'gap') rows.push({ type: 'gap' });
      continue;
    }

    if (parsePhaseHeader(line) || (!rows.length && isTitleLine(line))) {
      current = null;
      rows.push({ type: 'header', text: line.trim().replace(/^[#>*_\-–—=\s]+|[*_=\s]+$/g, '') });
      continue;
    }

    const sp = parseSpeakerLine(line);
    if (sp) current = sp.speaker;
    let badge = sp ? sp.speaker : null;
    const body = sp ? sp.rest : line;

    const items = [];
    const re = /\[([^\]]*)\]/g;
    let cursor = 0;
    let m;
    while ((m = re.exec(body))) {
      items.push({ text: body.slice(cursor, m.index) });
      items.push(classifyCue(m[1]));
      cursor = m.index + m[0].length;
    }
    items.push({ text: body.slice(cursor) });

    let pending = [];
    for (const it of items) {
      if ('text' in it) {
        const t = it.text.trim();
        if (t) {
          rows.push({
            type: 'line',
            cues: pending,
            text: t,
            ...(current ? { speaker: current } : {}),
            ...(badge ? { badge } : {}),
          });
          badge = null;
          pending = [];
        }
      } else if (it.type === 'pause') {
        if (pending.length) {
          rows.push({ type: 'cues', cues: pending });
          pending = [];
        }
        rows.push({ type: 'pause', seconds: it.seconds });
      } else {
        pending.push(it);
      }
    }
    if (pending.length) rows.push({ type: 'cues', cues: pending });
  }
  while (rows.length && rows[rows.length - 1].type === 'gap') rows.pop();
  return rows;
}

function StageText({ text }) {
  return text.split(/(\([^)]*\)|\[[^\]]*\])/g).map((part, i) =>
    STAGE_DIRECTION.test(part) ? (
      <span key={i} className="italic text-zinc-500">
        {part}
      </span>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}

function CuePill({ cue, hex }) {
  if (cue.kind === 'register') {
    return (
      <span
        title="Vocal register (not spoken)"
        className="rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide"
        style={{ color: cue.hex, borderColor: `${cue.hex}66`, backgroundColor: `${cue.hex}14` }}
      >
        {cue.label}
      </span>
    );
  }
  if (cue.kind === 'vocal') {
    return (
      <span
        className="rounded-full border px-2.5 py-0.5 text-xs font-medium"
        style={{ color: hex, borderColor: `${hex}66`, backgroundColor: `${hex}1a` }}
      >
        {cue.label}
      </span>
    );
  }
  return <span className="rounded-full border border-zinc-700/60 px-2.5 py-0.5 text-xs text-zinc-500 opacity-60">{cue.label}</span>;
}

/** Computes exact Y offset of `el` inside scrollable container `sc` regardless of dynamic header heights. */
function getOffsetInScroller(el, sc) {
  const elRect = el.getBoundingClientRect();
  const scRect = sc.getBoundingClientRect();
  return elRect.top - scRect.top + sc.scrollTop;
}

export default function TeleprompterModal({ open, onClose, episode, onMergeLegacy, notify }) {
  const blocks = useMemo(() => (episode ? episode.blocks.filter(isInCut) : []), [episode]);

  // Build studio blocks + per-line timing & stable `lineIndex` across all spoken dialogue rows
  const { studio, timeline, flatLines, total, spokenWords } = useMemo(() => {
    let runningTime = 0;
    let nextLineIndex = 0;
    let wordTotal = 0;
    const studioOut = [];
    const timelineOut = [];
    const linesOut = [];

    blocks.forEach((block, blockIndex) => {
      const rawRows = buildStudioRows(block.text);
      const pause = rawRows.filter((r) => r.type === 'pause').reduce((s, r) => s + r.seconds, 0);
      const headerWords = rawRows.filter((r) => r.type === 'header').reduce((n, r) => n + countSpokenWords(r.text), 0);
      const speakSeconds = Math.max(0, block.seconds - (block.wpm ? (headerWords / block.wpm) * 60 : 0));
      const words = Math.max(0, block.words - headerWords);
      wordTotal += words;

      const blockStartSec = runningTime;
      const blockSpanSec = Math.max(0.5, speakSeconds + pause);
      const blockEndSec = blockStartSec + blockSpanSec;
      runningTime = blockEndSec;

      const spokenRows = rawRows.filter((r) => r.type === 'line');
      const weightSum = spokenRows.reduce((s, r) => s + Math.max(1, countSpokenWords(r.text)), 0) || 1;
      let cursorSec = blockStartSec;
      let firstLineIdx = null;

      const indexedRows = rawRows.map((row) => {
        if (row.type !== 'line') return row;
        const lineIndex = nextLineIndex++;
        if (firstLineIdx === null) firstLineIdx = lineIndex;
        const w = Math.max(1, countSpokenWords(row.text));
        const dur = (w / weightSum) * blockSpanSec;
        const lineStartSec = cursorSec;
        const lineEndSec = cursorSec + dur;
        cursorSec = lineEndSec;

        const actNum = block.act || 1;
        const actLabel = `Act ${actNum}`;
        const meta = {
          lineIndex,
          blockIndex,
          act: actNum,
          actLabel,
          text: row.text,
          snippet: formatRetakeSnippet(row.text, 50),
          startSec: lineStartSec,
          endSec: lineEndSec,
        };
        linesOut.push(meta);
        return { ...row, lineIndex, startSec: lineStartSec, endSec: lineEndSec };
      });

      studioOut.push({ block, rows: indexedRows, pause, seconds: speakSeconds, words, firstLineIdx });
      timelineOut.push({ startSec: blockStartSec, endSec: blockEndSec });
    });

    return {
      studio: studioOut,
      timeline: timelineOut,
      flatLines: linesOut,
      total: timelineOut.length ? timelineOut[timelineOut.length - 1].endSec : 0,
      spokenWords: wordTotal,
    };
  }, [blocks]);

  const legacy = episode ? countSplitActs(episode.blocks) > 0 || blocks.filter((b) => b.kind === 'core').length > 5 : false;

  const [playing, setPlaying] = useState(false);
  const [pace, setPace] = useState(1);
  const [fontSize, setFontSize] = useState(40);
  const [mirror, setMirror] = useState(false);
  const [spotlight, setSpotlight] = useState(true);
  const [showSfx, setShowSfx] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [index, setIndex] = useState(0);
  const [activeLineIndex, setActiveLineIndex] = useState(0);

  // Pre-roll 3-2-1 Countdown (default ON) & Auto-rewind on M
  const [countdownEnabled, setCountdownEnabled] = useState(true);
  const [countdownNum, setCountdownNum] = useState(0);
  const [autoRewindOnM, setAutoRewindOnM] = useState(false);

  // OBS Session Stopwatch (keeps running while teleprompter is paused; resets only on Restart / Reset OBS Sync)
  const [obsRunning, setObsRunning] = useState(false);
  const [obsElapsedSec, setObsElapsedSec] = useState(0);

  // Opt-In Live Mic Level Meter
  const [micActive, setMicActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0); // 0..1 visual meter
  const [micClipping, setMicClipping] = useState(false);
  const [micMutedWarn, setMicMutedWarn] = useState(false);

  // Pre-record checklist + Retake Timestamp Marker
  const [checks, setChecks] = useState([false, false, false]);
  const [preOpen, setPreOpen] = useState(true);
  const [marks, setMarks] = useState([]);
  const [selectedMarkId, setSelectedMarkId] = useState(null);
  const [take, setTake] = useState(1);
  const [logOpen, setLogOpen] = useState(false);
  const [flash, setFlash] = useState('');
  const flashTimer = useRef(null);
  const storeKey = episode?.id || 'none';

  // Speaker colors & WebAudio Ambient Mood Tester
  const speakerMap = useMemo(() => buildSpeakerMap(blocks.map((b) => b.text).join('\n')), [blocks]);
  const [ambMode, setAmbMode] = useState('off');
  const [ambVolume, setAmbVolume] = useState(AMBIENT_PREFS.volume);
  const [autoMute, setAutoMute] = useState(AMBIENT_PREFS.autoMute);
  const [ambMuted, setAmbMuted] = useState(false);
  const engineRef = useRef(null);

  // Live mutable refs (eliminate stale closures for hotkeys, scroll sync, OBS clock & mic cleanup)
  const scroller = useRef(null);
  const blockEls = useRef([]);
  const elapsedRef = useRef(0);
  const indexRef = useRef(0);
  const activeLineIndexRef = useRef(0);
  const flatLinesRef = useRef(flatLines);
  const timelineRef = useRef(timeline);
  const totalRef = useRef(total);
  const playingRef = useRef(false);
  const atStartRef = useRef(true);
  const isProgrammaticScrollRef = useRef(false);
  const programmaticTargetTopRef = useRef(null);
  const programmaticTimerRef = useRef(null);
  const countdownTimerRef = useRef(null);
  const countdownNumRef = useRef(0);
  const countdownEnabledRef = useRef(true);
  const autoRewindOnMRef = useRef(false);
  const takeRef = useRef(1);
  const markSeqRef = useRef(0);

  // OBS timer refs
  const obsRunningRef = useRef(false);
  const obsStartPerfRef = useRef(0);
  const obsElapsedRef = useRef(0);

  // Opt-in Mic Meter refs
  const micStreamRef = useRef(null);
  const micAudioCtxRef = useRef(null);
  const micRafRef = useRef(null);
  const micClipUntilRef = useRef(0);
  const micSilenceSinceRef = useRef(0);

  useEffect(() => {
    flatLinesRef.current = flatLines;
    timelineRef.current = timeline;
    totalRef.current = total;
  }, [flatLines, timeline, total]);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    countdownEnabledRef.current = countdownEnabled;
  }, [countdownEnabled]);

  useEffect(() => {
    autoRewindOnMRef.current = autoRewindOnM;
  }, [autoRewindOnM]);

  useEffect(() => {
    takeRef.current = take;
  }, [take]);

  const showFlash = useCallback((msg) => {
    clearTimeout(flashTimer.current);
    setFlash(msg);
    flashTimer.current = setTimeout(() => setFlash(''), 2400);
  }, []);

  const unlockManualScroll = useCallback(() => {
    isProgrammaticScrollRef.current = false;
    programmaticTargetTopRef.current = null;
    clearTimeout(programmaticTimerRef.current);
  }, []);

  const lockProgrammaticScroll = useCallback((ms = PROGRAMMATIC_LOCK_MS, targetTop = null) => {
    isProgrammaticScrollRef.current = true;
    programmaticTargetTopRef.current = targetTop;
    clearTimeout(programmaticTimerRef.current);
    programmaticTimerRef.current = setTimeout(() => {
      isProgrammaticScrollRef.current = false;
      programmaticTargetTopRef.current = null;
    }, ms);
  }, []);

  // Focus Spotlight: uses getBoundingClientRect relative to scroller so nested offsets never drift
  const updateSpotlight = useCallback(() => {
    const sc = scroller.current;
    if (!sc) return;
    const rows = sc.querySelectorAll('[data-row]');
    if (!spotlight) {
      rows.forEach((r) => {
        r.style.opacity = '';
      });
      return;
    }
    const scRect = sc.getBoundingClientRect();
    const h = sc.clientHeight || scRect.height || 1;
    const readY = scRect.top + h * READ_LINE;
    const zone = h * 0.16;
    const fade = h * 0.4;
    rows.forEach((r) => {
      const rect = r.getBoundingClientRect();
      const d = Math.abs(rect.top + rect.height / 2 - readY);
      r.style.opacity = d <= zone ? '1' : String(Math.max(0.16, 1 - ((d - zone) / fade) * 0.84));
    });
  }, [spotlight]);

  // Smooth or instant jump placing `targetLineIdx` accurately on the center reading line
  const scrollToLine = useCallback(
    (targetLineIdx, { smooth = true } = {}) => {
      const sc = scroller.current;
      const lines = flatLinesRef.current;
      if (!sc || !lines.length) return;
      const clampedIdx = clamp(targetLineIdx, 0, lines.length - 1);
      const meta = lines[clampedIdx];
      const el = sc.querySelector(`[data-line-index="${clampedIdx}"]`);

      activeLineIndexRef.current = clampedIdx;
      setActiveLineIndex(clampedIdx);
      indexRef.current = meta.blockIndex;
      setIndex(meta.blockIndex);
      elapsedRef.current = meta.startSec;
      setElapsed(meta.startSec);
      atStartRef.current = clampedIdx === 0 && meta.startSec <= 0.4;

      if (!el) return;
      const offsetY = getOffsetInScroller(el, sc);
      const elHeight = el.getBoundingClientRect().height || el.offsetHeight || 36;
      const maxScroll = Math.max(0, sc.scrollHeight - sc.clientHeight);
      const targetTop = clamp(offsetY + elHeight / 2 - sc.clientHeight * READ_LINE, 0, maxScroll);
      lockProgrammaticScroll(smooth ? 850 : 140, targetTop);
      sc.scrollTo({ top: targetTop, behavior: smooth ? 'smooth' : 'auto' });
      requestAnimationFrame(updateSpotlight);
      setTimeout(updateSpotlight, smooth ? 420 : 60);
    },
    [lockProgrammaticScroll, updateSpotlight]
  );

  // Positions scroll container at exact script time `t` (used by playback loop & seek)
  const applyScrollAtTime = useCallback(
    (t) => {
      const sc = scroller.current;
      const lines = flatLinesRef.current;
      const tl = timelineRef.current;
      if (!sc || !tl.length) return;

      if (lines.length > 0) {
        let li = lines.findIndex((x) => t < x.endSec);
        if (li === -1) li = lines.length - 1;
        const meta = lines[li];
        const el = sc.querySelector(`[data-line-index="${li}"]`);
        if (el) {
          const span = Math.max(0.2, meta.endSec - meta.startSec);
          const frac = clamp((t - meta.startSec) / span, 0, 1);
          const offsetY = getOffsetInScroller(el, sc);
          const elH = el.getBoundingClientRect().height || el.offsetHeight || 36;
          lockProgrammaticScroll(90);
          sc.scrollTop = Math.max(0, offsetY + frac * elH - sc.clientHeight * READ_LINE);
        }
        if (li !== activeLineIndexRef.current) {
          activeLineIndexRef.current = li;
          setActiveLineIndex(li);
        }
        if (meta.blockIndex !== indexRef.current) {
          indexRef.current = meta.blockIndex;
          setIndex(meta.blockIndex);
        }
        updateSpotlight();
        return;
      }

      let i = tl.findIndex((x) => t < x.endSec);
      if (i === -1) i = tl.length - 1;
      const seg = tl[i];
      const el = blockEls.current[i];
      if (!el) return;
      const span = seg.endSec - seg.startSec;
      const frac = span > 0 ? clamp((t - seg.startSec) / span, 0, 1) : 0;
      lockProgrammaticScroll(90);
      sc.scrollTop = Math.max(0, getOffsetInScroller(el, sc) + frac * el.offsetHeight - sc.clientHeight * READ_LINE);
      if (i !== indexRef.current) {
        indexRef.current = i;
        setIndex(i);
      }
      updateSpotlight();
    },
    [lockProgrammaticScroll, updateSpotlight]
  );

  const seek = useCallback(
    (t) => {
      const clamped = clamp(t, 0, totalRef.current);
      elapsedRef.current = clamped;
      atStartRef.current = clamped <= 0.4;
      applyScrollAtTime(clamped);
      setElapsed(clamped);
    },
    [applyScrollAtTime]
  );

  // Real-time reading-line sync during manual scroll (wheel / drag / touch)
  const handleManualScroll = useCallback(() => {
    updateSpotlight();
    const sc = scroller.current;
    if (isProgrammaticScrollRef.current) {
      if (
        sc &&
        typeof programmaticTargetTopRef.current === 'number' &&
        Math.abs(sc.scrollTop - programmaticTargetTopRef.current) <= 2
      ) {
        programmaticTargetTopRef.current = null;
        clearTimeout(programmaticTimerRef.current);
        programmaticTimerRef.current = setTimeout(() => {
          isProgrammaticScrollRef.current = false;
        }, 70);
      }
      return;
    }
    if (playingRef.current) return;
    const lines = flatLinesRef.current;
    if (!sc || !lines.length) return;

    const scRect = sc.getBoundingClientRect();
    const readY = scRect.top + sc.clientHeight * READ_LINE;
    const nodes = sc.querySelectorAll('[data-line-index]');
    if (!nodes.length) return;

    let bestIdx = activeLineIndexRef.current;
    let bestDist = Infinity;
    let bestFrac = 0;

    nodes.forEach((node) => {
      const idx = Number(node.getAttribute('data-line-index'));
      if (!Number.isFinite(idx)) return;
      const rect = node.getBoundingClientRect();
      const center = rect.top + rect.height / 2;
      const dist = Math.abs(center - readY);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
        bestFrac = rect.height > 0 ? clamp((readY - rect.top) / rect.height, 0, 1) : 0;
      }
    });

    const meta = lines[bestIdx];
    if (!meta) return;

    if (bestIdx !== activeLineIndexRef.current) {
      activeLineIndexRef.current = bestIdx;
      setActiveLineIndex(bestIdx);
    }
    if (meta.blockIndex !== indexRef.current) {
      indexRef.current = meta.blockIndex;
      setIndex(meta.blockIndex);
    }

    const span = Math.max(0.4, meta.endSec - meta.startSec);
    const nextSec = sc.scrollTop <= 2 ? 0 : clamp(meta.startSec + bestFrac * span, 0, totalRef.current);
    elapsedRef.current = nextSec;
    atStartRef.current = nextSec <= 0.4 && bestIdx === 0;
    setElapsed(nextSec);
  }, [updateSpotlight]);

  // ---------------------------------------------------------------------------
  // OBS Session Stopwatch (continues ticking when teleprompter pauses)
  // ---------------------------------------------------------------------------

  const startObsClockIfNeeded = useCallback(() => {
    if (obsRunningRef.current) return;
    obsStartPerfRef.current = performance.now() - obsElapsedRef.current * 1000;
    obsRunningRef.current = true;
    setObsRunning(true);
  }, []);

  const resetObsClock = useCallback(
    ({ keepRunning = false, silent = false } = {}) => {
      obsElapsedRef.current = 0;
      setObsElapsedSec(0);
      if (keepRunning) {
        obsStartPerfRef.current = performance.now();
        obsRunningRef.current = true;
        setObsRunning(true);
      } else {
        obsRunningRef.current = false;
        setObsRunning(false);
      }
      if (!silent) showFlash('OBS Sync timer di-reset ke 00:00');
    },
    [showFlash]
  );

  useEffect(() => {
    if (!open || !obsRunning) return undefined;
    const id = setInterval(() => {
      const sec = Math.max(0, (performance.now() - obsStartPerfRef.current) / 1000);
      obsElapsedRef.current = sec;
      setObsElapsedSec(sec);
    }, 200);
    return () => clearInterval(id);
  }, [open, obsRunning]);

  // ---------------------------------------------------------------------------
  // Opt-In Live Mic Level Meter (strictly opt-in + guaranteed track.stop & audioContext.close)
  // ---------------------------------------------------------------------------

  const stopMicMeter = useCallback(() => {
    if (micRafRef.current) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    if (micStreamRef.current) {
      try {
        micStreamRef.current.getTracks().forEach((track) => track.stop());
      } catch {
        // Track already stopped
      }
      micStreamRef.current = null;
    }
    if (micAudioCtxRef.current) {
      try {
        micAudioCtxRef.current.close().catch(() => {});
      } catch {
        // Context already closed
      }
      micAudioCtxRef.current = null;
    }
    micClipUntilRef.current = 0;
    micSilenceSinceRef.current = 0;
    setMicActive(false);
    setMicLevel(0);
    setMicClipping(false);
    setMicMutedWarn(false);
  }, []);

  const toggleMicMeter = useCallback(async () => {
    if (micActive || micStreamRef.current) {
      stopMicMeter();
      showFlash('Mic Meter dimatikan.');
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      stopMicMeter();
      const msg = 'Mikrofon tidak terdeteksi di browser ini — rekaman OBS tetap bisa dilanjutkan.';
      notify?.('warn', msg);
      showFlash(msg);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        stream.getTracks().forEach((t) => t.stop());
        const msg = 'WebAudio tidak tersedia untuk Mic Meter di browser ini.';
        notify?.('warn', msg);
        showFlash(msg);
        return;
      }

      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.65;
      source.connect(analyser);

      micStreamRef.current = stream;
      micAudioCtxRef.current = ctx;
      micSilenceSinceRef.current = performance.now();
      micClipUntilRef.current = 0;
      setMicActive(true);
      setMicMutedWarn(false);
      setMicClipping(false);

      const samples = new Float32Array(analyser.fftSize);
      const sampleLoop = () => {
        if (!micStreamRef.current || !micAudioCtxRef.current) return;
        analyser.getFloatTimeDomainData(samples);
        let peak = 0;
        let sumSq = 0;
        for (let i = 0; i < samples.length; i++) {
          const a = Math.abs(samples[i]);
          if (a > peak) peak = a;
          sumSq += a * a;
        }
        const rms = Math.sqrt(sumSq / samples.length);
        const now = performance.now();

        if (peak >= CLIP_THRESHOLD) {
          micClipUntilRef.current = now + 1300;
        }
        if (peak >= SILENCE_THRESHOLD) {
          micSilenceSinceRef.current = now;
        }

        // Perceptual visual scale (boost quiet speech while keeping 0 dBFS at 100%)
        const visual = clamp(Math.pow(Math.max(rms * 2.2, peak * 0.92), 0.62), 0, 1);
        setMicLevel(visual);
        setMicClipping(now < micClipUntilRef.current);
        setMicMutedWarn(now - micSilenceSinceRef.current > SILENCE_WARN_MS);

        micRafRef.current = requestAnimationFrame(sampleLoop);
      };
      micRafRef.current = requestAnimationFrame(sampleLoop);
      showFlash('Live Mic Meter aktif.');
    } catch {
      stopMicMeter();
      const msg = 'Izin mikrofon ditolak atau perangkat mic tidak ditemukan — rekaman OBS tetap aman.';
      notify?.('warn', msg);
      showFlash(msg);
    }
  }, [micActive, notify, showFlash, stopMicMeter]);

  // ---------------------------------------------------------------------------
  // Ambient tester & Pre-roll Countdown
  // ---------------------------------------------------------------------------

  useEffect(() => {
    AMBIENT_PREFS.autoMute = autoMute;
    AMBIENT_PREFS.volume = ambVolume;
  }, [autoMute, ambVolume]);

  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.setVolume(ambVolume);
    eng.setMuted(ambMuted || (autoMute && playing));
  }, [ambVolume, ambMuted, autoMute, playing]);

  const guardAmbient = useCallback(() => {
    if (!autoMute) return;
    engineRef.current?.setMuted(true);
    setAmbMuted(true);
  }, [autoMute]);

  const clearCountdown = useCallback(() => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    countdownNumRef.current = 0;
    setCountdownNum(0);
  }, []);

  const beginPlaybackNow = useCallback(() => {
    clearCountdown();
    if (elapsedRef.current >= totalRef.current && totalRef.current > 0) {
      seek(0);
    }
    guardAmbient();
    startObsClockIfNeeded();
    atStartRef.current = false;
    playingRef.current = true;
    setPlaying(true);
  }, [clearCountdown, guardAmbient, seek, startObsClockIfNeeded]);

  const handleTogglePlay = useCallback(() => {
    if (!studio.length) return;

    // Pressing Play / Space during 3-2-1 immediately skips the countdown and starts rolling
    if (countdownNumRef.current > 0) {
      beginPlaybackNow();
      return;
    }

    if (playingRef.current) {
      playingRef.current = false;
      setPlaying(false);
      return;
    }

    if (elapsedRef.current >= totalRef.current && totalRef.current > 0) {
      seek(0);
      atStartRef.current = true;
    }

    const shouldCountdown = countdownEnabledRef.current && (atStartRef.current || elapsedRef.current <= 0.4);
    if (!shouldCountdown) {
      beginPlaybackNow();
      return;
    }

    guardAmbient();
    startObsClockIfNeeded();
    let step = 3;
    countdownNumRef.current = step;
    setCountdownNum(step);
    clearInterval(countdownTimerRef.current);
    countdownTimerRef.current = setInterval(() => {
      step -= 1;
      if (step <= 0) {
        beginPlaybackNow();
      } else {
        countdownNumRef.current = step;
        setCountdownNum(step);
      }
    }, COUNTDOWN_STEP_MS);
  }, [beginPlaybackNow, guardAmbient, seek, startObsClockIfNeeded, studio.length]);

  // Closing studio or unmounting always releases Ambient synth, Countdown timer, and Mic stream/AudioContext
  useEffect(() => {
    if (open) return undefined;
    clearCountdown();
    stopMicMeter();
    clearTimeout(programmaticTimerRef.current);
    engineRef.current?.dispose();
    engineRef.current = null;
    setAmbMode('off');
    setAmbMuted(false);
    obsRunningRef.current = false;
    setObsRunning(false);
    return undefined;
  }, [clearCountdown, open, stopMicMeter]);

  useEffect(
    () => () => {
      clearCountdown();
      stopMicMeter();
      clearTimeout(programmaticTimerRef.current);
      clearTimeout(flashTimer.current);
      engineRef.current?.dispose();
    },
    [clearCountdown, stopMicMeter]
  );

  const chooseAmbient = async (id) => {
    setAmbMode(id);
    if (id === 'off' && !engineRef.current) return;
    if (!engineRef.current) engineRef.current = new AmbientEngine();
    const eng = engineRef.current;
    eng.setVolume(ambVolume);
    if (id !== 'off') setAmbMuted(false);
    eng.setMuted((id !== 'off' ? false : ambMuted) || (autoMute && playing));
    await eng.setMode(id);
  };

  // Reset to the top each time the studio opens.
  useEffect(() => {
    if (!open) return;
    const saved = RETAKE_STORE.get(storeKey);
    const savedMarks = saved?.marks || [];
    setMarks(savedMarks);
    setSelectedMarkId(savedMarks.length ? savedMarks[savedMarks.length - 1].id : null);
    const initialTake = saved?.take || 1;
    takeRef.current = initialTake;
    setTake(initialTake);
    setChecks([false, false, false]);
    setPreOpen(true);
    setLogOpen(false);
    clearCountdown();
    playingRef.current = false;
    setPlaying(false);
    resetObsClock({ keepRunning: false, silent: true });
    indexRef.current = 0;
    setIndex(0);
    activeLineIndexRef.current = 0;
    setActiveLineIndex(0);
    atStartRef.current = true;
    elapsedRef.current = 0;
    setElapsed(0);
    if (scroller.current) {
      lockProgrammaticScroll(120);
      scroller.current.scrollTop = 0;
    }
    requestAnimationFrame(updateSpotlight);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open) RETAKE_STORE.set(storeKey, { marks, take });
  }, [open, storeKey, marks, take]);

  // ---------------------------------------------------------------------------
  // Rewind / Forward 1 Line & Anti-Stale-Closure OBS Retake Logger
  // ---------------------------------------------------------------------------

  const rewindOneLine = useCallback(() => {
    const lines = flatLinesRef.current;
    if (!lines.length) return;
    const prevIdx = Math.max(0, activeLineIndexRef.current - 1);
    scrollToLine(prevIdx, { smooth: true });
  }, [scrollToLine]);

  const forwardOneLine = useCallback(() => {
    const lines = flatLinesRef.current;
    if (!lines.length) return;
    const nextIdx = Math.min(lines.length - 1, activeLineIndexRef.current + 1);
    scrollToLine(nextIdx, { smooth: true });
  }, [scrollToLine]);

  const markRetake = useCallback(() => {
    const lines = flatLinesRef.current;
    const lineIdx = clamp(activeLineIndexRef.current, 0, Math.max(0, lines.length - 1));
    const lineMeta = lines[lineIdx] || null;

    const rawScriptSec = Math.max(0, elapsedRef.current || lineMeta?.startSec || 0);
    const scriptSec = Math.round(rawScriptSec * 100) / 100;
    const obsIsLive = obsRunningRef.current || obsElapsedRef.current > 0;
    const obsSec = obsIsLive ? Math.round(Math.max(0, obsElapsedRef.current) * 100) / 100 : scriptSec;

    const actNum = lineMeta?.act || studio[indexRef.current]?.block?.act || 1;
    const actLabel = lineMeta?.actLabel || `Act ${actNum}`;
    const snippet = lineMeta?.snippet || formatRetakeSnippet(studio[indexRef.current]?.block?.text || '', 50);

    const newMark = {
      id: `rt_${Date.now().toString(36)}_${++markSeqRef.current}`,
      take: takeRef.current,
      sec: obsSec,
      obsSec,
      obsTime: mmss(obsSec),
      scriptSec,
      scriptTime: mmss(scriptSec),
      obsSynced: obsIsLive,
      act: actNum,
      actLabel,
      snippet,
      lineIndex: lineIdx,
      note: '',
    };

    setMarks((list) => [...list, newMark]);
    setSelectedMarkId(newMark.id);
    setLogOpen(true);
    showFlash(`Retake dicatat · ${obsIsLive ? `OBS ${newMark.obsTime}` : `Script ${newMark.scriptTime}`} (${actLabel})`);

    if (autoRewindOnMRef.current && lines.length > 0) {
      const target = Math.max(0, lineIdx - 1);
      scrollToLine(target, { smooth: true });
    }
  }, [scrollToLine, showFlash, studio]);

  const restart = useCallback(() => {
    clearCountdown();
    playingRef.current = false;
    setPlaying(false);
    setMarks((curMarks) => {
      if (curMarks.some((m) => m.take === takeRef.current)) {
        const nextTake = takeRef.current + 1;
        takeRef.current = nextTake;
        setTake(nextTake);
      }
      return curMarks;
    });
    resetObsClock({ keepRunning: false, silent: true });
    atStartRef.current = true;
    if (flatLinesRef.current.length) {
      scrollToLine(0, { smooth: false });
      if (scroller.current) {
        lockProgrammaticScroll(120);
        scroller.current.scrollTop = 0;
      }
      elapsedRef.current = 0;
      setElapsed(0);
    } else {
      seek(0);
    }
    showFlash('Kembali ke awal naskah & OBS timer di-reset.');
  }, [clearCountdown, lockProgrammaticScroll, resetObsClock, scrollToLine, seek, showFlash]);

  const setNote = (id, note) => setMarks((list) => list.map((m) => (m.id === id ? { ...m, note } : m)));

  const tagSelectedOrLatest = (tag) => {
    setMarks((list) => {
      if (!list.length) return list;
      const target =
        (selectedMarkId && list.find((m) => m.id === selectedMarkId)) ||
        list[list.length - 1];
      if (!target) return list;
      return list.map((m) => {
        if (m.id !== target.id) return m;
        const nextNote = m.note
          ? m.note.includes(tag)
            ? m.note
            : `${m.note} / ${tag}`
          : tag;
        return { ...m, note: nextNote };
      });
    });
  };

  // Export handlers (Audacity .txt, Premiere / DaVinci .csv, Copy List with Emerald toast)
  const exportAudacityTxt = () => {
    if (!marks.length) return;
    const payload = buildAudacityLabelsTxt(marks);
    const filename = retakeExportFilename(episode?.title, 'txt');
    downloadText(filename, payload, 'text/plain');
    notify?.('saved', `Marker Audacity “${filename}” diunduh (${marks.length} retake).`);
    showFlash(`Audacity (.txt) diunduh`);
  };

  const exportPremiereCsv = () => {
    if (!marks.length) return;
    const payload = buildPremiereMarkersCsv(marks);
    const filename = retakeExportFilename(episode?.title, 'csv');
    downloadText(filename, payload, 'text/csv');
    notify?.('saved', `Marker Premiere / DaVinci “${filename}” diunduh (${marks.length} retake).`);
    showFlash(`Premiere / DaVinci (.csv) diunduh`);
  };

  const copyRetakes = async () => {
    if (!marks.length) return;
    const text = buildCopyRetakeList(episode?.title, marks);
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = Boolean(document.execCommand?.('copy'));
      ta.remove();
    }
    if (ok) {
      notify?.('saved', `Retake Log (${marks.length} entri) berhasil disimpan ke clipboard.`);
      showFlash('Daftar retake tersalin');
    } else {
      notify?.('error', 'Gagal menyalin daftar retake ke clipboard.');
      showFlash('Could not copy automatically.');
    }
  };

  // Re-align spotlight when font size / SFX visibility / layout changes
  useEffect(() => {
    if (!open) return;
    updateSpotlight();
  }, [open, fontSize, showSfx, spotlight, studio, updateSpotlight]);

  // Playback animation loop
  useEffect(() => {
    if (!open || !playing) return undefined;
    let raf;
    let last = performance.now();
    let lastUi = 0;
    const tick = (now) => {
      const dt = (now - last) / 1000;
      last = now;
      elapsedRef.current = Math.min(totalRef.current, elapsedRef.current + dt * pace);
      applyScrollAtTime(elapsedRef.current);
      if (now - lastUi > 200) {
        lastUi = now;
        setElapsed(elapsedRef.current);
      }
      if (elapsedRef.current >= totalRef.current) {
        setElapsed(totalRef.current);
        playingRef.current = false;
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, playing, pace, applyScrollAtTime]);

  // Global Studio Hotkeys (Space, M, Backspace / ArrowLeft, ArrowRight, Esc) — immune to button focus-traps
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (countdownNumRef.current > 0) {
          e.preventDefault();
          clearCountdown();
          return;
        }
        onClose?.();
        return;
      }

      // Only suppress hotkeys when the user is actively typing inside a text <input> or <textarea>
      const inTextEntry = Boolean(
        e.target?.closest?.('textarea, [contenteditable="true"], input:not([type="range"]):not([type="checkbox"])')
      );
      if (inTextEntry) return;

      if ((e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) markRetake();
        return;
      }

      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) handleTogglePlay();
        return;
      }

      if ((e.key === 'Backspace' || e.key === 'ArrowLeft') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        rewindOneLine();
        return;
      }

      if (e.key === 'ArrowRight' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        forwardOneLine();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clearCountdown, forwardOneLine, handleTogglePlay, markRetake, onClose, open, rewindOneLine]);

  if (!open) return null;

  const segment = (active) =>
    `px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 ${
      active ? 'bg-[#1E1E26] text-[#FAFAFA] shadow-[inset_0_-2px_0_0_#F0789E]' : 'bg-[#121215] text-zinc-300 hover:bg-zinc-900'
    }`;

  const renderRow = (row, rowIdx, block) => {
    const hex = block.hex;
    if (row.type === 'gap') return <div key={rowIdx} className="h-1.5" aria-hidden="true" />;

    if (row.type === 'header') {
      if (!showSfx) return null;
      return (
        <div
          key={rowIdx}
          data-row
          className="my-2 flex items-center gap-3 text-xs uppercase tracking-wide text-zinc-600 transition-opacity duration-200"
          aria-label="Not spoken"
        >
          <span className="h-px flex-1 bg-zinc-800" aria-hidden="true" />
          <span className="max-w-[80%] truncate">{row.text}</span>
          <span className="h-px flex-1 bg-zinc-800" aria-hidden="true" />
        </div>
      );
    }

    if (row.type === 'pause') {
      const s = Number.isInteger(row.seconds) ? row.seconds : row.seconds.toFixed(1);
      return (
        <div key={rowIdx} data-row className="my-2.5 flex items-center justify-center gap-3 text-sm text-zinc-500 transition-opacity duration-200">
          <span className="h-px w-10 bg-zinc-700" aria-hidden="true" />
          <span>Breathe {s}s</span>
          <span className="h-px w-10 bg-zinc-700" aria-hidden="true" />
        </div>
      );
    }

    const cues = row.cues.filter((c) => c.kind === 'vocal' || c.kind === 'register' || showSfx);
    const pills = cues.length > 0 && (
      <div className={`flex flex-wrap gap-1.5 ${row.type === 'line' ? 'mb-1' : 'mb-1.5'}`}>
        {cues.map((c, k) => (
          <CuePill key={k} cue={c} hex={hex} />
        ))}
      </div>
    );

    if (row.type === 'cues') {
      return pills ? (
        <div key={rowIdx} data-row className="transition-opacity duration-200">
          {pills}
        </div>
      ) : null;
    }

    const sp = row.speaker ? speakerMap.get(row.speaker) : null;
    const isActiveLine = row.lineIndex === activeLineIndex;

    return (
      <div
        key={rowIdx}
        data-row
        data-line-index={row.lineIndex}
        data-act={block.act}
        onClick={(e) => {
          e.stopPropagation();
          scrollToLine(row.lineIndex, { smooth: true });
        }}
        className={`group relative mb-2.5 cursor-pointer rounded-lg px-3 py-1.5 transition-colors duration-150 ${
          isActiveLine
            ? 'bg-white/[0.04] shadow-[inset_3px_0_0_0_#F0789E]'
            : 'hover:bg-white/[0.02]'
        }`}
      >
        {row.badge && sp && (
          <span
            className="mb-1 mr-2 inline-block rounded-md border px-2 py-0.5 text-xs font-bold tracking-wide"
            style={{ color: sp.hex, borderColor: `${sp.hex}88`, backgroundColor: `${sp.hex}1f` }}
            aria-label={`Speaker ${row.badge}`}
          >
            {row.badge}
          </span>
        )}
        {pills}
        <p className="whitespace-pre-wrap font-medium leading-snug text-zinc-100" style={{ fontSize, ...(sp ? { color: sp.hex } : {}) }}>
          <StageText text={row.text} />
        </p>
      </div>
    );
  };

  const sortedMarks = sortRetakeMarks(marks);
  const meterBarColor = micClipping
    ? 'bg-[#E11D48]'
    : micLevel > 0.62
      ? 'bg-[#F0789E]'
      : 'bg-[#34D399]';

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#09090b]" role="dialog" aria-modal="true" aria-label="Recording Studio">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[#27272a] bg-[#121215] px-4 py-2.5">
        <div className="mr-auto min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold tracking-wide text-[#F0789E]">Recording Studio</p>
            <span
              data-testid="obs-stopwatch"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                obsRunning
                  ? 'border-[#F0789E]/40 bg-[#F0789E]/10 text-[#FAFAFA]'
                  : 'border-white/[0.08] bg-[#18181D] text-zinc-400'
              }`}
              title="OBS Session Stopwatch — keeps running while teleprompter is paused"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${obsRunning ? 'bg-[#F0789E]' : 'bg-zinc-500'}`} aria-hidden="true" />
              OBS {mmss(obsElapsedSec)}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                resetObsClock({ keepRunning: playing });
              }}
              className="rounded-md border border-white/[0.08] bg-[#18181D] px-2 py-0.5 text-[11px] font-medium text-zinc-300 hover:border-white/[0.16] hover:text-[#FAFAFA] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
              title="Reset OBS recording sync clock to 00:00"
            >
              Reset OBS Sync
            </button>
          </div>
          <p className="truncate text-sm font-semibold text-zinc-100">{episode?.title || 'Untitled episode'}</p>
          <p data-testid="studio-status-line" className="text-xs tabular-nums text-zinc-400">
            Script {formatDuration(elapsed)} of {formatDuration(total)} · {spokenWords.toLocaleString()} spoken words · block {studio.length ? index + 1 : 0} of {studio.length}
            {flatLines.length > 0 ? ` · line ${activeLineIndex + 1} of ${flatLines.length}` : ''}
          </p>
          {speakerMap.size > 0 && (
            <ul className="mt-1 flex flex-wrap gap-1.5" aria-label="Speakers">
              {[...speakerMap.entries()].map(([name, c]) => (
                <li key={name} className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold" style={{ color: c.hex, borderColor: `${c.hex}66` }}>
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: c.hex }} aria-hidden="true" />
                  {name}
                </li>
              ))}
            </ul>
          )}
        </div>

        <button
          type="button"
          data-testid="studio-play-btn"
          onClick={(e) => {
            e.currentTarget.blur();
            handleTogglePlay();
          }}
          disabled={!studio.length}
          className="rounded-lg bg-[#FAFAFA] px-4 py-1.5 text-sm font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100"
        >
          {playing ? 'Pause' : countdownNum > 0 ? `Skip (${countdownNum})` : 'Play'}
        </button>

        <button
          type="button"
          data-testid="studio-countdown-toggle"
          onClick={(e) => {
            e.currentTarget.blur();
            setCountdownEnabled((v) => !v);
          }}
          aria-pressed={countdownEnabled}
          title="Pre-roll 3-2-1 countdown when starting from the top (Space skips)"
          className={`${BUTTON} ${countdownEnabled ? 'border-[#F0789E]/45 bg-[#F0789E]/10 text-[#FAFAFA]' : 'text-zinc-500'}`}
        >
          3-2-1
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            restart();
          }}
          className={BUTTON}
        >
          Restart
        </button>

        <button
          type="button"
          data-testid="studio-mark-retake-btn"
          onClick={(e) => {
            e.currentTarget.blur();
            markRetake();
          }}
          disabled={!studio.length}
          title="Hotkey M. Logs OBS & Script timestamp plus active line snippet."
          className="rounded-lg border border-[#FB7185]/45 bg-[#E11D48] px-3.5 py-1.5 text-sm font-semibold text-[#FAFAFA] transition-colors hover:bg-[#BE123C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FB7185]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100"
        >
          Mark Retake (M)
        </button>

        <button
          type="button"
          data-testid="studio-retake-log-toggle"
          onClick={(e) => {
            e.currentTarget.blur();
            setLogOpen((v) => !v);
          }}
          aria-expanded={logOpen}
          className={`${BUTTON} ${logOpen ? 'border-[#F0789E]/50 text-[#F4A5BE]' : ''}`}
        >
          Retake Log ({marks.length})
        </button>

        <button
          type="button"
          data-testid="studio-mic-meter-toggle"
          onClick={(e) => {
            e.currentTarget.blur();
            toggleMicMeter();
          }}
          aria-pressed={micActive}
          title="Opt-in real-time microphone level & clipping check (never records audio)"
          className={`${BUTTON} ${micActive ? 'border-[#34D399]/50 bg-[#34D399]/10 text-[#34D399]' : ''}`}
        >
          Mic Meter
        </button>

        <div role="group" aria-label="Reading mode" className="flex overflow-hidden rounded-lg border border-[#27272a]">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              setSpotlight(true);
            }}
            aria-pressed={spotlight}
            className={segment(spotlight)}
          >
            Focus Spotlight
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              setSpotlight(false);
            }}
            aria-pressed={!spotlight}
            className={segment(!spotlight)}
          >
            Full Bright
          </button>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            setShowSfx((v) => !v);
          }}
          aria-pressed={showSfx}
          className={`${BUTTON} ${showSfx ? 'border-[#34D399]/50 text-[#34D399]' : 'text-zinc-500'}`}
        >
          Show / Hide SFX
        </button>

        <label htmlFor="tp-pace-slider" className="flex items-center gap-2 text-xs tabular-nums text-zinc-400">
          Pace {pace.toFixed(2)}x
          <input
            id="tp-pace-slider"
            name="tp-pace-slider"
            type="range"
            min="0.5"
            max="1.5"
            step="0.05"
            value={pace}
            onChange={(e) => {
              setPace(Number(e.target.value));
              e.currentTarget.blur();
            }}
            className="w-20 accent-[#F0789E]"
          />
        </label>
        <label htmlFor="tp-font-slider" className="flex items-center gap-2 text-xs tabular-nums text-zinc-400">
          Text {fontSize}px
          <input
            id="tp-font-slider"
            name="tp-font-slider"
            type="range"
            min="24"
            max="72"
            step="2"
            value={fontSize}
            onChange={(e) => {
              setFontSize(Number(e.target.value));
              e.currentTarget.blur();
            }}
            className="w-20 accent-[#F0789E]"
          />
        </label>
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            setMirror((m) => !m);
          }}
          aria-pressed={mirror}
          className={`${BUTTON} ${mirror ? 'border-[#34D399]/50 text-[#34D399]' : ''}`}
        >
          Mirror
        </button>
        {legacy && onMergeLegacy && (
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onMergeLegacy();
            }}
            title="Fold all legacy blocks into the 5 Act cards. No dialogue is lost."
            className={`${BUTTON} border-[#D4A359]/50 text-[#D4A359]`}
          >
            Merge Legacy Blocks
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            onClose?.();
          }}
          className={BUTTON}
        >
          Close
        </button>
      </div>

      {/* Opt-In Live Mic Level Meter Strip */}
      {micActive && (
        <div
          data-testid="live-mic-meter-bar"
          className="flex flex-wrap items-center gap-3 border-b border-[#27272a] bg-[#0E0E12] px-4 py-1.5"
          role="region"
          aria-label="Live microphone level meter"
        >
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Mic Input</span>
          <div className="relative h-2.5 w-48 overflow-hidden rounded-full border border-white/[0.08] bg-[#18181D] sm:w-64">
            <div
              className={`h-full transition-[width] duration-75 ${meterBarColor}`}
              style={{ width: `${Math.round(micLevel * 100)}%` }}
            />
          </div>
          {micClipping && (
            <span className="rounded-full border border-[#FB7185]/50 bg-[#E11D48]/25 px-2 py-0.5 text-[11px] font-bold tracking-wide text-[#FB7185]">
              CLIP!
            </span>
          )}
          {!micClipping && micMutedWarn && (
            <span className="rounded-full border border-[#D4A359]/45 bg-[#D4A359]/15 px-2 py-0.5 text-[11px] font-semibold text-[#D4A359]">
              Muted?
            </span>
          )}
          {!micClipping && !micMutedWarn && (
            <span className="text-xs text-[#34D399]">Signal healthy</span>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              stopMicMeter();
            }}
            className="ml-auto rounded-md px-2 py-0.5 text-xs text-zinc-400 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
          >
            Turn off mic
          </button>
        </div>
      )}

      {/* Pre-record audio checklist */}
      <div className="border-b border-[#27272a] bg-[#0d0d10] px-4 py-2" role="group" aria-label="Pre-record audio checklist">
        {preOpen ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Pre-flight</span>
            {PREFLIGHT.map((label, i) => (
              <label
                key={label}
                htmlFor={`tp-preflight-${i}`}
                className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-[13px] transition-colors ${
                  checks[i] ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-[#27272a] text-zinc-300 hover:border-zinc-600'
                }`}
              >
                <input
                  id={`tp-preflight-${i}`}
                  name={`tp-preflight-${i}`}
                  type="checkbox"
                  checked={checks[i]}
                  onChange={(e) => {
                    e.currentTarget.blur();
                    setChecks((c) => {
                      const next = c.map((v, k) => (k === i ? !v : v));
                      if (next.every(Boolean)) setPreOpen(false);
                      return next;
                    });
                  }}
                  className="accent-emerald-500"
                />
                {label}
              </label>
            ))}
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                setPreOpen(false);
              }}
              className="ml-auto rounded-md px-2 py-0.5 text-[13px] text-zinc-500 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
            >
              Collapse
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              setPreOpen(true);
            }}
            aria-expanded="false"
            className="flex items-center gap-2 text-[13px] text-zinc-400 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
          >
            <span className={checks.every(Boolean) ? 'text-emerald-400' : 'text-[#D4A359]'}>{checks.filter(Boolean).length}/3</span>
            Pre-flight checklist {checks.every(Boolean) ? 'done' : 'collapsed'}
            <span className="text-zinc-600">(show)</span>
          </button>
        )}
      </div>

      <AmbientTester
        mode={ambMode}
        volume={ambVolume}
        autoMute={autoMute}
        muted={ambMuted}
        playing={playing}
        onMode={chooseAmbient}
        onVolume={setAmbVolume}
        onAutoMute={(checked) => {
          setAutoMute(checked);
          if (checked && playing) setAmbMuted(true);
        }}
        onUnmute={() => setAmbMuted(false)}
      />

      {/* Progress */}
      <div className="h-1 bg-[#27272a]" aria-hidden="true">
        <div className="h-full bg-[#F0789E]" style={{ width: total ? `${(elapsed / total) * 100}%` : '0%' }} />
      </div>

      {/* Reading area + Retake Log sidebar */}
      <div className="flex min-h-0 flex-1">
        <div className="relative min-h-0 flex-1" style={{ transform: mirror ? 'scaleX(-1)' : undefined }}>
          {/* Smooth top & bottom edge fades + subtle reading-line guide */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-12 bg-gradient-to-b from-[#09090b] via-[#09090b]/70 to-transparent" aria-hidden="true" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-16 bg-gradient-to-t from-[#09090b] via-[#09090b]/80 to-transparent" aria-hidden="true" />
          <div
            className="pointer-events-none absolute left-2 z-10 h-5 w-1 -translate-y-1/2 rounded-full bg-[#F0789E]/60"
            style={{ top: `${READ_LINE * 100}%` }}
            aria-hidden="true"
          />

          {/* Pre-Roll 3-2-1 Countdown Overlay */}
          {countdownNum > 0 && (
            <div
              data-testid="countdown-overlay"
              className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#09090b]/80 backdrop-blur-sm"
              role="status"
              aria-live="assertive"
            >
              <span className="font-mono text-8xl font-bold tabular-nums text-[#FAFAFA] drop-shadow-[0_0_28px_rgba(240,120,158,0.45)]">
                {countdownNum}
              </span>
              <p className="mt-3 text-sm font-medium text-zinc-300">Get ready · Press Space to start immediately</p>
            </div>
          )}

          <div
            ref={scroller}
            data-testid="teleprompter-scroller"
            onScroll={handleManualScroll}
            onWheel={unlockManualScroll}
            onTouchStart={unlockManualScroll}
            className="relative h-full overflow-y-auto px-6"
          >
            {!studio.length ? (
              <p className="pt-24 text-center text-zinc-500">No script in the current cut. Add blocks in the 5-Act Script tab first.</p>
            ) : (
              <div className="mx-auto max-w-4xl pt-[22vh] pb-[55vh]">
                {studio.map(({ block: b, rows, firstLineIdx }, i) => (
                  <div
                    key={b.id}
                    ref={(el) => {
                      blockEls.current[i] = el;
                    }}
                    onClick={() => {
                      if (typeof firstLineIdx === 'number') scrollToLine(firstLineIdx, { smooth: true });
                      else seek(timeline[i].startSec);
                    }}
                    className="mb-8"
                  >
                    <p
                      data-row
                      className="mb-2 flex cursor-pointer flex-wrap items-center gap-2 px-3 text-sm transition-opacity duration-200"
                      style={{ color: b.hex }}
                    >
                      <span className="rounded border border-white/[0.10] bg-white/[0.04] px-2 py-0.5 text-xs font-semibold text-zinc-200">
                        Act {b.act}
                      </span>
                      <span className="font-semibold">{b.register}</span>
                      <span className="text-zinc-500">{b.wpm} WPM</span>
                      {b.kind === 'expansion' && (
                        <span className="rounded-full border border-emerald-500/30 px-2 py-0.5 text-xs text-emerald-400">
                          {b.expansionCategory}
                        </span>
                      )}
                    </p>
                    {rows.map((row, k) => renderRow(row, k, b))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {logOpen && (
          <aside className="flex w-80 shrink-0 flex-col border-l border-[#27272a] bg-[#121215] sm:w-96" aria-label="Retake log">
            <div className="flex flex-wrap items-center gap-2 border-b border-[#27272a] px-3 py-2.5">
              <h3 className="text-sm font-semibold text-zinc-100">Retake Log</h3>
              <span className="text-xs text-zinc-500">Take {take}</span>
              <label
                htmlFor="tp-auto-rewind-m"
                className="ml-auto flex cursor-pointer items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#18181D] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300 hover:border-white/[0.16]"
                title="Automatically step back 1 line after pressing M"
              >
                <input
                  id="tp-auto-rewind-m"
                  name="tp-auto-rewind-m"
                  type="checkbox"
                  checked={autoRewindOnM}
                  onChange={(e) => {
                    e.currentTarget.blur();
                    setAutoRewindOnM(e.target.checked);
                  }}
                  className="accent-[#F0789E]"
                />
                Auto-rewind on M
              </label>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setLogOpen(false);
                }}
                className="rounded-md px-2 py-0.5 text-[13px] text-zinc-500 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
              >
                Close
              </button>
            </div>

            {/* Quick Reason Pills (never steal keyboard focus) */}
            <div className="flex flex-wrap gap-1.5 border-b border-[#27272a] px-3 py-2" role="group" aria-label="Tag the selected or latest retake">
              {RETAKE_TAGS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    tagSelectedOrLatest(t);
                  }}
                  disabled={!marks.length}
                  className="rounded-full border border-[#27272a] bg-[#09090b] px-2.5 py-0.5 text-xs text-zinc-300 hover:border-[#F0789E]/50 hover:text-[#F4A5BE] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100"
                >
                  {t}
                </button>
              ))}
            </div>

            <ul data-testid="retake-log-list" className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
              {!sortedMarks.length && (
                <li className="text-[13px] text-zinc-500">
                  No marks yet. Press <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-xs text-zinc-300">M</kbd> whenever you slip, or{' '}
                  <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-xs text-zinc-300">Backspace</kbd> to rewind 1 line.
                </li>
              )}
              {sortedMarks.map((m) => {
                const isSelected = m.id === selectedMarkId;
                const obsClock = m.obsTime || mmss(m.obsSec ?? m.sec);
                const scriptClock = m.scriptTime || mmss(m.scriptSec ?? m.sec);
                return (
                  <li
                    key={m.id}
                    data-testid="retake-log-item"
                    data-line-target={m.lineIndex}
                    onClick={() => {
                      setSelectedMarkId(m.id);
                      if (typeof m.lineIndex === 'number') {
                        scrollToLine(m.lineIndex, { smooth: true });
                      } else {
                        seek(m.scriptSec ?? m.sec ?? 0);
                      }
                    }}
                    className={`cursor-pointer rounded-lg border p-2 transition-colors ${
                      isSelected
                        ? 'border-[#F0789E]/55 bg-[#18181F]'
                        : 'border-[#27272a] bg-[#09090b] hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#F4A5BE]">
                        OBS {obsClock}
                      </span>
                      <span className="text-xs text-zinc-600">|</span>
                      <span className="font-mono text-xs tabular-nums text-zinc-400">
                        Script {scriptClock}
                      </span>
                      <span className="rounded border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300">
                        {m.actLabel || `Act ${m.act || 1}`}
                      </span>
                      {marks.some((x) => x.take !== m.take) && (
                        <span className="rounded border border-zinc-700 px-1 text-[10px] text-zinc-400">T{m.take}</span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          e.currentTarget.blur();
                          setMarks((l) => l.filter((x) => x.id !== m.id));
                        }}
                        aria-label={`Delete mark ${obsClock}`}
                        className="ml-auto shrink-0 rounded px-1.5 text-zinc-500 hover:text-rose-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
                      >
                        ✕
                      </button>
                    </div>
                    {m.snippet && (
                      <p className="mt-1 truncate text-xs text-zinc-300" title={m.snippet}>
                        “{m.snippet}”
                      </p>
                    )}
                    <div className="mt-1.5" onClick={(e) => e.stopPropagation()}>
                      <input
                        id={`tp-retake-note-${m.id}`}
                        name={`tp-retake-note-${m.id}`}
                        value={m.note}
                        onChange={(e) => setNote(m.id, e.target.value)}
                        placeholder="Catatan cepat (opsional)..."
                        aria-label={`Note for ${obsClock}`}
                        className="w-full rounded border border-white/[0.06] bg-[#121215] px-2 py-1 text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-[#F0789E]/50 focus:outline-none"
                      />
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="space-y-2 border-t border-[#27272a] p-3">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="export-audacity-btn"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    exportAudacityTxt();
                  }}
                  disabled={!marks.length}
                  className={BUTTON}
                >
                  Audacity (.txt)
                </button>
                <button
                  type="button"
                  data-testid="export-premiere-btn"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    exportPremiereCsv();
                  }}
                  disabled={!marks.length}
                  className={BUTTON}
                >
                  Premiere / DaVinci (.csv)
                </button>
              </div>
              <button
                type="button"
                data-testid="copy-retake-list-btn"
                onClick={(e) => {
                  e.currentTarget.blur();
                  copyRetakes();
                }}
                disabled={!marks.length}
                className="w-full rounded-lg bg-[#FAFAFA] px-3 py-2 text-sm font-semibold text-[#09090B] hover:bg-[#E4E4E7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100"
              >
                Copy List
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  if (marks.length && window.confirm('Clear every retake mark?')) {
                    setMarks([]);
                    setSelectedMarkId(null);
                    takeRef.current = 1;
                    setTake(1);
                  }
                }}
                disabled={!marks.length}
                className={`${BUTTON} w-full`}
              >
                Clear all
              </button>
            </div>
          </aside>
        )}
      </div>

      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-none absolute bottom-5 left-1/2 z-30 -translate-x-1/2 rounded-full border border-[#F0789E]/40 bg-[#121215]/95 px-4 py-1.5 text-sm text-[#FAFAFA] shadow-xl transition-opacity ${
          flash ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {flash}
      </div>
    </div>
  );
}

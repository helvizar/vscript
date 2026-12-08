import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatDuration, isInCut } from '../core/retentionEngine.js';
import { countSpokenWords, countSplitActs } from '../core/schema.js';
import { isTitleLine, parsePhaseHeader } from '../core/phaseParser.js';
import { vocalCueOf } from '../core/cues.js';
import { RETAKE_TAGS, formatRetakeList, makeMark, mmss, sortMarks } from '../core/retakes.js';
import { AmbientEngine } from '../core/ambient.js';
import { buildSpeakerMap, parseSpeakerLine } from '../core/speakers.js';
import AmbientTester from './AmbientTester.jsx';

// Recording Studio. Dark Audio Workstation tokens: canvas #09090b, cards #121215, borders #27272a.
// (File name kept as TeleprompterModal.jsx so existing imports keep working.)

const BUTTON =
  'rounded-lg border border-[#27272a] bg-[#121215] px-3 py-1.5 text-sm font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100';

const READ_LINE = 0.38; // where the voice "is", as a fraction of the screen height
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const STAGE_DIRECTION = /^(\([^)]*\)|\[[^\]]*\])$/;
const MARK = '\u0000';
const PREFLIGHT = ['OBS & VB-Cable mic routing active', 'Mic gain & distance checked', 'Do Not Disturb / silence room'];
// Retake marks survive closing and re-opening the studio (kept per episode while the page is open).
const RETAKE_STORE = new Map();
// v1.8.0 Ambient Mood Tester preferences, kept while the page is open. Auto-Mute on Play is ON by default.
const AMBIENT_PREFS = { autoMute: true, volume: 0.4 };

// ---------------------------------------------------------------------------
// Reading layer: what the voice actor sees
// ---------------------------------------------------------------------------

/**
 * Removes post-production notes such as "(Catatan Editing: ...)" or "(Editing Note: ...)", including
 * nested brackets. Each removed note leaves a marker so the caller can drop lines that held only a note.
 * An unclosed note is cut at the end of its line, never further.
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
 * Script text may carry HTML from older imports, e.g. <span style="color:#888888">[SFX: rain] [PAUSE 2s]</span>.
 * The studio never shows raw tags: <br> becomes a line break, every other tag is removed, entities are decoded.
 * Only tag-shaped text is removed (a letter or "/" right after "<"), so "I <3 you" and "a < b" survive.
 * The [SFX ...] and [PAUSE Xs] content inside the tags is kept and rendered as muted cues by buildStudioRows.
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

// Bracket content -> pause, vocal cue, or a muted production cue (SFX and anything else in brackets).
function classifyCue(inner) {
  const t = inner.trim();
  const pause = t.match(/^PAUSE\b\s*:?\s*(\d+(?:[.,]\d+)?)?/i);
  if (pause) return { type: 'pause', seconds: pause[1] ? Number(pause[1].replace(',', '.')) : 1 };
  const reg = vocalCueOf(t); // v1.6.0: [DEEP] [WARM] [WHISPER] [SOFT] [LOW VOICE]
  if (reg) return { type: 'cue', kind: 'register', label: reg.key, hex: reg.hex };
  const vocal = t.match(/^VOCAL\s*[:/-]?\s*(.*)$/i);
  if (vocal) return { type: 'cue', kind: 'vocal', label: vocal[1] || 'Vocal' };
  return { type: 'cue', kind: 'sfx', label: t };
}

/**
 * Script text -> display rows:
 *   { type: 'line',  cues: [...], text, speaker?, badge? }   dialogue, with the cues that come right before it.
 *                    v1.8.0: `speaker` is set for [NAME]: lines (and the lines that follow until a blank line); `badge` only on the tagged line
 *   { type: 'cues',  cues: [...] }         cues with no dialogue after them
 *   { type: 'pause', seconds }             [PAUSE 1s] style breathing pause
 *   { type: 'gap' }                        blank line
 *   { type: 'header', text }               script title / FASE n header: NOT spoken, not counted
 */
export function buildStudioRows(text) {
  const rows = [];
  let current = null; // active speaker, reset by a blank line or a header
  for (const rawLine of stripEditingNotes(stripHtmlTags(text)).split('\n')) {
    const hadNote = rawLine.includes(MARK);
    const line = rawLine.split(MARK).join('');
    if (!line.trim()) {
      if (hadNote) continue; // the line held only a removed note
      current = null;
      if (rows.length && rows[rows.length - 1].type !== 'gap') rows.push({ type: 'gap' });
      continue;
    }

    // Structural headers (script title, FASE/ACT/BABAK n) are never read aloud: they become dimmed dividers.
    if (parsePhaseHeader(line) || (!rows.length && isTitleLine(line))) {
      current = null;
      rows.push({ type: 'header', text: line.trim().replace(/^[#>*_\-–—=\s]+|[*_=\s]+$/g, '') });
      continue;
    }

    // v1.8.0: "[DIO]: dialogue" sets the speaker. The tag is never spoken or counted.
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
          rows.push({ type: 'line', cues: pending, text: t, ...(current ? { speaker: current } : {}), ...(badge ? { badge } : {}) });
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

// (stage directions) inside spoken text stay visible but dim, so the words stand out.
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
      <span title="Vocal register (not spoken)" className="rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide" style={{ color: cue.hex, borderColor: `${cue.hex}66`, backgroundColor: `${cue.hex}14` }}>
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

/**
 * Props: open, onClose, episode (normalized, from schema.js)
 * Reads the episode's current cut: Core beats plus expansions switched ON. Expansions switched OFF are hidden.
 * Auto-scroll follows each block's duration (from its vocal register WPM) plus its [PAUSE] time.
 * Keys: Space play or pause, Left or Right previous or next block, Esc close.
 */
export default function TeleprompterModal({ open, onClose, episode, onMergeLegacy }) {
  const blocks = useMemo(() => (episode ? episode.blocks.filter(isInCut) : []), [episode]);

  const studio = useMemo(
    () =>
      blocks.map((block) => {
        const rows = buildStudioRows(block.text);
        const pause = rows.filter((r) => r.type === 'pause').reduce((s, r) => s + r.seconds, 0);
        // Headers were counted by the block's word count; take their time out so they never add runtime.
        const headerWords = rows.filter((r) => r.type === 'header').reduce((n, r) => n + countSpokenWords(r.text), 0);
        const seconds = Math.max(0, block.seconds - (block.wpm ? (headerWords / block.wpm) * 60 : 0));
        const words = Math.max(0, block.words - headerWords);
        return { block, rows, pause, seconds, words };
      }),
    [blocks]
  );

  // Recording time: speaking time from WPM, plus the pauses written into the script.
  const timeline = useMemo(() => {
    let t = 0;
    const out = [];
    for (const { seconds, pause } of studio) {
      const startSec = t;
      t += seconds + pause;
      out.push({ startSec, endSec: t });
    }
    return out;
  }, [studio]);
  const spokenWords = studio.reduce((n, x) => n + x.words, 0);
  const legacy = episode ? countSplitActs(episode.blocks) > 0 || blocks.filter((b) => b.kind === 'core').length > 5 : false;
  const total = timeline.length ? timeline[timeline.length - 1].endSec : 0;

  const [playing, setPlaying] = useState(false);
  const [pace, setPace] = useState(1);
  const [fontSize, setFontSize] = useState(40);
  const [mirror, setMirror] = useState(false);
  const [spotlight, setSpotlight] = useState(true);
  const [showSfx, setShowSfx] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [index, setIndex] = useState(0);

  // v1.6.0 Pre-record checklist + Retake Timestamp Marker
  const [checks, setChecks] = useState([false, false, false]);
  const [preOpen, setPreOpen] = useState(true);
  const [marks, setMarks] = useState([]);
  const [take, setTake] = useState(1);
  const [logOpen, setLogOpen] = useState(false);
  const [flash, setFlash] = useState('');
  const flashTimer = useRef(null);
  const storeKey = episode?.id || 'none';

  // v1.8.0 speaker colors and the WebAudio Ambient Mood Tester
  const speakerMap = useMemo(() => buildSpeakerMap(blocks.map((b) => b.text).join('\n')), [blocks]);
  const [ambMode, setAmbMode] = useState('off');
  const [ambVolume, setAmbVolume] = useState(AMBIENT_PREFS.volume);
  const [autoMute, setAutoMute] = useState(AMBIENT_PREFS.autoMute);
  const [ambMuted, setAmbMuted] = useState(false);
  const engineRef = useRef(null);

  const scroller = useRef(null);
  const blockEls = useRef([]);
  const elapsedRef = useRef(0);
  const indexRef = useRef(0);

  // Focus Spotlight: lines near the reading line stay at full brightness, lines far away fade smoothly.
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
    const h = sc.clientHeight;
    const line = sc.scrollTop + h * READ_LINE;
    const zone = h * 0.14;
    const fade = h * 0.38;
    rows.forEach((r) => {
      const d = Math.abs(r.offsetTop + r.offsetHeight / 2 - line);
      r.style.opacity = d <= zone ? '1' : String(Math.max(0.14, 1 - ((d - zone) / fade) * 0.86));
    });
  }, [spotlight]);

  // Puts the reading line at the spot where the voice should be at time t.
  const applyScroll = useCallback(
    (t) => {
      const sc = scroller.current;
      if (!sc || !timeline.length) return;
      let i = timeline.findIndex((x) => t < x.endSec);
      if (i === -1) i = timeline.length - 1;
      const seg = timeline[i];
      const el = blockEls.current[i];
      if (!el) return;
      const span = seg.endSec - seg.startSec;
      const frac = span > 0 ? clamp((t - seg.startSec) / span, 0, 1) : 0;
      sc.scrollTop = el.offsetTop + frac * el.offsetHeight - sc.clientHeight * READ_LINE;
      if (i !== indexRef.current) {
        indexRef.current = i;
        setIndex(i);
      }
    },
    [timeline]
  );

  const seek = useCallback(
    (t) => {
      elapsedRef.current = clamp(t, 0, total);
      applyScroll(elapsedRef.current);
      updateSpotlight();
      setElapsed(elapsedRef.current);
    },
    [applyScroll, updateSpotlight, total]
  );

  // Ambient tester: engine follows mode, volume and the mute rules. Playing with Auto-Mute on can never be audible.
  useEffect(() => {
    AMBIENT_PREFS.autoMute = autoMute;
    AMBIENT_PREFS.volume = ambVolume;
  }, [autoMute, ambVolume]);
  useEffect(() => {
    if (playing && autoMute) setAmbMuted(true);
  }, [playing, autoMute]);
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.setVolume(ambVolume);
    eng.setMuted(ambMuted || (autoMute && playing));
  }, [ambVolume, ambMuted, autoMute, playing]);
  // Closing the studio (or leaving the page) silences and releases the synthesizer.
  useEffect(() => {
    if (open) return undefined;
    engineRef.current?.dispose();
    engineRef.current = null;
    setAmbMode('off');
    setAmbMuted(false);
    return undefined;
  }, [open]);
  useEffect(() => () => engineRef.current?.dispose(), []);

  const chooseAmbient = async (id) => {
    setAmbMode(id);
    if (id === 'off' && !engineRef.current) return;
    if (!engineRef.current) engineRef.current = new AmbientEngine(); // created inside the click, so the browser allows audio
    const eng = engineRef.current;
    eng.setVolume(ambVolume);
    if (id !== 'off') setAmbMuted(false); // choosing a bed means you want to hear it (unless Auto-Mute is holding it down)
    eng.setMuted((id !== 'off' ? false : ambMuted) || (autoMute && playing));
    await eng.setMode(id);
  };
  // Play pressed: silence the bed at once, before React re-renders.
  const guardAmbient = () => {
    if (!autoMute) return;
    engineRef.current?.setMuted(true);
    setAmbMuted(true);
  };

  // Reset to the top each time the studio opens.
  useEffect(() => {
    if (!open) return;
    const saved = RETAKE_STORE.get(storeKey);
    setMarks(saved?.marks || []);
    setTake(saved?.take || 1);
    setChecks([false, false, false]);
    setPreOpen(true);
    setLogOpen(false);
    setPlaying(false);
    indexRef.current = 0;
    setIndex(0);
    seek(0);
    // Only on open; seek changes with the episode and must not reset playback mid-read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open) RETAKE_STORE.set(storeKey, { marks, take });
  }, [open, storeKey, marks, take]);

  // All 3 pre-flight checks done: fold the bar away (it can be re-opened).
  useEffect(() => {
    if (checks.every(Boolean)) setPreOpen(false);
  }, [checks]);

  // Mark Retake: stores the exact elapsed recording time (paused with the teleprompter, back to 00:00 on Restart).
  const markRetake = useCallback(() => {
    const mark = makeMark(elapsedRef.current, take);
    setMarks((list) => [...list, mark]);
    setLogOpen(true);
    clearTimeout(flashTimer.current);
    setFlash(`Retake marked at ${mmss(mark.sec)}`);
    flashTimer.current = setTimeout(() => setFlash(''), 2200);
  }, [take]);

  const restart = () => {
    if (marks.some((m) => m.take === take)) setTake((t) => t + 1); // a new pass: timestamps start from 00:00 again
    seek(0);
  };

  const setNote = (id, note) => setMarks((list) => list.map((m) => (m.id === id ? { ...m, note } : m)));
  const tagLatest = (tag) =>
    setMarks((list) => {
      if (!list.length) return list;
      const last = list.reduce((a, b) => (b.take > a.take || (b.take === a.take && b.sec >= a.sec) ? b : a));
      return list.map((m) => (m.id === last.id ? { ...m, note: m.note ? (m.note.includes(tag) ? m.note : `${m.note} / ${tag}`) : tag } : m));
    });
  const copyRetakes = async () => {
    try {
      await navigator.clipboard.writeText(formatRetakeList(episode?.title, marks));
      setFlash('Retake list copied');
    } catch {
      setFlash('Could not copy. Select the list and copy it by hand.');
    }
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(''), 2200);
  };

  // Text size, SFX visibility, reading mode or a changed cut all move the layout: re-align.
  useEffect(() => {
    if (!open) return;
    applyScroll(elapsedRef.current);
    updateSpotlight();
  }, [open, fontSize, showSfx, spotlight, studio, applyScroll, updateSpotlight]);

  // Playback loop.
  useEffect(() => {
    if (!open || !playing) return undefined;
    let raf;
    let last = performance.now();
    let lastUi = 0;
    const tick = (now) => {
      const dt = (now - last) / 1000;
      last = now;
      elapsedRef.current = Math.min(total, elapsedRef.current + dt * pace);
      applyScroll(elapsedRef.current);
      if (now - lastUi > 250) {
        lastUi = now;
        setElapsed(elapsedRef.current);
      }
      if (elapsedRef.current >= total) {
        setElapsed(total);
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, playing, pace, total, applyScroll]);

  // Keyboard controls.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
        return;
      }
      // M = Mark Retake. Ignored while typing in a text field and with Ctrl / Cmd / Alt.
      if ((e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
        e.preventDefault();
        if (!e.repeat) markRetake();
        return;
      }
      // Buttons and sliders handle their own Space and arrow keys.
      if (e.target.closest?.('button, input')) return;
      if (e.key === ' ') {
        e.preventDefault();
        if (!playing) guardAmbient();
        setPlaying((p) => !p);
      } else if (e.key === 'ArrowRight' && timeline[indexRef.current + 1]) {
        seek(timeline[indexRef.current + 1].startSec);
      } else if (e.key === 'ArrowLeft' && timeline.length) {
        seek(timeline[Math.max(0, indexRef.current - 1)].startSec);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose, timeline, seek, markRetake, playing, autoMute]);

  if (!open) return null;

  const segment = (active) =>
    `px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 ${
      active ? 'bg-[#1E1E26] text-[#FAFAFA] shadow-[inset_0_-2px_0_0_#F0789E]' : 'bg-[#121215] text-zinc-300 hover:bg-zinc-900'
    }`;

  const renderRow = (row, i, hex) => {
    if (row.type === 'gap') return <div key={i} className="h-1.5" aria-hidden="true" />;

    if (row.type === 'header') {
      if (!showSfx) return null; // markers off: structural headers disappear completely
      return (
        <div key={i} data-row className="my-2 flex items-center gap-3 text-xs uppercase tracking-wide text-zinc-600 transition-opacity duration-200" aria-label="Not spoken">
          <span className="h-px flex-1 bg-zinc-800" aria-hidden="true" />
          <span className="max-w-[80%] truncate">{row.text}</span>
          <span className="h-px flex-1 bg-zinc-800" aria-hidden="true" />
        </div>
      );
    }

    if (row.type === 'pause') {
      const s = Number.isInteger(row.seconds) ? row.seconds : row.seconds.toFixed(1);
      return (
        <div key={i} data-row className="my-2.5 flex items-center justify-center gap-3 text-sm text-zinc-500 transition-opacity duration-200">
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
        <div key={i} data-row className="transition-opacity duration-200">
          {pills}
        </div>
      ) : null;
    }

    const sp = row.speaker ? speakerMap.get(row.speaker) : null;
    return (
      <div key={i} data-row className="mb-2 transition-opacity duration-200">
        {row.badge && sp && (
          <span className="mb-1 mr-2 inline-block rounded-md border px-2 py-0.5 text-xs font-bold tracking-wide" style={{ color: sp.hex, borderColor: `${sp.hex}88`, backgroundColor: `${sp.hex}1f` }} aria-label={`Speaker ${row.badge}`}>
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

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#09090b]" role="dialog" aria-modal="true" aria-label="Recording Studio">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#27272a] bg-[#121215] px-4 py-3">
        <div className="mr-auto min-w-0">
          <p className="text-xs font-medium text-[#D4A359]">Recording Studio</p>
          <p className="truncate text-sm font-semibold text-zinc-100">{episode?.title || 'Untitled episode'}</p>
          <p className="text-xs tabular-nums text-zinc-500">
            {formatDuration(elapsed)} of {formatDuration(total)} · {spokenWords.toLocaleString()} spoken words · block {studio.length ? index + 1 : 0} of {studio.length}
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
          onClick={() => {
            if (elapsedRef.current >= total) seek(0);
            if (!playing) guardAmbient();
            setPlaying((p) => !p);
          }}
          disabled={!studio.length}
          className="rounded-lg bg-[#FAFAFA] px-4 py-1.5 text-sm font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100"
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" onClick={restart} className={BUTTON}>
          Restart
        </button>
        <button
          type="button"
          onClick={markRetake}
          disabled={!studio.length}
          title="Hotkey M. Stores the current recording time."
          className="rounded-lg bg-rose-500 px-4 py-1.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-rose-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100"
        >
          Mark Retake (M)
        </button>
        <button type="button" onClick={() => setLogOpen((v) => !v)} aria-expanded={logOpen} className={`${BUTTON} ${logOpen ? 'border-rose-500/50 text-rose-300' : ''}`}>
          Retake Log ({marks.length})
        </button>

        <div role="group" aria-label="Reading mode" className="flex overflow-hidden rounded-lg border border-[#27272a]">
          <button type="button" onClick={() => setSpotlight(true)} aria-pressed={spotlight} className={segment(spotlight)}>
            Focus Spotlight
          </button>
          <button type="button" onClick={() => setSpotlight(false)} aria-pressed={!spotlight} className={segment(!spotlight)}>
            Full Bright
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowSfx((v) => !v)}
          aria-pressed={showSfx}
          className={`${BUTTON} ${showSfx ? 'border-emerald-500/50 text-emerald-400' : 'text-zinc-500'}`}
        >
          Show / Hide SFX
        </button>

        <label htmlFor="tp-pace-slider" className="flex items-center gap-2 text-xs tabular-nums text-zinc-400">
          Pace {pace.toFixed(2)}x
          <input id="tp-pace-slider" name="tp-pace-slider" type="range" min="0.5" max="1.5" step="0.05" value={pace} onChange={(e) => setPace(Number(e.target.value))} className="w-24 accent-[#F0789E]" />
        </label>
        <label htmlFor="tp-font-slider" className="flex items-center gap-2 text-xs tabular-nums text-zinc-400">
          Text {fontSize}px
          <input id="tp-font-slider" name="tp-font-slider" type="range" min="24" max="72" step="2" value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} className="w-24 accent-[#F0789E]" />
        </label>
        <button type="button" onClick={() => setMirror((m) => !m)} aria-pressed={mirror} className={`${BUTTON} ${mirror ? 'border-emerald-500/50 text-emerald-400' : ''}`}>
          Mirror
        </button>
        {legacy && onMergeLegacy && (
          <button type="button" onClick={onMergeLegacy} title="Fold all legacy blocks into the 5 Act cards. No dialogue is lost." className={`${BUTTON} border-[#D4A359]/50 text-[#D4A359]`}>
            Merge Legacy Blocks
          </button>
        )}
        <button type="button" onClick={onClose} className={BUTTON}>
          Close
        </button>
      </div>

      {/* Pre-record audio checklist */}
      <div className="border-b border-[#27272a] bg-[#0d0d10] px-4 py-2" role="group" aria-label="Pre-record audio checklist">
        {preOpen ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Pre-flight</span>
            {PREFLIGHT.map((label, i) => (
              <label key={label} htmlFor={`tp-preflight-${i}`} className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-[13px] transition-colors ${checks[i] ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-[#27272a] text-zinc-300 hover:border-zinc-600'}`}>
                <input id={`tp-preflight-${i}`} name={`tp-preflight-${i}`} type="checkbox" checked={checks[i]} onChange={() => setChecks((c) => c.map((v, k) => (k === i ? !v : v)))} className="accent-emerald-500" />
                {label}
              </label>
            ))}
            <button type="button" onClick={() => setPreOpen(false)} className="ml-auto rounded-md px-2 py-0.5 text-[13px] text-zinc-500 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
              Collapse
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setPreOpen(true)} aria-expanded="false" className="flex items-center gap-2 text-[13px] text-zinc-400 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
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
        onAutoMute={setAutoMute}
        onUnmute={() => setAmbMuted(false)}
      />

      {/* Progress */}
      <div className="h-1 bg-[#27272a]" aria-hidden="true">
        <div className="h-full bg-[#F0789E]" style={{ width: total ? `${(elapsed / total) * 100}%` : '0%' }} />
      </div>

      {/* Reading area. The wrapper mirrors the view for glass prompters; scroll math stays unflipped. */}
      <div className="flex min-h-0 flex-1">
      <div className="relative min-h-0 flex-1" style={{ transform: mirror ? 'scaleX(-1)' : undefined }}>
        <div ref={scroller} onScroll={updateSpotlight} className="relative h-full overflow-y-auto px-6">
          {!studio.length ? (
            <p className="pt-24 text-center text-zinc-500">No script in the current cut. Add blocks in the 5-Act Script tab first.</p>
          ) : (
            <div className="mx-auto max-w-4xl" style={{ paddingTop: '38vh', paddingBottom: '62vh' }}>
              {studio.map(({ block: b, rows }, i) => (
                <div
                  key={b.id}
                  ref={(el) => {
                    blockEls.current[i] = el;
                  }}
                  onClick={() => seek(timeline[i].startSec)}
                  className="mb-7 cursor-pointer"
                >
                  <p data-row className="mb-1.5 flex flex-wrap items-center gap-2 text-sm transition-opacity duration-200" style={{ color: b.hex }}>
                    <span className="font-semibold">{b.register}</span>
                    <span className="text-zinc-500">{b.wpm} WPM</span>
                    {b.kind === 'expansion' && <span className="rounded-full border border-emerald-500/30 px-2 py-0.5 text-xs text-emerald-400">{b.expansionCategory}</span>}
                  </p>
                  {rows.map((row, k) => renderRow(row, k, b.hex))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {logOpen && (
        <aside className="flex w-80 shrink-0 flex-col border-l border-[#27272a] bg-[#121215]" aria-label="Retake log">
          <div className="flex items-center gap-2 border-b border-[#27272a] px-3 py-2.5">
            <h3 className="text-sm font-semibold text-zinc-100">Retake Log</h3>
            <span className="text-xs text-zinc-500">Take {take}</span>
            <button type="button" onClick={() => setLogOpen(false)} className="ml-auto rounded-md px-2 py-0.5 text-[13px] text-zinc-500 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
              Close
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 border-b border-[#27272a] px-3 py-2" role="group" aria-label="Tag the latest retake">
            {RETAKE_TAGS.map((t) => (
              <button key={t} type="button" onClick={() => tagLatest(t)} disabled={!marks.length} className="rounded-full border border-[#27272a] px-2.5 py-0.5 text-xs text-zinc-300 hover:border-rose-500/50 hover:text-rose-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100">
                {t}
              </button>
            ))}
          </div>
          <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
            {!marks.length && <li className="text-[13px] text-zinc-500">No marks yet. Press M or click Mark Retake whenever you slip. Then tag it with a chip above.</li>}
            {sortMarks(marks).map((m) => (
              <li key={m.id} className="flex items-center gap-2 rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-1.5">
                <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-rose-300">{mmss(m.sec)}</span>
                {marks.some((x) => x.take !== m.take) && <span className="shrink-0 rounded border border-zinc-700 px-1 text-[11px] text-zinc-500">T{m.take}</span>}
                <input id={`tp-retake-note-${m.id}`} name={`tp-retake-note-${m.id}`} value={m.note} onChange={(e) => setNote(m.id, e.target.value)} placeholder="Note (optional)" aria-label={`Note for ${mmss(m.sec)}`} className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-[13px] text-zinc-200 placeholder:text-zinc-600 focus:border-[#F0789E]/50 focus:outline-none" />
                <button type="button" onClick={() => setMarks((l) => l.filter((x) => x.id !== m.id))} aria-label={`Delete mark ${mmss(m.sec)}`} className="shrink-0 rounded px-1.5 text-zinc-500 hover:text-rose-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <div className="space-y-2 border-t border-[#27272a] p-3">
            <button type="button" onClick={copyRetakes} disabled={!marks.length} className="w-full rounded-lg bg-[#FAFAFA] px-3 py-2 text-sm font-semibold text-[#09090B] hover:bg-[#E4E4E7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100">
              Copy Retake List
            </button>
            <button type="button" onClick={() => { if (marks.length && window.confirm('Clear every retake mark?')) { setMarks([]); setTake(1); } }} disabled={!marks.length} className={`${BUTTON} w-full`}>
              Clear all
            </button>
          </div>
        </aside>
      )}
      </div>

      <div role="status" aria-live="polite" className={`pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full border border-rose-500/40 bg-[#121215] px-4 py-1.5 text-sm text-rose-200 shadow-xl transition-opacity ${flash ? 'opacity-100' : 'opacity-0'}`}>
        {flash}
      </div>
    </div>
  );
}

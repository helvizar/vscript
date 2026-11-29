import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { countSpokenWords, normalizePhases, phasesFromBlocks, resolveRegister } from '../core/schema.js';
import { upsertEpisode } from '../core/storageAdapter.js';

// Recording Studio (VScript V3, Batch 3A).
// Dark Audio Workstation tokens: canvas #09090b, cards #121215, borders #27272a.
// File name kept as TeleprompterModal.jsx so existing imports keep working.
//
// Props (all old names still work):
//   episode                            normalized episode (episode.phases, or legacy episode.blocks)
//   open | isOpen                      visibility
//   onClose                            close handler
//   onUpdateEpisode | onSaveEpisode    called with the saved episode after a retake flag changes
//
// Language rule: every control, badge and status text is English. Script dialogue and phase titles come
// from the episode and stay in Bahasa Indonesia.

const BUTTON =
  'rounded-lg border border-[#27272a] bg-[#121215] px-3 py-1.5 text-sm font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:opacity-50';

const READ_LINE = 0.38; // where the voice "is", as a fraction of the reading area height
const MIN_LINE_SECONDS = 1.5;
const PACE_MIN = 0.8;
const PACE_MAX = 1.25;
const STAGE_DIRECTION = /^(\([^)]*\)|\[[^\]]*\])$/;
const MARK = '\u0000';
const BGM_KEY = 'vscript_studio_bgm_v1';

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round1 = (n) => Math.round(n * 10) / 10;

function formatMMSS(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Script parsing: what the voice actor sees
// ---------------------------------------------------------------------------

/**
 * Removes post-production notes such as "(Catatan Editing: ...)" or "(Editing Note: ...)", including nested
 * brackets. An unclosed note is cut at the end of its line, never further.
 */
export function stripEditingNotes(text) {
  const src = String(text || '');
  const start = /[(\[]\s*(?:catatan\s*editing|editing\s*note)\s*:/gi;
  let out = '';
  let last = 0;
  let m;
  while ((m = start.exec(src))) {
    const open = m[0][0];
    const close = open === '(' ? ')' : ']';
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < src.length && depth > 0; i++) {
      if (src[i] === open) depth += 1;
      else if (src[i] === close) depth -= 1;
    }
    if (depth > 0) {
      const eol = src.indexOf('\n', m.index);
      i = eol === -1 ? src.length : eol;
    }
    out += src.slice(last, m.index) + MARK;
    last = i;
    start.lastIndex = i;
  }
  return (out + src.slice(last)).split(MARK).join('').trim();
}

// Bracket content -> pause, vocal cue, or a muted production cue (SFX and anything else in brackets).
function classifyCue(inner) {
  const t = String(inner || '').trim();
  const pause = t.match(/^PAUSE\b\s*:?\s*(\d+(?:[.,]\d+)?)?\s*s?/i);
  if (pause) {
    const seconds = pause[1] ? Number(pause[1].replace(',', '.')) : 1;
    return { type: 'pause', seconds: Number.isFinite(seconds) ? seconds : 1 };
  }
  const vocal = t.match(/^VOCAL\s*[:/-]?\s*(.*)$/i);
  if (vocal) return { type: 'cue', kind: 'vocal', label: vocal[1] || 'Vocal' };
  if (/^SFX\b/i.test(t)) return { type: 'cue', kind: 'sfx', label: t };
  return { type: 'cue', kind: 'sfx', label: t };
}

/** Dialog -> [{ type: 'text', text } | { type: 'pause', seconds } | { type: 'cue', kind, label }]. */
function tokenizeDialog(dialog) {
  const text = stripEditingNotes(dialog);
  const tokens = [];
  const re = /\[([^\]]*)\]/g;
  let cursor = 0;
  let m;
  while ((m = re.exec(text))) {
    const before = text.slice(cursor, m.index);
    if (before.trim()) tokens.push({ type: 'text', text: before.trim() });
    tokens.push(classifyCue(m[1]));
    cursor = m.index + m[0].length;
  }
  const rest = text.slice(cursor);
  if (rest.trim()) tokens.push({ type: 'text', text: rest.trim() });
  return { tokens, cleaned: text };
}

/** line.cue is stored without brackets ("bisik, dekat telinga"); several groups may carry brackets. */
function tokenizeCue(cue) {
  const c = String(cue || '').trim();
  if (!c) return [];
  if (c.includes('[')) return tokenizeDialog(c).tokens.filter((t) => t.type !== 'text');
  return [classifyCue(c)];
}

const isLineInCut = (l) => !(l.kind === 'expansion' && l.isEnabled === false);

/**
 * Episode -> { phases, lines }.
 * Uses episode.phases when any phase has lines; otherwise falls back to legacy episode.blocks (act N -> phase N).
 * Expansions switched OFF are hidden. `lines` is the flat reading order; every line knows its phase.
 */
function buildStudio(episode) {
  if (!episode) return { phases: [], lines: [] };

  let source = normalizePhases(episode.phases);
  let fromBlocks = false;
  if (!source.some((p) => p.lines.length)) {
    const blocks = (Array.isArray(episode.blocks) ? episode.blocks : []).filter(
      (b) => !(b && b.kind === 'expansion' && b.isEnabled === false)
    );
    if (blocks.length) {
      source = phasesFromBlocks(blocks);
      fromBlocks = true;
    }
  }

  const lines = [];
  const phases = source.map((phase, pi) => {
    const mine = phase.lines.filter(isLineInCut);
    const first = lines.length;
    mine.forEach((l, li) => {
      const reg = resolveRegister(l.register); // WHISPER 105, SOFT 125, NORMAL 145, INTENSE 160
      const { tokens, cleaned } = tokenizeDialog(l.dialog);
      const cueTokens = tokenizeCue(l.cue);
      const inlinePause = [...cueTokens, ...tokens].filter((t) => t.type === 'pause').reduce((s, t) => s + t.seconds, 0);
      const fieldPause = Number(l.pauseSeconds) || 0;
      const words = countSpokenWords(cleaned);
      lines.push({
        id: l.id,
        phaseIndex: pi,
        lineNo: li + 1,
        register: reg.name,
        wpm: reg.wpm,
        hex: reg.hex,
        words,
        cueTokens,
        tokens,
        fieldPause,
        pause: round1(fieldPause + inlinePause),
        spoken: Math.max(MIN_LINE_SECONDS, (words / reg.wpm) * 60),
        retake: l.retakeFlag === true,
      });
    });
    return {
      key: phase.key,
      title: phase.title,
      number: pi + 1,
      first: mine.length ? first : -1,
      count: mine.length,
      retakes: mine.filter((l) => l.retakeFlag === true).length,
    };
  });

  return { phases, lines, fromBlocks };
}

// ---------------------------------------------------------------------------
// Small display components
// ---------------------------------------------------------------------------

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

function CuePill({ token, hex }) {
  if (token.type === 'pause') {
    const s = Number.isInteger(token.seconds) ? token.seconds : token.seconds.toFixed(1);
    return (
      <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-300">
        PAUSE {s}s
      </span>
    );
  }
  if (token.kind === 'vocal') {
    return (
      <span
        className="rounded-full border px-2.5 py-0.5 text-xs font-medium"
        style={{ color: hex, borderColor: `${hex}66`, backgroundColor: `${hex}1a` }}
      >
        {token.label}
      </span>
    );
  }
  return <span className="rounded-full border border-zinc-700/70 bg-zinc-800/40 px-2.5 py-0.5 text-xs text-zinc-400">{token.label}</span>;
}

// ---------------------------------------------------------------------------
// Studio Ambient Deck: YouTube cozy / fun royalty-free BGM
// ---------------------------------------------------------------------------

// Presets are best-effort picks. YouTube IDs can be removed or restricted at any time, and live radio streams
// are licensed for listening, not always for reuse inside monetized uploads. Check a track's license before
// it ends up in a published video. Edit this list freely; the deck shows a fallback message if a video fails.
const BGM_PRESETS = Object.freeze([
  { id: 'lofi_rain', label: 'Cozy Lofi Rain & Chill Beats', videoId: 'jfKfPfyJRdk' },
  { id: 'cafe_study', label: 'Warm Acoustic Cafe / Study', videoId: '5yx6BWlEVcY' },
  { id: 'soft_piano', label: 'Soft Fun Piano & Ambient', videoId: '5qap5aO4i9A' },
  { id: 'late_synth', label: 'Late Night Cozy Synth', videoId: '4xDzrJKXOOY' },
]);

const BGM_DEFAULTS = Object.freeze({ presetId: 'lofi_rain', customInput: '', customId: '', volume: 18, loop: true });

function loadBgmSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(BGM_KEY));
    if (!raw || typeof raw !== 'object') return { ...BGM_DEFAULTS };
    return {
      presetId: typeof raw.presetId === 'string' ? raw.presetId : BGM_DEFAULTS.presetId,
      customInput: typeof raw.customInput === 'string' ? raw.customInput : '',
      customId: typeof raw.customId === 'string' ? raw.customId : '',
      volume: clamp(Math.round(Number(raw.volume ?? BGM_DEFAULTS.volume)), 0, 100),
      loop: raw.loop !== false,
    };
  } catch {
    return { ...BGM_DEFAULTS };
  }
}

function saveBgmSettings(s) {
  try {
    localStorage.setItem(BGM_KEY, JSON.stringify(s));
  } catch {
    // Storage blocked or full: the deck still works for this session.
  }
}

/** YouTube URL (watch, youtu.be, embed, shorts, live) or a bare 11-character video ID -> ID, or '' if invalid. */
export function parseYouTubeId(input) {
  const t = String(input || '').trim();
  if (!t) return '';
  if (/^[\w-]{11}$/.test(t)) return t;
  try {
    const url = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    const host = url.hostname.replace(/^www\.|^m\./, '');
    let id = '';
    if (host === 'youtu.be') id = url.pathname.split('/')[1] || '';
    else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      id = url.searchParams.get('v') || '';
      if (!id) {
        const m = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/);
        id = m ? m[1] : '';
      }
    }
    return /^[\w-]{11}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

let ytApiPromise = null;
function loadYouTubeApi() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window.'));
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previous === 'function') previous();
      resolve(window.YT);
    };
    let tag = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!tag) {
      tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        ytApiPromise = null;
        tag.remove();
        reject(new Error('Could not load the YouTube player.'));
      };
      document.head.appendChild(tag);
    }
  });
  return ytApiPromise;
}

const YT_ERRORS = {
  2: 'This video ID is not valid.',
  5: 'The YouTube player hit an error. Try another track.',
  100: 'This video was removed or is private. Try another track.',
  101: 'The owner disabled embedding for this video. Try another track.',
  150: 'The owner disabled embedding for this video. Try another track.',
};

function AmbientDeck({ visible }) {
  const [settings, setSettings] = useState(loadBgmSettings);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState(false);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  const [attempt, setAttempt] = useState(0);
  const [customHint, setCustomHint] = useState('');

  const mountRef = useRef(null);
  const playerRef = useRef(null);
  const loopRef = useRef(settings.loop);
  const volumeRef = useRef(settings.volume);
  const playingRef = useRef(false);
  const loadedIdRef = useRef('');

  const videoId = useMemo(() => {
    if (settings.presetId === 'custom') return settings.customId;
    return (BGM_PRESETS.find((p) => p.id === settings.presetId) || BGM_PRESETS[0]).videoId;
  }, [settings.presetId, settings.customId]);
  const videoIdRef = useRef(videoId);
  videoIdRef.current = videoId;

  useEffect(() => {
    saveBgmSettings(settings);
    loopRef.current = settings.loop;
    volumeRef.current = settings.volume;
  }, [settings]);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  // Create the player once (and again on Retry). Closing the studio unmounts this and stops the music.
  useEffect(() => {
    let cancelled = false;
    let player = null;
    setStatus('loading');
    setError('');

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled || !mountRef.current) return;
        const host = document.createElement('div');
        mountRef.current.appendChild(host);
        loadedIdRef.current = videoIdRef.current;
        player = new YT.Player(host, {
          host: 'https://www.youtube-nocookie.com',
          width: '200',
          height: '112',
          videoId: videoIdRef.current || undefined,
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            modestbranding: 1,
            rel: 0,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              e.target.setVolume(volumeRef.current);
              setStatus('ready');
            },
            onStateChange: (e) => {
              if (cancelled) return;
              const S = window.YT.PlayerState;
              if (e.data === S.PLAYING) {
                playingRef.current = true;
                setPlaying(true);
                setError('');
              } else if (e.data === S.PAUSED) {
                playingRef.current = false;
                setPlaying(false);
              } else if (e.data === S.ENDED) {
                if (loopRef.current) {
                  e.target.seekTo(0, true);
                  e.target.playVideo();
                } else {
                  playingRef.current = false;
                  setPlaying(false);
                }
              }
            },
            onError: (e) => {
              if (cancelled) return;
              playingRef.current = false;
              setPlaying(false);
              setError(YT_ERRORS[e.data] || 'This track cannot be played. Try another one.');
            },
          },
        });
        playerRef.current = player;
      })
      .catch(() => {
        if (cancelled) return;
        setStatus('error');
        setError('The YouTube player could not load. Check your internet connection, then press Retry.');
      });

    return () => {
      cancelled = true;
      playerRef.current = null;
      playingRef.current = false;
      try {
        player?.destroy();
      } catch {
        // Player already gone.
      }
      if (mountRef.current) mountRef.current.innerHTML = '';
    };
  }, [attempt]);

  // Track change: keep playing if music was playing, otherwise just cue it up.
  useEffect(() => {
    const p = playerRef.current;
    if (status !== 'ready' || !p || !videoId || loadedIdRef.current === videoId) return;
    loadedIdRef.current = videoId;
    setError('');
    try {
      if (playingRef.current) p.loadVideoById(videoId);
      else p.cueVideoById(videoId);
    } catch {
      setError('Could not switch tracks. Press Retry.');
    }
  }, [videoId, status]);

  // Volume changes apply immediately.
  useEffect(() => {
    const p = playerRef.current;
    if (status === 'ready' && p) {
      try {
        p.setVolume(settings.volume);
      } catch {
        // Player not ready yet.
      }
    }
  }, [settings.volume, status]);

  const togglePlay = () => {
    const p = playerRef.current;
    if (!p || status !== 'ready') return;
    try {
      if (!videoId) {
        setError('Choose a preset or load a custom YouTube link first.');
        return;
      }
      if (p.getPlayerState() === 1) p.pauseVideo();
      else p.playVideo();
    } catch {
      setError('The player is not responding. Press Retry.');
    }
  };

  const applyCustom = () => {
    const id = parseYouTubeId(settings.customInput);
    if (!id) {
      setCustomHint('Not a valid YouTube link or 11-character video ID.');
      return;
    }
    setCustomHint('');
    setSettings((s) => ({ ...s, presetId: 'custom', customId: id }));
  };

  const pick = (presetId) => setSettings((s) => ({ ...s, presetId }));
  const activeLabel =
    settings.presetId === 'custom'
      ? settings.customId
        ? `Custom (${settings.customId})`
        : 'Custom (none loaded)'
      : (BGM_PRESETS.find((p) => p.id === settings.presetId) || BGM_PRESETS[0]).label;

  const message = !online
    ? 'You are offline. Background music needs an internet connection; the teleprompter still works.'
    : error;

  return (
    <div className={`${visible ? '' : 'hidden'} border-b border-[#27272a] bg-[#0e0e11] px-4 py-3`}>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="overflow-hidden rounded-lg border border-[#27272a] bg-black" style={{ width: 200, height: 112 }}>
          <div ref={mountRef} className="h-full w-full" />
        </div>

        <div className="min-w-[260px] flex-1 space-y-3">
          <div>
            <p className="text-xs font-medium text-amber-400">Studio Ambient Deck</p>
            <p className="text-sm text-zinc-300">
              Now selected: <span className="font-semibold text-zinc-100">{activeLabel}</span>
              <span className="ml-2 text-xs text-zinc-500">
                {status === 'loading' ? 'Loading player...' : playing ? 'Playing' : 'Paused'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="BGM presets">
            {BGM_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={(e) => {
                  pick(p.id);
                  e.currentTarget.blur();
                }}
                aria-pressed={settings.presetId === p.id}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${
                  settings.presetId === p.id
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                    : 'border-[#27272a] bg-[#121215] text-zinc-300 hover:border-zinc-600'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-400" htmlFor="vscript-bgm-custom">
              Custom YouTube URL / Video ID
            </label>
            <div className="flex gap-2">
              <input
                id="vscript-bgm-custom"
                type="text"
                value={settings.customInput}
                onChange={(e) => setSettings((s) => ({ ...s, customInput: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyCustom();
                  }
                }}
                placeholder="Paste a copyright-free track link"
                className="min-w-0 flex-1 rounded-lg border border-[#27272a] bg-[#121215] px-3 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
              />
              <button type="button" onClick={applyCustom} className={BUTTON}>
                Load
              </button>
            </div>
            {customHint && <p className="mt-1 text-xs text-red-400">{customHint}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button
              type="button"
              onClick={(e) => {
                togglePlay();
                e.currentTarget.blur();
              }}
              disabled={status !== 'ready'}
              className="rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:opacity-50"
            >
              {playing ? 'Pause BGM' : 'Play BGM'}
            </button>
            <button
              type="button"
              onClick={(e) => {
                setSettings((s) => ({ ...s, loop: !s.loop }));
                e.currentTarget.blur();
              }}
              aria-pressed={settings.loop}
              className={`${BUTTON} ${settings.loop ? 'border-emerald-500/50 text-emerald-400' : 'text-zinc-500'}`}
            >
              Loop {settings.loop ? 'On' : 'Off'}
            </button>
            <label className="flex items-center gap-2 text-xs text-zinc-400">
              Volume {settings.volume}%
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                value={settings.volume}
                onChange={(e) => setSettings((s) => ({ ...s, volume: Number(e.target.value) }))}
                onPointerUp={(e) => e.currentTarget.blur()}
                className="w-36 accent-amber-500"
                aria-label="BGM volume"
              />
            </label>
          </div>

          {message && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300" role="status">
              <span>{message}</span>
              {online && (
                <button type="button" onClick={() => setAttempt((n) => n + 1)} className="rounded border border-red-500/40 px-2 py-0.5 font-medium text-red-200 hover:bg-red-500/20">
                  Retry
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Recording Studio
// ---------------------------------------------------------------------------

export default function TeleprompterModal({ episode, open, isOpen, onClose, onUpdateEpisode, onSaveEpisode }) {
  const visible = Boolean(open ?? isOpen ?? false);

  // Local copy so a retake flag shows instantly, even if the parent does not hand the saved episode back.
  const [ep, setEp] = useState(episode);
  const epRef = useRef(episode);
  useEffect(() => {
    epRef.current = episode;
    setEp(episode);
  }, [episode]);

  const studio = useMemo(() => buildStudio(ep), [ep]);
  const { lines, phases } = studio;

  const [playing, setPlaying] = useState(false);
  const [pace, setPace] = useState(1);
  const [fontSize, setFontSize] = useState(40);
  const [mirror, setMirror] = useState(false);
  const [spotlight, setSpotlight] = useState(true);
  const [showSfx, setShowSfx] = useState(true);
  const [showDeck, setShowDeck] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [clock, setClock] = useState({ mode: 'speak', t: 0 });
  const [saveNote, setSaveNote] = useState(null); // { kind: 'saved' | 'error', text }

  const scroller = useRef(null);
  const lineEls = useRef([]);
  const linesRef = useRef(lines);
  const paceRef = useRef(pace);
  const idxRef = useRef(0);
  const modeRef = useRef('speak'); // 'speak' | 'pause'
  const tRef = useRef(0);
  const doneRef = useRef(false);
  const firstScrollRef = useRef(true);
  const noteTimer = useRef(null);
  linesRef.current = lines;
  paceRef.current = pace;

  // Start time of each line (seconds, at the current pace) and the full runtime.
  const timeline = useMemo(() => {
    let t = 0;
    const starts = lines.map((l) => {
      const start = t;
      t += l.spoken / pace + l.pause;
      return start;
    });
    return { starts, total: t };
  }, [lines, pace]);

  const phaseStats = useMemo(
    () =>
      phases.map((p) => {
        const mine = lines.filter((l) => l.phaseIndex === p.number - 1);
        return { ...p, seconds: mine.reduce((s, l) => s + l.spoken / pace + l.pause, 0) };
      }),
    [phases, lines, pace]
  );

  const retakeTotal = lines.filter((l) => l.retake).length;
  const active = lines[activeIdx] || null;

  // Jump to a line: resets its timers and smooth-scrolls (scroll happens in the effect below).
  const jumpTo = useCallback((i) => {
    const L = linesRef.current;
    if (!L.length) return;
    const next = clamp(i, 0, L.length - 1);
    idxRef.current = next;
    modeRef.current = 'speak';
    tRef.current = 0;
    doneRef.current = false;
    setActiveIdx(next);
    setClock({ mode: 'speak', t: 0 });
  }, []);

  // Reset to the top each time the studio opens.
  useEffect(() => {
    if (!visible) return;
    setPlaying(false);
    firstScrollRef.current = true;
    jumpTo(0);
    // Only on open; the episode may change while the studio stays open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Keep the active line valid if the script shrinks.
  useEffect(() => {
    if (lines.length && idxRef.current > lines.length - 1) jumpTo(lines.length - 1);
  }, [lines.length, jumpTo]);

  // Smooth-scroll the active line to the reading line. During a [PAUSE] hold nothing changes, so the view stays frozen.
  useEffect(() => {
    if (!visible) return;
    const sc = scroller.current;
    const el = lineEls.current[activeIdx];
    if (!sc || !el) return;
    const top = el.offsetTop + el.offsetHeight / 2 - sc.clientHeight * READ_LINE;
    sc.scrollTo({ top: Math.max(0, top), behavior: firstScrollRef.current ? 'auto' : 'smooth' });
    firstScrollRef.current = false;
  }, [visible, activeIdx, fontSize, showSfx, lines]);

  // Playback engine: speak for the WPM duration, hold for the pause, then advance.
  useEffect(() => {
    if (!visible || !playing) return undefined;
    let raf;
    let last = performance.now();
    let lastUi = 0;

    const advance = () => {
      const L = linesRef.current;
      if (idxRef.current + 1 >= L.length) {
        doneRef.current = true;
        setPlaying(false);
        return false;
      }
      jumpTo(idxRef.current + 1);
      return true;
    };

    const tick = (now) => {
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const line = linesRef.current[idxRef.current];
      if (!line) {
        setPlaying(false);
        return;
      }
      tRef.current += dt;
      if (modeRef.current === 'speak') {
        if (tRef.current >= line.spoken / paceRef.current) {
          if (line.pause > 0) {
            modeRef.current = 'pause';
            tRef.current = 0;
          } else if (!advance()) return;
        }
      } else if (tRef.current >= line.pause) {
        if (!advance()) return;
      }
      if (now - lastUi > 100) {
        lastUi = now;
        setClock({ mode: modeRef.current, t: tRef.current });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [visible, playing, jumpTo]);

  const togglePlay = useCallback(() => {
    if (!linesRef.current.length) return;
    if (doneRef.current) jumpTo(0);
    setPlaying((p) => !p);
  }, [jumpTo]);

  const flashNote = useCallback((note) => {
    setSaveNote(note);
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setSaveNote(null), note.kind === 'error' ? 6000 : 2200);
  }, []);
  useEffect(() => () => clearTimeout(noteTimer.current), []);

  // Toggle retakeFlag on the active line and persist right away (also feeds the DaVinci Resolve CSV export).
  const toggleRetake = useCallback(() => {
    const line = linesRef.current[idxRef.current];
    const current = epRef.current;
    if (!line || !current) return;
    const flip = (l) => (l.id === line.id ? { ...l, retakeFlag: !line.retake } : l);

    const phasesNow = normalizePhases(current.phases);
    const next = phasesNow.some((p) => p.lines.length)
      ? { ...current, phases: phasesNow.map((p) => ({ ...p, lines: p.lines.map(flip) })) }
      : { ...current, blocks: (Array.isArray(current.blocks) ? current.blocks : []).map(flip) };

    let result = next;
    try {
      result = upsertEpisode(next);
      flashNote({ kind: 'saved', text: !line.retake ? 'Retake marked and saved' : 'Retake cleared and saved' });
    } catch (err) {
      flashNote({ kind: 'error', text: err?.message || 'Could not save the retake flag.' });
    }
    epRef.current = result;
    setEp(result);
    (onUpdateEpisode || onSaveEpisode)?.(result);
  }, [onUpdateEpisode, onSaveEpisode, flashNote]);

  // Keyboard: Space play/pause, ArrowUp/ArrowDown previous/next line, M toggle retake, Esc close.
  useEffect(() => {
    if (!visible) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
        return;
      }
      const el = e.target;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // A focused button would also "click" on Space; drop focus so only the shortcut runs.
      if (tag === 'BUTTON') el.blur();

      if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        jumpTo(idxRef.current + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        jumpTo(idxRef.current - 1);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        toggleRetake();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, onClose, togglePlay, jumpTo, toggleRetake]);

  if (!visible) return null;

  // Time readouts.
  const lineSpoken = active ? active.spoken / pace : 0;
  const inPause = clock.mode === 'pause' && active && active.pause > 0;
  const lineElapsed = active ? (inPause ? lineSpoken + clock.t : Math.min(clock.t, lineSpoken)) : 0;
  const elapsed = (timeline.starts[activeIdx] || 0) + lineElapsed;
  const pauseLeft = inPause ? Math.max(0, active.pause - clock.t) : 0;

  const segment = (on) =>
    `px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${
      on ? 'bg-amber-500 text-zinc-950' : 'bg-[#121215] text-zinc-300 hover:bg-zinc-900'
    }`;

  const dim = (i) => {
    if (!spotlight) return 1;
    const d = Math.abs(i - activeIdx);
    return d === 0 ? 1 : d === 1 ? 0.5 : d === 2 ? 0.3 : 0.16;
  };

  const renderLine = (line, i) => {
    const isActive = i === activeIdx;
    const cues = [...line.cueTokens, ...line.tokens.filter((t) => t.type !== 'text')].filter(
      (t) => t.type === 'pause' || t.kind === 'vocal' || showSfx
    );
    const hasFieldPausePill = line.fieldPause > 0 && !line.tokens.some((t) => t.type === 'pause');
    const borderColor = line.retake ? 'border-red-500' : isActive ? 'border-amber-500' : 'border-transparent';

    return (
      <div
        key={line.id}
        ref={(el) => {
          lineEls.current[i] = el;
        }}
        onClick={() => jumpTo(i)}
        className={`mb-5 cursor-pointer rounded-r-lg border-l-4 py-2 pl-4 pr-2 transition-[opacity,background-color] duration-300 ${borderColor} ${
          isActive ? 'bg-white/[0.03]' : ''
        }`}
        style={{ opacity: dim(i) }}
        aria-current={isActive ? 'true' : undefined}
      >
        <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold" style={{ color: line.hex }}>
            {line.register}
          </span>
          <span className="tabular-nums text-zinc-500">
            {line.wpm} WPM, {formatMMSS(line.spoken / pace)}
          </span>
          {line.retake && <span className="rounded bg-red-600 px-2 py-0.5 text-[11px] font-bold tracking-wide text-white">RETAKE</span>}
        </div>

        {(cues.length > 0 || hasFieldPausePill) && (
          <div className="mb-1.5 flex flex-wrap gap-1.5">
            {cues.map((t, k) => (
              <CuePill key={k} token={t} hex={line.hex} />
            ))}
            {hasFieldPausePill && <CuePill token={{ type: 'pause', seconds: line.fieldPause }} hex={line.hex} />}
          </div>
        )}

        <p className="whitespace-pre-wrap font-medium leading-snug text-zinc-100" style={{ fontSize }}>
          {line.tokens
            .filter((t) => t.type === 'text')
            .map((t, k, arr) => (
              <span key={k}>
                <StageText text={t.text} />
                {k < arr.length - 1 ? ' ' : ''}
              </span>
            ))}
        </p>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#09090b]" role="dialog" aria-modal="true" aria-label="Recording Studio">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#27272a] bg-[#121215] px-4 py-3">
        <div className="mr-auto min-w-0">
          <p className="text-xs font-medium text-amber-400">Recording Studio</p>
          <p className="truncate text-sm font-semibold text-zinc-100">{ep?.title || 'Untitled episode'}</p>
          <p className="text-xs tabular-nums text-zinc-500">
            {formatMMSS(elapsed)} of {formatMMSS(timeline.total)}, line {lines.length ? activeIdx + 1 : 0} of {lines.length}
            {retakeTotal > 0 && <span className="ml-2 text-red-400">{retakeTotal} flagged for retake</span>}
          </p>
        </div>

        {saveNote && (
          <span className={`text-xs ${saveNote.kind === 'error' ? 'text-red-400' : 'text-emerald-400'}`} role="status">
            {saveNote.text}
          </span>
        )}

        <button
          type="button"
          onClick={(e) => {
            togglePlay();
            e.currentTarget.blur();
          }}
          disabled={!lines.length}
          className="rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:opacity-50"
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" onClick={() => jumpTo(0)} disabled={!lines.length} className={BUTTON}>
          Restart
        </button>
        <button
          type="button"
          onClick={(e) => {
            toggleRetake();
            e.currentTarget.blur();
          }}
          disabled={!lines.length}
          aria-pressed={Boolean(active?.retake)}
          className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500/60 disabled:opacity-50 ${
            active?.retake ? 'border-red-500 bg-red-600 text-white hover:bg-red-500' : 'border-red-500/50 bg-[#121215] text-red-300 hover:bg-red-500/10'
          }`}
        >
          Mark Retake (M)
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

        <label className="flex items-center gap-2 text-xs text-zinc-400">
          Pace {pace.toFixed(2)}x
          <input
            type="range"
            min={PACE_MIN}
            max={PACE_MAX}
            step="0.05"
            value={pace}
            onChange={(e) => setPace(Number(e.target.value))}
            onPointerUp={(e) => e.currentTarget.blur()}
            className="w-24 accent-amber-500"
          />
        </label>
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          Text {fontSize}px
          <input
            type="range"
            min="24"
            max="72"
            step="2"
            value={fontSize}
            onChange={(e) => setFontSize(Number(e.target.value))}
            onPointerUp={(e) => e.currentTarget.blur()}
            className="w-24 accent-amber-500"
          />
        </label>
        <button type="button" onClick={() => setMirror((m) => !m)} aria-pressed={mirror} className={`${BUTTON} ${mirror ? 'border-emerald-500/50 text-emerald-400' : ''}`}>
          Mirror
        </button>
        <button type="button" onClick={() => setShowDeck((v) => !v)} aria-pressed={showDeck} className={`${BUTTON} ${showDeck ? 'border-amber-500/50 text-amber-300' : ''}`}>
          Ambient BGM
        </button>
        <button type="button" onClick={onClose} className={BUTTON}>
          Close (Esc)
        </button>
      </div>

      {/* 5-phase pill navigation */}
      <nav className="flex gap-2 overflow-x-auto border-b border-[#27272a] bg-[#0e0e11] px-4 py-2" aria-label="Script phases">
        {phaseStats.map((p) => {
          const isCurrent = active && active.phaseIndex === p.number - 1;
          return (
            <button
              key={p.key}
              type="button"
              disabled={p.first < 0}
              onClick={(e) => {
                jumpTo(p.first);
                e.currentTarget.blur();
              }}
              aria-current={isCurrent ? 'true' : undefined}
              className={`relative flex shrink-0 items-center gap-2 rounded-full border px-4 py-1.5 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-40 ${
                isCurrent ? 'border-amber-500/70 bg-amber-500/15 text-amber-200' : 'border-[#27272a] bg-[#121215] text-zinc-300 hover:border-zinc-600'
              }`}
            >
              <span className="font-semibold">
                {p.number}. {p.title}
              </span>
              <span className="text-xs tabular-nums text-zinc-500">
                {p.count} {p.count === 1 ? 'line' : 'lines'}, {formatMMSS(p.seconds)}
              </span>
              {p.retakes > 0 && (
                <span
                  className="min-w-[1.25rem] rounded-full bg-red-600 px-1.5 text-center text-[11px] font-bold leading-5 text-white"
                  title={`${p.retakes} line${p.retakes === 1 ? '' : 's'} flagged for retake`}
                  aria-label={`${p.retakes} flagged for retake`}
                >
                  {p.retakes}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Ambient BGM deck: stays mounted while hidden so music keeps playing */}
      <AmbientDeck visible={showDeck} />

      {/* Progress */}
      <div className="h-1 bg-[#27272a]" aria-hidden="true">
        <div className="h-full bg-amber-500" style={{ width: timeline.total ? `${clamp((elapsed / timeline.total) * 100, 0, 100)}%` : '0%' }} />
      </div>

      {/* Reading area. The wrapper mirrors the view for glass prompters; scroll math stays unflipped. */}
      <div className="relative min-h-0 flex-1">
        {inPause && (
          <div className="pointer-events-none absolute inset-x-0 top-4 z-10 flex justify-center">
            <div className="animate-pulse rounded-2xl border border-amber-400/60 bg-amber-500/15 px-6 py-3 text-center shadow-lg backdrop-blur" role="status" aria-live="off">
              <p className="text-xl font-bold tabular-nums text-amber-300">PAUSE HOLD: {pauseLeft.toFixed(1)}s</p>
              <div className="mt-2 h-1.5 w-56 overflow-hidden rounded-full bg-amber-950/60">
                <div className="h-full bg-amber-400" style={{ width: `${clamp((pauseLeft / active.pause) * 100, 0, 100)}%` }} />
              </div>
            </div>
          </div>
        )}

        <div className="h-full" style={{ transform: mirror ? 'scaleX(-1)' : undefined }}>
          <div ref={scroller} className="relative h-full overflow-y-auto px-6">
            {!lines.length ? (
              <p className="pt-24 text-center text-zinc-500">No script to record yet. Add lines to the 5 phases in the Script tab first.</p>
            ) : (
              <div className="relative mx-auto max-w-4xl" style={{ paddingTop: '38vh', paddingBottom: '62vh' }}>
                {lines.map((line, i) => {
                  const startsPhase = i === 0 || lines[i - 1].phaseIndex !== line.phaseIndex;
                  const phase = phases[line.phaseIndex];
                  return (
                    <div key={line.id}>
                      {startsPhase && (
                        <div
                          className="mb-4 mt-10 flex items-center gap-3 text-sm font-semibold text-amber-400 transition-opacity duration-300"
                          style={{ opacity: spotlight && active && active.phaseIndex !== line.phaseIndex ? 0.35 : 1 }}
                        >
                          <span>
                            {phase.number}. {phase.title}
                          </span>
                          <span className="h-px flex-1 bg-zinc-800" aria-hidden="true" />
                        </div>
                      )}
                      {renderLine(line, i)}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

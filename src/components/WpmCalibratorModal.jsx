import { useEffect, useMemo, useRef, useState } from 'react';
import { calcRuntime, formatDuration } from '../core/retentionEngine.js';
import { analyzeScript } from '../core/scriptHud.js';
import { applicablePace, fmtDuration, isSupportedAudio, paceWarning, readAudioDuration, truePace, WPM_ACCEPT, clampWpm } from '../core/wpmCalibrator.js';
import { BTN, BTN_AMBER, Stat } from './ui.jsx';

// Calibrate WPM from Audio (5-Act Script & Pacing). 100% client-side: only the duration of a local audio file is read
// through an HTML5 <audio> element. No upload, no API quota.
// Props: open, onClose, episode, onApply(calibration | null)

export default function WpmCalibratorModal({ open, onClose, episode, onApply }) {
  const [file, setFile] = useState(null);
  const [seconds, setSeconds] = useState(0);
  const [state, setState] = useState({ kind: 'idle', text: '' }); // idle | reading | error
  const [drag, setDrag] = useState(false);
  const input = useRef(null);
  const reqId = useRef(0);
  const rootRef = useRef(null);
  const returnFocus = useRef(null);

  const a = useMemo(() => analyzeScript(episode), [episode]);
  const words = a.words;
  const pauses = useMemo(() => episode.blocks.filter((b) => b.kind === 'core' || b.isEnabled !== false).reduce((n, b) => n + (b.pauseSeconds || 0), 0), [episode]);
  const cal = episode.wpmCalibration;

  useEffect(() => {
    if (!open) return undefined;
    returnFocus.current = document.activeElement;
    setFile(null);
    setSeconds(0);
    setState({ kind: 'idle', text: '' });
    const t = setTimeout(() => input.current?.focus(), 0);
    return () => {
      clearTimeout(t);
      returnFocus.current?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  const pick = async (f) => {
    if (!f) return;
    if (!isSupportedAudio(f)) {
      setState({ kind: 'error', text: 'Pick a .mp3, .wav, .m4a or .ogg file.' });
      return;
    }
    const id = ++reqId.current;
    setFile(f);
    setSeconds(0);
    setState({ kind: 'reading', text: 'Reading the audio length...' });
    try {
      const d = await readAudioDuration(f);
      if (id !== reqId.current) return;
      setSeconds(d);
      setState({ kind: 'idle', text: '' });
    } catch (e) {
      if (id !== reqId.current) return;
      setState({ kind: 'error', text: e.message });
    }
  };

  const pace = truePace(words, seconds); // headline: words / audio minutes
  const applied = clampWpm(applicablePace(words, seconds, pauses)); // equals `pace` when the script has no [PAUSE] tags
  const warn = paceWarning(pace);
  const current = calcRuntime(episode.blocks).totalSeconds;
  const ready = words > 0 && seconds > 0 && pace > 0;

  const apply = () => {
    onApply({ wpm: applied, audioSeconds: Math.round(seconds), words, fileName: file?.name || '', calibratedAt: new Date().toISOString() });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={rootRef} role="dialog" aria-modal="true" aria-labelledby="wpm-title" className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[#27272a] bg-[#121215] shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-[#27272a] px-5 py-4">
          <div>
            <h2 id="wpm-title" className="text-lg font-semibold text-zinc-100">Calibrate WPM from Audio</h2>
            <p className="mt-0.5 text-[13px] text-zinc-500">Pick your edited voice-over. VScript reads only its length, in this browser. Nothing is uploaded and no API quota is used.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
            className={`rounded-xl border border-dashed p-4 text-center transition-colors ${drag ? 'border-[#D4A359] bg-[#D4A359]/10' : 'border-[#3f3f46] bg-[#09090b]'}`}
          >
            <input id="wpm-audio-file" name="wpm-audio-file" ref={input} type="file" accept={WPM_ACCEPT} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} className="hidden" aria-label="Voice-over audio file" />
            <button type="button" onClick={() => input.current?.click()} className={BTN_AMBER}>{file ? 'Choose another audio file' : 'Choose audio file'}</button>
            <p className="mt-2 text-[13px] text-zinc-500">.mp3, .wav, .m4a or .ogg, or drop it here</p>
            {file && <p className="mt-2 truncate text-sm text-zinc-300" title={file.name}>{file.name}</p>}
          </div>

          <p role={state.kind === 'error' ? 'alert' : 'status'} aria-live="polite" className={`text-[13px] ${state.kind === 'error' ? 'text-rose-400' : 'text-zinc-400'}`}>{state.text}</p>

          <div className="grid grid-cols-3 gap-2.5">
            <Stat label="Spoken words" value={words.toLocaleString()} sub="enabled Acts" />
            <Stat label="Audio length" value={seconds ? fmtDuration(seconds) : '--:--'} />
            <Stat label="Current estimate" value={words ? formatDuration(current) : '--:--'} sub={cal ? `calibrated ${cal.wpm} WPM` : 'by vocal register'} />
          </div>

          {words === 0 && <p className="rounded-lg border border-[#D4A359]/30 bg-[#D4A359]/5 px-3 py-2 text-sm text-[#D4A359]">This episode has no spoken script yet. Write or structure the 5 Acts first.</p>}

          {ready && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4" aria-live="polite">
              <p className="text-xs font-medium uppercase tracking-wide text-emerald-400">True speaking pace</p>
              <p className="mt-1 text-xl font-semibold text-zinc-50">Actual pace: {pace} WPM across {fmtDuration(seconds)}</p>
              <p className="mt-1 text-[13px] text-zinc-400">{words.toLocaleString()} words ÷ {(seconds / 60).toFixed(2)} minutes. New estimate after applying: about {fmtDuration(seconds)}.</p>
              {pauses > 0 && applied !== pace && (
                <p className="mt-1 text-[13px] text-zinc-400">Your script has {Math.round(pauses)}s of [PAUSE] tags, so the speaking pace without them is {applied} WPM. That is the value applied, so runtime and chapters land on your real audio length.</p>
              )}
              {warn && <p className="mt-2 text-[13px] text-[#D4A359]">{warn}</p>}
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#27272a] px-5 py-3">
          {cal ? (
            <button type="button" onClick={() => { onApply(null); onClose(); }} className={BTN} title="Go back to register-based pacing (Whisper, Soft, Normal, Intense)">Clear calibration</button>
          ) : (
            <span className="text-[13px] text-zinc-500">Applies to all 5 Acts.</span>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={BTN}>Cancel</button>
            <button type="button" onClick={apply} disabled={!ready} className={BTN_AMBER}>{ready ? `Apply ${applied} WPM to Episode` : 'Apply WPM to Episode'}</button>
          </div>
        </footer>
      </div>
    </div>
  );
}

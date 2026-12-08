import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AUDIO_EXT, EXPORT_H, EXPORT_W, IMAGE_TYPES, PREVIEW_H, PREVIEW_W,
  buildCaptionTimeline, createPlayer, decodeAudioFile, downloadBlob, drawVideoFrame, pickRecorderType, renderToFile,
} from '../core/videoMaker.js';
import { loadImage } from '../core/thumbnailCanvas.js';
import { BTN, BTN_AMBER, Panel, Pill } from './ui.jsx';

// TikTok & IG Studio > 9:16 Video Renderer. 100% client-side (Canvas + WebAudio + MediaRecorder), 0 API quota.
// Upload a character image and a voice-over, preview the animated 9:16 frame, then Render & Download Video.
// Props: hook, body (short-form script), estSeconds (fallback length without audio), notify

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const UPLOAD_SHELL = 'mt-1.5 flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#18181D] p-1.5 pr-3 transition-colors hover:border-white/[0.14] focus-within:border-[#F0789E]/55 focus-within:ring-2 focus-within:ring-[#F0789E]/30';
const UPLOAD_TRIGGER = 'vs-spring inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#202027] px-3 py-1.5 text-xs font-semibold text-[#FAFAFA] hover:border-white/[0.2] hover:bg-[#27272F] active:scale-[0.97]';

export default function VideoRenderer({ hook, body, estSeconds, notify }) {
  const ids = { img: useId(), aud: useId() };
  const canvasRef = useRef(null);
  const [image, setImage] = useState(null);
  const [imageName, setImageName] = useState('');
  const [audio, setAudio] = useState(null); // { buffer, duration, name }
  const [playing, setPlaying] = useState(false);
  const [clock, setClock] = useState(0);
  const [rendering, setRendering] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const playerRef = useRef(null);
  const abortRef = useRef(null);
  const imageUrl = useRef('');

  const duration = audio?.duration || Math.max(estSeconds || 0, 15);
  const captions = useMemo(() => buildCaptionTimeline(body, duration), [body, duration]);
  const type = useMemo(() => pickRecorderType(), []);

  // Latest values for the animation loop (so it does not restart on every keystroke).
  const live = useRef({ image, hook, captions, duration });
  useEffect(() => {
    live.current = { image, hook, captions, duration };
  }, [image, hook, captions, duration]);

  const paint = useCallback((t, levels, hookT) => {
    const c = canvasRef.current;
    if (!c) return;
    const { image: im, hook: h, captions: caps, duration: d } = live.current;
    drawVideoFrame(c.getContext('2d'), PREVIEW_W, PREVIEW_H, { t, hookT, image: im, hook: h, captions: caps, levels, duration: d });
  }, []);

  // Still frame whenever the inputs change and nothing is playing (hook visible, first caption shown).
  useEffect(() => {
    if (!playing) paint(0.9, null, 1);
  }, [paint, playing, image, hook, captions, duration]);

  const stop = useCallback(() => {
    playerRef.current?.stop();
    playerRef.current = null;
    setPlaying(false);
    setClock(0);
  }, []);
  useEffect(() => () => { playerRef.current?.stop(); abortRef.current?.abort(); if (imageUrl.current) URL.revokeObjectURL(imageUrl.current); }, []);

  const play = async () => {
    setError('');
    stop();
    let raf = 0;
    let start = performance.now();
    let handle = null;
    const end = () => { cancelAnimationFrame(raf); setPlaying(false); setClock(0); paint(0.9, null, 1); };
    try {
      if (audio) {
        const player = createPlayer(audio.buffer);
        playerRef.current = player;
        handle = await player.play({ audible: true, onEnded: end });
      }
      start = performance.now();
      setPlaying(true);
      const tick = () => {
        const t = handle ? handle.time() : (performance.now() - start) / 1000;
        paint(t, handle ? handle.levels() : null);
        setClock(t);
        if (!handle && t >= live.current.duration) end();
        else raf = requestAnimationFrame(tick);
      };
      tick();
    } catch (e) {
      setError(e.message);
      end();
    }
  };

  const pickImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) { setError('Use a PNG, JPG or WebP image.'); return; }
    try {
      const url = URL.createObjectURL(file);
      const img = await loadImage(url);
      if (imageUrl.current) URL.revokeObjectURL(imageUrl.current);
      imageUrl.current = url;
      setImage(img);
      setImageName(file.name);
      setError('');
    } catch (err) { setError(err.message); }
  };

  const pickAudio = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!(file.type.startsWith('audio/') || AUDIO_EXT.test(file.name))) { setError('Use an .mp3, .wav, .m4a or .ogg file.'); return; }
    try {
      stop();
      const a = await decodeAudioFile(file);
      setAudio({ ...a, name: file.name });
      setError('');
    } catch (err) { setError(err.message); }
  };

  const render = async () => {
    if (!image) { setError('Upload a character image first.'); return; }
    if (!body.trim() && !hook.trim()) { setError('Write or generate the script first so the video has a hook and captions.'); return; }
    stop();
    setError('');
    setRendering(true);
    setProgress(0);
    const ctl = new AbortController();
    abortRef.current = ctl;
    try {
      const { blob, ext } = await renderToFile({ image, hook, body, buffer: audio?.buffer || null, duration, onProgress: setProgress, signal: ctl.signal });
      const slug = (hook || 'short').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'short';
      downloadBlob(blob, `vscript-${slug}.${ext}`);
      notify('ok', `Video rendered (${EXPORT_W}x${EXPORT_H}, .${ext}${audio ? '' : ', no audio'}) and downloaded.`);
    } catch (err) {
      if (err.message !== 'Render cancelled.') setError(err.message);
    } finally {
      setRendering(false);
      abortRef.current = null;
    }
  };

  return (
    <Panel title="9:16 Video Renderer" hint="Runs in your browser. 0 API quota." action={<Pill tone="ok">Canvas + WebAudio</Pill>}>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,17rem)]">
        <div className="min-w-0 space-y-3">
          <div>
            <span className="text-sm font-medium text-zinc-200">Character / cover image <span className="font-normal text-zinc-500">(PNG, JPG, WebP)</span></span>
            <div className={`${UPLOAD_SHELL} ${rendering ? 'opacity-60' : ''}`}>
              <input id={ids.img} name="renderer-cover-image" type="file" accept="image/png,image/jpeg,image/webp" onChange={pickImage} disabled={rendering} className="sr-only" />
              <label htmlFor={ids.img} className={`${UPLOAD_TRIGGER} ${rendering ? 'pointer-events-none text-[#52525B]' : ''}`}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <span>{imageName ? 'Replace image' : 'Upload cover image'}</span>
              </label>
              <span className={`min-w-0 flex-1 truncate text-[13px] ${imageName ? 'text-[#34D399]' : 'text-zinc-500'}`}>
                {imageName || 'No image selected'}
              </span>
            </div>
          </div>
          <div>
            <span className="text-sm font-medium text-zinc-200">Voice-over audio <span className="font-normal text-zinc-500">(.mp3, .wav, .m4a, .ogg)</span></span>
            <div className={`${UPLOAD_SHELL} ${rendering ? 'opacity-60' : ''}`}>
              <input id={ids.aud} name="renderer-vo-audio" type="file" accept="audio/mpeg,audio/wav,audio/mp4,audio/x-m4a,audio/ogg,.mp3,.wav,.m4a,.ogg" onChange={pickAudio} disabled={rendering} className="sr-only" />
              <label htmlFor={ids.aud} className={`${UPLOAD_TRIGGER} ${rendering ? 'pointer-events-none text-[#52525B]' : ''}`}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 18V5l12-2v13" />
                  <circle cx="6" cy="18" r="3" />
                  <circle cx="18" cy="16" r="3" />
                </svg>
                <span>{audio ? 'Replace audio' : 'Upload VO audio'}</span>
              </label>
              <span className={`min-w-0 flex-1 truncate text-[13px] ${audio ? 'text-[#34D399]' : 'text-zinc-500'}`}>
                {audio ? `${audio.name} · ${fmt(audio.duration)}` : `Optional · ${fmt(duration)} silent estimate`}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {playing ? <button type="button" onClick={stop} className={BTN}>Stop preview</button> : <button type="button" onClick={play} disabled={rendering} className={BTN}>Play preview</button>}
            <button type="button" onClick={render} disabled={rendering} className={BTN_AMBER}>{rendering ? 'Rendering...' : 'Render & Download Video'}</button>
            {rendering && <button type="button" onClick={() => abortRef.current?.abort()} className={BTN}>Cancel</button>}
          </div>
          {rendering && (
            <div>
              <div className="h-2.5 overflow-hidden rounded-full bg-[#09090b] ring-1 ring-inset ring-[#27272a]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label="Rendering progress">
                <div className="h-full rounded-full bg-[#F0789E] transition-[width]" style={{ width: `${progress * 100}%` }} />
              </div>
              <p className="mt-1 text-[13px] tabular-nums text-zinc-400">{Math.round(progress * 100)}% · {fmt(progress * duration)} / {fmt(duration)}. Rendering runs in real time, keep this tab open and visible.</p>
            </div>
          )}
          {error && <p role="alert" className="text-[13px] text-rose-300">{error}</p>}
          <ul className="space-y-0.5 text-[13px] text-zinc-500">
            <li>{captions.length} timed captions from the script. [SFX], [PAUSE] and vocal tags are never shown.</li>
            <li>Hook banner shows for the first 3 seconds.</li>
            <li>Output: {EXPORT_W}x{EXPORT_H}, {type ? `.${type.ext}` : 'not supported in this browser'}. {type?.ext === 'webm' && 'This browser records .webm; CapCut and TikTok accept it.'}</li>
          </ul>
        </div>
        <div className="mx-auto w-full max-w-[17rem]">
          <canvas ref={canvasRef} width={PREVIEW_W} height={PREVIEW_H} role="img" aria-label="Animated 9:16 video preview" className="aspect-[9/16] w-full rounded-2xl border-2 border-zinc-700 bg-black" />
          <p className="mt-1 text-center text-xs tabular-nums text-zinc-500">{fmt(clock)} / {fmt(duration)}</p>
        </div>
      </div>
    </Panel>
  );
}

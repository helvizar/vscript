// VScript v1.7.0 - built-in 9:16 vertical video maker. 100% client-side: Canvas + WebAudio + MediaRecorder, 0 API quota.
//   buildCaptionTimeline()  script text -> timed subtitle chunks (cues and vocal tags are never shown)
//   drawVideoFrame()        one frame: vignette, breathing artwork, waveform bars, hook banner, captions
//   createPlayer()          WebAudio playback + AnalyserNode (preview)
//   renderToFile()          real-time canvas.captureStream() + MediaRecorder -> .mp4 / .webm Blob

import { SHORT_WPM } from './shortForm.js';

export const PREVIEW_W = 540;
export const PREVIEW_H = 960;
export const EXPORT_W = 1080;
export const EXPORT_H = 1920;
export const HOOK_SECONDS = 3;
const FONT = '"Segoe UI", "Helvetica Neue", Arial, system-ui, sans-serif';
const BARS = 44;

// ---------------------------------------------------------------------------
// Captions
// ---------------------------------------------------------------------------

/** Spoken text only: no [SFX: ...], [PAUSE Xs] or vocal tags, no (stage directions). */
export const stripDirections = (text) => String(text || '').replace(/\[[^\]]*\]/g, ' ').replace(/\([^)]*\)/g, ' ');

/** Splits a spoken line into chunks of at most `max` words, preferring sentence and comma breaks. */
function chunkWords(line, max = 6) {
  const out = [];
  for (const part of line.split(/(?<=[.!?,;:])\s+/)) {
    const words = part.trim().split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i += max) out.push(words.slice(i, i + max).join(' '));
  }
  return out;
}

/**
 * Timed captions. Time is shared out by word count plus [PAUSE Xs] gaps, then scaled to the real audio length.
 * Returns [{ start, end, text }] in seconds.
 */
export function buildCaptionTimeline(body, duration) {
  const items = [];
  for (const rawLine of String(body || '').split('\n')) {
    const pause = [...rawLine.matchAll(/\[\s*PAUSE\s*([\d.]+)\s*s?\s*\]/gi)].reduce((n, m) => n + (parseFloat(m[1]) || 0), 0);
    const spoken = stripDirections(rawLine).replace(/\s+/g, ' ').trim();
    if (/\p{L}|\p{N}/u.test(spoken)) for (const c of chunkWords(spoken)) items.push({ text: c, weight: c.split(' ').length / (SHORT_WPM / 60) });
    if (pause) items.push({ text: '', weight: pause });
  }
  const total = items.reduce((n, i) => n + i.weight, 0);
  if (!total || !duration) return [];
  const k = duration / total;
  let t = 0;
  const out = [];
  for (const i of items) {
    const len = i.weight * k;
    if (i.text) out.push({ start: t, end: t + len, text: i.text });
    t += len;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function wrap(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth || !line) line = test;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  return lines;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * state: { t (seconds), image, hook, captions, levels (Uint8Array 0-255 | null), duration }
 * Coordinates are authored for 1080x1920 and scaled to W x H.
 */
export function drawVideoFrame(ctx, W, H, { t, hookT = t, image, hook, captions, levels, duration }) {
  const s = W / EXPORT_W;
  ctx.save();
  ctx.scale(s, s);
  const w = EXPORT_W;
  const h = EXPORT_H;
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, w, h);

  // Character artwork: cover-fit, slow breathing zoom and a tiny drift.
  const iw = image?.naturalWidth || image?.width || 0;
  const ih = image?.naturalHeight || image?.height || 0;
  if (image && iw && ih) {
    const breathe = 1.06 + 0.035 * Math.sin(t * 0.7) + 0.012 * Math.min(t / Math.max(duration, 1), 1);
    const sc = Math.max(w / iw, h / ih) * breathe;
    const dx = Math.sin(t * 0.31) * 10;
    const dy = Math.cos(t * 0.23) * 14;
    ctx.drawImage(image, w / 2 - (iw * sc) / 2 + dx, h * 0.46 - (ih * sc) / 2 + dy, iw * sc, ih * sc);
  } else {
    const g = ctx.createRadialGradient(w / 2, h * 0.4, 0, w / 2, h * 0.4, w * 0.8);
    g.addColorStop(0, 'rgba(240,120,158,0.16)');
    g.addColorStop(0.55, 'rgba(24,24,29,0.22)');
    g.addColorStop(1, 'rgba(9,9,11,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#52525b';
    ctx.font = `500 44px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('Upload a character image', w / 2, h * 0.42);
    ctx.textAlign = 'left';
  }

  // Dark vignette: edges plus strong top and bottom fades for text.
  const vig = ctx.createRadialGradient(w / 2, h / 2, h * 0.22, w / 2, h / 2, h * 0.75);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.72)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
  const bottom = ctx.createLinearGradient(0, h * 0.5, 0, h);
  bottom.addColorStop(0, 'rgba(9,9,11,0)');
  bottom.addColorStop(1, 'rgba(9,9,11,0.92)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, h * 0.5, w, h * 0.5);
  const top = ctx.createLinearGradient(0, 0, 0, h * 0.3);
  top.addColorStop(0, 'rgba(9,9,11,0.7)');
  top.addColorStop(1, 'rgba(9,9,11,0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, w, h * 0.3);

  // Audio-reactive waveform bars (mirrored around a centre line). Idle sway when there is no audio signal.
  // Monochrome Pro + Refined Rose gradient (#FAFAFA -> #F0789E).
  const baseY = h * 0.6;
  const gap = 8;
  const bw = (w * 0.78 - gap * (BARS - 1)) / BARS;
  const x0 = w * 0.11;
  const waveGrad = ctx.createLinearGradient(x0, baseY - 162, x0 + w * 0.78, baseY + 162);
  waveGrad.addColorStop(0, '#FAFAFA');
  waveGrad.addColorStop(1, '#F0789E');
  for (let i = 0; i < BARS; i++) {
    const idx = Math.floor((i / BARS) * (levels ? levels.length * 0.6 : 1));
    const live = levels ? levels[idx] / 255 : 0;
    const idle = 0.07 + 0.05 * Math.sin(t * 2 + i * 0.5);
    const v = Math.max(idle, live);
    const bh = 12 + v * 150;
    ctx.globalAlpha = 0.5 + v * 0.5;
    ctx.fillStyle = waveGrad;
    roundRect(ctx, x0 + i * (bw + gap), baseY - bh, bw, bh * 2, bw / 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 3-second hook banner (top), fades out.
  if (hook && hookT < HOOK_SECONDS + 0.4) {
    const a = hookT < HOOK_SECONDS ? Math.min(1, hookT / 0.25) : Math.max(0, 1 - (hookT - HOOK_SECONDS) / 0.4);
    ctx.globalAlpha = a;
    ctx.font = `800 78px ${FONT}`;
    const lines = wrap(ctx, hook.toUpperCase(), w * 0.78).slice(0, 3);
    const lh = 92;
    const bh = lines.length * lh + 64;
    roundRect(ctx, w * 0.06, 150, w * 0.88, bh, 36);
    ctx.fillStyle = 'rgba(9,9,11,0.78)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(240,120,158,0.75)';
    ctx.stroke();
    ctx.fillStyle = '#fafafa';
    ctx.textAlign = 'center';
    lines.forEach((l, i) => ctx.fillText(l, w / 2, 150 + 32 + 70 + i * lh));
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  }

  // Timed subtitle caption (bottom).
  const cap = captions.find((c) => t >= c.start && t < c.end);
  if (cap) {
    ctx.font = `800 70px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    const lines = wrap(ctx, cap.text, w * 0.82).slice(0, 3);
    const lh = 84;
    const y0 = h * 0.8 - ((lines.length - 1) * lh) / 2;
    lines.forEach((l, i) => {
      ctx.lineWidth = 14;
      ctx.strokeStyle = 'rgba(0,0,0,0.9)';
      ctx.strokeText(l, w / 2, y0 + i * lh);
      ctx.fillStyle = '#fafafa';
      ctx.fillText(l, w / 2, y0 + i * lh);
    });
    ctx.textAlign = 'left';
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Audio + player
// ---------------------------------------------------------------------------

export const AUDIO_EXT = /\.(mp3|wav|m4a|ogg)$/i;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/** Decodes a voice-over File. Returns { buffer, duration }. Throws a readable Error. */
export async function decodeAudioFile(file) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) throw new Error('This browser has no WebAudio support.');
  const ctx = new AC();
  try {
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    return { buffer, duration: buffer.duration };
  } catch {
    throw new Error('This audio file could not be decoded. Try .mp3, .wav, .m4a or .ogg.');
  } finally {
    ctx.close?.();
  }
}

/**
 * Playback with an AnalyserNode. play({ audible, record }) starts at 0 and returns { levels(), stream | null, stop() }.
 * audible=false keeps the speakers silent (used while rendering a file).
 */
export function createPlayer(buffer) {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let src = null;
  return {
    async play({ audible = true, record = false, onEnded } = {}) {
      this.stop();
      ctx = new AC();
      if (ctx.state === 'suspended') await ctx.resume();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.75;
      src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(analyser);
      if (audible) analyser.connect(ctx.destination);
      let dest = null;
      if (record) {
        dest = ctx.createMediaStreamDestination();
        analyser.connect(dest);
      }
      const data = new Uint8Array(analyser.frequencyBinCount);
      const startedAt = ctx.currentTime + 0.05;
      src.onended = () => onEnded?.();
      src.start(startedAt);
      return {
        levels: () => { analyser.getByteFrequencyData(data); return data; },
        time: () => Math.max(0, ctx.currentTime - startedAt),
        stream: dest ? dest.stream : null,
      };
    },
    stop() {
      try { if (src) { src.onended = null; src.stop(); } } catch { /* already stopped */ }
      src = null;
      if (ctx) { ctx.close?.(); ctx = null; }
    },
  };
}

// ---------------------------------------------------------------------------
// Render to file
// ---------------------------------------------------------------------------

/** Best supported container: mp4 (Chrome 126+, Safari) first, then webm. */
export function pickRecorderType() {
  if (typeof MediaRecorder === 'undefined') return null;
  const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mime = types.find((t) => MediaRecorder.isTypeSupported(t));
  return mime ? { mime, ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm' } : null;
}

/**
 * Real-time render of the 1080x1920 canvas into a file. It takes as long as the audio (browsers record live).
 * opts: { image, hook, body, buffer | null, duration, onProgress(0-1), signal (AbortSignal) }
 * Returns { blob, ext }. Rejects with Error('Render cancelled.') when aborted.
 */
export async function renderToFile({ image, hook, body, buffer, duration, onProgress, signal }) {
  const type = pickRecorderType();
  if (!type) throw new Error('This browser cannot record video (MediaRecorder). Use a current Chrome, Edge or Safari.');
  const canvas = document.createElement('canvas');
  canvas.width = EXPORT_W;
  canvas.height = EXPORT_H;
  const ctx = canvas.getContext('2d');
  const captions = buildCaptionTimeline(body, duration);
  const player = buffer ? createPlayer(buffer) : null;
  let handle = null;
  let ended = false;

  const stream = canvas.captureStream(30);
  if (player) {
    handle = await player.play({ audible: false, record: true, onEnded: () => { ended = true; } });
    handle.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
  }
  const chunks = [];
  const rec = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 6_000_000 });
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise((resolve) => { rec.onstop = resolve; });
  const t0 = performance.now();
  rec.start(250);

  await new Promise((resolve, reject) => {
    const tick = () => {
      if (signal?.aborted) { reject(new Error('Render cancelled.')); return; }
      const t = handle ? handle.time() : (performance.now() - t0) / 1000;
      drawVideoFrame(ctx, EXPORT_W, EXPORT_H, { t, image, hook, captions, levels: handle ? handle.levels() : null, duration });
      onProgress?.(Math.min(1, t / duration));
      if (t >= duration || ended) resolve();
      else requestAnimationFrame(tick);
    };
    tick();
  }).catch((e) => { player?.stop(); if (rec.state !== 'inactive') rec.stop(); throw e; });

  await new Promise((r) => setTimeout(r, 300)); // let the last frames reach the recorder
  rec.stop();
  await done;
  player?.stop();
  stream.getTracks().forEach((tr) => tr.stop());
  return { blob: new Blob(chunks, { type: type.mime.split(';')[0] }), ext: type.ext };
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

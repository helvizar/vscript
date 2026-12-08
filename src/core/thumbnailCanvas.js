// VScript v1.7.0 - 16:9 thumbnail compositor. ONE draw function feeds the live preview and the 1280x720 PNG download,
// so the file is exactly what the preview shows.
// Layers, back to front: dark base + warm glow, character art (right side, zoom + position), left-to-right dark fade
// for text legibility, then Top tag pill, Main hook (left 56%), Bottom tag.

export const THUMB_W = 1280;
export const THUMB_H = 720;
export const DEFAULT_THUMB_ART = Object.freeze({ zoom: 1, x: 0, y: 0 });
const FONT = '"Segoe UI", "Helvetica Neue", Arial, system-ui, sans-serif';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Greedy word wrap for the current ctx.font. */
export function wrapLines(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth || !line) line = test;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Draws the thumbnail at any size (coordinates are authored for 1280x720 and scaled).
 * state: { thumbnail: { topTag, mainHook, bottomTag }, image: CanvasImageSource | null, art: { zoom, x, y } }
 */
export function drawThumbnail(ctx, W, H, { thumbnail, image, art }) {
  const s = W / THUMB_W;
  ctx.save();
  ctx.scale(s, s);
  const w = THUMB_W;
  const h = THUMB_H;

  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(w * 0.78, h * 0.5, 0, w * 0.78, h * 0.5, w * 0.5);
  glow.addColorStop(0, 'rgba(240,120,158,0.16)');
  glow.addColorStop(1, 'rgba(240,120,158,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Character art on the right: fit to height, then zoom and offset (percent of the canvas).
  const iw = image?.naturalWidth || image?.width || 0;
  const ih = image?.naturalHeight || image?.height || 0;
  if (image && iw && ih) {
    const base = h / ih;
    const sc = base * (art?.zoom || 1);
    const cx = w * 0.72 + ((art?.x || 0) / 100) * w;
    const cy = h * 0.5 + ((art?.y || 0) / 100) * h;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.drawImage(image, cx - (iw * sc) / 2, cy - (ih * sc) / 2, iw * sc, ih * sc);
    ctx.restore();
  } else {
    ctx.fillStyle = '#27272a';
    ctx.font = `500 26px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('Character space', w * 0.78, h * 0.5);
    ctx.textAlign = 'left';
  }

  // Text legibility: dark fade from the left edge to about 62% of the width.
  const fade = ctx.createLinearGradient(0, 0, w * 0.62, 0);
  fade.addColorStop(0, 'rgba(9,9,11,0.88)');
  fade.addColorStop(0.7, 'rgba(9,9,11,0.5)');
  fade.addColorStop(1, 'rgba(9,9,11,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);

  const pad = 77; // 6% of the width
  const textW = w * 0.56 - pad;
  ctx.textBaseline = 'alphabetic';

  // Top tag pill (Monochrome Pro + Refined Rose, 0 yellow/amber)
  const top = thumbnail?.topTag?.trim();
  ctx.font = `700 38px ${FONT}`;
  const label = top || 'Genre / POV';
  const pw = ctx.measureText(label).width + 56;
  roundRect(ctx, pad, pad, pw, 66, 33);
  ctx.fillStyle = top ? '#F0789E' : 'rgba(39,39,42,0.65)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = top ? 'rgba(250,250,250,0.22)' : '#3f3f46';
  ctx.stroke();
  ctx.fillStyle = top ? '#09090B' : '#71717a';
  ctx.fillText(label, pad + 28, pad + 46);

  // Main hook: largest size (up to 112px) that fits in 4 lines inside the left block.
  const hook = thumbnail?.mainHook?.trim();
  const text = hook || 'Your hook goes here';
  let size = 112;
  let lines = [];
  for (; size >= 48; size -= 4) {
    ctx.font = `800 ${size}px ${FONT}`;
    lines = wrapLines(ctx, text, textW);
    if (lines.length <= 4 && lines.every((l) => ctx.measureText(l).width <= textW)) break;
  }
  const lh = size * 1.06;
  const blockH = lines.length * lh;
  const startY = h / 2 - blockH / 2 + size * 0.82;
  ctx.font = `800 ${size}px ${FONT}`;
  ctx.lineJoin = 'round';
  lines.forEach((l, i) => {
    const y = startY + i * lh;
    if (hook) {
      ctx.lineWidth = Math.max(6, size * 0.09);
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(l, pad, y);
    }
    ctx.fillStyle = hook ? '#fafafa' : '#3f3f46';
    ctx.fillText(l, pad, y);
  });

  // Bottom tag
  const bottom = thumbnail?.bottomTag?.trim();
  ctx.font = `500 34px ${FONT}`;
  ctx.fillStyle = bottom ? '#d4d4d8' : '#3f3f46';
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur = bottom ? 8 : 0;
  ctx.fillText(bottom || '- [Mood] [Ending] -', pad, h - pad + 6);
  ctx.restore();
}

/** Loads a data URL into an HTMLImageElement. Rejects with a readable Error (HEIC and broken files fail here). */
export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This image could not be decoded. Use PNG, JPG or WebP.'));
    img.src = src;
  });
}

/** Renders the exact composition on an offscreen 1280x720 canvas and downloads it as a PNG. */
export async function downloadThumbnailPng(state, fileBase = 'thumbnail') {
  const canvas = document.createElement('canvas');
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  drawThumbnail(canvas.getContext('2d'), THUMB_W, THUMB_H, state);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The browser could not create the PNG.');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${String(fileBase).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'thumbnail'}-thumbnail.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

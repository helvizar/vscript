// VScript v1.7.0 - AI Image-to-Video Motion Prompt generator (Kling, Runway, Veo, Grok).
// 1-click local preset builder (0 quota) + optional Gemini polish (see geminiService.polishMotionPrompt).
// Every prompt is passed through enforceDioPrompts(), so Dio's visual canon is locked in code, not by trust.

import { DIO_ACCESSORY_PROMPT, EAR_BAN_TAGS, enforceDioPrompts } from './dioCanon.js';

export const MOTION_MOODS = Object.freeze([
  {
    id: 'teasing', label: 'Teasing',
    action: 'a slow, playful half-smile grows on his lips, one eyebrow lifts, he tilts his head slightly and leans a little toward the camera as if teasing the viewer',
    camera: 'slow push-in from medium close-up to close-up, shallow depth of field, steady handheld feel',
    light: 'warm key light from the left, soft rim light, cozy bedroom shadows',
    feel: 'confident, mischievous, intimate',
  },
  {
    id: 'comforting', label: 'Comforting',
    action: 'he exhales slowly, his shoulders relax, his eyes soften and he gives a small gentle nod, one hand lifting slightly toward the camera in a reassuring gesture',
    camera: 'very slow, almost still push-in at eye level, soft focus on the background',
    light: 'warm amber lamp glow, low contrast, soft bokeh highlights',
    feel: 'calm, protective, tender',
  },
  {
    id: 'late-night call', label: 'Late-night call',
    action: 'he glances at a phone glow off-screen, then looks into the camera and speaks quietly, with tiny head movements, slow blinks and a faint tired smile',
    camera: 'static close-up with a barely noticeable slow drift, shallow depth of field',
    light: 'dim room, cool blue phone glow on his face mixed with a warm lamp in the back, subtle film grain',
    feel: 'quiet, sleepy, close, 2 AM',
  },
  {
    id: 'jealous', label: 'Jealous',
    action: 'his gaze flicks away and back to the camera, his jaw tightens slightly, he looks down for a second and then up with a held, intense stare, then a small controlled breath out',
    camera: 'slow push-in with a slight low angle, shallow depth of field',
    light: 'moody side light, deeper shadows, a thin cool rim light on the hair',
    feel: 'restrained, possessive, simmering',
  },
]);

export const MOTION_TOOLS = Object.freeze([
  { id: 'kling', label: 'Kling', note: 'Paste the prompt, set 9:16, 5s, high quality. Put the negative prompt in the negative field.' },
  { id: 'runway', label: 'Runway', note: 'Image to Video, 9:16, 5s. Runway has no negative field: the avoid list is appended to the prompt.' },
  { id: 'veo', label: 'Veo', note: 'Upload the image as the first frame, 9:16, 8s. Veo reads the avoid list from the prompt text.' },
  { id: 'grok', label: 'Grok', note: 'Image to video, 9:16. Keep the prompt as is; the avoid list is appended.' },
]);

const CANON_LOCK = `Keep the character identical to the reference image: Dio Vesper, slicked-back dusty pink hair with dark grown-out roots, a subtle slit in the right eyebrow, icy-blue eyes, clear skin with no moles, ${DIO_ACCESSORY_PROMPT}. No dangling or hoop earrings. He is speaking softly to the viewer and never sings.`;
const NEGATIVE = ['singing', 'singing mouth', 'lip-sync singing', 'moles', 'face morphing', 'identity change', 'extra fingers', 'text', 'watermark', 'logo', 'flicker', 'fast cuts', ...EAR_BAN_TAGS];

export const moodOf = (id) => MOTION_MOODS.find((m) => m.id === id) || MOTION_MOODS[0];
export const toolOf = (id) => MOTION_TOOLS.find((t) => t.id === id) || MOTION_TOOLS[0];

/** Local preset prompt. Returns { positive, negative, note } (English). */
export function buildMotionPrompt({ mood = 'teasing', tool = 'kling', scene = '' }) {
  const m = moodOf(mood);
  const t = toolOf(tool);
  const positive = [
    `Image-to-video, vertical 9:16, 5 seconds. Subtle, realistic motion of the character from the reference image: ${m.action}.`,
    `Camera: ${m.camera}.`,
    `Lighting: ${m.light}. Mood: ${m.feel}.`,
    scene.trim() ? `Scene hint: ${scene.trim().slice(0, 200)}.` : '',
    'Natural breathing, soft blinking, gentle hair and fabric movement. Cinematic, high detail, stable face and anatomy, no sudden movement.',
    CANON_LOCK,
  ].filter(Boolean).join(' ');
  return finish(lockProse(positive), lockNegative(NEGATIVE.join(', ')), t);
}

/** Tools without a negative field get the avoid list appended to the prompt. */
export function finish(positive, negative, tool) {
  const t = typeof tool === 'string' ? toolOf(tool) : tool;
  const inline = t.id !== 'kling';
  return { positive: inline ? `${positive} Avoid: ${negative}.` : positive, negative: inline ? '' : negative, note: t.note, tool: t.id };
}

/** Prose prompts are not comma tags, so the canon lock works per sentence: banned ear jewelry sentences go, missing canon is appended. */
export function lockProse(text) {
  const sentences = String(text || '').split(/(?<=[.!?])\s+/).filter((x) => x.trim());
  const kept = sentences.filter((x) => !(/\b(dangling|hoop)\s+(?:ear\s*)?rings?\b|\b(dangling|hoop)\s+earrings?\b|flashy ear jewelry/i.test(x) && !/^\s*(no|never|without|avoid)\b/i.test(x)));
  const joined = kept.join(' ');
  const hasCanon = /tiny black dot stud/i.test(joined) && /silver rings?/i.test(joined) && /necklace/i.test(joined) && /never sings|no singing/i.test(joined);
  return hasCanon ? joined : `${joined} ${CANON_LOCK}`.trim();
}

/** Negative list: Dio's ban tags and the singing / identity tags are always present. */
export function lockNegative(negative) {
  const merged = [...new Set([...String(negative || '').split(',').map((x) => x.trim()).filter(Boolean), ...NEGATIVE])].join(', ');
  return enforceDioPrompts('', merged).negativePrompt;
}

/** Apply the canon lock to AI or pasted output. Same shape as buildMotionPrompt. */
export function lockMotionPrompt({ positive, negative }, tool = 'kling') {
  return finish(lockProse(positive), lockNegative(negative), tool);
}

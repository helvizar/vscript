// VScript - Polish Phase helpers. Pure: one phase in, one phase out. No network, no storage.
// The AI sees ONE phase (not the whole script), so a polish costs one request.

import { ACT_LABELS } from './reviewEngine.js';

const SYSTEM = `You are the script editor inside VScript, a creator studio for voice-acted M4F roleplay and ASMR YouTube episodes in natural Bahasa Indonesia. Reply with ONLY valid JSON. No markdown, no commentary.`;

/** mode: 'polish' (same length, better flow) | 'expand' (about +25% spoken words). */
export function buildPolishPrompt({ act, text, mode = 'polish', pronounRegister = 'aku - kamu', loreText = '', seriesContext = '', rulesBlock = '', includeSystem = false }) {
  const label = ACT_LABELS[act - 1] || `Act ${act}`;
  return [
    includeSystem ? `${SYSTEM}\n` : '',
    mode === 'expand'
      ? `Expand ONLY this phase (${label}) by about 25% spoken words: add intimate detail, small reactions and breathing room. Keep every existing line's meaning.`
      : `Polish ONLY this phase (${label}): smoother spoken Indonesian, natural rhythm, warmer and more intimate. Keep the story beats and about the same length.`,
    '',
    `RULES`,
    `- Pronouns: ${pronounRegister}. Address the listener individually as "kamu", never as a crowd.`,
    `- Keep every [SFX: ...] and [PAUSE Xs] cue. You may add a few where the scene needs them. Cues stay in square brackets on the same line as the dialogue they belong to.`,
    `- No HTML tags, no markdown, no stage text outside [brackets].`,
    `- One spoken line per row. Do not change the Act's role in the story. Do not add spoilers from other Acts.`,
    loreText ? `\nCHANNEL CANON\n${loreText}` : '',
    seriesContext ? `\n${seriesContext}` : '',
    rulesBlock ? `\n${rulesBlock}` : '',
    '',
    `PHASE TEXT`,
    text,
    '',
    `Return ONE JSON object: {"text": "the full rewritten phase, rows separated by \\n"}`,
  ]
    .filter((x) => x !== '')
    .join('\n');
}

/** JSON (object, string or fenced text) -> clean phase text, or '' when unusable. */
export function parsePolishJson(input) {
  let j = input;
  if (typeof input === 'string') {
    const t = input.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
    try {
      j = JSON.parse(t);
    } catch {
      return '';
    }
  }
  const text = j && typeof j.text === 'string' ? j.text : '';
  return text
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/\r\n/g, '\n')
    .trim();
}

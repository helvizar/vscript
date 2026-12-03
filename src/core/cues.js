// VScript v1.6.0 - vocal register cue tags: [DEEP] [WARM] [WHISPER] [SOFT] [LOW VOICE].
// They are direction cues, never spoken: countSpokenWords() already drops every [bracket] group,
// and the Production Sheet skips them (they are not SFX).

export const VOCAL_CUES = Object.freeze([
  { key: 'DEEP', tag: '[DEEP]', hex: '#0ea5e9', hint: 'Low, grounded, firm' },
  { key: 'WARM', tag: '[WARM]', hex: '#f59e0b', hint: 'Warm, caring, smiling' },
  { key: 'WHISPER', tag: '[WHISPER]', hex: '#8b5cf6', hint: 'Close to the mic' },
  { key: 'SOFT', tag: '[SOFT]', hex: '#10b981', hint: 'Gentle, relaxed' },
  { key: 'LOW VOICE', tag: '[LOW VOICE]', hex: '#6366f1', hint: 'Quiet and low' },
]);

export const PACING_CUES = Object.freeze([
  ['[PAUSE 1.5s]', '[PAUSE 1.5s]', 0],
  ['[PAUSE 2s]', '[PAUSE 2s]', 0],
  ['[PAUSE 3s]', '[PAUSE 3s]', 0],
  ['[SFX: ]', '[SFX: ]', 1],
]);

const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();

/** "[WARM]" or "warm" or "low voice" -> { key, hex } | null. */
export function vocalCueOf(inner) {
  const t = norm(String(inner || '').replace(/^\[|\]$/g, ''));
  return VOCAL_CUES.find((c) => c.key === t) || null;
}

export const isVocalCue = (inner) => vocalCueOf(inner) !== null;

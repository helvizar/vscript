import { PRONOUN_REGISTERS, normalizePhases, phasesFromBlocks, countSpokenWords } from './schema.js';
import { checkScriptCompliance, withPhaseTitles } from './scriptStructurer.js';
import { autoFixRetention, calcRuntime, canAutoFixRetention, diagnoseRetention, isInCut } from './retentionEngine.js';
import { stripSpeakerTags } from './speakers.js';

export { autoFixRetention, canAutoFixRetention, diagnoseRetention };

// Live Script HUD numbers. Pure and cheap: runs on every edit, no API call.

const dialogOf = (text) => stripSpeakerTags(String(text || '')).replace(/<[^>]+>/g, ' ').replace(/\[[^\]]*\]/g, ' ').replace(/\([^)]*\)/g, ' ');

const PRONOUNS = {
  casual: /\b(aku|kamu)\b/gi,
  street: /\b(gue|gua|lu|lo|loe)\b/gi,
  formal: /\b(saya|anda)\b/gi,
};

/** 'casual' | 'street' | 'formal' for a register label such as "aku - kamu". */
export const registerFamily = (reg) => (/gue|lu|lo/i.test(reg) ? 'street' : /saya|anda/i.test(reg) ? 'formal' : 'casual');

/**
 * Returns { words, seconds, flags, stiff, banned, canon, pronoun: { family, counts, mismatches } }.
 * extraIssues are audit flags the AI returned; live flags win on duplicates.
 */
export function analyzeScript(episode, extraIssues = []) {
  const live = checkScriptCompliance(
    withPhaseTitles(normalizePhases(phasesFromBlocks(episode.blocks, episode.phases))),
    { pronounRegister: episode.pronounRegister }
  );
  const key = (i) => `${i.phaseKey}|${i.lineNumber}|${String(i.match).toLowerCase()}`;
  const seen = new Set(live.map(key));
  const flags = [...live, ...extraIssues.filter((i) => !seen.has(key(i)))];

  const text = episode.blocks.filter(isInCut).map((b) => dialogOf(b.text)).join('\n');
  const counts = { casual: 0, street: 0, formal: 0 };
  for (const fam of Object.keys(PRONOUNS)) counts[fam] = (text.match(PRONOUNS[fam]) || []).length;
  const family = registerFamily(episode.pronounRegister || PRONOUN_REGISTERS[0]);
  const mismatches = Object.keys(counts).filter((f) => f !== family).reduce((s, f) => s + counts[f], 0);

  return {
    words: countSpokenWords(text),
    seconds: calcRuntime(episode.blocks).totalSeconds,
    flags,
    stiff: flags.filter((f) => f.type === 'stiff'),
    banned: flags.filter((f) => f.type === 'banned'),
    canon: flags.filter((f) => f.type === 'canon'),
    pronoun: { family, counts, mismatches },
  };
}

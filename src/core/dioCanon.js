// VScript - Dio Vesper visual canon (v1.5.0). One source of truth for the ear stud, silver rings and the
// banned ear-jewelry tags. Pure: no imports, so schema.js, loreStore.js and the AI services can all use it.
//
//   Ears:   ONE single tiny black dot stud piercing on the earlobe. Nothing else.
//   Hands:  minimalist silver rings.
//   Neck:   thin silver chain necklace.
//   Banned: dangling earrings, hoop earrings, flashy ear jewelry.

export const DIO_EAR_STUD = 'single tiny black dot stud piercing on the earlobe';
export const DIO_RINGS = 'minimalist silver rings';
export const DIO_NECKLACE = 'thin silver chain necklace';
export const EAR_BAN_TAGS = Object.freeze(['dangling earrings', 'hoop earrings', 'flashy ear jewelry']);

/** Positive English prompt fragment for every image prompt of Dio. */
export const DIO_ACCESSORY_PROMPT = `${DIO_EAR_STUD}, ${DIO_NECKLACE}, ${DIO_RINGS}`;

// Old (v1.4.0 and earlier) tags. They are removed from negative prompts and replaced by EAR_BAN_TAGS.
const LEGACY_NEGATIVE_TAG = /^(?:no\s+)?(?:earrings?|ear\s*piercings?|piercings?|facial\s*piercings?|ear\s*studs?|ear\s*cuffs?|bare\s*ears|plain\s*ears)$/i;

// Anything that describes banned ear jewelry. A phrase that also says "stud" is the canonical stud and stays.
const BANNED_EAR_PHRASE = /\b(?:dangling|hoops?|flashy|ear\s*cuffs?|earrings?|ear\s*piercings?|piercings?|jhumka|chandelier)\b/i;
const HAS_STUD = /\bstud\b/i;

const splitTags = (s) =>
  String(s || '')
    .split(/[,\n]/)
    .map((t) => t.trim())
    .filter(Boolean);
const hasTag = (list, tag) => list.some((t) => t.toLowerCase() === tag.toLowerCase());

/**
 * Canon beats the AI. Positive prompt: drops phrases that describe banned ear jewelry, then makes sure the stud,
 * the silver chain and the silver rings are present. Negative prompt: removes the old "earrings / ear piercings"
 * tags and makes sure the 3 ban tags are present.
 * Returns { positivePrompt, negativePrompt, changes: string[] } (changes are short English notes for the UI).
 */
export function enforceDioPrompts(positivePrompt, negativePrompt) {
  const changes = [];
  const pos = splitTags(positivePrompt).filter((p) => {
    const bad = BANNED_EAR_PHRASE.test(p) && !HAS_STUD.test(p);
    if (bad) changes.push(`Removed "${p}" from the positive prompt (banned ear jewelry).`);
    return !bad;
  });
  const joinedPos = pos.join(', ');
  if (!HAS_STUD.test(joinedPos)) {
    pos.push(DIO_EAR_STUD);
    changes.push('Added the canonical ear stud to the positive prompt.');
  }
  if (!/\bsilver\s+rings?\b/i.test(pos.join(', '))) {
    pos.push(DIO_RINGS);
    changes.push('Added minimalist silver rings to the positive prompt.');
  }
  if (!/\bnecklace\b/i.test(pos.join(', '))) pos.push(DIO_NECKLACE);

  let neg = splitTags(negativePrompt).filter((t) => !LEGACY_NEGATIVE_TAG.test(t));
  const missing = EAR_BAN_TAGS.filter((t) => !hasTag(neg, t));
  if (missing.length) changes.push(`Added ${missing.join(', ')} to the negative prompt.`);
  neg = [...neg, ...missing];
  return { positivePrompt: pos.join(', '), negativePrompt: neg.join(', '), changes };
}

/**
 * Checklist status for the Packaging & Canon checklist.
 * Returns [tone, detail] where tone is 'idle' | 'ok' | 'warn' | 'bad'.
 */
export function checkDioPrompts(positivePrompt, negativePrompt) {
  const pos = String(positivePrompt || '');
  const negList = splitTags(negativePrompt);
  const badInPositive = splitTags(pos).find((p) => BANNED_EAR_PHRASE.test(p) && !HAS_STUD.test(p));
  if (badInPositive) return ['bad', `Positive prompt has "${badInPositive}". Canon allows only one tiny black dot stud.`];
  const missingBan = EAR_BAN_TAGS.filter((t) => !hasTag(negList, t));
  if (missingBan.length) return ['warn', `Negative prompt needs: ${missingBan.join(', ')}`];
  if (!HAS_STUD.test(pos)) return ['warn', 'Positive prompt needs the single tiny black dot stud on the earlobe'];
  if (!/\bsilver\s+rings?\b/i.test(pos)) return ['warn', 'Positive prompt needs minimalist silver rings'];
  return ['ok', 'Single black dot stud + silver rings in the positive prompt, 3 ear bans in the negative'];
}

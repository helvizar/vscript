// VScript V3 - coach. Three layers:
//   buildCoachReport(episode)  (V2.1) rule-based, instant, works offline, no API key.
//   runAiCoach(episode)        (V2.1) the same report plus Gemini's comment/retention analysis when data exists.
//   auditEpisodeV3(episode, loreRules)  (V3) zero-API lore, language and contextual linter for the 5-phase script
//                                       and release package. Pure and synchronous: safe to call on every keystroke.
// The report only suggests. `action` objects tell the UI what a one-click fix would do;
// nothing here changes the episode.

import {
  PHASE_DEFINITIONS,
  SHORT_RUNTIME_SECONDS,
  countSpokenWords,
  countWords,
  normalizeEpisode,
  resolveRegister,
} from './schema.js';
import { analyzeRetention, calcRuntime, formatDuration, planCut, registerBreakdown } from './retentionEngine.js';
import { analyzeCommentsAndRetention } from './geminiService.js';

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2, good: 3 };
const TARGET_FOR_FILL_SECONDS = 660; // aim for ~11 min when filling a short episode

const item = (id, severity, area, title, detail, action = null) => ({ id, severity, area, title, detail, action });

// ---------------------------------------------------------------------------
// Rule groups
// ---------------------------------------------------------------------------

function runtimeItems(episode, runtime) {
  const items = [];
  if (runtime.isUnderTen) {
    const plan = planCut(episode.blocks, TARGET_FOR_FILL_SECONDS);
    if (plan.totalSeconds >= SHORT_RUNTIME_SECONDS) {
      items.push(
        item(
          'runtime-short-fill',
          'medium',
          'runtime',
          'Episode is under 10 minutes',
          `Runtime is ${formatDuration(runtime.totalSeconds)}. Enabling ${plan.enabledIds.length} expansion(s) brings it to ${formatDuration(plan.totalSeconds)}.`,
          { type: 'applyCut', enabledIds: plan.enabledIds }
        )
      );
    } else {
      items.push(
        item(
          'runtime-short-generate',
          'medium',
          'runtime',
          'Episode is under 10 minutes and has too few expansions',
          `Runtime is ${formatDuration(runtime.totalSeconds)}. Even with every expansion on it reaches only ${formatDuration(runtime.longSeconds)}. Generate more Expansion Modules.`,
          { type: 'generateExpansions' }
        )
      );
    }
  } else if (runtime.status === 'long') {
    items.push(
      item(
        'runtime-long',
        'low',
        'runtime',
        'Episode is over 15 minutes',
        `Runtime is ${formatDuration(runtime.totalSeconds)}. Fine for comfort content; if retention drops, turn off expansions to shorten it.`
      )
    );
  }
  return items;
}

function retentionItems(episode, analysis) {
  const items = [];
  const { hook, average, steepest } = analysis;

  if (hook.status === 'weak') {
    items.push(
      item(
        'hook-weak',
        'high',
        'retention',
        'Viewers leave in the first 30 seconds',
        `Only ${Math.round(hook.ratio * 100)}% are still watching at ~30s. Open with the strongest line or the first interaction, and shorten any setup before it.`
      )
    );
  } else if (hook.status === 'ok') {
    items.push(
      item('hook-ok', 'low', 'retention', 'Hook is acceptable', `${Math.round(hook.ratio * 100)}% are still watching at ~30s. A tighter opening can push this above 80%.`)
    );
  }

  if (average.status === 'weak') {
    items.push(
      item('avg-weak', 'high', 'retention', 'Low average view percentage', `Viewers watch ${Math.round(average.percent)}% of the video on average. Check pacing in the middle Acts.`)
    );
  }

  if (steepest && steepest.dropPoints >= 8) {
    const isExpansion = steepest.kind === 'expansion';
    items.push(
      item(
        'steepest-drop',
        steepest.dropPoints >= 15 ? 'high' : 'medium',
        'retention',
        `Biggest drop-off: "${steepest.title || `Act ${steepest.act} block`}"`,
        `The audience falls by ${Math.round(steepest.dropPoints)} points here (${steepest.register}, ${formatDuration(steepest.seconds)}). ` +
          (isExpansion
            ? 'It is an Expansion: turn it off or shorten it.'
            : 'It is Core: tighten the lines or change the vocal energy.'),
        isExpansion ? { type: 'disableBlock', blockId: steepest.id } : { type: 'focusBlock', blockId: steepest.id }
      )
    );
  }
  return items;
}

function pacingItems(episode) {
  const breakdown = registerBreakdown(episode.blocks);
  const top = breakdown[0];
  if (episode.blocks.length >= 3 && top && top.share > 0.7) {
    return [
      item(
        'register-monotone',
        'low',
        'pacing',
        'One vocal register dominates',
        `${Math.round(top.share * 100)}% of the runtime is "${top.register}". Mixing in another register (for example a playful or whisper beat) keeps long episodes from feeling flat.`
      ),
    ];
  }
  return [];
}

function thumbnailItems(episode, analysis) {
  const items = [];
  const { topTag, mainHook, bottomTag } = episode.thumbnail;

  const missing = [!topTag && 'topTag', !mainHook && 'mainHook', !bottomTag && 'bottomTag'].filter(Boolean);
  if (missing.length) {
    items.push(
      item('thumb-missing', 'medium', 'thumbnail', 'Thumbnail text is incomplete', `Empty layer(s): ${missing.join(', ')}.`, { type: 'generateThumbnail' })
    );
  }
  if (mainHook && (countWords(mainHook) > 6 || mainHook.length > 40)) {
    items.push(
      item('thumb-long-hook', 'low', 'thumbnail', 'Main hook is long', 'Keep mainHook to about 6 words or 40 characters so it stays readable at small sizes.')
    );
  }
  if (analysis.ctr.status === 'weak') {
    items.push(
      item('ctr-weak', 'high', 'thumbnail', 'Low click-through rate', `CTR is ${analysis.ctr.percent}%. Test a shorter mainHook and a title that promises the same feeling as the thumbnail.`, { type: 'generateThumbnail' })
    );
  }
  return items;
}

function seoItems(episode) {
  const items = [];
  const title = episode.title;
  if (title.length > 70) {
    items.push(item('title-long', 'low', 'seo', 'Title may be cut off in search', `The title has ${title.length} characters. Aim for 70 or fewer.`));
  }
  if (countWords(episode.description) < 50) {
    items.push(item('desc-short', 'low', 'seo', 'Description is short', 'Write at least 50 words. Put the main keywords in the first two lines.'));
  }
  if (episode.tags.length < 8) {
    items.push(item('tags-few', 'low', 'seo', 'Few tags', `Only ${episode.tags.length} tag(s). Add 8 or more.`));
  }

  // YouTube only shows chapters when there are 3+, the first is 0:00, and each lasts 10s or more.
  const ch = episode.chapters;
  const validChapters =
    ch.length >= 3 && ch[0].seconds === 0 && ch.every((c, i) => i === 0 || c.seconds - ch[i - 1].seconds >= 10);
  if (!validChapters) {
    items.push(
      item('chapters-invalid', 'medium', 'seo', 'Chapters will not show on YouTube', 'YouTube needs at least 3 chapters, the first at 00:00, each at least 10 seconds long.', { type: 'rebuildChapters' })
    );
  }
  return items;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Rule-based report. Returns { items (most urgent first), runtime, retention }. */
export function buildCoachReport(episode) {
  const runtime = calcRuntime(episode.blocks);
  const retention = analyzeRetention(episode);

  const items = [
    ...runtimeItems(episode, runtime),
    ...retentionItems(episode, retention),
    ...pacingItems(episode),
    ...thumbnailItems(episode, retention),
    ...seoItems(episode),
  ].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  if (!items.length) {
    items.push(item('all-good', 'good', 'overall', 'No issues found', 'Runtime, thumbnail, SEO and available retention data all look fine.'));
  }
  return { items, runtime, retention };
}

/**
 * Rule-based report plus Gemini analysis of synced comments and retention.
 * `analysis` is null when the episode has no synced data. Otherwise it is the result of
 * geminiService.analyzeCommentsAndRetention, which falls back offline by itself.
 * options: { apiKey?, model? } passed to geminiService.
 */
export async function runAiCoach(episode, options = {}) {
  const report = buildCoachReport(episode);
  const { topComments, durationSec } = episode.youtube;
  const m = episode.metrics;

  const hasData = topComments.length > 0 || m.retentionCurve.length > 0 || m.averageViewPercentage !== null;
  if (!hasData) return { report, analysis: null };

  const analysis = await analyzeCommentsAndRetention(
    {
      comments: topComments,
      retention: {
        averageViewDuration: m.averageViewDuration,
        averageViewPercentage: m.averageViewPercentage,
        audienceWatchRatio30s: m.audienceWatchRatio30s,
        curve: m.retentionCurve,
      },
      videoTitle: episode.title,
      durationSec,
    },
    options
  );
  return { report, analysis };
}

// ===========================================================================
// V3: Zero-API Live Lore, Language & Contextual Linter
// ===========================================================================
// Everything below is pure: no network, no storage, no mutation of the episode.
// All messages are English. The words it hunts for are Bahasa Indonesia (the language of the scripts).

export const V3_RUNTIME_RANGE_SECONDS = Object.freeze([720, 840]); // 12.0 - 14.0 minutes
export const V3_PHASE_LINE_RANGE = Object.freeze([15, 20]);

const MIN_RUNTIME = V3_RUNTIME_RANGE_SECONDS[0];
const MAX_RUNTIME = V3_RUNTIME_RANGE_SECONDS[1];
const [MIN_PHASE_LINES, MAX_PHASE_LINES] = V3_PHASE_LINE_RANGE;

const PILLAR_DRAMA = 'Boyfriend POV: Drama';
const PILLAR_SLEEP = 'Nemenin Kamu Tidur';
const SCENE_DOMESTIC = 'Indonesian Domestic / Rumah / Kost';

// Score cost per issue. Soft notes (phase balance) cost little.
const SCORE_COST = { error: 10, warning: 3 };
const SOFT_CATEGORIES = new Set(['phase-balance']);

// --- text helpers ----------------------------------------------------------

const L = '\\p{L}'; // unicode letter, so "e" with diacritics never splits a word
const wordRe = (alternatives, flags = 'iu') => new RegExp(`(?<!${L})(?:${alternatives})(?!${L})`, flags);

/** Spoken text only: [cues] and (stage directions) removed. */
const spokenText = (t) =>
  String(t || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const firstWords = (text, n) => (String(text || '').match(/\S+/g) || []).slice(0, n).join(' ');

// --- rule data -------------------------------------------------------------

const POETIC_CLICHES = [
  { word: 'kalut', re: wordRe('kalut|kekalutan') },
  { word: 'topang', re: wordRe('topang|topangan|menopang|penopang|ditopang') },
  { word: 'sendu', re: wordRe('sendu|kesenduan') },
  { word: 'merengkuh', re: wordRe('merengkuh|rengkuh|rengkuhan|direngkuh|kurengkuh') },
  { word: 'nestapa', re: wordRe('nestapa') },
  { word: 'sembilu', re: wordRe('sembilu') },
  { word: 'pilu', re: wordRe('pilu|memilukan|kepiluan') },
  { word: 'aksara', re: wordRe('aksara') },
  { word: 'larat', re: wordRe('larat|melarat|berlarat-larat|kelaratan') },
];

const FORMAL_TIDAK = wordRe('tidak');

// Pronoun families. The first entry of each family is its canonical spelling.
const PRONOUN_FAMILIES = {
  aku: ['aku'],
  kamu: ['kamu'],
  gue: ['gue', 'gua'],
  lu: ['lu', 'loe', 'elu', 'elo'],
  saya: ['saya'],
  anda: ['anda'],
};
const ALL_PRONOUNS = Object.values(PRONOUN_FAMILIES).flat();
const PRONOUN_RE = wordRe(ALL_PRONOUNS.join('|'), 'giu');

/** "Gue - Lu" -> ['gue', 'lu'] when both sides are known pronouns, else null (custom register: no check). */
function parseRegister(raw) {
  const parts = String(raw || '')
    .toLowerCase()
    .split(/\s*[-\u2013\u2014]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length !== 2) return null;
  return parts.every((p) => PRONOUN_FAMILIES[p]) ? parts : null;
}

const EARRING_TERMS = '(?:earrings?|ear\\s*piercings?|ear\\s*studs?|piercings?|anting(?:-anting)?|tindik(?:an)?|bertindik)';
const NEGATORS = '(?:no|without|never|zero|none|tanpa|tidak|tak|ga|gak|ngga|nggak|bukan|dilarang|jangan|bebas)';
// "no earrings", "tanpa anting", "ga pakai anting", plus a trailing list: "no earrings, no piercings", "no earrings or piercings".
const NEGATED_EARRING_RE = new RegExp(
  `(?<!${L})${NEGATORS}\\s+(?:[\\p{L}-]+\\s+){0,3}?${EARRING_TERMS}(?!${L})` +
    `(?:\\s*(?:,|/|and|or|dan|atau)\\s*(?:${NEGATORS}\\s+)?${EARRING_TERMS}(?!${L}))*`,
  'giu'
);
const EARRING_RE = new RegExp(`(?<!${L})${EARRING_TERMS}(?!${L})`, 'iu');

const SINGING_ID_RE = wordRe('nyanyi|nyanyiin|nyanyikan|menyanyi|menyanyikan|bernyanyi|bernyanyi-nyanyi');
const SINGING_EN_RE = wordRe('sing|sings|singing|sang|sung|serenade|serenading');
// A refusal is allowed by canon: Dio always declines to sing.
const SINGING_REFUSAL_RE = wordRe(
  'ga mau|gak mau|ngga mau|nggak mau|tidak mau|ogah|ga bisa|gak bisa|ngga bisa|nggak bisa|tidak bisa|ga akan|gak akan|ngga akan|nggak akan|menolak|nolak|pantang|dilarang|jangan|no singing|never sings?|refuses?|declines?|doesn.t sing|does not sing',
  'iu'
);

const BRO_SLANG_RE = wordRe('guys|kalian|bro|cuy|gaes|gais');
const KAMU_RE = wordRe('kamu');
const QUOTE_RE = /["'\u2018\u2019\u201C\u201D]/;

const SPOILER_PHRASE_RE = wordRe(
  'akhirnya|ternyata|endingnya|ending|berakhir|happy ending|sad ending|tamat|spoiler|bocoran|kebongkar|putus|balikan|jadian|menikah|nikah|meninggal|mati|selingkuh'
);
const STOPWORDS = new Set(
  'yang dengan untuk karena tetapi namun sebuah sebagai dalam pada dari akan sudah belum masih lebih sangat hanya bahwa seperti ketika setelah sebelum sambil tentang bersama dirinya mereka kamu'.split(' ')
);

const HOOK_DRAMA_RE = wordRe(
  'kenapa|ngapain|siapa|bohong|marah|kecewa|salah|pergi|tunggu|ninggalin|meninggalkan|ketahuan|telat|nangis|nyakitin|menyakiti|berantem|bertengkar|diem|diam|jelasin|jelaskan|maaf|bentak|tegang|gemetar|cukup|hentikan|stop|sakit|luka|kesal|cemburu|ngeselin|capek|lelah|udah cukup|dengerin|dengar aku|jujur|rahasia|ga bisa|gak bisa|ngga bisa|nggak bisa|tolong'
);
const HOOK_SLEEP_RE = wordRe(
  'tidur|ngantuk|mengantuk|peluk|pelukan|dekapan|dekat|deket|hangat|selimut|bantal|pelan|pelan-pelan|tenang|bisik|berbisik|napas|nafas|elus|usap|istirahat|nyaman|rebahan|rebah|pejam|merem|temenin|ditemenin|malam|kasur|ranjang|rileks|pundak|bahu|sini'
);

const THUMB_CHECKS = [
  { label: 'dusty pink hair', re: /dusty[\s-]*pink/i },
  { label: 'dark roots', re: /dark\b[^,.;]{0,25}\broots?\b/i },
  { label: 'ice-blue eyes', re: /ice[\s-]*blue/i },
  { label: 'silver chain necklace', re: /silver[\s-]+chain/i },
  { label: '2D anime-manhwa style', re: /2d[\s-]*anime[\s-]*manhwa/i },
  { label: 'bright / warm lighting', re: /\bbright\b|\bwarm\b[^.,;]{0,15}\blight/i },
  { label: '"no earrings"', re: /\bno\s+earrings?\b/i },
  { label: '"no piercings"', re: /\bno\s+(?:ear\s+)?piercings?\b|\bno\s+earrings?\s*(?:,|\/|&|and|or)\s*(?:ear\s+)?piercings?\b/i },
];
const DOMESTIC_RE = /kost|rumah|indonesian\s+(?:home|house|bedroom|boarding|room)|ceiling\s+fan|tiled\s+floor|louver|batik|sarung|ubin|kipas/i;

// --- issue collector -------------------------------------------------------

function createCollector() {
  const issues = [];
  const used = new Map();
  const add = (code, severity, category, message, { phaseKey = '', lineId = '' } = {}) => {
    const base = [code, phaseKey, lineId].filter(Boolean).join(':');
    const n = (used.get(base) || 0) + 1;
    used.set(base, n);
    issues.push({ id: n === 1 ? base : `${base}#${n}`, severity, category, phaseKey, lineId, message });
  };
  return { issues, add };
}

// --- individual checks -----------------------------------------------------

function checkDialogueLanguage(ep, add) {
  for (const phase of ep.phases) {
    for (const line of phase.lines) {
      const spoken = spokenText(line.dialog);
      const where = { phaseKey: phase.key, lineId: line.id };
      for (const { word, re } of POETIC_CLICHES) {
        if (re.test(spoken)) {
          add(`cliche-${word}`, 'warning', 'poetic-cliche', `Poetic cliché "${word}" in dialogue. Use plain, spoken wording instead.`, where);
        }
      }
      if (FORMAL_TIDAK.test(spoken)) {
        add('formal-tidak', 'warning', 'formal-word', 'Formal word "tidak" in spoken dialogue. Use "ga" or "ngga" instead.', where);
      }
    }
  }
}

function checkPronouns(ep, add) {
  const pair = parseRegister(ep.pronounRegister);
  if (!pair) return; // custom register: nothing to validate against
  const allowed = new Set(pair.flatMap((p) => PRONOUN_FAMILIES[p]));
  const label = ep.pronounRegister;

  for (const phase of ep.phases) {
    for (const line of phase.lines) {
      const leaks = new Set();
      for (const m of spokenText(line.dialog).matchAll(PRONOUN_RE)) {
        const w = m[0].toLowerCase();
        if (!allowed.has(w)) leaks.add(w);
      }
      if (leaks.size) {
        add(
          'pronoun-leak',
          'warning',
          'pronoun-register',
          `Pronoun register is "${label}" but this line uses ${[...leaks].map((w) => `"${w}"`).join(', ')}.`,
          { phaseKey: phase.key, lineId: line.id }
        );
      }
    }
  }
}

/** Custom lore rules may forbid words: "DILARANG KATA: a, b" or "FORBIDDEN WORDS: a, b". */
function customForbiddenWords(loreRules) {
  const out = [];
  for (const rule of Array.isArray(loreRules) ? loreRules : []) {
    const text = typeof rule === 'string' ? rule : rule?.text;
    const m = String(text || '').match(/^\s*(?:DILARANG KATA|FORBIDDEN WORDS?)\s*:\s*(.+)$/i);
    if (m) out.push(...m[1].split(',').map((w) => w.trim().toLowerCase()).filter(Boolean));
  }
  return [...new Set(out)];
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function checkLoreText(text, where, add, { isPrompt = false, label = 'script' } = {}) {
  if (!text) return;
  const withoutNegations = text.replace(NEGATED_EARRING_RE, ' ');
  if (EARRING_RE.test(withoutNegations)) {
    add('lore-earrings', 'error', 'lore', `Lore violation in ${label}: Dio's ears are always plain. Remove earrings / piercings (anting / tindik).`, where);
  }

  const singing = isPrompt ? [SINGING_ID_RE, SINGING_EN_RE] : [SINGING_ID_RE];
  if (singing.some((re) => re.test(text)) && !SINGING_REFUSAL_RE.test(text)) {
    add('lore-singing', 'error', 'lore', `Lore violation in ${label}: Dio never sings. Make him refuse or deflect instead.`, where);
  }
}

function checkLore(ep, loreRules, add) {
  const custom = customForbiddenWords(loreRules);

  for (const phase of ep.phases) {
    if (phase.beatSummary) checkLoreText(phase.beatSummary, { phaseKey: phase.key }, add, { label: `${phase.title} beat summary` });
    for (const line of phase.lines) {
      const where = { phaseKey: phase.key, lineId: line.id };
      checkLoreText(`${line.cue} ${line.dialog}`, where, add, { label: 'script' });
      for (const word of custom) {
        if (new RegExp(`(?<!${L})${escapeRe(word)}(?!${L})`, 'iu').test(`${line.cue} ${line.dialog}`)) {
          add('lore-custom', 'warning', 'lore', `A custom lore rule forbids "${word}".`, where);
        }
      }
    }
  }

  ep.releasePackage.step2B.thumbnails.forEach((t) => {
    checkLoreText(t.animeVisualPrompt, { lineId: `thumb-${t.variant}` }, add, { isPrompt: true, label: `thumbnail ${t.variant} prompt` });
  });
}

function checkHook(ep, add) {
  const open = ep.phases.find((p) => p.key === 'open_loop');
  const lines = open ? open.lines.slice(0, 3) : [];
  if (!lines.length) return 'missing';

  const where = { phaseKey: 'open_loop', lineId: lines[0].id };
  const opening = firstWords(lines.map((l) => spokenText(l.dialog)).join(' '), 25);

  if (ep.pillar === PILLAR_DRAMA) {
    const intense = lines.some((l) => resolveRegister(l.register).name === 'INTENSE');
    if (HOOK_DRAMA_RE.test(opening) || intense) return 'strong';
    add('hook-drama', 'warning', 'hook', 'Weak 10-second hook for "Boyfriend POV: Drama": the first lines show no immediate conflict, tension or emotional urgency.', where);
    return 'weak';
  }
  if (ep.pillar === PILLAR_SLEEP) {
    if (HOOK_SLEEP_RE.test(opening)) return 'strong';
    add('hook-sleep', 'warning', 'hook', 'Weak 10-second hook for "Nemenin Kamu Tidur": the first lines show no immediate sensory closeness, comfort or soothing bedtime atmosphere.', where);
    return 'weak';
  }
  return 'not-checked';
}

const distinctiveTokens = (text) =>
  new Set(
    (String(text || '').toLowerCase().match(/[\p{L}]{6,}/gu) || []).filter((w) => !STOPWORDS.has(w))
  );

function checkTitles(ep, add) {
  const titles = ep.releasePackage.step2A.titles;
  if (!titles.length) return;

  // Words that only appear in the Klimaks / Outro summaries are "ending" words.
  const early = new Set();
  ['open_loop', 'immersion', 're_hook'].forEach((k) => {
    distinctiveTokens(ep.phases.find((p) => p.key === k)?.beatSummary).forEach((w) => early.add(w));
  });
  const endingWords = new Set();
  ['klimaks', 'outro'].forEach((k) => {
    distinctiveTokens(ep.phases.find((p) => p.key === k)?.beatSummary).forEach((w) => {
      if (!early.has(w)) endingWords.add(w);
    });
  });

  titles.forEach((title, i) => {
    const where = { lineId: `title-${'ABCDEFGHIJ'[i] || i + 1}` };
    if (QUOTE_RE.test(title)) {
      add('title-quotes', 'error', 'title', `Title ${'ABCDEFGHIJ'[i] || i + 1} contains quotation marks. Remove every " and '.`, where);
    }
    const overlap = [...distinctiveTokens(title)].filter((w) => endingWords.has(w));
    if (SPOILER_PHRASE_RE.test(title) || overlap.length >= 2) {
      add('title-spoiler', 'error', 'title', `Title ${'ABCDEFGHIJ'[i] || i + 1} appears to spoil the ending. Tease the feeling, not the outcome.`, where);
    }
  });
}

function checkCommunityText(text, where, label, add) {
  if (!text) return;
  if (text !== text.toLowerCase()) {
    add('community-case', 'warning', 'community', `${label} must be strictly lowercase.`, where);
  }
  if (!KAMU_RE.test(text)) {
    add('community-kamu', 'warning', 'community', `${label} does not address the listener personally with "kamu".`, where);
  }
  const slang = text.match(BRO_SLANG_RE);
  if (slang) {
    add('community-slang', 'warning', 'community', `${label} uses crowd / bro slang ("${slang[0].toLowerCase()}"). Speak to one person.`, where);
  }
}

function checkCommunity(ep, add) {
  const c = ep.releasePackage.step5Community;
  checkCommunityText(c.premierePost, { lineId: 'premierePost' }, 'Premiere post', add);
  c.savedReplies.forEach((r, i) => {
    checkCommunityText(r.text, { lineId: r.id }, `Saved reply ${r.label ? `"${r.label}"` : i + 1}`, add);
  });
}

function checkThumbnails(ep, add) {
  const needDomestic = ep.sceneSetting === SCENE_DOMESTIC;
  ep.releasePackage.step2B.thumbnails.forEach((t) => {
    const where = { lineId: `thumb-${t.variant}` };
    if (!t.animeVisualPrompt) {
      add('thumb-empty', 'warning', 'thumbnail', `Thumbnail ${t.variant} has no animeVisualPrompt yet.`, where);
      return;
    }
    const missing = THUMB_CHECKS.filter((c) => !c.re.test(t.animeVisualPrompt)).map((c) => c.label);
    if (needDomestic && !DOMESTIC_RE.test(t.animeVisualPrompt)) missing.push('Indonesian domestic / kost setting details');
    if (missing.length) {
      add('thumb-prompt', 'warning', 'thumbnail', `Thumbnail ${t.variant} prompt is missing: ${missing.join(', ')}.`, where);
    }
  });
}

/** Exact runtime of one line: spoken words over the register's WPM, plus its explicit pause. */
function lineSeconds(line) {
  const wpm = resolveRegister(line.register).wpm;
  const words = countSpokenWords(line.dialog);
  return (words / wpm) * 60 + (Number(line.pauseSeconds) || 0);
}

function checkRuntimeAndBalance(ep, add) {
  const phaseStats = ep.phases.map((phase) => {
    const lines = phase.lines.filter((l) => !(l.kind === 'expansion' && l.isEnabled === false));
    const seconds = lines.reduce((a, l) => a + lineSeconds(l), 0);
    const count = lines.length;
    return {
      key: phase.key,
      title: phase.title,
      lineCount: count,
      words: lines.reduce((a, l) => a + countSpokenWords(l.dialog), 0),
      seconds: Math.round(seconds * 10) / 10,
      minLines: MIN_PHASE_LINES,
      maxLines: MAX_PHASE_LINES,
      withinTarget: count >= MIN_PHASE_LINES && count <= MAX_PHASE_LINES,
      status: count === 0 ? 'empty' : count < MIN_PHASE_LINES ? 'below' : count > MAX_PHASE_LINES ? 'above' : 'ok',
    };
  });

  const totalSeconds = phaseStats.reduce((a, s) => a + s.seconds, 0);
  const lineTotal = phaseStats.reduce((a, s) => a + s.lineCount, 0);

  if (!lineTotal) {
    add('runtime-empty', 'warning', 'runtime', 'No script lines yet, so runtime cannot be estimated.');
  } else if (totalSeconds < MIN_RUNTIME || totalSeconds > MAX_RUNTIME) {
    const mm = (totalSeconds / 60).toFixed(1);
    add(
      'runtime-range',
      'warning',
      'runtime',
      totalSeconds < MIN_RUNTIME
        ? `Estimated runtime is ${mm} min, below the 12.0-14.0 min target. Add dialogue or pauses.`
        : `Estimated runtime is ${mm} min, above the 12.0-14.0 min target. Tighten dialogue or pauses.`
    );
  }

  for (const s of phaseStats) {
    if (s.status === 'empty') {
      add('phase-empty', 'warning', 'phase-balance', `Note: ${s.title} has no lines yet (target ${MIN_PHASE_LINES}-${MAX_PHASE_LINES}).`, { phaseKey: s.key });
    } else if (!s.withinTarget) {
      add('phase-lines', 'warning', 'phase-balance', `Note: ${s.title} has ${s.lineCount} lines (target ${MIN_PHASE_LINES}-${MAX_PHASE_LINES}).`, { phaseKey: s.key });
    }
  }
  return { phaseStats, totalSeconds };
}

// ---------------------------------------------------------------------------
// Public V3 API
// ---------------------------------------------------------------------------

/**
 * Instant, client-side audit of a V3 episode. No API calls, never throws, never mutates.
 *   episode:   any episode shape (V2.1 episodes are upgraded in memory)
 *   loreRules: optional Character & Lore rules. Canon checks (earrings, singing) always run.
 *              A rule written as "DILARANG KATA: a, b" or "FORBIDDEN WORDS: a, b" adds extra forbidden words.
 * Returns {
 *   score (0-100), estimatedSeconds, estimatedMinutes (1 decimal),
 *   hookStatus: 'strong' | 'weak' | 'missing' | 'not-checked',
 *   phaseStats: [{ key, title, lineCount, words, seconds, minLines, maxLines, withinTarget, status }],
 *   issues: [{ id, severity: 'error' | 'warning', category, phaseKey, lineId, message }]
 * }
 * `lineId` is a script line id, or for non-script items: 'title-A', 'thumb-B', 'premierePost', or a saved reply id.
 */
export function auditEpisodeV3(episode, loreRules = []) {
  let ep;
  try {
    ep = normalizeEpisode(episode);
  } catch {
    ep = normalizeEpisode({});
  }

  const { issues, add } = createCollector();

  checkDialogueLanguage(ep, add);
  checkPronouns(ep, add);
  checkLore(ep, loreRules, add);
  const hookStatus = checkHook(ep, add);
  checkTitles(ep, add);
  checkCommunity(ep, add);
  checkThumbnails(ep, add);
  const { phaseStats, totalSeconds } = checkRuntimeAndBalance(ep, add);

  const penalty = issues.reduce((sum, i) => sum + (SOFT_CATEGORIES.has(i.category) ? 1 : SCORE_COST[i.severity]), 0);
  const order = { error: 0, warning: 1 };
  issues.sort((a, b) => order[a.severity] - order[b.severity]);

  return {
    score: Math.max(0, Math.min(100, 100 - penalty)),
    estimatedSeconds: Math.round(totalSeconds),
    estimatedMinutes: Math.round((totalSeconds / 60) * 10) / 10,
    hookStatus,
    phaseStats,
    issues,
  };
}

/** Phase keys in order, for UIs that group issues by phase. */
export const V3_PHASE_KEYS = Object.freeze(PHASE_DEFINITIONS.map((p) => p.key));

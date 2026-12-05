// VScript V3 (Batch 1A) - data shapes, vocal register library, Character & Lore defaults, normalizers.
// Pure module: no localStorage, no network. Every normalize* function accepts messy or legacy
// input and returns a complete, valid object, so it is safe to call on every load and save.
//
// Language rule: field names, enum values and UI-facing defaults are English.
// Creator content stored in these fields (titles, scripts, notes, lore, templates) is Bahasa Indonesia,
// except image prompt fields, which are English.
//
// Compatibility: every V2.1 export keeps its name, signature and behavior. New in V3:
//   - episode.phases (5 mandatory phases, each with dialog lines) <-> episode.blocks (legacy flat array)
//   - episode.releasePackage, pillar / pronounRegister / sceneSetting / continuityPresetId
//   - V3 vocal registers, canonical Dio profile, live stream decks, continuity presets

import { DIO_ACCESSORY_PROMPT, DIO_EAR_STUD, DIO_NECKLACE, DIO_RINGS, EAR_BAN_TAGS } from './dioCanon.js';
import { stripSpeakerTags } from './speakers.js';

export const STORAGE_KEYS = Object.freeze({
  episodes: 'vscript_episodes_v2',
  settings: 'vscript_settings_v2',
  lore: 'vscript_lore_v2',
  ytCache: 'vscript_yt_cache_v2',
  continuity: 'vscript_continuity_v2',
  liveStream: 'vscript_livestream_v2',
  discoveredLore: 'vscript_lore_discovered_v1',
  pinnedRules: 'vscript_pinned_rules_v1',
  ideaVault: 'vscript_idea_vault_v1',
  shortDraft: 'vscript_short_draft_v1',
  backupMeta: 'vscript_backup_meta_v1',
  liveSessions: 'vscript_live_sessions_v1', // v1.8.0 Live Studio sessions
  swipeFile: 'vscript_swipe_file_v1', // v1.8.0 Winning Hook & Title Swipe File
  schedulePrefs: 'vscript_schedule_prefs_v1', // v1.8.0 Release Schedule preferences
  calendarPlans: 'vscript_calendar_plans_v1', // v1.9.0 standalone calendar plans
  qaDeck: 'vscript_qa_deck_v1', // v1.9.0 Live Studio Google Forms Q&A deck
  supporters: 'vscript_supporters_v1', // v1.9.0 Regular Supporters & Inside Jokes cheat-sheet
  focus: 'vscript_focus_v1', // v1.9.0 Focus Sprint Timer (device-local, not part of backups)
  dailyWords: 'vscript_daily_words_v1', // v1.9.0 Daily Word Target (device-local, not part of backups)
});

/** Production status of an episode, shown as a badge in the Episode Studio sub-bar. */
export const EPISODE_STATUSES = Object.freeze(['draft', 'ready', 'published']);
export const EPISODE_STATUS_LABELS = Object.freeze({ draft: 'Draft', ready: 'Ready to Record', published: 'Published' });

/**
 * v1.9.0 production pipeline. The tracker shows ONE active step (yellow, "In Progress"): `currentStep` (1-5).
 * Steps to the left of it are done (green), steps to the right are pending (grey).
 * Step 5 only turns green when `published` is true ("Mark Published").
 *
 * `pipelineStep` is kept as a derived count of finished steps (0-5) so schedule, export and review code keep working:
 *   published -> 5 | otherwise currentStep - 1.
 * Labels: Draft (Script active) | Ready to Record (Recorded active) | In Production (SFX, Thumbnail or Published active) | Published.
 */
export const PIPELINE_STEPS = Object.freeze(['Script', 'Recorded', 'SFX & Mix', 'Thumbnail & SEO', 'Published']);
export const statusFromStep = (step) => (step >= 5 ? 'published' : step >= 1 ? 'ready' : 'draft');
/** Badge text: Draft | Ready to Record | In Production | Published. Takes the derived finished-step count. */
export const pipelineLabel = (step) => (step >= 5 ? 'Published' : step >= 2 ? 'In Production' : step >= 1 ? 'Ready to Record' : 'Draft');
/** Older episodes have no pipelineStep: derive it from the saved status and the script. */
export const stepFromLegacy = (status, hasScript) => (status === 'published' ? 5 : status === 'ready' ? 1 : hasScript ? 1 : 0);
/** Pipeline fields for an active step (1-5) and a published flag. Always spread the result into the episode. */
export function pipelineFields(currentStep, published = false) {
  const cs = Math.min(5, Math.max(1, Math.round(Number(currentStep)) || 1));
  const pub = published === true && cs === 5;
  const pipelineStep = pub ? 5 : cs - 1;
  return { currentStep: cs, published: pub, pipelineStep, status: statusFromStep(pipelineStep) };
}
/** 'done' | 'active' | 'pending' for step n (1-5). */
export const stepState = (currentStep, published, n) => (published ? 'done' : n < currentStep ? 'done' : n === currentStep ? 'active' : 'pending');

/** v1.9.0 True WPM calibration (from a voice-over file): { wpm, audioSeconds, words, fileName, calibratedAt } or null. */
export function normalizeWpmCalibration(v) {
  const x = v && typeof v === 'object' ? v : null;
  const wpm = Number(x?.wpm);
  if (!x || !Number.isFinite(wpm) || wpm < 40 || wpm > 260) return null;
  const n = (k) => (Number.isFinite(Number(x[k])) ? Number(x[k]) : 0);
  return { wpm: Math.round(wpm), audioSeconds: Math.max(0, Math.round(n('audioSeconds'))), words: Math.max(0, Math.round(n('words'))), fileName: String(x.fileName || '').slice(0, 160), calibratedAt: String(x.calibratedAt || '') };
}
/** Re-times blocks at the calibrated pace (derived fields only; text and pauses are untouched). */
export const applyWpmToBlocks = (blocks, cal) =>
  cal ? blocks.map((b) => ({ ...b, wpm: cal.wpm, seconds: Math.round((b.words / cal.wpm) * 60 + (b.pauseSeconds || 0)) })) : blocks;
export const applyWpmToPhases = (phases, cal) =>
  cal ? phases.map((p) => ({ ...p, lines: p.lines.map((l) => ({ ...l, wpm: cal.wpm, seconds: Math.round((l.words / cal.wpm) * 60 + (l.pauseSeconds || 0)) })) })) : phases;

/** Episodes below this version are upgraded by migrateScriptSchema(). */
export const SCHEMA_VERSION = 3;

export const SHORT_RUNTIME_SECONDS = 600; // under 10 min -> needs expansions
export const SHORT_CUT_TARGET_SECONDS = 480; // ~8 min "short cut"
export const LONG_RUNTIME_SECONDS = 900; // above 15 min = "long"

export const EXPANSION_CATEGORIES = Object.freeze([
  'Proximity ASMR',
  'Inner Monologue',
  'Extended Banter',
  'Emotional Beat',
]);

export const DEFAULT_ACT_TITLES = Object.freeze([
  'Setup',
  'Rising Tension',
  'Turning Point',
  'Climax',
  'Resolution',
]);

// ---------------------------------------------------------------------------
// Contextual presets. These are suggestions for dropdowns: custom values are always accepted.
// ---------------------------------------------------------------------------

export const PLAYLIST_PILLARS = Object.freeze([
  'Boyfriend POV: Drama',
  'Nemenin Kamu Tidur',
  'Slice of Life / Romcom POV',
  'Bedtime Story',
]);

export const PRONOUN_REGISTERS = Object.freeze(['aku - kamu', 'gue - lu', 'saya - kamu', 'anda - saya']);

export const SCENE_SETTINGS = Object.freeze([
  'Indonesian Domestic / Rumah / Kost',
  'Highschool',
  'Office',
  'Tactical / Outdoor',
]);

export const DEFAULT_PRONOUN_REGISTER = PRONOUN_REGISTERS[0];

// ---------------------------------------------------------------------------
// Vocal register library: automatic WPM + fixed semantic color token.
// `color` is a Tailwind color name. Tailwind v3 purges dynamic class names, so safelist them
// or use `hex`.
//
// V2.1 registers (named moods) and V3 registers (WHISPER / SOFT / NORMAL / INTENSE) live together.
// V3 keys are matched exactly (case and punctuation insensitive), so "soft" now resolves to V3 SOFT.
// ---------------------------------------------------------------------------

export const VOCAL_REGISTERS = Object.freeze({
  // V2.1
  'Soft Comfort': { wpm: 105, color: 'emerald', hex: '#10b981' },
  'Playful / Teasing': { wpm: 132, color: 'amber', hex: '#f59e0b' },
  'Whisper / Intimate': { wpm: 90, color: 'violet', hex: '#8b5cf6' },
  'Deep / Stern': { wpm: 100, color: 'sky', hex: '#0ea5e9' },
  'Tsundere / Flustered': { wpm: 128, color: 'rose', hex: '#f43f5e' },
  'Kuudere / Stoic': { wpm: 98, color: 'cyan', hex: '#06b6d4' },
  'Melancholic / Vulnerable': { wpm: 95, color: 'indigo', hex: '#6366f1' },
  'Yandere / Possessive': { wpm: 96, color: 'red', hex: '#ef4444' },
  'Energetic / Comedy': { wpm: 142, color: 'orange', hex: '#f97316' },
  // V3
  WHISPER: { wpm: 105, color: 'violet', hex: '#8b5cf6' },
  SOFT: { wpm: 125, color: 'emerald', hex: '#10b981' },
  NORMAL: { wpm: 145, color: 'slate', hex: '#64748b' },
  INTENSE: { wpm: 160, color: 'red', hex: '#ef4444' },
});

export const V3_REGISTER_KEYS = Object.freeze(['WHISPER', 'SOFT', 'NORMAL', 'INTENSE']);

export const DEFAULT_REGISTER = 'Soft Comfort';
/** Register for new phase lines. */
export const DEFAULT_LINE_REGISTER = 'SOFT';

// Colors for custom moods. None overlap with the preset colors.
const CUSTOM_PALETTE = [
  { color: 'pink', hex: '#ec4899' },
  { color: 'teal', hex: '#14b8a6' },
  { color: 'lime', hex: '#84cc16' },
  { color: 'fuchsia', hex: '#d946ef' },
  { color: 'blue', hex: '#3b82f6' },
  { color: 'yellow', hex: '#eab308' },
  { color: 'purple', hex: '#a855f7' },
  { color: 'green', hex: '#22c55e' },
];

const normKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Preset or custom mood name -> { name, wpm, color, hex }.
 * Presets match by exact name or by a fragment ("tsundere"). Exact matches win over fragments.
 * Custom names get a keyword-based default WPM and a hash-based color: same name, same color, always.
 */
export function resolveRegister(name) {
  const raw = String(name || '').trim() || DEFAULT_REGISTER;
  const n = normKey(raw);
  const keys = Object.keys(VOCAL_REGISTERS);
  const key =
    keys.find((k) => normKey(k) === n) ||
    (n.length >= 4 ? keys.find((k) => normKey(k).includes(n)) : undefined);
  if (key) return { name: key, ...VOCAL_REGISTERS[key] };

  let wpm = 110;
  if (/whisper|sleep|soft|calm|gentle|tired|sad|sorrow|quiet/i.test(raw)) wpm = 98;
  else if (/energ|hype|excit|comedy|fast|playful|chaos|loud/i.test(raw)) wpm = 135;
  const hash = [...n].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  return { name: raw, wpm, ...CUSTOM_PALETTE[hash % CUSTOM_PALETTE.length] };
}

// Keyword cues (Bahasa Indonesia + English) used to guess a register from script text.
const REGISTER_CUES = [
  ['Whisper / Intimate', /bisik|berbisik|whisper|hush|dekat telinga|close to your ear/gi],
  ['Playful / Teasing', /goda|menggoda|tease|teasing|terkekeh|kekeh|jahil|smirk|grin/gi],
  ['Tsundere / Flustered', /tsundere|salah tingkah|gugup|flustered|hmph|baka|bukan berarti/gi],
  ['Deep / Stern', /tegas|stern|suara berat|memerintah|firmly/gi],
  ['Melancholic / Vulnerable', /sedih|menangis|nangis|isak|lirih|tears|cry|kangen|rindu/gi],
  ['Yandere / Possessive', /milikku|jangan pergi|posesif|possessive|hanya aku|never let you go/gi],
  ['Energetic / Comedy', /tertawa|ketawa|haha|hehe|semangat|heboh|!{2,}/gi],
  ['Kuudere / Stoic', /datar|dingin|expressionless|flatly|coldly/gi],
];

/** Picks the register whose cues appear most in the text. Falls back to Soft Comfort. */
export function guessRegisterFromText(text) {
  let best = DEFAULT_REGISTER;
  let bestHits = 0;
  for (const [name, re] of REGISTER_CUES) {
    const hits = (String(text || '').match(re) || []).length;
    if (hits > bestHits) {
      best = name;
      bestHits = hits;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const str = (v, fallback = '') => (typeof v === 'string' ? v.trim() : fallback);
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const nowIso = () => new Date().toISOString();
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const pad2 = (n) => String(n).padStart(2, '0');

function deepFreeze(o) {
  Object.values(o).forEach((v) => {
    if (v && typeof v === 'object' && !Object.isFrozen(v)) deepFreeze(v);
  });
  return Object.freeze(o);
}

export const countWords = (text) => (String(text || '').trim().match(/\S+/g) || []).length;

/**
 * Words actually spoken: [SFX / VOCAL] cues and (stage directions) are not counted toward timing.
 * v1.8.0: a leading speaker tag such as "[DIO]:" is not spoken either, so it is removed before counting.
 */
export const countSpokenWords = (text) =>
  countWords(stripSpeakerTags(String(text || '')).replace(/\[[^\]]*\]/g, ' ').replace(/\([^)]*\)/g, ' '));

export function makeId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/** "a, b\nc" or ["a", "b"] -> unique trimmed strings. */
export function splitList(value, max = 100) {
  const items = Array.isArray(value) ? value : String(value ?? '').split(/[,\n]/);
  return [...new Set(items.map((t) => String(t).trim()).filter(Boolean))].slice(0, max);
}

/** Like splitList but splits on new lines only, so sentences containing commas stay whole. */
function toLines(value, max = 50) {
  const items = Array.isArray(value) ? value : String(value ?? '').split('\n');
  return [...new Set(items.map((t) => String(t).trim()).filter(Boolean))].slice(0, max);
}

/** Multi-line text field: accepts a string or an array of lines. */
const textBlock = (v) => (Array.isArray(v) ? v.map((s) => String(s).trim()).filter(Boolean).join('\n') : str(v));

function formatClock(seconds) {
  const t = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return h ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export const DEFAULT_SETTINGS = Object.freeze({
  geminiApiKey: '',
  geminiModel: '', // auto-detected or picked from the dropdown, e.g. "models/gemini-3-flash"
  geminiModelLabel: '', // its displayName, for the dropdown
  geminiModelOverride: '', // optional manual model name; wins over geminiModel
  googleClientId: '',
});

/** Known keys become trimmed strings. Unknown keys pass through untouched. */
export function normalizeSettings(s) {
  const input = s && typeof s === 'object' ? s : {};
  const out = { ...input };
  for (const key of Object.keys(DEFAULT_SETTINGS)) out[key] = str(input[key], DEFAULT_SETTINGS[key]);
  return out;
}

// ---------------------------------------------------------------------------
// Canonical Dio V. profile + Character & Lore defaults
// ---------------------------------------------------------------------------

/**
 * Single source of truth for Dio V.'s look and canon. Labels in Bahasa Indonesia are creator content;
 * `imagePrompt` / `negativeImagePrompt` are English because image generators expect English.
 */
export const CANONICAL_DIO_PROFILE = deepFreeze({
  name: 'Dio V.',
  gender: 'male',
  age: { min: 25, max: 29 },
  artStyle: '2D anime-manhwa illustration',
  hair: {
    style: 'slicked-back',
    color: 'dusty pink',
    roots: 'dark grown-out roots',
    bangs: 'two front bangs falling over the forehead',
  },
  face: {
    eyebrow: 'subtle thin slit on the right eyebrow',
    eyes: 'ice-blue',
    skin: 'smooth skin with zero moles',
  },
  // v1.5.0: ONE tiny black dot stud on the earlobe. Dangling earrings, hoops and flashy ear jewelry stay banned.
  ears: {
    stud: DIO_EAR_STUD,
    studLabel: 'satu tindik stud titik hitam kecil minimalis di daun telinga',
    banned: EAR_BAN_TAGS,
  },
  necklace: { description: DIO_NECKLACE, label: 'kalung rantai perak tipis' },
  rings: { description: DIO_RINGS, label: 'cincin perak minimalis' },
  birthday: { month: 12, day: 24, label: '24 Desember' },
  tearAllergy: { label: 'alergi air mata' },
  motorcycle: { label: 'motor' },
  singingTaboo: { label: 'pantangan menyanyi' },
  forbiddenVisuals: [...EAR_BAN_TAGS, 'moles', 'beauty marks'],
  imagePrompt:
    'Dio V., 25-29 year old man, 2D anime-manhwa illustration, slicked-back dusty pink hair with dark grown-out roots, ' +
    'two front bangs falling over the forehead, subtle thin slit on the right eyebrow, ice-blue eyes, ' +
    `smooth skin with zero moles, ${DIO_ACCESSORY_PROMPT}`,
  negativeImagePrompt: `${EAR_BAN_TAGS.join(', ')}, moles, beauty marks, freckles, 3d render, photorealistic, extra fingers`,
});

/** Factory rules. Users can edit, delete, add and reset them. Ids of the original six rules are unchanged. */
export const DEFAULT_LORE_RULES = Object.freeze([
  Object.freeze({
    id: 'lore_identity',
    text: 'Dio V. adalah laki-laki berusia 25–29 tahun, digambarkan dalam gaya ilustrasi 2D anime-manhwa.',
  }),
  Object.freeze({
    id: 'lore_hair',
    text:
      'Rambut Dio berwarna pink dusty, disisir slicked-back dengan akar gelap yang mulai tumbuh (grown-out roots), ' +
      'dan dua helai poni depan jatuh di atas dahi.',
  }),
  Object.freeze({
    id: 'lore_face',
    text:
      'Wajah Dio: ada sayatan tipis yang halus di alis kanan, mata biru es (ice-blue), ' +
      'dan kulit mulus tanpa tahi lalat sama sekali.',
  }),
  Object.freeze({
    id: 'lore_no_earrings',
    text:
      'Aturan visual mutlak: Dio hanya memakai satu tindik stud titik hitam kecil minimalis di daun telinga (single tiny black dot stud piercing on the earlobe). ' +
      'DILARANG dangling earrings, hoop earrings, atau perhiasan telinga mencolok (flashy ear jewelry).',
  }),
  Object.freeze({
    id: 'lore_necklace',
    text: 'Dio selalu memakai kalung rantai perak tipis (thin silver chain necklace) yang punya nilai sentimental, plus cincin perak minimalis (minimalist silver rings) di jarinya.',
  }),
  Object.freeze({ id: 'lore_birthday', text: 'Ulang tahun Dio jatuh pada 24 Desember.' }),
  Object.freeze({
    id: 'lore_tear_allergy',
    text: 'Dio punya alergi air mata: matanya mudah memerah dan perih saat menangis atau terkena air mata.',
  }),
  Object.freeze({
    id: 'lore_motorcycle',
    text: 'Dio lekat dengan motor dan perlengkapan riding (helm, jaket, sarung tangan).',
  }),
  Object.freeze({
    id: 'lore_no_singing',
    text: 'Dio punya pantangan menyanyi: ia selalu menolak atau menghindar kalau diminta bernyanyi.',
  }),
]);

const DEFAULT_LORE_IDS = new Set(DEFAULT_LORE_RULES.map((r) => r.id));

/** Factory texts from v1.4.0 and earlier. A stored rule that still equals one of them is upgraded to the v1.5.0 canon. */
const LEGACY_LORE_TEXT = Object.freeze({
  lore_no_earrings: 'Aturan visual mutlak: telinga Dio selalu polos. DILARANG ada anting atau tindik dalam kondisi apa pun.',
  lore_necklace: 'Dio selalu memakai kalung rantai perak tipis yang punya nilai sentimental.',
});

/** Upgrades untouched v1.4.0 factory rules (ear + necklace) to the v1.5.0 canon. Edited rules are never changed. */
export function upgradeLegacyLoreRules(list) {
  return (Array.isArray(list) ? list : []).map((r) => {
    const legacy = LEGACY_LORE_TEXT[r?.id];
    if (!legacy || String(r.text || '').trim() !== legacy) return r;
    return { ...r, text: DEFAULT_LORE_RULES.find((d) => d.id === r.id).text };
  });
}

/** Fresh mutable copy of the factory rules. */
export const defaultLoreRules = () => DEFAULT_LORE_RULES.map((r) => ({ id: r.id, text: r.text, isDefault: true }));

/** New user rule. */
export const createLoreRule = (text) => ({ id: makeId('lore'), text: str(text), isDefault: false });

/** Drops empty or duplicate-id rules. `isDefault` marks factory rule ids, even after editing. */
export function normalizeLoreRules(list) {
  if (!Array.isArray(list)) return defaultLoreRules();
  const seen = new Set();
  const out = [];
  for (const r of list) {
    const text = str(r?.text);
    if (!text) continue;
    let id = str(r?.id) || makeId('lore');
    if (seen.has(id)) id = makeId('lore');
    seen.add(id);
    out.push({ id, text, isDefault: DEFAULT_LORE_IDS.has(id) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Thumbnail (3 layers) and A/B packets  (V2.1, kept as is)
// ---------------------------------------------------------------------------

export function normalizeThumbnail(t, legacyText = '') {
  const x = t && typeof t === 'object' ? t : {};
  return {
    topTag: str(x.topTag), // genre / POV eyebrow
    mainHook: str(x.mainHook, str(legacyText)), // centered bold hook
    bottomTag: str(x.bottomTag), // mood sub-tag
  };
}

/**
 * One A/B thumbnail package. positivePrompt and negativePrompt are English (image generators);
 * everything else is Bahasa Indonesia creator content.
 */
export function normalizePacket(p, index = 0) {
  const x = p && typeof p === 'object' ? p : {};
  return {
    optionName: str(x.optionName, `Option ${index + 1}`) || `Option ${index + 1}`,
    youtubeTitle: str(x.youtubeTitle),
    topTag: str(x.topTag),
    mainHook: str(x.mainHook),
    bottomTag: str(x.bottomTag),
    fontStyle: str(x.fontStyle),
    positivePrompt: str(x.positivePrompt),
    negativePrompt: str(x.negativePrompt),
  };
}

/** Up to 3 packets. Fewer are allowed (before generation or after a partial import). */
export const normalizePackets = (list) => (Array.isArray(list) ? list.slice(0, 3).map(normalizePacket) : []);

/**
 * Makes packet `index` the active one: copies its title and thumbnail layers onto the episode.
 * Returns a new episode. An out-of-range index returns the episode unchanged.
 */
export function selectPacket(episode, index) {
  const p = episode.abPackets?.[index];
  if (!p) return episode;
  return {
    ...episode,
    activePacketIndex: index,
    title: p.youtubeTitle || episode.title,
    thumbnail: { topTag: p.topTag, mainHook: p.mainHook, bottomTag: p.bottomTag },
  };
}

// ---------------------------------------------------------------------------
// Notion, Shorts, SFX
// ---------------------------------------------------------------------------

export function normalizeNotionProps(n) {
  const x = n && typeof n === 'object' ? n : {};
  return {
    video: str(x.video),
    bRollIdeas: str(x.bRollIdeas),
    cta: str(x.cta),
    hook: str(x.hook),
    mainPoints: str(x.mainPoints),
    scriptStatus: str(x.scriptStatus),
  };
}

/** 30-60s emotional dialogue snippet for TikTok/Shorts plus its on-screen promo text. */
export function normalizeShortsCut(s) {
  const x = s && typeof s === 'object' ? s : {};
  return {
    dialogue: str(x.dialogue),
    promoText: str(x.promoText),
    timing: str(x.timing), // optional source range, for example "12:30 - 13:15"
  };
}

/** English Pixabay SFX search keywords. Accepts an array or a comma/newline separated string. */
export const normalizeSfxKeywords = (v) => splitList(v, 50);

// ---------------------------------------------------------------------------
// Blocks (legacy flat script array: Core beats and Expansion modules)
// ---------------------------------------------------------------------------

/**
 * Block shape:
 *   id, act (1-5), actTitle, title, text, targetTime (optional "00:00 - 02:00" from an imported SOP)
 *   register, wpm, color, hex        <- derived from register, never entered by hand
 *   kind: 'core' | 'expansion'
 *   isEnabled                        <- "Include in Cut". Core is always true.
 *   expansionCategory                <- one of EXPANSION_CATEGORIES for expansions, else null
 *   pauseSeconds, retakeFlag         <- V3 (optional, default 0 / false); filled when blocks come from phases
 *   words, seconds                   <- derived: spoken words (cues excluded) over register WPM, plus pause
 *
 * Also reads Gemini output names: type -> kind, category -> expansionCategory, included -> isEnabled.
 */
export function normalizeBlock(b) {
  const x = b && typeof b === 'object' ? b : {};
  const reg = resolveRegister(x.register);
  const kind = (x.kind ?? x.type) === 'expansion' ? 'expansion' : 'core';
  const isExpansion = kind === 'expansion';
  const wantedCategory = x.expansionCategory ?? x.category;
  const text = typeof x.text === 'string' ? x.text : '';
  const words = countSpokenWords(text);
  const pauseSeconds = clamp(Math.round((Number(x.pauseSeconds) || 0) * 10) / 10, 0, 600);

  return {
    id: str(x.id) || makeId('blk'),
    act: clamp(Math.round(Number(x.act)) || 1, 1, 5),
    actTitle: str(x.actTitle),
    title: str(x.title),
    text,
    targetTime: str(x.targetTime),
    register: reg.name,
    wpm: reg.wpm,
    color: reg.color,
    hex: reg.hex,
    kind,
    isEnabled: isExpansion ? (x.isEnabled ?? x.included) !== false : true,
    expansionCategory: isExpansion
      ? EXPANSION_CATEGORIES.includes(wantedCategory)
        ? wantedCategory
        : 'Extended Banter'
      : null,
    pauseSeconds,
    retakeFlag: x.retakeFlag === true,
    words,
    seconds: Math.round((words / reg.wpm) * 60 + pauseSeconds),
  };
}

export const createBlock = (partial = {}) => normalizeBlock(partial);

// ---------------------------------------------------------------------------
// 5-phase script structure
// ---------------------------------------------------------------------------

export const PHASE_STATUSES = Object.freeze(['pending', 'drafted', 'approved']);
export const DEFAULT_TARGET_LINE_RANGE = Object.freeze([15, 20]);

/** The 5 mandatory phases, in order. Phase N maps to legacy block `act` N. */
export const PHASE_DEFINITIONS = Object.freeze([
  Object.freeze({ id: 'phase_open_loop', key: 'open_loop', title: 'Open Loop', order: 1 }),
  Object.freeze({ id: 'phase_immersion', key: 'immersion', title: 'Immersion', order: 2 }),
  Object.freeze({ id: 'phase_re_hook', key: 're_hook', title: 'Re-Hook', order: 3 }),
  Object.freeze({ id: 'phase_klimaks', key: 'klimaks', title: 'Klimaks', order: 4 }),
  Object.freeze({ id: 'phase_outro', key: 'outro', title: 'Outro', order: 5 }),
]);

function normalizeLineRange(v) {
  if (Array.isArray(v) && v.length === 2) {
    const a = num(v[0]);
    const b = num(v[1]);
    if (a !== null && b !== null && a >= 0 && b >= 0) return [Math.round(Math.min(a, b)), Math.round(Math.max(a, b))];
  }
  return [...DEFAULT_TARGET_LINE_RANGE];
}

// A cue is stored without brackets ("bisik, dekat telinga"); in block text it is written as [cue].
const formatCue = (cue) => {
  const c = str(cue);
  if (!c) return '';
  return c.startsWith('[') ? c : `[${c}]`;
};

/** Line -> legacy block text: "[cue] dialog". Cue words are not counted toward timing. */
export function composeLineText(line) {
  const cue = formatCue(line?.cue);
  const dialog = typeof line?.dialog === 'string' ? line.dialog : '';
  if (cue && dialog.trim()) return `${cue} ${dialog}`;
  return cue || dialog;
}

/** Legacy block text -> { cue, dialog }. Only leading [bracket] groups become the cue. */
function splitLeadingCue(text) {
  const t = typeof text === 'string' ? text : '';
  const m = t.match(/^\s*((?:\[[^\]]*\]\s*)+)/);
  if (!m) return { cue: '', dialog: t };
  const groups = m[1].trim().match(/\[[^\]]*\]/g) || [];
  const cue = groups.length === 1 ? groups[0].slice(1, -1).trim() : m[1].trim();
  return { cue, dialog: t.slice(m[0].length) };
}

/**
 * Line shape: { id, register, cue, pauseSeconds, dialog, retakeFlag } plus derived { wpm, color, hex, words, seconds }.
 * Bridge fields { title, kind, isEnabled, expansionCategory, targetTime } carry legacy block metadata so the
 * blocks <-> phases conversion never loses anything.
 */
export function normalizePhaseLine(l) {
  const x = obj(l);
  const reg = resolveRegister(str(x.register) || DEFAULT_LINE_REGISTER);
  const dialog = typeof x.dialog === 'string' ? x.dialog : typeof x.text === 'string' ? x.text : '';
  const pauseSeconds = clamp(Math.round((Number(x.pauseSeconds) || 0) * 10) / 10, 0, 600);
  const words = countSpokenWords(dialog);
  const kind = (x.kind ?? x.type) === 'expansion' ? 'expansion' : 'core';
  const wantedCategory = x.expansionCategory ?? x.category;

  return {
    id: str(x.id) || makeId('line'),
    register: reg.name,
    cue: str(x.cue),
    pauseSeconds,
    dialog,
    retakeFlag: x.retakeFlag === true,
    wpm: reg.wpm,
    color: reg.color,
    hex: reg.hex,
    words,
    seconds: Math.round((words / reg.wpm) * 60 + pauseSeconds),
    // bridge fields
    title: str(x.title),
    kind,
    isEnabled: kind === 'expansion' ? (x.isEnabled ?? x.included) !== false : true,
    expansionCategory:
      kind === 'expansion'
        ? EXPANSION_CATEGORIES.includes(wantedCategory)
          ? wantedCategory
          : 'Extended Banter'
        : null,
    targetTime: str(x.targetTime),
  };
}

export const createPhaseLine = (partial = {}) => normalizePhaseLine(partial);

function normalizePhase(p, def) {
  const x = obj(p);
  const lines = Array.isArray(x.lines) ? x.lines.map(normalizePhaseLine) : [];
  let status = PHASE_STATUSES.includes(x.status) ? x.status : lines.length ? 'drafted' : 'pending';
  if (!lines.length) status = 'pending'; // an empty phase cannot be drafted or approved
  return {
    id: def.id,
    key: def.key,
    title: str(x.title) || def.title,
    beatSummary: str(x.beatSummary),
    status,
    targetLineRange: normalizeLineRange(x.targetLineRange),
    lines,
  };
}

/**
 * Always returns exactly 5 phases in PHASE_DEFINITIONS order. Accepts an array, an object keyed by phase key,
 * or nothing. Line ids are made unique across the whole script.
 */
export function normalizePhases(list) {
  let arr = [];
  if (Array.isArray(list)) arr = list;
  else if (list && typeof list === 'object') arr = Object.entries(list).map(([k, v]) => ({ ...obj(v), key: obj(v).key ?? k }));

  const seen = new Set();
  return PHASE_DEFINITIONS.map((def, i) => {
    const byKey = arr.find((p) => p && (p.key === def.key || p.id === def.id));
    const byIndex = arr[i] && typeof arr[i] === 'object' && !arr[i].key && !arr[i].id ? arr[i] : undefined;
    const phase = normalizePhase(byKey ?? byIndex, def);
    phase.lines = phase.lines.map((line) => {
      let id = line.id;
      if (seen.has(id)) id = makeId('line');
      seen.add(id);
      return id === line.id ? line : { ...line, id };
    });
    return phase;
  });
}

/** Line count, spoken words, runtime and target-range status for one phase. */
export function getPhaseStats(phase) {
  const lines = Array.isArray(phase?.lines) ? phase.lines : [];
  const [min, max] = normalizeLineRange(phase?.targetLineRange);
  const count = lines.length;
  return {
    lineCount: count,
    words: lines.reduce((a, l) => a + (l.words || 0), 0),
    seconds: lines.reduce((a, l) => a + (l.seconds || 0), 0),
    minLines: min,
    maxLines: max,
    belowTarget: count > 0 && count < min,
    aboveTarget: count > max,
    withinTarget: count >= min && count <= max,
    retakeCount: lines.filter((l) => l.retakeFlag).length,
  };
}

// --- bridge: phases <-> blocks ------------------------------------------------

const fmtPause = (n) => String(Math.round(n * 10) / 10).replace(/\.0$/, '');
const PAUSE_TAG_G = /\[\s*PAUSE\s*:?\s*(\d+(?:[.,]\d+)?)?\s*(?:s|sec|detik)?\s*\]/gi;

/** Sum of every [PAUSE Xs] marker in a text. Cards use it to keep block.pauseSeconds in step with the text. */
export function pauseFromText(text) {
  let total = 0;
  String(text || '').replace(PAUSE_TAG_G, (_, n) => {
    total += Number(String(n || '1').replace(',', '.'));
    return '';
  });
  return Math.round(total * 10) / 10;
}

const cueGroups = (cue) => {
  const c = str(cue);
  if (!c) return [];
  return c.startsWith('[') ? (c.match(/\[[^\]]*\]/g) || []).map((g) => g.slice(1, -1).trim()) : [c];
};
const joinCue = (groups) => {
  const g = groups.filter(Boolean);
  return g.length > 1 ? g.map((x) => `[${x}]`).join(' ') : g[0] || '';
};

/** One phase's core lines -> ONE block. Every line, [SFX: ...] cue and [PAUSE Xs] marker lives in its text. */
function coreBlockFromLines(phase, index, lines) {
  const text = lines
    .map((l) => {
      const cue = formatCue(l.cue);
      const d = (l.dialog || '').trim();
      let row = cue && d ? `${cue} ${d}` : cue || d;
      if (l.pauseSeconds > 0) row = `${row ? `${row} ` : ''}[PAUSE ${fmtPause(l.pauseSeconds)}s]`;
      return row;
    })
    .join('\n');
  // The register that carries the most spoken words speaks for the whole phase.
  const weight = new Map();
  lines.forEach((l) => weight.set(l.register, (weight.get(l.register) || 0) + Math.max(1, l.words)));
  const register = [...weight.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || DEFAULT_LINE_REGISTER;
  return normalizeBlock({
    id: lines[0].id,
    act: index + 1,
    actTitle: phase.title,
    title: phase.title,
    text,
    targetTime: lines[0].targetTime,
    register,
    kind: 'core',
    pauseSeconds: lines.reduce((s, l) => s + l.pauseSeconds, 0),
    retakeFlag: lines.some((l) => l.retakeFlag),
  });
}

/**
 * phases -> legacy blocks. ONE core block per phase (5 cards in the editor), whatever the number of lines.
 * Expansion lines stay one block each. Phase N -> act N.
 */
export function blocksFromPhases(phases) {
  const out = [];
  normalizePhases(phases).forEach((phase, i) => {
    const core = phase.lines.filter((l) => l.kind !== 'expansion');
    if (core.length) out.push(coreBlockFromLines(phase, i, core));
    phase.lines
      .filter((l) => l.kind === 'expansion')
      .forEach((line, j) => {
        out.push(
          normalizeBlock({
            id: line.id,
            act: i + 1,
            actTitle: phase.title,
            title: line.title || `${phase.title} scene ${j + 1}`,
            text: composeLineText(line),
            targetTime: line.targetTime,
            register: line.register,
            kind: line.kind,
            isEnabled: line.isEnabled,
            expansionCategory: line.expansionCategory,
            pauseSeconds: line.pauseSeconds,
            retakeFlag: line.retakeFlag,
          })
        );
      });
  });
  return out;
}

/** Core block text -> phase lines. [PAUSE Xs] markers and cue-only rows are folded into the neighbouring line. */
function linesFromCoreBlock(b) {
  const rows = String(b.text || '').split('\n').filter((r) => r.trim());
  const base = { register: b.register, kind: 'core', targetTime: b.targetTime };
  const lines = [];
  let pendingCues = [];
  let pendingPause = 0;
  for (const row of rows) {
    let pause = 0;
    const clean = row.replace(PAUSE_TAG_G, (_, n) => {
      pause += Number(String(n || '1').replace(',', '.'));
      return ' ';
    });
    const { cue, dialog } = splitLeadingCue(clean.trim());
    if (!dialog.trim()) {
      pendingCues.push(...cueGroups(cue));
      if (lines.length && !pendingCues.length) lines[lines.length - 1].pauseSeconds += pause;
      else pendingPause += pause;
      continue;
    }
    lines.push({ ...base, cue: joinCue([...pendingCues, ...cueGroups(cue)]), dialog: dialog.trim(), pauseSeconds: pause + pendingPause });
    pendingCues = [];
    pendingPause = 0;
  }
  if (pendingCues.length || pendingPause) lines.push({ ...base, cue: joinCue(pendingCues), dialog: '', pauseSeconds: pendingPause });
  if (!lines.length) lines.push({ ...base, cue: '', dialog: '', pauseSeconds: 0 });
  // Pause the text does not mention (an old block.pauseSeconds) rides on the last line, so timing never changes.
  const marked = lines.reduce((s, l) => s + l.pauseSeconds, 0);
  if ((Number(b.pauseSeconds) || 0) > marked) lines[lines.length - 1].pauseSeconds += b.pauseSeconds - marked;
  return lines.map((l, i) => ({ ...l, id: i === 0 ? b.id : `${b.id}_${i + 1}`, retakeFlag: i === 0 ? b.retakeFlag : false, title: i === 0 ? b.title : '' }));
}

function blockToLine(b) {
  const { cue, dialog } = splitLeadingCue(b.text);
  return normalizePhaseLine({
    id: b.id,
    register: b.register,
    cue,
    pauseSeconds: b.pauseSeconds,
    dialog,
    retakeFlag: b.retakeFlag,
    title: b.title,
    kind: b.kind,
    isEnabled: b.isEnabled,
    expansionCategory: b.expansionCategory,
    targetTime: b.targetTime,
  });
}

const linesSignature = (lines) =>
  lines.map((l) => `${l.id}|${l.register}|${l.pauseSeconds}|${composeLineText(l)}`).join('\n');

/**
 * Flat legacy blocks -> 5 phases (act N -> phase N). `previous` phases supply beatSummary, targetLineRange and
 * status. A phase stays 'approved' only if its lines did not change.
 */
export function phasesFromBlocks(blocks, previous = []) {
  const list = Array.isArray(blocks) ? blocks.map(normalizeBlock) : [];
  const prevByKey = new Map(normalizePhases(previous).map((p) => [p.key, p]));
  return normalizePhases(
    PHASE_DEFINITIONS.map((def, i) => {
      const mine = list.filter((b) => b.act === i + 1);
      const old = prevByKey.get(def.key);
      const lines = mine.flatMap((b) => (b.kind === 'core' && /\n|\[\s*PAUSE/i.test(b.text) ? linesFromCoreBlock(b) : [blockToLine(b)]));

      let beatSummary = old?.beatSummary || '';
      if (!beatSummary) {
        const custom = mine.find((b) => b.actTitle)?.actTitle;
        // A custom act title from an imported SOP is kept as the beat summary.
        if (custom && custom !== def.title && !DEFAULT_ACT_TITLES.includes(custom)) beatSummary = custom;
      }

      let status = lines.length ? 'drafted' : 'pending';
      if (old?.status === 'approved' && lines.length && linesSignature(old.lines) === linesSignature(lines)) {
        status = 'approved';
      }
      return { key: def.key, title: old?.title, beatSummary, status, targetLineRange: old?.targetLineRange, lines };
    })
  );
}

/** Legacy episodes with many core beats per act -> one core block per act. Lossless for text and pauses. */
export const unifyActBlocks = (blocks, previousPhases = []) => blocksFromPhases(phasesFromBlocks(blocks, previousPhases));

/** How many acts still hold more than one core beat (the old per-line cards). */
export const countSplitActs = (blocks) =>
  [1, 2, 3, 4, 5].filter((a) => (Array.isArray(blocks) ? blocks : []).filter((b) => b.act === a && b.kind === 'core').length > 1).length;

// Fingerprint of the blocks as last synced. If blocks change without matching phases (a legacy component
// edited them), the fingerprint no longer matches and the blocks win.
function hashBlocks(blocks) {
  const s = JSON.stringify(
    blocks.map((b) => [
      b.id, b.act, b.actTitle, b.title, b.text, b.targetTime, b.register,
      b.kind, b.isEnabled, b.expansionCategory, b.pauseSeconds, b.retakeFlag,
    ])
  );
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${s.length.toString(36)}-${h.toString(36)}`;
}

// Same idea for the phase side: only line content matters, because only lines produce blocks.
function hashPhases(phases) {
  const s = JSON.stringify(
    phases.map((p) =>
      p.lines.map((l) => [
        l.id, l.register, l.cue, l.pauseSeconds, l.dialog, l.retakeFlag,
        l.title, l.kind, l.isEnabled, l.expansionCategory, l.targetTime,
      ])
    )
  );
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${s.length.toString(36)}-${h.toString(36)}`;
}

// ---------------------------------------------------------------------------
// Release package (steps 2A, 2B, 3, 4, 5)
// ---------------------------------------------------------------------------

export const THUMBNAIL_VARIANTS = Object.freeze(['A', 'B', 'C']);
export const DEFAULT_HEADPHONE_NOTE = 'Pakai headphone atau earphone untuk pengalaman terbaik.';
export const DEFAULT_CONTENT_TYPE = 'Roleplay ASMR (fiksi audio)';
export const DEFAULT_DISCLAIMER =
  'Seluruh suara di video ini adalah 100% human voice acting (akting suara manusia asli, bukan AI). ' +
  'Cerita, karakter, dan kejadian bersifat fiktif.';

/** "YYYYMMDD_DIO_JudulSingkat_v1": date in local time, title as PascalCase (max 5 words), version >= 1. */
export function buildStandardFileName(title, date = new Date(), version = 1) {
  const d = date == null ? new Date() : date instanceof Date ? date : new Date(date);
  const day = Number.isNaN(d.getTime()) ? new Date() : d;
  const ymd = `${day.getFullYear()}${pad2(day.getMonth() + 1)}${pad2(day.getDate())}`;
  const v = Math.max(1, Math.round(Number(version)) || 1);
  const short =
    String(title ?? '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, ' ')
      .trim()
      .split(' ')
      .filter(Boolean)
      .slice(0, 5)
      .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
      .join('')
      .slice(0, 32) || 'TanpaJudul';
  return `${ymd}_DIO_${short}_v${v}`;
}

/** Step 2A: file name + up to 10 title candidates, one selected, optionally locked. */
export function normalizeStep2A(s) {
  const x = obj(s);
  const titles = (Array.isArray(x.titles) ? x.titles : [])
    .map((t) => (typeof t === 'string' ? t : str(t?.title) || str(t?.youtubeTitle) || str(t?.text)))
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 10);
  return {
    fileName: str(x.fileName),
    titles,
    selectedTitleIndex: clamp(Math.round(Number(x.selectedTitleIndex)) || 0, 0, Math.max(0, titles.length - 1)),
    isTitleLocked: x.isTitleLocked === true,
  };
}

/** One thumbnail variant. `variant` is always A, B or C by position. animeVisualPrompt is English. */
export function normalizeReleaseThumbnail(t, index = 0) {
  const x = obj(t);
  return {
    variant: THUMBNAIL_VARIANTS[clamp(Math.round(Number(index)) || 0, 0, 2)],
    topLayer: str(x.topLayer),
    middleHook: str(x.middleHook),
    hotPinkWords: splitList(x.hotPinkWords, 10),
    bottomLayer: str(x.bottomLayer),
    animeVisualPrompt: str(x.animeVisualPrompt),
  };
}

/** Step 2B: up to 3 variants. */
export function normalizeStep2B(s) {
  const x = obj(s);
  return { thumbnails: (Array.isArray(x.thumbnails) ? x.thumbnails : []).slice(0, 3).map(normalizeReleaseThumbnail) };
}

/** Step 3: same fields as the legacy notionProps. */
export const normalizeStep3Notion = (n) => normalizeNotionProps(n);

/**
 * Step 4: YouTube description parts. All text fields. `timestamps` and `socialLinks` are multi-line text,
 * `hashtags` is "#a #b". A missing headphoneNote / contentType / disclaimer gets the Bahasa default;
 * one the user emptied stays empty.
 */
export function normalizeStep4Description(s) {
  const x = obj(s);
  return {
    openingQuote: str(x.openingQuote),
    synopsis: str(x.synopsis),
    headphoneNote: str(x.headphoneNote, DEFAULT_HEADPHONE_NOTE),
    timestamps: textBlock(x.timestamps),
    socialLinks: textBlock(x.socialLinks),
    contentType: str(x.contentType, DEFAULT_CONTENT_TYPE),
    disclaimer: str(x.disclaimer, DEFAULT_DISCLAIMER),
    hashtags: str(x.hashtags),
  };
}

/** Step 5: premiere post + saved replies ({ id, label, text }; plain strings are accepted). */
export function normalizeStep5Community(s) {
  const x = obj(s);
  const savedReplies = (Array.isArray(x.savedReplies) ? x.savedReplies : [])
    .map((r) => (typeof r === 'string' ? { text: r } : obj(r)))
    .filter((r) => str(r.text))
    .slice(0, 30)
    .map((r) => ({ id: str(r.id) || makeId('reply'), label: str(r.label), text: str(r.text) }));
  return { premierePost: str(x.premierePost), savedReplies };
}

export function normalizeReleasePackage(rp) {
  const x = obj(rp);
  return {
    step2A: normalizeStep2A(x.step2A),
    step2B: normalizeStep2B(x.step2B),
    step3Notion: normalizeStep3Notion(x.step3Notion),
    step4Description: normalizeStep4Description(x.step4Description),
    step5Community: normalizeStep5Community(x.step5Community),
  };
}

// ---------------------------------------------------------------------------
// Live Stream Deck + Series Continuity preset
// ---------------------------------------------------------------------------

/** Starter content for a new deck (Bahasa Indonesia). Nothing here is injected by normalizeLiveStreamDeck. */
export const DEFAULT_LIVE_STREAM_TEMPLATE = Object.freeze({
  sessionTitle: 'Live Ngobrol Santai bareng Dio',
  casualTopics: Object.freeze([
    'Cerita singkat soal hari ini',
    'Hal kecil yang bikin senyum hari ini',
    'Cerita soal motor dan perjalanan malam',
    'Tanya-jawab santai dari chat',
  ]),
  chatPrompts: Object.freeze([
    'Halo semuanya, malam ini kalian lagi ngapain?',
    'Ada yang mau request cerita buat episode berikutnya?',
    'Kalau ada yang lagi capek, ketik "aku di sini" biar aku temenin.',
  ]),
  safeLoreBoundaries: Object.freeze([
    'Jangan menyanyi walau diminta chat: Dio punya pantangan menyanyi. Tolak dengan santai.',
    'Jangan menyebut atau menunjukkan dangling earrings, hoop earrings, atau perhiasan telinga mencolok: Dio hanya punya satu tindik stud titik hitam kecil di daun telinga.',
    'Jaga konsistensi: ulang tahun 24 Desember, alergi air mata, kalung rantai perak tipis, cincin perak minimalis.',
    'Jangan membocorkan alur episode yang belum rilis.',
  ]),
});

export function normalizeLiveStreamDeck(deck) {
  const x = obj(deck);
  return {
    id: str(x.id) || makeId('live'),
    sessionTitle: str(x.sessionTitle),
    casualTopics: toLines(x.casualTopics),
    chatPrompts: toLines(x.chatPrompts),
    safeLoreBoundaries: toLines(x.safeLoreBoundaries),
    updatedAt: str(x.updatedAt) || nowIso(),
  };
}

/** New deck pre-filled with the Bahasa starter template. `partial` overrides any field. */
export const createLiveStreamDeck = (partial = {}) =>
  normalizeLiveStreamDeck({
    sessionTitle: DEFAULT_LIVE_STREAM_TEMPLATE.sessionTitle,
    casualTopics: [...DEFAULT_LIVE_STREAM_TEMPLATE.casualTopics],
    chatPrompts: [...DEFAULT_LIVE_STREAM_TEMPLATE.chatPrompts],
    safeLoreBoundaries: [...DEFAULT_LIVE_STREAM_TEMPLATE.safeLoreBoundaries],
    ...obj(partial),
  });

export function normalizeContinuityPreset(preset) {
  const x = obj(preset);
  return {
    id: str(x.id) || makeId('cont'),
    seriesName: str(x.seriesName),
    universeSetting: str(x.universeSetting),
    pillar: str(x.pillar),
    pronounRegister: str(x.pronounRegister) || DEFAULT_PRONOUN_REGISTER,
    previousEvents: toLines(x.previousEvents, 100),
    activeNotes: str(x.activeNotes),
    updatedAt: str(x.updatedAt) || nowIso(),
  };
}

export const createContinuityPreset = (partial = {}) => normalizeContinuityPreset(partial);

// ---------------------------------------------------------------------------
// Episodes
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Production Sheet (per-phase mix notes + SFX rows with English Pixabay keywords)
// ---------------------------------------------------------------------------

/** Phase mix: { key, eq, ambience, edited }. SFX row: { id, phaseKey, cue, keyword, lineNumber, edited, manual, downloaded }. */
export function normalizeProductionSheet(ps) {
  const x = obj(ps);
  const phases = (Array.isArray(x.phases) ? x.phases : [])
    .map((p) => obj(p))
    .filter((p) => PHASE_DEFINITIONS.some((d) => d.key === p.key))
    .map((p) => ({ key: p.key, eq: str(p.eq), ambience: str(p.ambience), edited: p.edited === true }));
  const sfx = (Array.isArray(x.sfx) ? x.sfx : [])
    .map((r) => obj(r))
    .filter((r) => str(r.cue) || str(r.keyword))
    .slice(0, 80)
    .map((r) => ({
      id: str(r.id) || makeId('sfx'),
      phaseKey: PHASE_DEFINITIONS.some((d) => d.key === r.phaseKey) ? r.phaseKey : 'immersion',
      cue: str(r.cue),
      keyword: str(r.keyword),
      lineNumber: Math.max(0, Math.round(Number(r.lineNumber)) || 0),
      edited: r.edited === true,
      manual: r.manual === true,
      downloaded: r.downloaded === true, // v1.5.0: SFX file already downloaded from Pixabay
    }));
  return { phases, sfx, source: str(x.source), generatedAt: str(x.generatedAt) };
}

function normalizeChapters(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((c) => ({
      seconds: Math.max(0, Math.round(Number(c?.seconds)) || 0),
      time: str(c?.time),
      title: str(c?.title),
    }))
    .filter((c) => c.title);
}

function normalizeComments(list) {
  if (!Array.isArray(list)) return [];
  // Cap what goes into localStorage: 30 comments, 300 chars each.
  return list
    .filter((c) => c && typeof c.text === 'string' && c.text.trim())
    .slice(0, 30)
    .map((c) => ({
      text: c.text.trim().slice(0, 300),
      likes: Number(c.likes) || 0,
      author: typeof c.author === 'string' ? c.author.trim().slice(0, 80) : '',
      publishedAt: typeof c.publishedAt === 'string' ? c.publishedAt : '',
    }));
}

/** v1.7.0: { zoom 0.5-2.5, x, y (-50..50, % of the canvas) }. */
export function normalizeThumbArt(v) {
  const x = obj(v);
  const n = (val, d, lo, hi) => (Number.isFinite(Number(val)) && val !== '' && val !== null ? clamp(Number(val), lo, hi) : d);
  return { zoom: n(x.zoom, 1, 0.5, 2.5), x: n(x.x, 0, -50, 50), y: n(x.y, 0, -50, 50) };
}

/** v1.8.0 release formats for the Release Schedule. */
export const RELEASE_FORMAT_IDS = Object.freeze(['youtube', 'tiktok', 'live']);

/** v1.8.0: { date 'YYYY-MM-DD' | '', format 'youtube' | 'tiktok' | 'live' }. Stored per episode (Dashboard > Schedule). */
export function normalizeSchedule(v) {
  const x = obj(v);
  const date = str(x.date);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(new Date(`${date}T00:00:00`).getTime());
  return { date: valid ? date : '', format: RELEASE_FORMAT_IDS.includes(x.format) ? x.format : 'youtube' };
}

/** v1.6.0: { text, author, videoTitle, ideaId, seededAt } or null. */
function normalizeIdeaSeed(v) {
  const x = obj(v);
  const text = str(x.text);
  return text ? { text: text.slice(0, 600), author: str(x.author), videoTitle: str(x.videoTitle), ideaId: str(x.ideaId), seededAt: str(x.seededAt), category: str(x.category), register: str(x.register) } : null;
}

function normalizeCurve(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((p) => ({ ratio: Number(p?.ratio), watch: Number(p?.watch) }))
    .filter((p) => Number.isFinite(p.ratio) && Number.isFinite(p.watch))
    .sort((a, b) => a.ratio - b.ratio);
}

/** { open_loop: { label, time, raw }, ... }. Only the 5 phase keys are kept. */
export function normalizePhaseHeaders(h) {
  const x = obj(h);
  const out = {};
  for (const def of PHASE_DEFINITIONS) {
    const v = obj(x[def.key]);
    const label = str(v.label).slice(0, 200);
    const time = str(v.time).slice(0, 40);
    const raw = str(v.raw).slice(0, 300);
    if (label || time || raw) out[def.key] = { label, time, raw };
  }
  return out;
}

/**
 * AI Script Doctor state. `snapshot` holds the raw (pre-polish) 5-phase split so "Revert to Raw Script" can restore it:
 *   snapshot: { phases: [{ key, beatSummary, lines: [{ register, cue, pauseSeconds, dialog }] }], productionSheet, sfxKeywords }
 */
export function normalizePolish(p) {
  const x = obj(p);
  const snap = obj(x.snapshot);
  const snapshot = Array.isArray(snap.phases) && snap.phases.length
    ? {
        phases: snap.phases.map((ph) => ({
          key: str(obj(ph).key),
          beatSummary: str(obj(ph).beatSummary),
          lines: (Array.isArray(obj(ph).lines) ? obj(ph).lines : []).map((l) => ({
            register: str(obj(l).register, 'SOFT'),
            cue: str(obj(l).cue),
            pauseSeconds: Math.max(0, Number(obj(l).pauseSeconds) || 0),
            dialog: typeof obj(l).dialog === 'string' ? l.dialog : '',
          })),
        })),
        productionSheet: normalizeProductionSheet(snap.productionSheet),
        sfxKeywords: normalizeSfxKeywords(snap.sfxKeywords),
      }
    : null;
  return {
    applied: x.applied === true && Boolean(snapshot),
    polishedAt: str(x.polishedAt),
    revertedAt: str(x.revertedAt),
    modelUsed: str(x.modelUsed),
    log: (Array.isArray(x.log) ? x.log : []).map((l) => str(l)).filter(Boolean).slice(0, 24),
    stats: (Array.isArray(x.stats) ? x.stats : [])
      .map((r) => obj(r))
      .filter((r) => PHASE_DEFINITIONS.some((d) => d.key === r.key))
      .map((r) => ({ key: r.key, rawWords: Math.max(0, Math.round(Number(r.rawWords)) || 0), words: Math.max(0, Math.round(Number(r.words)) || 0), kept: r.kept === true })),
    snapshot,
  };
}

/**
 * Episode shape. Titles are free-form: no required tags or format.
 *
 * `tags` (array) and `seoTags` (comma-separated string for YouTube Studio) describe the same data.
 * If only one is filled, the other is derived from it. If both are filled they are kept as given,
 * so edit through one of them and let the other be derived.
 *
 * `impressions` and `ctr` (percent) stay manual because the YouTube API does not expose them.
 *
 * Script bridge: `phases` (5 phases of lines) and `blocks` (legacy flat array) always describe the same script.
 * Whichever side changed since the last sync wins, and the other is rebuilt from it:
 *   - phases changed (new components) -> blocks are rebuilt from phases
 *   - blocks changed (old components) -> phases are rebuilt from blocks
 *   - neither changed                 -> both are kept exactly as stored
 * `blocksSyncHash` and `phasesSyncHash` are the fingerprints that tell these cases apart. Never edit them by hand.
 * Without fingerprints (first migration), phases win if they contain lines, otherwise blocks win.
 */
export function normalizeEpisode(e) {
  const x = e && typeof e === 'object' ? e : {};
  const metrics = x.metrics && typeof x.metrics === 'object' ? x.metrics : {};
  const yt = x.youtube && typeof x.youtube === 'object' ? x.youtube : {};
  const created = str(x.createdAt) || nowIso();

  let tags = splitList(x.tags);
  let seoTags = str(x.seoTags);
  if (!tags.length && seoTags) tags = splitList(seoTags);
  if (!seoTags && tags.length) seoTags = tags.join(', ');

  const abPackets = normalizePackets(x.abPackets);
  const maxIndex = Math.max(0, abPackets.length - 1);

  const legacyStatus = EPISODE_STATUSES.includes(x.status) ? x.status : str(yt.videoId) ? 'published' : 'draft';
  const hasScript = (Array.isArray(x.blocks) && x.blocks.some((b) => b && typeof b.text === 'string' && b.text.trim())) || (Array.isArray(x.phases) && x.phases.some((p) => p && Array.isArray(p.lines) && p.lines.length));
  // v1.9.0: currentStep (active) + published. Episodes saved before v1.9.0 only have pipelineStep = finished steps.
  let pipe;
  if (Number.isInteger(x.currentStep) && x.currentStep >= 1 && x.currentStep <= 5) {
    pipe = pipelineFields(x.currentStep, x.published === true);
  } else {
    const done = Number.isInteger(x.pipelineStep) && x.pipelineStep >= 0 && x.pipelineStep <= 5 ? x.pipelineStep : stepFromLegacy(legacyStatus, hasScript);
    pipe = done >= 5 ? pipelineFields(5, true) : pipelineFields(done + 1, false);
  }
  const wpmCalibration = normalizeWpmCalibration(x.wpmCalibration);

  // --- phases <-> blocks bridge ---
  const phasesIn = normalizePhases(x.phases);
  const blocksIn = Array.isArray(x.blocks) ? x.blocks.map(normalizeBlock) : [];
  const phasesHaveLines = phasesIn.some((p) => p.lines.length > 0);
  const storedBlocksHash = str(x.blocksSyncHash);
  const storedPhasesHash = str(x.phasesSyncHash);
  const hasHashes = Boolean(storedBlocksHash && storedPhasesHash);
  const phasesChanged = hasHashes && storedPhasesHash !== hashPhases(phasesIn);
  const blocksChanged = hasHashes && storedBlocksHash !== hashBlocks(blocksIn);

  let phases = phasesIn;
  let blocks = blocksIn;
  if (hasHashes ? phasesChanged : phasesHaveLines) {
    blocks = blocksFromPhases(phasesIn); // new components edited the phases
  } else if (hasHashes ? blocksChanged : true) {
    phases = phasesFromBlocks(blocksIn, phasesIn); // old components edited the blocks (or first migration)
  }
  // Neither side changed since the last sync: both are kept exactly as stored.

  return {
    id: str(x.id) || makeId('ep'),
    schemaVersion: Math.round(num(x.schemaVersion) ?? 2),
    title: str(x.title),
    ...pipe,
    wpmCalibration, // v1.9.0
    thumbArt: normalizeThumbArt(x.thumbArt), // v1.7.0: character framing in the 16:9 thumbnail compositor
    schedule: normalizeSchedule(x.schedule), // v1.8.0: target publish date + release format
    fileName: str(x.fileName), // for example ASMR_Dio_...
    description: str(x.description),
    hashtags: str(x.hashtags), // "#asmr #roleplay"
    tags,
    seoTags,
    pillar: str(x.pillar), // PLAYLIST_PILLARS or custom
    pronounRegister: str(x.pronounRegister) || DEFAULT_PRONOUN_REGISTER, // PRONOUN_REGISTERS or custom
    sceneSetting: str(x.sceneSetting), // SCENE_SETTINGS or custom
    continuityPresetId: str(x.continuityPresetId),
    thumbnail: normalizeThumbnail(x.thumbnail, x.thumbnailText),
    abPackets,
    activePacketIndex: clamp(Math.round(Number(x.activePacketIndex)) || 0, 0, Math.min(2, maxIndex)),
    notionProps: normalizeNotionProps(x.notionProps),
    shortsCut: normalizeShortsCut(x.shortsCut),
    sfxKeywords: normalizeSfxKeywords(x.sfxKeywords),
    rawScript: typeof x.rawScript === 'string' ? x.rawScript : '',
    phaseHeaders: normalizePhaseHeaders(x.phaseHeaders), // v1.5.0: "FASE 1: ... (00:00 - 02:15)" shown as the Act subtitle badge
    polish: normalizePolish(x.polish), // v1.5.0: AI Script Doctor log + raw snapshot for "Revert to Raw Script"
    structuredAt: str(x.structuredAt),
    ideaSeed: normalizeIdeaSeed(x.ideaSeed), // v1.6.0: viewer comment from the Idea Vault this episode is built from
    phases: applyWpmToPhases(phases, wpmCalibration),
    blocks: applyWpmToBlocks(blocks, wpmCalibration),
    blocksSyncHash: hashBlocks(blocks),
    phasesSyncHash: hashPhases(phases),
    releasePackage: normalizeReleasePackage(x.releasePackage),
    productionSheet: normalizeProductionSheet(x.productionSheet),
    review: normalizeReview(x.review),
    seriesRecap: str(x.seriesRecap), // what happened in this episode + relationship status, fed to sequels
    chapters: normalizeChapters(x.chapters),
    metrics: {
      impressions: num(metrics.impressions), // manual
      ctr: num(metrics.ctr), // manual, percent
      views: num(metrics.views),
      likes: num(metrics.likes),
      commentCount: num(metrics.commentCount),
      averageViewDuration: num(metrics.averageViewDuration), // seconds
      averageViewPercentage: num(metrics.averageViewPercentage), // 0-100
      audienceWatchRatio30s: num(metrics.audienceWatchRatio30s), // 0-1
      retentionCurve: normalizeCurve(metrics.retentionCurve),
    },
    youtube: {
      videoId: str(yt.videoId),
      syncedAt: str(yt.syncedAt),
      durationSec: num(yt.durationSec),
      topComments: normalizeComments(yt.topComments),
    },
    createdAt: created,
    updatedAt: str(x.updatedAt) || created,
  };
}

/** New episode, stamped with the current schema version. */
export const createEpisode = (partial = {}) => normalizeEpisode({ schemaVersion: SCHEMA_VERSION, ...obj(partial) });

// Fills EMPTY release package sections from the legacy V2.1 fields. Never overwrites anything the user entered.
function seedReleasePackage(raw) {
  const rp = normalizeReleasePackage(raw.releasePackage);
  const title = str(raw.title);
  const packets = normalizePackets(raw.abPackets);
  const thumb = normalizeThumbnail(raw.thumbnail, raw.thumbnailText);

  // 2A
  if (!rp.step2A.fileName) rp.step2A.fileName = str(raw.fileName);
  if (!rp.step2A.titles.length) {
    const titles = [...new Set([title, ...packets.map((p) => p.youtubeTitle)].filter(Boolean))];
    rp.step2A = normalizeStep2A({ ...rp.step2A, titles, selectedTitleIndex: 0 });
  }

  // 2B
  if (!rp.step2B.thumbnails.length) {
    if (packets.length) {
      rp.step2B = normalizeStep2B({
        thumbnails: packets.map((p) => ({
          topLayer: p.topTag,
          middleHook: p.mainHook,
          bottomLayer: p.bottomTag,
          animeVisualPrompt: p.positivePrompt,
        })),
      });
    } else if (thumb.topTag || thumb.mainHook || thumb.bottomTag) {
      rp.step2B = normalizeStep2B({
        thumbnails: [{ topLayer: thumb.topTag, middleHook: thumb.mainHook, bottomLayer: thumb.bottomTag }],
      });
    }
  }

  // 3
  if (Object.values(rp.step3Notion).every((v) => !v)) rp.step3Notion = normalizeNotionProps(raw.notionProps);

  // 4
  const d = rp.step4Description;
  if (!d.synopsis) d.synopsis = str(raw.description);
  if (!d.hashtags) d.hashtags = str(raw.hashtags);
  if (!d.timestamps) {
    d.timestamps = normalizeChapters(raw.chapters)
      .map((c) => `${c.time || formatClock(c.seconds)} ${c.title}`)
      .join('\n');
  }
  return rp;
}

/**
 * Upgrades any episode (V2.1, partial, or already V3) to the current schema. Idempotent.
 *   - phases are built from legacy blocks, keeping every block's text, register, cue, title, expansion data
 *   - releasePackage is seeded from title, fileName, abPackets, thumbnail, notionProps, description,
 *     hashtags and chapters (empty sections only)
 *   - all legacy fields stay in place, so old components keep working
 * Episodes already at SCHEMA_VERSION are only normalized.
 */
export function migrateScriptSchema(rawEpisode) {
  const x = obj(rawEpisode);
  const version = num(x.schemaVersion);
  if (version !== null && version >= SCHEMA_VERSION) return normalizeEpisode(x);
  return normalizeEpisode({ ...x, releasePackage: seedReleasePackage(x), schemaVersion: SCHEMA_VERSION });
}

/**
 * Per-episode retention review (Episode Review tab). Empty until the user runs "Review Episode".
 * rules = 3 concrete next-episode rules; they are fed into later AI prompts (see reviewEngine.buildReviewRulesBlock).
 */
export function normalizeReview(r) {
  const x = obj(r);
  const list = (v, max = 8) => (Array.isArray(v) ? v : []).map((t) => str(t)).filter(Boolean).slice(0, max);
  const score = num(x.score);
  return {
    generatedAt: str(x.generatedAt),
    modelUsed: str(x.modelUsed),
    offline: x.offline === true,
    score: score === null ? null : clamp(Math.round(score * 10) / 10, 0, 10),
    hookAudit: str(x.hookAudit),
    dropOffDiagnosis: str(x.dropOffDiagnosis),
    packagingNote: str(x.packagingNote),
    favoriteMoments: list(x.favoriteMoments),
    requests: list(x.requests),
    audioFeedback: list(x.audioFeedback),
    rules: list(x.rules, 3),
  };
}

/**
 * Soft validation. Only a missing title or a title over YouTube's 100-char limit blocks saving.
 * Everything else is a warning.
 */
export function validateEpisode(ep) {
  const errors = [];
  const warnings = [];
  if (!ep.title) errors.push('Title is required.');
  if (ep.title.length > 100) errors.push('Title is over the 100-character YouTube limit.');
  if (!ep.blocks.length) warnings.push('No script blocks yet.');
  const { topTag, mainHook, bottomTag } = ep.thumbnail;
  if (!topTag || !mainHook || !bottomTag) warnings.push('Thumbnail text has an empty layer.');
  ep.abPackets.forEach((p, i) => {
    if (p.youtubeTitle.length > 100) warnings.push(`Option ${i + 1} title is over the 100-character YouTube limit.`);
  });
  (ep.phases || []).forEach((p) => {
    const s = getPhaseStats(p);
    if (s.lineCount && (s.belowTarget || s.aboveTarget)) {
      warnings.push(`${p.title} has ${s.lineCount} lines (target ${s.minLines}-${s.maxLines}).`);
    }
  });
  if (ep.releasePackage && !ep.releasePackage.step4Description.disclaimer) {
    warnings.push('Description disclaimer is empty (human voice acting statement).');
  }
  return { valid: errors.length === 0, errors, warnings };
}

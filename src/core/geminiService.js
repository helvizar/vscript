// VScript V3 - Gemini AI engine (V2.1 functions kept as is; the staged V3 pipeline is at the bottom).
// Calls Google's Gemini REST API straight from the browser with the user's own key.
//
// Language rule: creator content the AI writes (scripts, titles, thumbnail copy, Notion notes,
// descriptions, insights) is Bahasa Indonesia. Image generation prompts, visual trait notes and
// Pixabay SFX keywords are English. Messages meant for the app UI (errors, warnings) are English.
//
// Reliability: 429 and 503 are retried twice (1.5 s, then 3 s). If the selected model is still failing,
// the next discovered Flash models are tried. Every AI result carries `modelUsed` (exact model ID that
// answered, or null when the offline fallback ran) and `fellBack` (true when it was not the first choice).

import {
  CANONICAL_DIO_PROFILE,
  DEFAULT_CONTENT_TYPE as V3_DEFAULT_CONTENT_TYPE,
  DEFAULT_DISCLAIMER,
  DEFAULT_HEADPHONE_NOTE,
  DEFAULT_PRONOUN_REGISTER,
  EXPANSION_CATEGORIES,
  PHASE_DEFINITIONS,
  V3_REGISTER_KEYS,
  VOCAL_REGISTERS,
  buildStandardFileName,
  countSpokenWords,
  countWords,
  guessRegisterFromText,
  normalizeBlock,
  normalizeLiveStreamDeck,
  normalizeNotionProps,
  normalizePackets,
  normalizePhaseLine,
  normalizeReleaseThumbnail,
  normalizeSfxKeywords,
  normalizeStep2A,
  normalizeStep4Description,
  normalizeStep5Community,
  resolveRegister,
  splitList,
} from './schema.js';
import { loadContinuityPresets, loadLoreRules, loadSettings, saveSelectedModel } from './storageAdapter.js';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const FALLBACK_MODEL = 'models/gemini-2.5-flash';
const SHORT_RUNTIME_SECONDS = 600; // under 10 min -> expansions allowed
const RETRY_DELAYS_MS = [1500, 3000]; // exponential backoff, 2 retries per model
const MAX_FALLBACK_MODELS = 2;
const MODEL_CACHE_MS = 10 * 60 * 1000;
const MAX_IMAGE_BASE64_CHARS = 14_000_000; // about 10 MB of image data
const IMAGE_MIME = /^image\/(png|jpe?g|webp|heic|heif)$/i;

// Models that support generateContent but are not usable for JSON text work.
const EXCLUDED_MODELS = /embed|imagen|veo|aqa|tts|image|audio|live|robotics|computer-use|gemma|learnlm/i;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const asString = (v, fallback = '') => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const normalizeModelName = (m) => (String(m).startsWith('models/') ? m : `models/${m}`);

async function requestJson(url, init) {
  const res = await fetch(url, init);
  let data = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON body; handled below.
  }
  if (!res.ok) {
    const msg = data?.error?.message || res.statusText || 'Request failed';
    const err = new Error(`Gemini ${res.status}: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/**
 * Parses model output as JSON. Strips ```json fences, tolerates text around the JSON, and accepts an object
 * or an array. Throws Error('Invalid JSON.') when nothing parseable is found.
 */
export function parseJsonSafely(text) {
  const cleaned = String(text ?? '').replace(/```(?:json)?/gi, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // Fall through: look for the outermost object or array.
  }
  const candidates = [
    [cleaned.indexOf('{'), cleaned.lastIndexOf('}')],
    [cleaned.indexOf('['), cleaned.lastIndexOf(']')],
  ]
    .filter(([a, b]) => a !== -1 && b > a)
    .sort((x, y) => x[0] - y[0]);
  for (const [a, b] of candidates) {
    try {
      return JSON.parse(cleaned.slice(a, b + 1));
    } catch {
      // Try the next candidate.
    }
  }
  throw new Error('Invalid JSON.');
}

const parseJsonText = parseJsonSafely;

// ---------------------------------------------------------------------------
// Model auto-discovery
// ---------------------------------------------------------------------------

// Higher score = newer / preferred.
// Tier: hydrogen or gemini-4+ first, then gemini-3.x, then gemini-2.5, then the rest.
function scoreModel(m) {
  const id = `${m.name} ${m.displayName || ''}`.toLowerCase();
  const version = parseFloat((id.match(/gemini[- ](\d+(?:\.\d+)?)/) || [])[1] || '0');
  let score = /hydrogen/.test(id) ? 5000 : version * 1000;
  if (/flash/.test(id)) score += 20; // flash beats pro at equal version (speed, free-tier quota)
  else if (/pro/.test(id)) score += 10;
  if (/lite/.test(id)) score -= 15;
  if (/preview|exp/.test(id)) score -= 5; // stable beats preview at equal version
  return score;
}

const modelCache = new Map(); // apiKey -> { at, list }

/**
 * GET /v1beta/models, keep generateContent-capable text models, newest first.
 * Returns [{ name: 'models/...', displayName, description, score }]. Always fetches fresh.
 */
export async function fetchAvailableGeminiModels(apiKey) {
  if (!apiKey) throw new Error('Gemini API key missing.');
  const raw = [];
  let pageToken = '';
  do {
    const url =
      `${API_BASE}/models?pageSize=1000&key=${encodeURIComponent(apiKey)}` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
    const data = await requestJson(url);
    raw.push(...(data.models || []));
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  const list = raw
    .filter(
      (m) =>
        m.supportedGenerationMethods?.includes('generateContent') &&
        !EXCLUDED_MODELS.test(`${m.name} ${m.displayName || ''}`)
    )
    .map((m) => ({
      name: m.name,
      displayName: m.displayName || m.name.replace('models/', ''),
      description: m.description || '',
      score: scoreModel(m),
    }))
    .sort((a, b) => b.score - a.score);

  modelCache.set(apiKey, { at: Date.now(), list });
  return list;
}

// Cached for 10 minutes so a fallback decision does not cost an extra request.
async function getModelList(apiKey) {
  const hit = modelCache.get(apiKey);
  if (hit && Date.now() - hit.at < MODEL_CACHE_MS) return hit.list;
  return fetchAvailableGeminiModels(apiKey);
}

/** Fetches models and saves the best one as the selected model. Use for the Settings "Detect" button. */
export async function detectAndSaveBestModel(apiKey = loadSettings().geminiApiKey) {
  const models = await fetchAvailableGeminiModels(apiKey);
  if (models[0]) saveSelectedModel({ name: models[0].name, displayName: models[0].displayName });
  return models;
}

/**
 * Models to try, in order: the chosen model first (explicit > manual override > saved > newest discovered),
 * then up to two other discovered Flash models, best first.
 */
export async function buildModelChain(apiKey, preferred) {
  const s = loadSettings();
  let list = [];
  try {
    list = await getModelList(apiKey);
  } catch {
    // Discovery failed: continue with the saved model and the built-in fallback.
  }
  const chosen = preferred || s.geminiModelOverride || s.geminiModel;
  const first = normalizeModelName(chosen || list[0]?.name || FALLBACK_MODEL);
  const flash = list.map((m) => m.name).filter((n) => /flash/i.test(n) && n !== first);
  if (!flash.length && first !== FALLBACK_MODEL) flash.push(FALLBACK_MODEL);
  return [first, ...flash.slice(0, MAX_FALLBACK_MODELS)];
}

/** The model that would be tried first. */
export async function resolveModel(apiKey = loadSettings().geminiApiKey) {
  return (await buildModelChain(apiKey))[0];
}

// ---------------------------------------------------------------------------
// Core Gemini call: retry, then fall back to the next model
// ---------------------------------------------------------------------------

const isRetryable = (e) => e.status === 429 || e.status === 503;
// This model cannot help (gone, empty answer, broken JSON). A different model might.
const isModelProblem = (e) => e.status === 404 || e.kind === 'empty' || e.kind === 'parse';

async function requestOnce(apiKey, modelName, system, parts, temperature) {
  const url = `${API_BASE}/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const data = await requestJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json', temperature },
    }),
  });
  if (data.promptFeedback?.blockReason) {
    const err = new Error(`Gemini blocked the prompt: ${data.promptFeedback.blockReason}`);
    err.kind = 'blocked';
    throw err;
  }
  // Skip "thought" parts that thinking models may return.
  const text = (data.candidates?.[0]?.content?.parts || [])
    .filter((p) => !p.thought)
    .map((p) => p.text || '')
    .join('');
  if (!text) {
    const err = new Error('Gemini returned an empty response.');
    err.kind = 'empty';
    throw err;
  }
  try {
    return parseJsonText(text);
  } catch {
    const err = new Error('Gemini returned invalid JSON.');
    err.kind = 'parse';
    throw err;
  }
}

/**
 * Returns { json, modelUsed, fellBack }. Throws when every model failed, or at once for errors another
 * model cannot fix (bad key, permission, bad request, blocked prompt).
 * onStatus (optional) receives { type: 'retry', model, attempt, delayMs, status } and
 * { type: 'fallback', from, to } so the UI can show progress.
 */
async function generateJson({ apiKey, model, system, parts, temperature = 0.7, onStatus }) {
  const chain = await buildModelChain(apiKey, model);
  let lastError = null;

  for (const [i, modelName] of chain.entries()) {
    if (i > 0) onStatus?.({ type: 'fallback', from: chain[i - 1], to: modelName });
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      try {
        const json = await requestOnce(apiKey, modelName, system, parts, temperature);
        return { json, modelUsed: modelName, fellBack: i > 0 };
      } catch (e) {
        lastError = e;
        if (isRetryable(e)) {
          if (attempt < RETRY_DELAYS_MS.length) {
            const delayMs = RETRY_DELAYS_MS[attempt];
            onStatus?.({ type: 'retry', model: modelName, attempt: attempt + 1, delayMs, status: e.status });
            await sleep(delayMs);
            continue;
          }
          break; // retries used up, try the next model
        }
        if (isModelProblem(e)) break;
        throw e;
      }
    }
  }

  lastError.triedModels = chain;
  lastError.message = `${lastError.message} (tried ${chain.map((m) => m.replace('models/', '')).join(', ')})`;
  throw lastError;
}

const textParts = (prompt) => [{ text: prompt }];
const meta = (g) => ({ modelUsed: g.modelUsed, fellBack: g.fellBack });

// Runs the online path when a key exists, else (or on failure) the offline path.
// Result always has `offline`. Offline results have modelUsed null; a failed online attempt also adds `error`.
async function runOrFallback(options, online, offline) {
  const apiKey = options.apiKey ?? loadSettings().geminiApiKey;
  if (!apiKey) return { ...(await offline()), offline: true, modelUsed: null, fellBack: false };
  try {
    return { ...(await online(apiKey)), offline: false };
  } catch (e) {
    return { ...(await offline()), offline: true, modelUsed: null, fellBack: false, error: e.message };
  }
}

// ---------------------------------------------------------------------------
// Prompts: shared language rules and canon
// ---------------------------------------------------------------------------

const REGISTER_LIST = Object.keys(VOCAL_REGISTERS).join(' | ');
const CATEGORY_LIST = EXPANSION_CATEGORIES.join(' | ');

const LANGUAGE_RULES = `LANGUAGE RULES (strict):
- Write ALL creator-facing content in natural Bahasa Indonesia: script lines, titles, act and block titles, thumbnail text, descriptions, tags, hashtags, Notion notes, insights and ideas.
- Exceptions, which must be in English: image generation prompts (positivePrompt, negativePrompt), visual trait descriptions, and Pixabay SFX search keywords.
- JSON keys and fixed values (vocal registers, categories, kinds) stay exactly as specified, in English.`;

const SYSTEM_PROMPT = `You are the script architect inside VScript, a creator studio for voice-acted roleplay, comfort storytelling and ASMR-style YouTube episodes. Reply with ONLY valid JSON that matches the requested schema. No markdown, no commentary.
${LANGUAGE_RULES}`;

const formatLore = (rules) => (rules.length ? rules.map((r) => `- ${r.text}`).join('\n') : '(no canon rules set)');

// ---------------------------------------------------------------------------
// Script Auto-Architect
// ---------------------------------------------------------------------------

function splitParagraphs(raw) {
  const text = raw.replace(/\r\n/g, '\n').trim();
  let parts = text.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  if (parts.length < 5) parts = text.split('\n').map((s) => s.trim()).filter(Boolean);
  if (parts.length < 5) {
    // One-blob scripts: fall back to sentences. Very short scripts may still give fewer than 5 blocks.
    parts = text.match(/[^.!?]+[.!?]+["')\]]*\s*/g)?.map((s) => s.trim()) || parts;
  }
  return parts;
}

// Turns the AI's paragraph ranges into contiguous blocks covering every paragraph exactly once.
// The AI never returns the script text, so it cannot alter or truncate it.
function buildBlocksFromRanges(aiBlocks, paragraphs) {
  const n = paragraphs.length;
  const sorted = (Array.isArray(aiBlocks) ? aiBlocks : [])
    .map((b) => ({
      ...b,
      from: clamp(parseInt(b.from, 10), 0, n - 1),
      to: clamp(parseInt(b.to, 10), 0, n - 1),
    }))
    .filter((b) => Number.isFinite(b.from) && Number.isFinite(b.to))
    .sort((a, b) => a.from - b.from);

  const ranges = [];
  let cursor = 0;
  for (const b of sorted) {
    if (b.to < cursor) continue;
    const from = cursor;
    const to = Math.max(b.to, from);
    ranges.push({ ...b, from, to });
    cursor = to + 1;
  }
  if (!ranges.length) throw new Error('AI returned no usable blocks.');
  ranges[ranges.length - 1].to = n - 1; // absorb any uncovered tail

  let prevAct = 1;
  const blocks = ranges.map((r) => {
    const act = Math.max(prevAct, clamp(Math.round(Number(r.act)) || 1, 1, 5));
    prevAct = act;
    return normalizeBlock({
      act,
      actTitle: r.actTitle,
      register: r.register,
      kind: r.type,
      expansionCategory: r.category,
      title: r.title,
      text: paragraphs.slice(r.from, r.to + 1).join('\n\n'),
    });
  });

  // A script with no spine is useless: if nothing is Core, treat everything as Core.
  if (!blocks.some((b) => b.kind === 'core')) {
    return blocks.map((b) => normalizeBlock({ ...b, kind: 'core' }));
  }
  return blocks;
}

function normalizeHashtags(v) {
  return splitList(Array.isArray(v) ? v : String(v ?? '').split(/\s+/))
    .map((h) => (h.startsWith('#') ? h : `#${h}`).replace(/\s+/g, ''))
    .join(' ');
}

function normalizeThumbnailLayers(t, fallbackHook = '') {
  return {
    topTag: asString(t?.topTag, 'Roleplay / POV'),
    mainHook: asString(t?.mainHook, fallbackHook),
    bottomTag: asString(t?.bottomTag, '— [Slice of Life] [Comfort] —'),
  };
}

// Shorts snippet is a paragraph range of the real script, so the dialogue stays word-for-word.
function buildShortsCut(ai, paragraphs) {
  const n = paragraphs.length;
  const from = parseInt(ai?.from, 10);
  const to = parseInt(ai?.to, 10);
  const valid = Number.isFinite(from) && Number.isFinite(to) && n > 0;
  const a = valid ? clamp(Math.min(from, to), 0, n - 1) : 0;
  const b = valid ? clamp(Math.max(from, to), 0, n - 1) : 0;
  return {
    dialogue: valid ? paragraphs.slice(a, b + 1).join('\n\n') : '',
    promoText: asString(ai?.promoText),
    timing: '',
  };
}

async function architectOnline(apiKey, paragraphs, options) {
  const numbered = paragraphs.map((p, i) => `[${i}] ${p}`).join('\n\n');
  const prompt = `Split this numbered roleplay script into 5 Acts and package it for YouTube.

Return JSON exactly in this shape:
{
  "title": string,                 // max 70 chars, any format, NO mandatory tags like [M4F]
  "description": string,           // SEO description, 80-150 words
  "hashtags": string[],            // 3-5 hashtags, each starting with #
  "tags": string[],                // 10-15 SEO tags. Mostly Bahasa Indonesia; English only for established search terms such as "ASMR"
  "thumbnail": {
    "topTag": string,              // genre / POV eyebrow, e.g. "Romance Comedy / POV"
    "mainHook": string,            // bold center hook, max 6 words, punchy
    "bottomTag": string            // mood sub-tag, format "— [Tag] [Tag] —"
  },
  "notionProps": {
    "video": string,               // working video name
    "bRollIdeas": string,          // 3-5 visual B-roll ideas, one per line
    "cta": string,                 // one short call to action
    "hook": string,                // the opening hook line
    "mainPoints": string,          // 3-6 main story points, one per line starting with "- "
    "scriptStatus": "Draft"
  },
  "shortsCut": {
    "from": number,                // first paragraph index of the TikTok/Shorts snippet
    "to": number,                  // last paragraph index (inclusive)
    "promoText": string            // on-screen promo text, max 10 words
  },
  "sfxKeywords": string[],         // 8-15 short Pixabay sound effect search terms, ENGLISH
  "blocks": [
    {
      "from": number,              // first paragraph index in this block
      "to": number,                // last paragraph index (inclusive)
      "act": 1-5,
      "actTitle": string,          // short chapter-friendly title for the Act
      "register": ${REGISTER_LIST},
      "type": "core" | "expansion",
      "category": ${CATEGORY_LIST} | null,
      "title": string              // short block label
    }
  ]
}

Rules:
- Blocks must be in order, contiguous, and cover every paragraph from 0 to ${paragraphs.length - 1} exactly once.
- Every Act (1 to 5) gets at least one block, in ascending order, when the script is long enough.
- Pick "register" from the list. Choose the one that best matches the delivery of those lines.
- "core" = essential plot spine. "expansion" = optional scenes that can be cut without breaking the story (proximity ASMR, inner monologue, extended banter, emotional beats). "category" is null for core.
- shortsCut: pick contiguous paragraphs with the strongest emotional dialogue, about 70-130 spoken words (30-60 seconds).
- Do not rewrite or return the script text.

SCRIPT:
${numbered}`;

  const g = await generateJson({ apiKey, model: options.model, system: SYSTEM_PROMPT, parts: textParts(prompt), onStatus: options.onStatus });
  const ai = g.json;
  const tags = splitList(ai.tags, 15);
  return {
    title: asString(ai.title),
    description: asString(ai.description),
    hashtags: normalizeHashtags(ai.hashtags),
    tags,
    seoTags: tags.join(', '),
    thumbnail: normalizeThumbnailLayers(ai.thumbnail),
    notionProps: normalizeNotionProps({ scriptStatus: 'Draft', ...ai.notionProps }),
    shortsCut: buildShortsCut(ai.shortsCut, paragraphs),
    sfxKeywords: normalizeSfxKeywords(ai.sfxKeywords),
    blocks: buildBlocksFromRanges(ai.blocks, paragraphs),
    ...meta(g),
  };
}

// Offline: five Acts by word-count quintiles, all Core, registers by keyword cues.
// It cannot judge Core vs Expansion, so it never creates Expansion blocks.
function architectOffline(paragraphs) {
  const total = paragraphs.reduce((s, p) => s + countWords(p), 0) || 1;
  const groups = [[], [], [], [], []];
  let before = 0;
  for (const p of paragraphs) {
    const w = countWords(p);
    groups[clamp(Math.floor(((before + w / 2) / total) * 5), 0, 4)].push(p);
    before += w;
  }
  const blocks = groups
    .map((g, i) => ({ g, act: i + 1 }))
    .filter(({ g }) => g.length)
    .map(({ g, act }) => {
      const text = g.join('\n\n');
      return normalizeBlock({
        act,
        actTitle: `Act ${act}`,
        register: guessRegisterFromText(text),
        kind: 'core',
        title: `Act ${act}`,
        text,
      });
    });

  const firstLine = paragraphs[0].replace(/^#+\s*/, '');
  const firstSentence = firstLine.split(/(?<=[.!?])\s/)[0];
  const tags = ['roleplay', 'POV', 'comfort', 'storytelling', 'ASMR', 'voice acting'];
  return {
    title: firstLine.slice(0, 70),
    description: paragraphs.join(' ').slice(0, 300),
    hashtags: '',
    tags,
    seoTags: tags.join(', '),
    thumbnail: normalizeThumbnailLayers(null, firstSentence.split(/\s+/).slice(0, 6).join(' ')),
    notionProps: normalizeNotionProps({ hook: firstSentence, scriptStatus: 'Draft' }),
    shortsCut: { dialogue: '', promoText: '', timing: '' },
    sfxKeywords: [],
    blocks,
  };
}

/**
 * Paste a full raw script -> Acts 1-5 with vocal registers, Core/Expansion tags, 3-layer thumbnail
 * text, title, description, hashtags, tags, Notion notes, a Shorts snippet and SFX keywords.
 * options: { apiKey?, model?, onStatus? }
 */
export async function architectScript(rawScript, options = {}) {
  const raw = String(rawScript || '').trim();
  if (!raw) throw new Error('Script is empty.');
  const paragraphs = splitParagraphs(raw);
  return runOrFallback(
    options,
    (apiKey) => architectOnline(apiKey, paragraphs, options),
    () => architectOffline(paragraphs)
  );
}

// ---------------------------------------------------------------------------
// Expansion Module generator (only when runtime < 10 min)
// ---------------------------------------------------------------------------

const runtimeSeconds = (blocks) =>
  blocks.reduce((sum, b) => sum + (b.kind === 'core' || b.isEnabled !== false ? b.seconds || 0 : 0), 0);

/** Inserts blocks after the last block of their Act. Returns a new array. */
export function insertExpansions(blocks, modules) {
  const out = [...blocks];
  for (const m of modules) {
    let idx = -1;
    out.forEach((b, i) => {
      if (b.act <= m.act) idx = i;
    });
    out.splice(idx + 1, 0, m);
  }
  return out;
}

const OFFLINE_EXPANSION_HINTS = {
  'Proximity ASMR': '[Condong mendekat, suara nyaris berbisik. Tulis 2-3 baris kenyamanan dekat-mic di sini.]',
  'Inner Monologue': '[Tulis 2-3 baris karakter berbicara pada dirinya sendiri, bingung harus bilang apa.]',
  'Extended Banter': '[Tulis percakapan saling goda yang singkat, 4-6 baris.]',
  'Emotional Beat': '[Tulis momen tenang dan jujur, 2-3 baris, tempo lebih lambat.]',
};

function expansionsOffline(blocks, count) {
  const registerFor = {
    'Proximity ASMR': 'Whisper / Intimate',
    'Inner Monologue': 'Soft Comfort',
    'Extended Banter': 'Playful / Teasing',
    'Emotional Beat': 'Melancholic / Vulnerable',
  };
  const acts = [2, 3, 4, 3, 2, 4];
  const modules = Array.from({ length: count }, (_, i) => {
    const category = EXPANSION_CATEGORIES[i % EXPANSION_CATEGORIES.length];
    const act = acts[i % acts.length];
    return normalizeBlock({
      act,
      actTitle: blocks.find((b) => b.act === act)?.actTitle,
      register: registerFor[category],
      kind: 'expansion',
      expansionCategory: category,
      title: `${category} (draf)`,
      text: OFFLINE_EXPANSION_HINTS[category],
    });
  });
  return { modules };
}

async function expansionsOnline(apiKey, blocks, count, missingSeconds, loreRules, options) {
  const context = blocks
    .filter((b) => b.kind === 'core' || b.isEnabled !== false)
    .map(
      (b) =>
        `Act ${b.act} "${b.actTitle}" [${b.kind}${b.expansionCategory ? ' / ' + b.expansionCategory : ''}, ${b.register}]: ${b.text.slice(0, 500)}`
    )
    .join('\n\n');

  const prompt = `The episode runs ${Math.round(runtimeSeconds(blocks))}s and should reach about 10 minutes.
Write ${count} new Expansion Modules that add roughly ${Math.round(missingSeconds)} seconds in total.

CHARACTER CANON (never contradict):
${formatLore(loreRules)}

Return JSON exactly in this shape:
{
  "modules": [
    {
      "afterAct": 1-5,          // the Act this module is inserted after
      "category": ${CATEGORY_LIST},
      "title": string,
      "register": ${REGISTER_LIST},
      "text": string            // ready-to-read script lines in the same voice and stage-direction style as the script
    }
  ]
}

Rules:
- Optional scenes only. The story must still work without them.
- Do not repeat existing scenes. Mix categories.
- Match each module's length to its share of the missing time (about ${Math.round(missingSeconds / count)}s each at its register's speaking pace).
- Sound effects and vocal cues go in square brackets, like [napas pelan].

CURRENT SCRIPT:
${context}`;

  const g = await generateJson({ apiKey, model: options.model, system: SYSTEM_PROMPT, parts: textParts(prompt), onStatus: options.onStatus });
  const list = Array.isArray(g.json.modules) ? g.json.modules : [];
  const modules = list
    .filter((m) => asString(m.text))
    .map((m) => {
      const act = clamp(Math.round(Number(m.afterAct)) || 1, 1, 5);
      return normalizeBlock({
        act,
        actTitle: blocks.find((b) => b.act === act)?.actTitle,
        register: m.register,
        kind: 'expansion',
        expansionCategory: m.category,
        title: m.title,
        text: asString(m.text),
      });
    });
  if (!modules.length) throw new Error('AI returned no usable modules.');
  return { modules, ...meta(g) };
}

/**
 * Generates Expansion blocks (not yet inserted; use insertExpansions).
 * Returns { modules: [] } with a `reason` when runtime is already 10+ min, unless options.force.
 * options: { apiKey?, model?, count?, force?, loreRules?, onStatus? }
 */
export async function generateExpansionModules(blocks, options = {}) {
  const current = runtimeSeconds(blocks);
  if (!options.force && current >= SHORT_RUNTIME_SECONDS) {
    return {
      modules: [],
      runtimeSeconds: current,
      offline: false,
      modelUsed: null,
      fellBack: false,
      reason: 'Runtime is already 10 minutes or more.',
    };
  }
  const missingSeconds = Math.max(SHORT_RUNTIME_SECONDS - current, 60);
  const count = options.count || clamp(Math.ceil(missingSeconds / 90), 2, 6);
  const loreRules = options.loreRules ?? loadLoreRules();
  const result = await runOrFallback(
    options,
    (apiKey) => expansionsOnline(apiKey, blocks, count, missingSeconds, loreRules, options),
    () => expansionsOffline(blocks, count)
  );
  return { ...result, runtimeSeconds: current };
}

// ---------------------------------------------------------------------------
// Comment + retention analyzer
// ---------------------------------------------------------------------------

const REQUEST_CUES = /please|pls|can you|could you|more|next|again|tolong|bikin|lagi|dong|request/i;
const MOOD_CUES = {
  'sleep / relaxation': /sleep|tidur|relax|calm|tenang|insomnia/i,
  'laughter / fun': /laugh|lol|haha|funny|ngakak|lucu/i,
  'emotional / crying': /cry|tears|nangis|sedih|feels|emotional|baper/i,
  'affection / cuteness': /love|cute|sweet|aww|gemes|suka|manis/i,
  'voice praise': /voice|suara|acting|vocal/i,
};

// Offline notes are system messages, so they are English.
function retentionNotes(retention) {
  const notes = [];
  if (!retention) return notes;
  const { averageViewPercentage: pct, audienceWatchRatio30s: w30 } = retention;
  if (typeof w30 === 'number') {
    const p = Math.round(w30 * 100);
    notes.push(
      w30 < 0.6
        ? `Only ${p}% still watching at ~30s. The hook loses people: tighten the opening.`
        : w30 < 0.8
          ? `${p}% still watching at ~30s. Acceptable; a stronger hook can lift it.`
          : `${p}% still watching at ~30s. Strong opening.`
    );
  }
  if (typeof pct === 'number') {
    const p = Math.round(pct);
    notes.push(
      pct < 30
        ? `Average view is ${p}% of the video. Weak: check pacing in the middle Acts.`
        : pct < 50
          ? `Average view is ${p}% of the video. Average for long-form.`
          : `Average view is ${p}% of the video. Strong retention.`
    );
  }
  return notes;
}

function analyzeOffline({ comments = [], retention }) {
  const requests = comments
    .filter((c) => REQUEST_CUES.test(c.text))
    .sort((a, b) => (b.likes || 0) - (a.likes || 0))
    .slice(0, 5)
    .map((c) => ({ request: c.text.slice(0, 140), mentions: c.likes || 1, example: '' }));

  const moodInsights = Object.entries(MOOD_CUES)
    .map(([label, re]) => ({ label, n: comments.filter((c) => re.test(c.text)).length }))
    .filter((m) => m.n > 0)
    .sort((a, b) => b.n - a.n)
    .map((m) => `${m.n} comments mention ${m.label}.`);

  return {
    topRequests: requests,
    moodInsights,
    retentionInsights: retentionNotes(retention),
    nextEpisodeIdeas: [],
  };
}

async function analyzeOnline(apiKey, { comments = [], retention, videoTitle, durationSec }, options) {
  // Compact retention curve: a few points are enough for the model.
  const curve = retention?.curve || [];
  const sample = [0.1, 0.25, 0.5, 0.75, 0.9].map((r) => {
    const pt = curve.reduce(
      (best, p) => (Math.abs(p.ratio - r) < Math.abs(best.ratio - r) ? p : best),
      curve[0] || { ratio: r, watch: null }
    );
    return { at: `${Math.round(r * 100)}%`, audienceWatchRatio: pt?.watch ?? null };
  });

  const prompt = `Analyze viewer feedback and retention for one YouTube episode.

Return JSON exactly in this shape:
{
  "topRequests": [ { "request": string, "mentions": number, "example": string } ],
  "moodInsights": string[],
  "retentionInsights": string[],
  "nextEpisodeIdeas": string[]
}

Rules:
- Group similar comments into at most 6 audience requests. "mentions" = how many comments support it.
- "moodInsights": 2-4 short statements about what mood or feeling viewers respond to.
- "retentionInsights": 2-4 short statements tied to the numbers below. Do not invent numbers.
- "nextEpisodeIdeas": 2-4 concrete ideas for the next episode.
- Every string value is written in Bahasa Indonesia, even when the comments are in another language.

VIDEO: ${videoTitle || 'unknown'} (${durationSec || '?'} seconds)
RETENTION: ${JSON.stringify({
    averageViewDuration: retention?.averageViewDuration ?? null,
    averageViewPercentage: retention?.averageViewPercentage ?? null,
    audienceWatchRatio30s: retention?.audienceWatchRatio30s ?? null,
    curveSamples: sample,
  })}
COMMENTS (text, likes):
${comments.slice(0, 100).map((c) => `- (${c.likes || 0}) ${c.text.slice(0, 300)}`).join('\n')}`;

  const g = await generateJson({
    apiKey,
    model: options.model,
    system: SYSTEM_PROMPT,
    parts: textParts(prompt),
    temperature: 0.4,
    onStatus: options.onStatus,
  });
  const ai = g.json;
  const list = (v) => (Array.isArray(v) ? v.map(String) : []);
  return {
    topRequests: (Array.isArray(ai.topRequests) ? ai.topRequests : []).map((r) => ({
      request: asString(r.request),
      mentions: Number(r.mentions) || 0,
      example: asString(r.example),
    })),
    moodInsights: list(ai.moodInsights),
    retentionInsights: list(ai.retentionInsights),
    nextEpisodeIdeas: list(ai.nextEpisodeIdeas),
    ...meta(g),
  };
}

/**
 * input: {
 *   comments: [{ text, likes }],
 *   retention: { averageViewDuration, averageViewPercentage, audienceWatchRatio30s, curve },
 *   videoTitle?, durationSec?
 * }
 * options: { apiKey?, model?, onStatus? }
 */
export async function analyzeCommentsAndRetention(input, options = {}) {
  return runOrFallback(
    options,
    (apiKey) => analyzeOnline(apiKey, input, options),
    () => analyzeOffline(input)
  );
}

// ---------------------------------------------------------------------------
// Multimodal: reference image -> 3 A/B thumbnail packages
// ---------------------------------------------------------------------------

const EAR_WORDS = /\b(?:earrings?|piercings?|ear\s*studs?)\b/i;

// Canon beats the AI. Fixes what can be fixed in code and reports the rest as warnings.
function enforcePacketRules(packets, loreRules) {
  const warnings = [];
  const banEarrings = loreRules.some((r) => EAR_WORDS.test(r.text) && /\bno\b/i.test(r.text));

  const fixed = packets.map((p, i) => {
    let title = p.youtubeTitle;
    if (i === 0) {
      if (!/^POV:/.test(title)) {
        if (!/^POV\b/i.test(title)) warnings.push('Option 1 title did not start with "POV:", so the prefix was added.');
        title = `POV: ${title.replace(/^POV\s*[:\-–]?\s*/i, '')}`;
      }
    } else {
      if (/^POV\s*:/i.test(title)) {
        warnings.push(`Option ${i + 1} title started with "POV:", so the prefix was removed.`);
        title = title.replace(/^POV\s*:\s*/i, '');
      }
      if (/\baku\b/i.test(title)) warnings.push(`Option ${i + 1} title contains "Aku". Edit it before use.`);
    }

    let positivePrompt = p.positivePrompt;
    let negativePrompt = p.negativePrompt;
    if (banEarrings) {
      // Drop any comma-separated phrase of the positive prompt that mentions earrings or piercings.
      positivePrompt = positivePrompt
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && !EAR_WORDS.test(s))
        .join(', ');
      const missing = [];
      if (!/earring/i.test(negativePrompt)) missing.push('earrings');
      if (!/piercing/i.test(negativePrompt)) missing.push('piercings');
      negativePrompt = [negativePrompt, ...missing].filter(Boolean).join(', ');
    }
    return { ...p, youtubeTitle: title, positivePrompt, negativePrompt };
  });
  return { packets: fixed, warnings };
}

async function packetsOnline(apiKey, input, loreRules, options) {
  const { base64, mimeType, title, scriptText, notes } = input;
  const prompt = `You receive ONE character reference image and the character canon. Do three things.

1) Analyze the image: hair, eyes, expression, outfit, lighting mood. Describe each in short English.
2) Merge those traits with the canon below. The canon always wins: if the image contradicts it (for example earrings), follow the canon.
3) Create exactly 3 A/B testing thumbnail packages for this YouTube episode.

CHARACTER CANON (Dio):
${formatLore(loreRules)}

EPISODE TITLE: ${title || '(none yet)'}
EXTRA NOTES: ${notes || '(none)'}
SCRIPT EXCERPT:
${(scriptText || '(none)').slice(0, 3000)}

Return JSON exactly in this shape:
{
  "visualTraits": { "hair": string, "eyes": string, "expression": string, "outfit": string, "lightingMood": string },
  "packets": [
    {
      "optionName": string,       // short label, e.g. "Option 1: Emotional POV"
      "youtubeTitle": string,
      "topTag": string,           // genre / POV eyebrow
      "mainHook": string,         // bold center text, max 6 words
      "bottomTag": string,        // format "— [Tag] [Tag] —"
      "fontStyle": string,        // typography direction for the three text layers
      "positivePrompt": string,   // one comma-separated image generation prompt
      "negativePrompt": string    // comma-separated things to avoid
    }
  ]
}

Title rules:
- Option 1: the title MUST start with "POV:" and be written from the female listener's perspective toward Dio (the listener is the girl Dio is talking to; refer to Dio by name).
- Options 2 and 3: standard YouTube titles. They must NOT contain the word "Aku" and must NOT start with "POV:".
- The three options must take clearly different angles so the A/B test is meaningful.

Image prompt rules:
- positivePrompt and negativePrompt are English only. Include the character's traits from the image and the canon's visual rules (for example the silver necklace). Use motorcycle or helmet elements only when they fit the concept.
- Follow every visual rule in the canon. If it forbids something, never put it in positivePrompt and list it in negativePrompt.
- Reserve clean space in the composition for the thumbnail text.
Exactly 3 packets. Everything except visualTraits, positivePrompt and negativePrompt is Bahasa Indonesia.`;

  const g = await generateJson({
    apiKey,
    model: options.model,
    system: SYSTEM_PROMPT,
    parts: [{ inlineData: { mimeType, data: base64 } }, { text: prompt }],
    temperature: 0.8,
    onStatus: options.onStatus,
  });

  const packets = normalizePackets(g.json.packets);
  if (packets.length !== 3) throw new Error(`AI returned ${packets.length} packages instead of 3.`);
  const enforced = enforcePacketRules(packets, loreRules);
  const t = g.json.visualTraits || {};
  return {
    visualTraits: {
      hair: asString(t.hair),
      eyes: asString(t.eyes),
      expression: asString(t.expression),
      outfit: asString(t.outfit),
      lightingMood: asString(t.lightingMood),
    },
    packets: enforced.packets,
    warnings: enforced.warnings,
    ...meta(g),
  };
}

/**
 * Analyzes an uploaded character reference image, merges what it sees with the active Character & Lore
 * rules, and returns 3 A/B thumbnail packages ready for episode.abPackets.
 *
 *   input:   { base64, mimeType, title?, scriptText?, notes?, loreRules? }
 *            base64 may include a "data:image/...;base64," prefix. PNG, JPEG, WebP, HEIC, HEIF, up to about 10 MB.
 *   options: { apiKey?, model?, onStatus? }
 *   returns: { visualTraits, packets (3), warnings, modelUsed, fellBack, offline, error? }
 *
 * Option 1's title starts with "POV:" (female listener toward Dio); Options 2 and 3 are standard titles
 * without "Aku". Code enforces the "POV:" prefix and the earrings/piercings ban, and reports what it cannot
 * fix in `warnings`. Image analysis needs a Gemini key: offline returns no packets and an `error`.
 * Throws on invalid input (missing image, unsupported type, too large).
 */
export async function analyzeReferenceImageAndGenerateThumbnailPackets(input, options = {}) {
  const mimeType = String(input?.mimeType || '');
  const base64 = String(input?.base64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!base64) throw new Error('No reference image was provided.');
  if (!IMAGE_MIME.test(mimeType)) throw new Error('Unsupported image type. Use PNG, JPEG, WebP, HEIC or HEIF.');
  if (base64.length > MAX_IMAGE_BASE64_CHARS) throw new Error('Image is too large. Use an image under about 10 MB.');

  const loreRules = input.loreRules ?? loadLoreRules();
  const clean = { ...input, base64, mimeType };
  return runOrFallback(
    options,
    (apiKey) => packetsOnline(apiKey, clean, loreRules, options),
    () => ({
      visualTraits: null,
      packets: [],
      warnings: [],
      error: 'Reference image analysis needs a Gemini API key. Add one in settings.',
    })
  );
}

// ---------------------------------------------------------------------------
// YouTube description building blocks (@diovesper standard)
// ---------------------------------------------------------------------------
// The UI assembles the final description from these parts plus timestamps computed from the active blocks.

const GENERIC_HASHTAGS = [
  '#ASMRIndonesia',
  '#AudioRoleplay',
  '#BoyfriendPOV',
  '#ComfortStory',
  '#RomanceStory',
  '#AudioDramaIndonesia',
  '#RoleplayIndonesia',
  '#Diovesper',
];
const DEFAULT_RECOMMENDATION =
  'Pakai earphone atau headphone dengan volume sedang biar detail suara dan bisikannya kerasa lebih nyata.';
const DEFAULT_CONTENT_TYPE = 'Audio Roleplay, ASMR Indonesia, Boyfriend POV, Comfort & Romance Story';
const DEFAULT_SEO_TAGS = ['asmr indonesia', 'audio roleplay', 'boyfriend pov', 'comfort story', 'roleplay indonesia'];
const MIN_HASHTAGS = 8;

// Spoken words only: [cues] and (directions, editing notes) removed.
const spokenOnly = (t) =>
  String(t || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();

const stripQuotes = (s) => String(s || '').trim().replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').trim();

function toHashtagList(value) {
  const items = Array.isArray(value) ? value : String(value || '').split(/[\s,]+/);
  const seen = new Set();
  const out = [];
  for (const h of items) {
    const t = String(h).trim().replace(/\s+/g, '');
    if (t.replace('#', '').length < 2) continue;
    const tag = t.startsWith('#') ? t : `#${t}`;
    if (!seen.has(tag.toLowerCase())) {
      seen.add(tag.toLowerCase());
      out.push(tag);
    }
  }
  return out;
}

// At least 8 hashtags: pad with generic channel hashtags when the AI or the episode gave fewer.
function padHashtags(list) {
  const out = [...list];
  const seen = new Set(out.map((h) => h.toLowerCase()));
  for (const g of GENERIC_HASHTAGS) {
    if (out.length >= MIN_HASHTAGS) break;
    if (!seen.has(g.toLowerCase())) {
      out.push(g);
      seen.add(g.toLowerCase());
    }
  }
  return out;
}

function descriptionOffline(input) {
  const spoken = spokenOnly(input.script || input.snippet);
  const sentences = spoken.split(/(?<=[.!?])\s+/).filter(Boolean);

  const hook = stripQuotes(input.hook);
  const openingQuote = (hook && hook.length <= 120 ? hook : stripQuotes(sentences[0] || '')).slice(0, 140);

  const points = String(input.mainPoints || '')
    .split('\n')
    .map((l) => l.replace(/^[-•*\d.)\s]+/, '').trim())
    .filter(Boolean)
    .slice(0, 3)
    .map((p) => (/[.!?]$/.test(p) ? p : `${p}.`));
  const synopsis = points.length ? points.join(' ') : sentences.slice(0, 3).join(' ').slice(0, 320);

  const fromTags = (input.tags || []).slice(0, 6).map((t) => `#${String(t).replace(/\s+/g, '')}`);
  return {
    openingQuote,
    synopsis,
    recommendation: DEFAULT_RECOMMENDATION,
    contentType: DEFAULT_CONTENT_TYPE,
    hashtags: padHashtags(toHashtagList(fromTags)),
    seoTags: input.tags?.length ? splitList(input.tags, 20) : DEFAULT_SEO_TAGS,
  };
}

async function descriptionOnline(apiKey, input, loreRules, options) {
  const prompt = `Write the building blocks of a YouTube description for a voice-acted roleplay / ASMR episode on the channel @diovesper.

CHARACTER CANON (never contradict):
${formatLore(loreRules)}

EPISODE
Title: ${input.title || '(none)'}
Genre labels: ${[input.topTag, input.bottomTag].filter(Boolean).join(' | ') || '(none)'}
Hook: ${input.hook || '(none)'}
Main points:
${input.mainPoints || '(none)'}
Sound effects used (English search terms): ${(input.sfxKeywords || []).join(', ') || '(none)'}
Existing tags: ${(input.tags || []).join(', ') || '(none)'}

SCRIPT (spoken text only):
${spokenOnly(input.script).slice(0, 4000) || '(none)'}

Return JSON exactly in this shape:
{
  "openingQuote": string,
  "synopsis": string,
  "recommendation": string,
  "contentType": string,
  "hashtags": string[],
  "seoTags": string[]
}

Rules:
- openingQuote: ONE compelling line spoken by Dio. Prefer a line taken word for word from the script. No surrounding quotation marks.
- synopsis: 2 to 3 sentences of natural Bahasa Indonesia for viewers. Do not reveal the ending.
- recommendation: ONE casual Bahasa Indonesia sentence that starts with "Pakai earphone atau headphone" and is tailored to this episode's audio (for example close whispers, rain, a quiet room). No "Rekomendasi:" prefix. At most 30 words.
- contentType: 3 to 5 items separated by commas, adapted to the genre and title. For a comfort story: "Audio Roleplay, ASMR Indonesia, Boyfriend POV, Comfort & Romance Story". For a comedy: "Romance Comedy, POV Storytelling, Audio Drama Indonesia".
- hashtags: 8 to 12 relevant hashtags, each starting with #, no spaces inside.
- seoTags: 12 to 20 YouTube Studio tags without #. Mostly Bahasa Indonesia; English only for search terms such as "ASMR".`;

  const g = await generateJson({
    apiKey,
    model: options.model,
    system: SYSTEM_PROMPT,
    parts: textParts(prompt),
    onStatus: options.onStatus,
  });
  const ai = g.json;
  const fallback = descriptionOffline(input);
  return {
    openingQuote: stripQuotes(asString(ai.openingQuote)) || fallback.openingQuote,
    synopsis: asString(ai.synopsis, fallback.synopsis),
    recommendation: asString(ai.recommendation, fallback.recommendation),
    contentType: asString(ai.contentType, fallback.contentType),
    hashtags: padHashtags(toHashtagList(ai.hashtags)),
    seoTags: splitList(ai.seoTags, 20).length ? splitList(ai.seoTags, 20) : fallback.seoTags,
    ...meta(g),
  };
}

/**
 * Writes the AI parts of the standard description: opening quote, synopsis, recommendation, content type,
 * at least 8 hashtags and SEO tags. All Bahasa Indonesia.
 *   input:   { title, hook, mainPoints, snippet, script, sfxKeywords, topTag, bottomTag, tags, loreRules? }
 *   options: { apiKey?, model?, onStatus? }
 *   returns: { openingQuote, synopsis, recommendation, contentType, hashtags[], seoTags[], modelUsed, fellBack, offline, error? }
 * Offline it builds the parts from the episode's own text and the standard defaults.
 */
export async function generateDescriptionParts(input, options = {}) {
  const loreRules = input.loreRules ?? loadLoreRules();
  return runOrFallback(
    options,
    (apiKey) => descriptionOnline(apiKey, input, loreRules, options),
    () => descriptionOffline(input)
  );
}

// ===========================================================================
// V3: Staged AI Production Pipeline & Community Assistant
// ===========================================================================
// Every generator below takes ({ ...input }, options = {}) with options { apiKey?, model?, onStatus? }.
// The API key, selected model, lore rules and continuity presets are read through storageAdapter.
// Staged generators have no offline fallback: they throw an English Error when the key is missing or Gemini fails,
// so the UI can show it. They never mutate the episode they receive; the caller saves the returned data.
// Every result carries `modelUsed` and `fellBack` like the V2.1 functions.
//
// Language: spoken scripts, beat summaries, titles, Notion fields, descriptions, community text and live stream
// decks are Bahasa Indonesia. animeVisualPrompt and Pixabay SFX keywords/cues are English.

const V3_PHASE_LINE_TARGET = [16, 19]; // what the model is asked for
const V3_PHASE_LINE_ACCEPT = [15, 20]; // what the linter accepts; outside it the result carries a warning

const V3_SYSTEM = `You are the production-pipeline writer inside VScript, a creator studio for voice-acted Indonesian roleplay, comfort storytelling and ASMR-style YouTube episodes starring Dio V. Reply with ONLY valid JSON that matches the requested schema. No markdown fences, no commentary.
LANGUAGE RULES (strict):
- All creator-facing content is natural, casual spoken Bahasa Indonesia (scripts, beat summaries, titles, Notion fields, descriptions, community posts and replies, live stream decks).
- Exceptions, written in English: animeVisualPrompt and Pixabay sound-effect keywords or SFX cues.
- JSON keys and fixed values stay exactly as specified.
SPOKEN-STYLE RULES for any dialogue Dio says:
- Never use the formal word "tidak". Say "ga" or "ngga".
- Never use these poetic cliches or any form of them: kalut, topang, sendu, merengkuh, nestapa, sembilu, pilu, aksara, larat.
- Sound like a real person talking, not like a poem or a novel.`;

const v3Letter = '\\p{L}';
const v3Word = (alts, flags = 'iu') => new RegExp(`(?<!${v3Letter})(?:${alts})(?!${v3Letter})`, flags);

const V3_CLICHE_RE = v3Word(
  'kalut|kekalutan|topang|topangan|menopang|penopang|ditopang|sendu|kesenduan|merengkuh|rengkuh|rengkuhan|direngkuh|kurengkuh|nestapa|sembilu|pilu|memilukan|kepiluan|aksara|larat|melarat|kelaratan',
  'giu'
);
const V3_TIDAK_RE = v3Word('tidak', 'giu');
const V3_BRO_SLANG_RE = v3Word('guys|gaes|gais|bro|cuy', 'giu');
const V3_KALIAN_RE = v3Word('kalian', 'giu');
const V3_KAMU_RE = v3Word('kamu');
const V3_QUOTES_RE = /["'\u2018\u2019\u201C\u201D]/g;
const V3_SPOILER_RE = v3Word(
  'akhirnya|ternyata|endingnya|ending|berakhir|happy ending|sad ending|tamat|spoiler|bocoran|kebongkar|putus|balikan|jadian|menikah|nikah|meninggal|mati|selingkuh'
);

const V3_EARRING_TERMS = '(?:earrings?|ear\\s*piercings?|ear\\s*studs?|piercings?|anting(?:-anting)?|tindik(?:an)?|bertindik)';
const V3_NEGATORS = '(?:no|without|never|zero|none|tanpa|tidak|tak|ga|gak|ngga|nggak|bukan|dilarang|jangan|bebas)';
const V3_NEGATED_EARRING_RE = new RegExp(
  `(?<!${v3Letter})${V3_NEGATORS}\\s+(?:[\\p{L}-]+\\s+){0,3}?${V3_EARRING_TERMS}(?!${v3Letter})` +
    `(?:\\s*(?:,|/|and|or|dan|atau)\\s*(?:${V3_NEGATORS}\\s+)?${V3_EARRING_TERMS}(?!${v3Letter}))*`,
  'giu'
);
const V3_EARRING_RE = new RegExp(`(?<!${v3Letter})${V3_EARRING_TERMS}(?!${v3Letter})`, 'iu');
const V3_SINGING_RE = v3Word('nyanyi|nyanyiin|nyanyikan|menyanyi|menyanyikan|bernyanyi');
const V3_SINGING_REFUSAL_RE = v3Word(
  'ga mau|gak mau|ngga mau|nggak mau|ogah|ga bisa|gak bisa|ngga bisa|nggak bisa|ga akan|gak akan|ngga akan|nggak akan|menolak|nolak|pantang|dilarang|jangan'
);

const V3_PRONOUN_GUIDE = {
  'aku - kamu': { guide: 'Dio calls himself "aku" and the listener "kamu". Never use gue, lu, saya or anda.', banned: 'gue|gua|lu|loe|elu|elo|saya|anda' },
  'gue - lu': { guide: 'Dio calls himself "gue" and the listener "lu". Never use aku, kamu, saya or anda.', banned: 'aku|kamu|saya|anda' },
  'saya - kamu': { guide: 'Dio calls himself "saya" and the listener "kamu" (polite but warm). Never use aku, gue, lu or anda.', banned: 'aku|gue|gua|lu|loe|elu|elo|anda' },
  'anda - saya': { guide: 'Dio calls himself "saya" and addresses the listener as "anda" (formal). Never use aku, kamu, gue or lu.', banned: 'aku|kamu|gue|gua|lu|loe|elu|elo' },
};

const v3RegisterKey = (r) =>
  String(r || '')
    .toLowerCase()
    .replace(/\s*[-\u2013\u2014]\s*/, ' - ')
    .trim();

const v3PronounRule = (register) => V3_PRONOUN_GUIDE[v3RegisterKey(register)] || null;

const V3_PHASE_HINTS = {
  open_loop:
    'Hook the listener inside the first 2-3 lines (about 20-25 words). Open mid-moment, no greeting ritual, no summary of the story. ' +
    'For pillar "Boyfriend POV: Drama": start with immediate conflict, tension or emotional urgency. ' +
    'For pillar "Nemenin Kamu Tidur": start with immediate sensory closeness, comfort and a soothing bedtime atmosphere. ' +
    'End the phase with an open question or unfinished thought that makes the listener stay.',
  immersion: 'Deepen the scene: sensory detail, small physical moments, rhythm that slows the listener down. Build intimacy, do not rush the plot.',
  re_hook: 'A turn or reveal that renews curiosity around the middle of the episode: a new question, a small surprise, a shift in mood. Do not resolve it yet.',
  klimaks: 'The emotional peak and release of the tension built so far. Most honest, most vulnerable lines. Keep it spoken and human, never theatrical.',
  outro: 'A gentle landing. Settle the emotion, give warmth and closure in plain words. For bedtime episodes let the voice slow and soften toward sleep. No new conflicts.',
};

const V3_SCENE_VISUALS = {
  'Indonesian Domestic / Rumah / Kost':
    'an Indonesian kost room / rumah interior with a ceiling fan, tiled floor, louvered window, a simple kasur mattress and sandals by the door',
  Highschool: 'an Indonesian high school setting with classroom desks, corridor lockers and afternoon window light',
  Office: 'a modern Indonesian office with desks, laptops and city-view windows',
  'Tactical / Outdoor': 'an outdoor tactical setting with rugged terrain, gear and open sky',
};
const v3SceneVisual = (setting) => V3_SCENE_VISUALS[setting] || asString(setting, 'a cozy everyday setting');

// --- shared helpers ---------------------------------------------------------

const v3Meta = (g) => meta(g);

async function v3Generate(options, { prompt, temperature = 0.8 }) {
  const apiKey = options?.apiKey ?? loadSettings().geminiApiKey;
  if (!apiKey) throw new Error('Gemini API key missing. Add it in Settings.');
  return generateJson({
    apiKey,
    model: options?.model,
    system: V3_SYSTEM,
    parts: textParts(prompt),
    temperature,
    onStatus: options?.onStatus,
  });
}

const v3Canon = (loreRules) => `CHARACTER CANON (never contradict):
${formatLore(loreRules)}
Hard rules: Dio never wears earrings or piercings. Dio never sings (he refuses or deflects). His birthday is 24 Desember. He has a tear allergy.
Dio's canonical look: ${CANONICAL_DIO_PROFILE.imagePrompt}.`;

/** Accepts a preset object, a preset id, or nothing. */
function v3ResolveContinuity(cp) {
  if (!cp) return null;
  if (typeof cp === 'string') {
    try {
      return loadContinuityPresets().find((p) => p.id === cp) || null;
    } catch {
      return null;
    }
  }
  return typeof cp === 'object' ? cp : null;
}

function v3ContinuityBlock(cp) {
  const p = v3ResolveContinuity(cp);
  if (!p) return '';
  const events = splitList(p.previousEvents, 100);
  const notes = asString(p.activeNotes);
  if (!events.length && !notes && !p.seriesName && !p.universeSetting) return '';
  return `SERIES CONTINUITY (canon from earlier episodes; stay consistent, do not contradict):
${p.seriesName ? `Series: ${p.seriesName}\n` : ''}${p.universeSetting ? `Universe: ${p.universeSetting}\n` : ''}previousEvents:
${events.length ? events.map((e) => `- ${e}`).join('\n') : '(none)'}
activeNotes: ${notes || '(none)'}`;
}

const v3Phases = (episode) => (Array.isArray(episode?.phases) ? episode.phases : []);
const v3Register = (episode) => asString(episode?.pronounRegister, DEFAULT_PRONOUN_REGISTER);

function v3EpisodeContext(episode, { hideEnding = false } = {}) {
  const phases = v3Phases(episode);
  const beats = PHASE_DEFINITIONS.map((def) => {
    const summary = phases.find((p) => p.key === def.key)?.beatSummary || '(not written yet)';
    const secret = hideEnding && (def.key === 'klimaks' || def.key === 'outro');
    return `- ${def.title}${secret ? ' [ENDING, SECRET: never hint at it]' : ''}: ${summary}`;
  }).join('\n');
  return `EPISODE
Working title: ${episode?.title || '(none)'}
Pillar: ${episode?.pillar || '(none)'}
Pronoun register: ${v3Register(episode)}
Scene setting: ${episode?.sceneSetting || '(none)'}
Beat summaries:
${beats}`;
}

const v3StripQuotes = (s) => String(s ?? '').replace(V3_QUOTES_RE, '').replace(/\s+/g, ' ').trim();

/** "tidak" -> "ga", keeping a capital first letter. */
const v3SanitizeDialog = (s) =>
  String(s ?? '')
    .replace(V3_TIDAK_RE, (m) => (m[0] === 'T' ? 'Ga' : 'ga'))
    .replace(/\s+/g, ' ')
    .trim();

/** Lowercase community text for one listener: no crowd slang, always addresses "kamu". */
function v3SanitizeCommunity(text, { ensureKamu = true } = {}) {
  let t = String(text ?? '')
    .trim()
    .replace(/^["\u201C\u201D']+|["\u201C\u201D']+$/g, '')
    .toLowerCase()
    .replace(V3_KALIAN_RE, 'kamu')
    .replace(V3_BRO_SLANG_RE, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([,.!?])/g, '$1')
    .trim();
  if (ensureKamu && t && !V3_KAMU_RE.test(t)) t = `${t} kamu ditunggu ya.`;
  return t;
}

function v3ScriptDigest(episode, perPhaseChars = 1100) {
  return v3Phases(episode)
    .map((p) => {
      const text = (p.lines || [])
        .map((l) => spokenOnly(l.dialog))
        .filter(Boolean)
        .join(' ');
      return text ? `## ${p.title}\n${text.slice(0, perPhaseChars)}` : '';
    })
    .filter(Boolean)
    .join('\n\n');
}

const v3LockedOrWorkingTitle = (episode) => {
  const a = episode?.releasePackage?.step2A;
  const t = a?.titles?.[a?.selectedTitleIndex ?? 0];
  return asString(t, asString(episode?.title));
};

function v3FormatClock(seconds) {
  const t = Math.max(0, Math.round(seconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

const v3LineSeconds = (l) =>
  (countSpokenWords(l.dialog) / resolveRegister(l.register).wpm) * 60 + (Number(l.pauseSeconds) || 0);

// ---------------------------------------------------------------------------
// 1. Phase blueprint
// ---------------------------------------------------------------------------

/**
 * Premise summary, English SFX keywords and one beat summary per mandatory phase.
 * continuityPreset: preset object or preset id; its previousEvents and activeNotes are injected as canon.
 * Returns { premiseSummary, sfxKeywords[], phases: [{ key, title, beatSummary }] x5, modelUsed, fellBack }.
 */
export async function generatePhaseBlueprint(
  { premise, pillar, pronounRegister, sceneSetting, continuityPreset, customNotes } = {},
  options = {}
) {
  const seed = asString(premise);
  if (!seed) throw new Error('Premise is empty. Write at least a one-line idea first.');
  const register = asString(pronounRegister, DEFAULT_PRONOUN_REGISTER);
  const loreRules = options.loreRules ?? loadLoreRules();
  const continuity = v3ContinuityBlock(continuityPreset);

  const prompt = `Plan a voice-acted episode as 5 mandatory phases. Do NOT write dialogue yet, only the plan.

${v3Canon(loreRules)}

PREMISE IDEA: ${seed}
Pillar: ${asString(pillar, '(none)')}
Pronoun register: ${register}${v3PronounRule(register) ? ` (${v3PronounRule(register).guide})` : ''}
Scene setting: ${asString(sceneSetting, '(none)')}
Extra notes from the creator: ${asString(customNotes, '(none)')}
${continuity ? `\n${continuity}\n` : ''}
Return JSON exactly in this shape:
{
  "premiseSummary": string,      // 2-4 sentences, Bahasa Indonesia. A cohesive summary of the episode premise.
  "sfxKeywords": string[],       // 8-15 short Pixabay sound effect search terms, ENGLISH (for example "rain on window")
  "phases": [
    { "key": "open_loop", "beatSummary": string },
    { "key": "immersion", "beatSummary": string },
    { "key": "re_hook",   "beatSummary": string },
    { "key": "klimaks",   "beatSummary": string },
    { "key": "outro",     "beatSummary": string }
  ]
}

Rules:
- beatSummary: 2-3 sentences of Bahasa Indonesia describing what happens and what the listener feels in that phase. A plan, not dialogue.
- The 5 phases must flow as one story: open_loop hooks, immersion deepens, re_hook renews curiosity, klimaks releases the emotion, outro lands gently.
- ${V3_PHASE_HINTS.open_loop}
${continuity ? '- Continue naturally from the series continuity above; reuse established facts, never contradict them.\n' : ''}- Respect the character canon. No earrings or piercings, no singing by Dio.`;

  const g = await v3Generate(options, { prompt, temperature: 0.85 });
  const ai = g.json || {};
  const list = Array.isArray(ai.phases) ? ai.phases : [];

  const phases = PHASE_DEFINITIONS.map((def) => {
    const hit = list.find((p) => p?.key === def.key) || list[def.order - 1];
    const beatSummary = asString(hit?.beatSummary);
    if (!beatSummary) throw new Error(`AI blueprint is missing the "${def.key}" phase. Try again.`);
    return { key: def.key, title: def.title, beatSummary };
  });

  return {
    premiseSummary: asString(ai.premiseSummary),
    sfxKeywords: normalizeSfxKeywords(ai.sfxKeywords),
    phases,
    ...v3Meta(g),
  };
}

// ---------------------------------------------------------------------------
// 2. Single phase expansion
// ---------------------------------------------------------------------------

const v3LineToText = (l) => {
  if (typeof l === 'string') return l.trim();
  const cue = asString(l?.cue);
  return [cue && `[${cue}]`, asString(l?.dialog ?? l?.text)].filter(Boolean).join(' ');
};

function v3CleanLines(raw) {
  const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.lines) ? raw.lines : [];
  const lines = arr
    .map((l) => {
      const dialog = v3SanitizeDialog(typeof l === 'string' ? l : l?.dialog ?? l?.text);
      if (!dialog) return null;
      const reg = String(l?.register || '').trim().toUpperCase();
      return normalizePhaseLine({
        register: V3_REGISTER_KEYS.includes(reg) ? reg : 'SOFT',
        cue: String(l?.cue ?? '').replace(/[\[\]]/g, '').trim(),
        pauseSeconds: clamp(Number(l?.pauseSeconds) || 0, 0, 8),
        dialog,
      });
    })
    .filter(Boolean);
  if (!lines.length) throw new Error('AI returned no dialogue lines. Try again.');
  return lines;
}

function v3FindViolations(lines, register) {
  const rule = v3PronounRule(register);
  const leakRe = rule ? v3Word(rule.banned, 'giu') : null;
  const problems = [];
  lines.forEach((l, i) => {
    const n = i + 1;
    const spoken = spokenOnly(l.dialog);
    const full = `${l.cue} ${l.dialog}`;
    const cliches = [...new Set((spoken.match(V3_CLICHE_RE) || []).map((w) => w.toLowerCase()))];
    if (cliches.length) problems.push(`line ${n} uses poetic cliche(s): ${cliches.join(', ')}`);
    const leaks = leakRe ? [...new Set((spoken.match(leakRe) || []).map((w) => w.toLowerCase()))] : [];
    if (leaks.length) problems.push(`line ${n} leaks pronoun(s) outside "${register}": ${leaks.join(', ')}`);
    if (V3_EARRING_RE.test(full.replace(V3_NEGATED_EARRING_RE, ' '))) problems.push(`line ${n} mentions earrings or piercings`);
    if (V3_SINGING_RE.test(full) && !V3_SINGING_REFUSAL_RE.test(full)) problems.push(`line ${n} has Dio singing`);
  });
  return problems;
}

/**
 * Expands ONE phase into 16-19 spoken lines of Bahasa Indonesia.
 * previousPhaseSummary / previousPhaseLastLines let the dialogue continue naturally. When omitted they are taken
 * from the previous phase of `episode`. One automatic rewrite is attempted if the draft breaks a language or lore rule.
 * Returns { phaseKey, status: 'drafted', beatSummary, lines: [{ id, register, cue, pauseSeconds, dialog, ... }],
 *           lineCount, estimatedSeconds, warnings[], modelUsed, fellBack }.
 */
export async function expandSinglePhase(
  { episode, phaseKey, previousPhaseSummary = '', previousPhaseLastLines = [] } = {},
  options = {}
) {
  const def = PHASE_DEFINITIONS.find((p) => p.key === phaseKey);
  if (!def) throw new Error(`Unknown phase "${phaseKey}". Use one of: ${PHASE_DEFINITIONS.map((p) => p.key).join(', ')}.`);
  if (!episode || typeof episode !== 'object') throw new Error('Episode is required.');

  const phases = v3Phases(episode);
  const idx = PHASE_DEFINITIONS.indexOf(def);
  const mine = phases.find((p) => p.key === phaseKey);
  const prev = idx > 0 ? phases.find((p) => p.key === PHASE_DEFINITIONS[idx - 1].key) : null;
  const next = idx < PHASE_DEFINITIONS.length - 1 ? phases.find((p) => p.key === PHASE_DEFINITIONS[idx + 1].key) : null;

  const beat = asString(mine?.beatSummary);
  const prevSummary = asString(previousPhaseSummary) || asString(prev?.beatSummary);
  let prevLines = (Array.isArray(previousPhaseLastLines) ? previousPhaseLastLines : []).map(v3LineToText).filter(Boolean);
  if (!prevLines.length && prev?.lines?.length) prevLines = prev.lines.slice(-3).map(v3LineToText).filter(Boolean);
  prevLines = prevLines.slice(-4);

  const register = v3Register(episode);
  const loreRules = options.loreRules ?? loadLoreRules();
  const continuity = v3ContinuityBlock(options.continuityPreset ?? episode.continuityPresetId);
  const [minL, maxL] = V3_PHASE_LINE_TARGET;

  const basePrompt = `Write the full spoken dialogue of ONE phase of a voice-acted episode.

${v3Canon(loreRules)}

${v3EpisodeContext(episode)}
${continuity ? `\n${continuity}\n` : ''}
PHASE TO WRITE NOW: ${def.title} (${def.key}), phase ${def.order} of 5
Beat for this phase: ${beat || '(none given: follow the episode beats above)'}
Phase guidance: ${V3_PHASE_HINTS[phaseKey]}

PRONOUN REGISTER: ${register}. ${v3PronounRule(register)?.guide || 'Use this pronoun pair consistently.'}

${
  idx === 0
    ? 'This is the very first phase of the episode. There is nothing before it.'
    : `WHAT CAME BEFORE (continue from here, do NOT repeat or summarize it):
Previous phase summary: ${prevSummary || '(none)'}
Last spoken lines of the previous phase:
${prevLines.length ? prevLines.map((l) => `> ${l}`).join('\n') : '(none)'}
Your first line must flow directly out of the last line above, as if the same take continues.`
}
${next?.beatSummary ? `\nWHAT COMES AFTER (do not do it yet, only leave room for it): ${next.beatSummary}` : ''}

Return JSON exactly in this shape:
{
  "lines": [
    { "register": "WHISPER" | "SOFT" | "NORMAL" | "INTENSE", "cue": string, "pauseSeconds": number, "dialog": string }
  ]
}

Rules:
- Exactly ${minL} to ${maxL} lines.
- "dialog": 1-2 short spoken sentences, roughly 10-22 words. Pure spoken text: no brackets, no stage directions inside it.
- "cue": a very short performance or sound direction, or "" when none. Either Bahasa Indonesia (for example "bisik, dekat telinga") or an English Pixabay-style SFX such as "SFX: rain on window". No square brackets.
- "pauseSeconds": 0 to 4, silence after the line. Use longer pauses at emotional beats. Keep the whole phase to about 2.4-2.8 minutes of speaking time.
- "register": WHISPER (softest, closest), SOFT (warm, default), NORMAL (conversational), INTENSE (urgent or emotional peak). Vary it with the emotion.
- Never use the word "tidak": write "ga" or "ngga".
- Never use: kalut, topang, sendu, merengkuh, nestapa, sembilu, pilu, aksara, larat.
- Use only the pronoun register given. Never mix in other pronouns.
- Do not summarize the story. Dio is speaking live to one listener ("kamu"), in the moment.
- Honor the canon: no earrings or piercings mentioned or implied, Dio never sings (if asked, he refuses playfully).`;

  let g = null;
  let lines = [];
  let problems = [];
  let feedback = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    g = await v3Generate(options, { prompt: basePrompt + feedback, temperature: 0.85 });
    lines = v3CleanLines(g.json);
    problems = v3FindViolations(lines, register);
    if (!problems.length) break;
    feedback = `\n\nYOUR PREVIOUS DRAFT BROKE THE RULES. Rewrite the whole phase and fix every problem:\n${problems.map((p) => `- ${p}`).join('\n')}`;
  }

  const warnings = problems.map((p) => `Draft still has an issue: ${p}.`);
  const [accMin, accMax] = V3_PHASE_LINE_ACCEPT;
  if (lines.length < accMin || lines.length > accMax) {
    warnings.push(`${def.title} has ${lines.length} lines (target ${accMin}-${accMax}).`);
  }

  return {
    phaseKey,
    status: 'drafted',
    beatSummary: beat,
    lines,
    lineCount: lines.length,
    estimatedSeconds: Math.round(lines.reduce((a, l) => a + v3LineSeconds(l), 0)),
    warnings,
    ...v3Meta(g),
  };
}

// ---------------------------------------------------------------------------
// 3. Step 2A: titles + standard file name
// ---------------------------------------------------------------------------

/**
 * Step 2A. Three A/B/C YouTube titles (Bahasa Indonesia, no quotation marks, no ending spoilers) and the standard
 * file name built from the first title.
 * Returns { fileName, titles[3], labels: ['A','B','C'], selectedTitleIndex: 0, isTitleLocked: false,
 *           step2A (ready to store), warnings[], modelUsed, fellBack }.
 */
export async function generateTitlesAndFileName({ episode } = {}, options = {}) {
  if (!episode || typeof episode !== 'object') throw new Error('Episode is required.');
  const loreRules = options.loreRules ?? loadLoreRules();
  const opening = (v3Phases(episode).find((p) => p.key === 'open_loop')?.lines || [])
    .slice(0, 3)
    .map((l) => spokenOnly(l.dialog))
    .filter(Boolean)
    .join(' ');

  const prompt = `Write 3 high-CTR YouTube title options for a voice-acted Indonesian roleplay / ASMR episode.

${v3Canon(loreRules)}

${v3EpisodeContext(episode, { hideEnding: true })}
Opening lines (what the viewer hears first): ${opening || '(none)'}

Return JSON exactly in this shape:
{ "titles": [ { "label": "A", "title": string }, { "label": "B", "title": string }, { "label": "C", "title": string } ] }

Rules:
- Natural Bahasa Indonesia, max 70 characters each, no clickbait lies.
- A, B and C must use three different angles (for example: a curious "what happens" angle, an emotional feeling angle, a comfort / situation angle).
- Absolutely NO quotation marks of any kind: no ", no ', no curly quotes. Do not quote a spoken line.
- NO ending spoilers: never reveal the outcome, the reveal or how the story resolves. Tease the feeling or the situation only.
- Match the pillar: "Boyfriend POV: Drama" promises tension; "Nemenin Kamu Tidur" promises comfort and sleep.
- Bracket tags such as [Boyfriend POV] are allowed. Do not mention earrings, piercings or singing.`;

  const g = await v3Generate(options, { prompt, temperature: 0.9 });
  const raw = Array.isArray(g.json?.titles) ? g.json.titles : Array.isArray(g.json) ? g.json : [];
  const titles = raw
    .map((t) => v3StripQuotes(typeof t === 'string' ? t : t?.title ?? t?.text))
    .filter(Boolean)
    .slice(0, 3);
  if (titles.length < 3) throw new Error(`AI returned ${titles.length} usable title(s) instead of 3. Try again.`);

  const warnings = titles.flatMap((t, i) => (V3_SPOILER_RE.test(t) ? [`Title ${'ABC'[i]} may hint at the ending. Check it before locking.`] : []));
  const fileName = buildStandardFileName(titles[0]);
  const step2A = normalizeStep2A({ fileName, titles, selectedTitleIndex: 0, isTitleLocked: false });

  return {
    fileName,
    titles: step2A.titles,
    labels: ['A', 'B', 'C'],
    selectedTitleIndex: 0,
    isTitleLocked: false,
    step2A,
    warnings,
    ...v3Meta(g),
  };
}

// ---------------------------------------------------------------------------
// 4. Step 2B: thumbnails + anime visual prompts
// ---------------------------------------------------------------------------

const V3_THUMB_CUES = [
  { re: /dusty[\s-]*pink/i, add: 'slicked-back dusty pink hair' },
  { re: /dark\b[^,.;]{0,25}\broots?\b/i, add: 'dark grown-out roots' },
  { re: /ice[\s-]*blue/i, add: 'ice-blue eyes' },
  { re: /silver[\s-]+chain/i, add: 'thin silver chain necklace' },
  { re: /2d[\s-]*anime[\s-]*manhwa/i, add: '2D anime-manhwa illustration style' },
  { re: /\bbright\b|\bwarm\b[^.,;]{0,15}\blight/i, add: 'bright warm lighting' },
  { re: /\bno\s+earrings?\b/i, add: 'no earrings' },
  { re: /\bno\s+(?:ear\s+)?piercings?\b|\bno\s+earrings?\s*(?:,|\/|&|and|or)\s*(?:ear\s+)?piercings?\b/i, add: 'no piercings' },
];
const V3_DOMESTIC_RE = /kost|rumah|indonesian\s+(?:home|house|bedroom|boarding|room)|ceiling\s+fan|tiled\s+floor|louver|batik|sarung|ubin|kipas/i;

/** Guarantees Dio's canonical cues, bright/warm lighting, the negative constraints and the Indonesian setting. */
function v3EnforceDioPrompt(prompt, sceneSetting) {
  let out = String(prompt || '').trim().replace(/[.\s]+$/, '');
  const add = [];
  for (const c of V3_THUMB_CUES) if (!c.re.test(out)) add.push(c.add);
  if (sceneSetting === 'Indonesian Domestic / Rumah / Kost' && !V3_DOMESTIC_RE.test(out)) {
    add.push(`set in ${v3SceneVisual(sceneSetting)}`);
  }
  if (add.length) out = out ? `${out}, ${add.join(', ')}` : add.join(', ');
  return out;
}

/**
 * Step 2B. Requires a locked title (Step 2A). Three thumbnail concepts (Variants A, B, C): topLayer, middleHook,
 * hotPinkWords, bottomLayer (Bahasa Indonesia) and an English animeVisualPrompt locked to the chosen title, the scene
 * setting, bright/warm lighting, Dio V.'s canonical features and "no earrings, no piercings".
 * Returns { lockedTitle, thumbnails[3], step2B (ready to store), modelUsed, fellBack }.
 */
export async function generateThumbnailsAndPrompts({ episode } = {}, options = {}) {
  if (!episode?.releasePackage?.step2A?.isTitleLocked) throw new Error('Lock a title in Step 2A before generating thumbnails.');

  const lockedTitle = v3LockedOrWorkingTitle(episode);
  const sceneSetting = asString(episode.sceneSetting);
  const loreRules = options.loreRules ?? loadLoreRules();

  const prompt = `Design 3 YouTube thumbnail concepts (Variants A, B, C) for one locked episode title.

${v3Canon(loreRules)}

LOCKED TITLE: ${lockedTitle}
${v3EpisodeContext(episode, { hideEnding: true })}
Scene setting visuals: ${v3SceneVisual(sceneSetting)}

Return JSON exactly in this shape:
{
  "thumbnails": [
    {
      "topLayer": string,            // small eyebrow text, Bahasa Indonesia, max 5 words (genre / POV)
      "middleHook": string,          // big bold hook, Bahasa Indonesia, max 6 words, matches the locked title's promise
      "hotPinkWords": string[],      // 1-3 words copied exactly from middleHook, to be highlighted hot pink
      "bottomLayer": string,         // mood sub-tag, Bahasa Indonesia, max 6 words
      "animeVisualPrompt": string    // ENGLISH, one detailed paragraph for an image generator
    }
  ]  // exactly 3 items: A, B, C, each with a clearly different composition
}

animeVisualPrompt rules:
- Style: 2D anime-manhwa illustration. Bright, warm lighting (soft warm light, never dark or gloomy).
- Always describe Dio V. with: ${CANONICAL_DIO_PROFILE.imagePrompt}.
- Set the scene in: ${v3SceneVisual(sceneSetting)}.
- Express the locked title's emotion and situation. Do not show the story's ending.
- End with these exact negative constraints: "no earrings, no piercings".
- A = emotional close-up, B = wider scene with a story moment, C = intimate POV-style framing.
- Never show Dio singing or holding a microphone.
- Text layers must NOT contain quotation marks.`;

  const g = await v3Generate(options, { prompt, temperature: 0.9 });
  const raw = Array.isArray(g.json?.thumbnails) ? g.json.thumbnails : Array.isArray(g.json) ? g.json : [];
  if (raw.length < 3) throw new Error(`AI returned ${raw.length} thumbnail concept(s) instead of 3. Try again.`);

  const thumbnails = raw.slice(0, 3).map((t, i) => {
    const middleHook = v3StripQuotes(t?.middleHook);
    const pinkPool = splitList(t?.hotPinkWords, 10).map(v3StripQuotes);
    let hotPinkWords = pinkPool.filter((w) => w && middleHook.toLowerCase().includes(w.toLowerCase()));
    if (!hotPinkWords.length && middleHook) hotPinkWords = [middleHook.split(/\s+/).slice(-1)[0]];
    return normalizeReleaseThumbnail(
      {
        topLayer: v3StripQuotes(t?.topLayer),
        middleHook,
        hotPinkWords,
        bottomLayer: v3StripQuotes(t?.bottomLayer),
        animeVisualPrompt: v3EnforceDioPrompt(t?.animeVisualPrompt, sceneSetting),
      },
      i
    );
  });

  return { lockedTitle, thumbnails, step2B: { thumbnails }, ...v3Meta(g) };
}

// ---------------------------------------------------------------------------
// 5. Steps 3, 4, 5: Notion, YouTube description, premiere post
// ---------------------------------------------------------------------------

const V3_DEFAULT_CHAPTERS = ['Pembuka', 'Mulai Tenang', 'Satu Pertanyaan', 'Puncaknya', 'Penutup'];

function v3BuildTimestamps(episode, chapterTitles) {
  let cursor = 0;
  const rows = [];
  v3Phases(episode).forEach((phase, i) => {
    const lines = (phase.lines || []).filter((l) => !(l.kind === 'expansion' && l.isEnabled === false));
    if (!lines.length) return;
    rows.push(`${v3FormatClock(cursor)} ${chapterTitles[i] || V3_DEFAULT_CHAPTERS[i] || phase.title}`);
    cursor += lines.reduce((a, l) => a + v3LineSeconds(l), 0);
  });
  return rows.length >= 3 ? rows.join('\n') : '';
}

/**
 * Steps 3, 4 and 5 in one call.
 *   step3Notion      the 6 Notion properties (Bahasa Indonesia)
 *   step4Description the 7 description blocks: openingQuote, synopsis, headphoneNote, timestamps (computed from the
 *                    script runtime, never guessed), socialLinks (kept from the episode, never invented),
 *                    contentType + the fixed "100% human voice acting" disclaimer, hashtags
 *   step5Community   lowercase personal premierePost (existing savedReplies are kept)
 * Returns { step3Notion, step4Description, step5Community, modelUsed, fellBack }, all ready to store.
 */
export async function generateFullReleaseAssets({ episode } = {}, options = {}) {
  if (!episode || typeof episode !== 'object') throw new Error('Episode is required.');
  const loreRules = options.loreRules ?? loadLoreRules();
  const title = v3LockedOrWorkingTitle(episode);
  const digest = v3ScriptDigest(episode);
  const existing = episode.releasePackage || {};

  const prompt = `Write the release assets (Notion properties, YouTube description parts, premiere community post) for a voice-acted Indonesian roleplay / ASMR episode on the channel @diovesper.

${v3Canon(loreRules)}

TITLE: ${title || '(none)'}
${v3EpisodeContext(episode)}
SFX keywords used (English): ${(episode.sfxKeywords || []).join(', ') || '(none)'}

SCRIPT EXCERPTS (spoken text):
${digest || '(no script yet: rely on the beat summaries)'}

Return JSON exactly in this shape:
{
  "step3Notion": {
    "video": string,         // working video name
    "bRollIdeas": string,    // 3-5 visual B-roll ideas, one per line
    "cta": string,           // one short call to action
    "hook": string,          // the opening hook line
    "mainPoints": string,    // 3-6 main story points, one per line starting with "- "
    "scriptStatus": "Draft"
  },
  "step4Description": {
    "openingQuote": string,  // ONE compelling line spoken by Dio, taken word for word from the script when possible, no quotation marks
    "synopsis": string,      // 2-3 sentences for viewers. Do not reveal the ending.
    "headphoneNote": string, // one casual sentence starting with "Pakai headphone atau earphone", tailored to this episode's audio
    "contentType": string,   // 3-5 items separated by commas, for example "Roleplay ASMR (fiksi audio), Boyfriend POV, Comfort Story"
    "hashtags": string[],    // 8-12 hashtags, each starting with #, no spaces inside
    "chapterTitles": string[] // exactly 5 short chapter titles, one per phase in order: open_loop, immersion, re_hook, klimaks, outro. They must not spoil the ending.
  },
  "step5Community": {
    "premierePost": string   // premiere announcement for the community tab
  }
}

premierePost rules:
- STRICTLY lowercase, no capital letters at all. Casual, warm, in Dio's voice.
- Talk to ONE person: address the listener personally with "kamu". Never "guys", "kalian", "bro", "cuy" or "gaes".
- 2-4 short sentences, no links, no spoilers, at most one emoji.
Notion and description text: natural Bahasa Indonesia. Respect the canon (no earrings or piercings, Dio never sings).`;

  const g = await v3Generate(options, { prompt, temperature: 0.8 });
  const ai = g.json || {};
  const n3 = ai.step3Notion || {};
  const d4 = ai.step4Description || {};
  const c5 = ai.step5Community || {};

  const step3Notion = normalizeNotionProps({
    video: asString(n3.video, title),
    bRollIdeas: Array.isArray(n3.bRollIdeas) ? n3.bRollIdeas.join('\n') : n3.bRollIdeas,
    cta: n3.cta,
    hook: n3.hook,
    mainPoints: Array.isArray(n3.mainPoints) ? n3.mainPoints.join('\n') : n3.mainPoints,
    scriptStatus: asString(n3.scriptStatus, 'Draft'),
  });

  const headphone = asString(d4.headphoneNote);
  const step4Description = normalizeStep4Description({
    openingQuote: stripQuotes(asString(d4.openingQuote)),
    synopsis: asString(d4.synopsis),
    headphoneNote: /^pakai (headphone|earphone)/i.test(headphone) ? headphone : DEFAULT_HEADPHONE_NOTE,
    timestamps: v3BuildTimestamps(episode, Array.isArray(d4.chapterTitles) ? d4.chapterTitles.map(v3StripQuotes) : []),
    socialLinks: existing.step4Description?.socialLinks || '',
    contentType: asString(d4.contentType, V3_DEFAULT_CONTENT_TYPE),
    disclaimer: DEFAULT_DISCLAIMER, // always keeps "100% human voice acting"
    hashtags: padHashtags(toHashtagList(d4.hashtags)).join(' '),
  });

  const premierePost = v3SanitizeCommunity(c5.premierePost);
  if (!premierePost) throw new Error('AI returned an empty premiere post. Try again.');
  const step5Community = normalizeStep5Community({
    premierePost,
    savedReplies: existing.step5Community?.savedReplies || [],
  });

  return { step3Notion, step4Description, step5Community, ...v3Meta(g) };
}

// ---------------------------------------------------------------------------
// 6. In-character community reply
// ---------------------------------------------------------------------------

// Regular live stream supporters. Matched on the typed name or @handle, ignoring case, "@" and diacritics.
const V3_SUPPORTERS = [
  { name: 'Selena', handle: '@selinabhumi', keys: ['selena', 'selinabhumi'] },
  { name: 'Eryn', handle: '@erynnaè', keys: ['eryn', 'erynnae'] },
];
const v3FoldName = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[@\s]/g, '');

export const recognizeSupporter = (viewerName) => {
  const key = v3FoldName(viewerName);
  return key ? V3_SUPPORTERS.find((s) => s.keys.includes(key)) || null : null;
};

/**
 * A warm, lowercase, in-character reply from Dio V. to one YouTube comment. Always speaks to "kamu" (aku - kamu).
 * viewerName: free text or handle. Selena / @selinabhumi and Eryn / @erynnaè are recognized as regular live stream
 * supporters and greeted naturally.
 * Returns { reply, viewerName, recognizedSupporter: 'Selena' | 'Eryn' | null, modelUsed, fellBack }.
 */
export async function generateInCharacterReply({ episode, commentText, viewerName = '' } = {}, options = {}) {
  const comment = asString(commentText);
  if (!comment) throw new Error('Comment text is empty.');
  const loreRules = options.loreRules ?? loadLoreRules();
  const supporter = recognizeSupporter(viewerName);
  const who = asString(viewerName);

  const prompt = `Write ONE reply from Dio V. to a YouTube comment on his episode.

${v3Canon(loreRules)}

EPISODE: ${asString(episode?.title, '(not specified)')}${episode?.pillar ? ` (${episode.pillar})` : ''}
COMMENT${who ? ` from ${who}` : ''}:
${comment.slice(0, 800)}
${
  supporter
    ? `\nThis viewer is ${supporter.name} (${supporter.handle}), a regular supporter who joins his live streams. Greet her warmly and naturally by name, like someone he already knows and is happy to see again. Do not make a big deal of it and do not mention "live stream supporter" as a label.`
    : ''
}
Return JSON exactly in this shape: { "reply": string }

Rules:
- Bahasa Indonesia, STRICTLY lowercase: no capital letters at all.
- Pronouns: dio says "aku", the commenter is "kamu". Talk to this ONE person, personally and warmly.
- Never use "guys", "kalian", "bro", "cuy" or "gaes". No crowd talk.
- 1-3 short sentences. Real, gentle, a little playful when it fits. At most one emoji.
- Never use "tidak" (say "ga" or "ngga") and none of: kalut, topang, sendu, merengkuh, nestapa, sembilu, pilu, aksara, larat.
- Respond to what the comment actually says. If it asks Dio to sing, he playfully refuses. Never mention earrings or piercings. Reveal nothing about unreleased episodes. Do not state his age or location.`;

  const g = await v3Generate(options, { prompt, temperature: 0.85 });
  const reply = v3SanitizeCommunity(v3SanitizeDialog(asString(g.json?.reply ?? g.json)));
  if (!reply) throw new Error('AI returned an empty reply. Try again.');

  return { reply, viewerName: who, recognizedSupporter: supporter?.name || null, ...v3Meta(g) };
}

// ---------------------------------------------------------------------------
// 7. Live stream deck
// ---------------------------------------------------------------------------

// Boundaries every deck must carry, added when the AI forgot them.
const V3_REQUIRED_BOUNDARIES = [
  { re: /24\s*desember/i, text: 'Ulang tahun Dio jatuh pada 24 Desember. Jangan ubah tanggal ini.' },
  { re: /nyanyi/i, text: 'Jangan menyanyi walau diminta chat: Dio punya pantangan menyanyi. Tolak dengan santai.' },
  { re: /\bIT\b|bidang\s+IT|dunia\s+IT/i, text: 'Pekerjaan Dio bukan di bidang IT. Kalau ditanya soal kerja, jawab santai tanpa detail dan jangan arahkan ke dunia IT.' },
  { re: /usia|umur|lokasi|domisili|tinggal di/i, text: 'Jangan sebut usia atau lokasi tinggal Dio. Alihkan dengan santai kalau ada yang menanyakan.' },
  { re: /anting|tindik/i, text: 'Jangan menyebut atau menunjukkan anting atau tindik: telinga Dio selalu polos.' },
];
const V3_PERSONAL_FACT_RE = /\b\d{2}\s*tahun\b|\bumur\b|\busia\b|tinggal di|domisili/i;

/**
 * A normalized Live Stream Topic & Q&A Deck in Bahasa Indonesia.
 *   topicIdea:    what the stream is about (optional)
 *   mood:         the vibe, for example "santai", "hangat", "ngantuk" (optional)
 *   existingDeck: a deck to refresh; its id is kept and its good items are reused
 * Returns the deck from normalizeLiveStreamDeck (id, sessionTitle, casualTopics, chatPrompts, safeLoreBoundaries,
 * updatedAt) plus modelUsed and fellBack.
 */
export async function generateLiveStreamDeck({ topicIdea = '', mood = '', existingDeck } = {}, options = {}) {
  const loreRules = options.loreRules ?? loadLoreRules();
  const old = existingDeck && typeof existingDeck === 'object' ? normalizeLiveStreamDeck(existingDeck) : null;
  const oldBlock = old
    ? `EXISTING DECK (refresh it: keep what is still good, replace what is weak, add fresh items):
Title: ${old.sessionTitle || '(none)'}
Topics: ${old.casualTopics.join(' | ') || '(none)'}
Chat prompts: ${old.chatPrompts.join(' | ') || '(none)'}
Boundaries: ${old.safeLoreBoundaries.join(' | ') || '(none)'}`
    : '';

  const prompt = `Prepare a live stream topic and Q&A deck for Dio V.'s casual YouTube live stream.

${v3Canon(loreRules)}

TOPIC IDEA: ${asString(topicIdea, '(open: casual hangout)')}
MOOD: ${asString(mood, 'santai dan hangat')}
${oldBlock}

Return JSON exactly in this shape:
{
  "sessionTitle": string,          // short, warm live title in Bahasa Indonesia, no quotation marks
  "casualTopics": string[],        // 6-8 relaxed talking points
  "chatPrompts": string[],         // 5-7 lines Dio can say to get chat talking, or questions to ask chat
  "safeLoreBoundaries": string[]   // 5-7 short rules Dio must keep so he never breaks canon live
}

Rules:
- Everything in natural, casual Bahasa Indonesia.
- Topics must be safe small talk: daily life, motor and night rides, comfort, music he likes listening to, snacks, sleep habits, story requests. Never reveal unreleased episode plots.
- safeLoreBoundaries MUST cover: his birthday is 24 Desember; he does NOT work in IT (deflect work questions without details); his singing taboo (he always declines to sing); never mention his age or where he lives; his ears are always plain (no earrings or piercings).
- casualTopics and chatPrompts must NOT contain his age or location.`;

  const g = await v3Generate(options, { prompt, temperature: 0.9 });
  const ai = g.json || {};
  const strList = (v) => splitList(Array.isArray(v) ? v : String(v ?? '').split('\n'), 50).map((s) => s.replace(/^[-•*\d.)\s]+/, '').trim()).filter(Boolean);

  const boundaries = strList(ai.safeLoreBoundaries);
  for (const req of V3_REQUIRED_BOUNDARIES) {
    if (!boundaries.some((b) => req.re.test(b))) boundaries.push(req.text);
  }

  const deck = normalizeLiveStreamDeck({
    ...(old || {}),
    id: old?.id,
    sessionTitle: v3StripQuotes(asString(ai.sessionTitle, old?.sessionTitle || '')),
    casualTopics: strList(ai.casualTopics).filter((t) => !V3_PERSONAL_FACT_RE.test(t)),
    chatPrompts: strList(ai.chatPrompts).filter((t) => !V3_PERSONAL_FACT_RE.test(t)),
    safeLoreBoundaries: boundaries,
    updatedAt: new Date().toISOString(),
  });
  if (!deck.casualTopics.length) throw new Error('AI returned no usable topics. Try again.');

  return { ...deck, ...v3Meta(g) };
}

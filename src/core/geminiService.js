// VScript V2.1 - Gemini AI engine.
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
  EXPANSION_CATEGORIES,
  VOCAL_REGISTERS,
  countWords,
  guessRegisterFromText,
  normalizeBlock,
  normalizeNotionProps,
  normalizePackets,
  normalizeSfxKeywords,
  splitList,
} from './schema.js';
import { loadLoreRules, loadSettings, saveSelectedModel } from './storageAdapter.js';
import { LORE_CATEGORIES, buildLorePromptContext, discoveredLoreLines, isKnownLore, loadDiscoveredLore } from './loreStore.js';
import { normalizeAiPhases, phasesSpokenWords, rawSpokenWords, structureOffline } from './scriptStructurer.js';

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

function parseJsonText(text) {
  const cleaned = text.replace(/```json|```/gi, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error('Invalid JSON.');
  }
}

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

// Canon rules plus every user-approved Discovered Lore fact, so approved lore reaches all prompts.
const formatLore = (rules) => {
  const all = [...rules.map((r) => `- ${r.text}`), ...discoveredLoreLines()];
  return all.length ? all.join('\n') : '(no canon rules set)';
};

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

// ---------------------------------------------------------------------------
// Full-script AI Auto Structure (5 canonical phases, teleprompter lines)
// ---------------------------------------------------------------------------

const MIN_COVERAGE = 0.85; // AI output must keep at least 85% of the spoken words

async function structureOnline(apiKey, raw, options) {
  const prompt = `Restructure this full Indonesian ASMR roleplay script (M4F, Dio Vesper) into VScript's 5 canonical phases.

Return JSON exactly in this shape:
{
  "phases": [
    { "key": "open_loop" | "immersion" | "re_hook" | "klimaks" | "outro",
      "beatSummary": string,            // one short Bahasa Indonesia sentence
      "lines": [ { "register": "WHISPER" | "SOFT" | "NORMAL" | "INTENSE", "cue": string, "pauseSeconds": number, "dialog": string } ] }
  ]
}

PHASES, in this exact order, all 5 present:
- open_loop: the first 10-second hook (about 20-30 spoken words). A question, tension or unfinished promise.
- immersion: setup and sensory comfort.
- re_hook: mid-script emotional or proximity shift.
- klimaks: peak emotional payoff.
- outro: aftercare and a callback that closes the opening loop.

LINE RULES:
- "dialog" holds ONLY spoken words: 1-2 natural sentences per line, teleprompter-ready. Never put [tags] inside dialog.
- Keep EVERY spoken word of the original, in the original order. Only split, never summarize, paraphrase, translate or drop text.
- "cue": sound effects as "SFX: short description", e.g. "SFX: hujan tipis". Several cues: "[SFX: a] [SFX: b]". Empty string if none.
- "pauseSeconds": silence AFTER the line, from [PAUSE Xs] tags in the original. 0 if none.
- "register" from tags like [WHISPER - 105 WPM] (105), [SOFT - 125 WPM], [NORMAL - 145 WPM], [INTENSE - 160 WPM]. A register stays active until the next tag. Default SOFT. If the script has no tags, choose by the emotional moment.
- If the script already has phase headings, follow them.

CANON (never contradict, never add):
${buildLorePromptContext()}

SCRIPT:
${raw}`;
  const g = await generateJson({ apiKey, model: options.model, system: SYSTEM_PROMPT, parts: textParts(prompt), temperature: 0.3, onStatus: options.onStatus });
  const phases = normalizeAiPhases(g.json);
  const original = rawSpokenWords(raw);
  const kept = phasesSpokenWords(phases);
  const coverage = original ? kept / original : 1;
  if (!kept || coverage < MIN_COVERAGE) {
    // Gemini cut text: never apply a shortened script. Use the exact local split instead.
    return { phases: structureOffline(raw), coverage, shortened: true, ...meta(g) };
  }
  return { phases, coverage, shortened: false, ...meta(g) };
}

/**
 * Full pasted script -> { phases: [{ key, beatSummary, lines: [{ register, cue, pauseSeconds, dialog }] }] x5,
 * coverage, shortened, offline, modelUsed, fellBack, error? }.
 * Never returns fewer spoken words than the input (shortened AI output is replaced by the local split).
 */
export async function structureFullScript(rawScript, options = {}) {
  const raw = String(rawScript || '').trim();
  if (!raw) throw new Error('Script is empty.');
  return runOrFallback(
    options,
    (apiKey) => structureOnline(apiKey, raw, options),
    () => ({ phases: structureOffline(raw), coverage: 1, shortened: false })
  );
}

// ---------------------------------------------------------------------------
// Proactive lore discovery
// ---------------------------------------------------------------------------

const MAX_SCAN_CHARS = 60000;

/**
 * Scans pasted text (script, notes, stream or chat transcript) for NEW Dio / world facts.
 * Returns { candidates: [{ id, text, category, source }], offline, modelUsed, fellBack, error? }.
 * Needs a Gemini key: offline returns no candidates. Facts already in core or discovered lore are dropped.
 */
export async function scanLoreCandidates(text, options = {}) {
  const raw = String(text || '').trim().slice(0, MAX_SCAN_CHARS);
  if (!raw) return { candidates: [], offline: true, modelUsed: null, fellBack: false };
  return runOrFallback(
    options,
    async (apiKey) => {
      const discovered = loadDiscoveredLore();
      const prompt = `Read the text below (script, brainstorm notes, or livestream/chat transcript) and find NEW lore about Dio Vesper or his world: character traits, habits, preferences, backstory, relationships, appearance details, or world rules. Include facts that were stated on purpose and ones that slipped out by accident.

Skip: plot events that only matter to this one story, generic romance wording, and anything already covered by the KNOWN LORE below (same meaning counts as covered).

Return JSON exactly: { "candidates": [ { "text": string, "category": ${LORE_CATEGORIES.map((c) => `"${c}"`).join(' | ')}, "source": string } ] }
- "text": ONE short Bahasa Indonesia sentence stated as a fact, e.g. "Dio selalu ngopi hitam tanpa gula."
- "source": the exact excerpt from the text that shows it, max 200 characters, copied verbatim.
- At most 8 candidates. Return { "candidates": [] } if nothing new.

KNOWN LORE:
${buildLorePromptContext(discovered)}

TEXT:
${raw}`;
      const g = await generateJson({ apiKey, model: options.model, system: SYSTEM_PROMPT, parts: textParts(prompt), temperature: 0.2, onStatus: options.onStatus });
      const seen = [];
      const candidates = [];
      for (const c of Array.isArray(g.json?.candidates) ? g.json.candidates : []) {
        const fact = asString(c?.text);
        if (!fact || isKnownLore(fact, [...discovered, ...seen])) continue;
        seen.push({ text: fact });
        candidates.push({
          id: `cand_${Date.now().toString(36)}_${candidates.length}`,
          text: fact,
          category: LORE_CATEGORIES.includes(c?.category) ? c.category : 'Habits',
          source: asString(c?.source).slice(0, 300),
        });
        if (candidates.length >= 8) break;
      }
      return { candidates, ...meta(g) };
    },
    () => ({ candidates: [] })
  );
}

// VScript V2.1 - Gemini AI engine.
// Calls Google's Gemini REST API straight from the browser with the user's own key.
//
// Language rule: creator content the AI writes (scripts, titles, thumbnail copy, Notion notes,
// descriptions, insights) is Bahasa Indonesia. Image generation prompts, visual trait notes and
// Pixabay SFX keywords are English. Messages meant for the app UI (errors, warnings) are English.
//
// Resilient Cloud Engine (v1.13.0):
//   - Smart Model Cascade: gemini-2.5-flash -> gemini-2.5-flash-lite -> gemini-2.0-flash -> gemini-2.0-flash-lite.
//   - 16s Fast-Fail per model attempt: on 503/5xx/timeout, cascades to the next healthy model after ~350ms (0 stuck retries).
//   - 4-minute Session Circuit Breaker: models that recently failed 503/429/timeout are bypassed on subsequent calls.
//   - Optional Backup API Key rotation: automatically rotates on 429/401/403 quota or key exhaustion.
//   - Security: all requests send API keys strictly via `x-goog-api-key` HTTP header (never in query strings or logs).
// Every AI result carries `modelUsed` (exact model ID that answered, or null when local fallback ran)
// and `fellBack` (true when a backup model or backup key answered).

import {
  EXPANSION_CATEGORIES,
  VOCAL_REGISTERS,
  blocksFromPhases,
  guessRegisterFromText,
  normalizeBlock,
  normalizeNotionProps,
  normalizePackets,
  normalizeSfxKeywords,
  splitList,
} from './schema.js';
import { loadLoreRules, loadSettings, parseApiKeys, saveSelectedModel, saveSettings } from './storageAdapter.js';
import { LORE_CATEGORIES, buildLorePromptContext, discoveredLoreLines, isKnownLore, loadDiscoveredLore } from './loreStore.js';
import { assembleFromLineIndex, buildCompactPrompt, numberScript, toV3Register } from './scriptStructurer.js';
import { applyDoctor, buildDoctorPrompt, safetyNet } from './scriptDoctor.js';
import { DIO_ACCESSORY_PROMPT, enforceDioPrompts } from './dioCanon.js';
import { seriesPromptBlock } from './seriesContext.js';
import { buildReviewPrompt, normalizeReviewJson } from './reviewEngine.js';
import { buildPolishPrompt, parsePolishJson } from './phasePolish.js';
import { buildShortPrompt, normalizeShortJson } from './shortForm.js';
import { buildStoryPrompt, normalizeStoryJson } from './storyScript.js';
import { lockMotionPrompt, moodOf, toolOf } from './motionPrompt.js';
import { buildReleasePrompt, buildReplyPrompt, lowercaseCommunity, normalizeReleaseJson } from './releaseText.js';
import { sanitizeBottomTag, sanitizeTitleCandidate } from './phaseParser.js';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
// Resilient production cascade: primary balanced Flash -> ultra-light Flash-Lite -> high-availability 2.0 Flash / Flash-Lite.
export const MODEL_CHAIN = Object.freeze([
  'models/gemini-2.5-flash',
  'models/gemini-2.5-flash-lite',
  'models/gemini-2.0-flash',
  'models/gemini-2.0-flash-lite',
]);
const SHORT_RUNTIME_SECONDS = 600; // under 10 min -> expansions allowed
export const REQUEST_TIMEOUT_MS = 16_000; // 16s fast-fail per model attempt (never hang for minutes on an overloaded model)
const MODEL_LIST_TIMEOUT_MS = 16_000;
export const CASCADE_DELAY_MS = 350; // brief ~350ms pause when cascading across models or rotating keys
export const SESSION_COOLDOWN_MS = 4 * 60 * 1000; // 4-minute session circuit breaker for 503/429/5xx/timeout models
const RPM_WINDOW_MS = 60_000;
const RPM_MAX_PER_SLOT = 4; // keeps each (API key, model) under Google AI Studio's 5-RPM free-tier ceiling without artificial 13s stalls
const MAX_IMAGE_BASE64_CHARS = 14_000_000; // about 10 MB of image data
const IMAGE_MIME = /^image\/(png|jpe?g|webp|heic|heif)$/i;

// Models that support generateContent but are not usable for JSON text work, plus retired/fictional codenames.
const EXCLUDED_MODELS = /embed|imagen|veo|aqa|tts|image|audio|live|robotics|computer-use|gemma|learnlm/i;
const INVALID_CODENAME_MODELS = /hydrogen|neon|carbon|argon|gemini-3\.[78]-flash/i;

export function isInvalidGeminiModel(value) {
  const s = String(value || '').trim();
  if (!s) return true;
  return EXCLUDED_MODELS.test(s) || INVALID_CODENAME_MODELS.test(s);
}

// ---------------------------------------------------------------------------
// Storage helpers & boot migration (schema.js & storageAdapter.js untouched)
// ---------------------------------------------------------------------------

const LS_COOLDOWNS = 'vscript_gemini_cooldowns_v1';
const LS_LEGACY_BACKUP_KEY = 'vscript_gemini_backup_key_v1';
const LS_DISCOVERED_MODELS = 'vscript_gemini_discovered_models_v1';

const lsGet = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const lsSet = (key, value) => {
  try {
    if (value === '' || value === null || value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage blocked: in-memory state still works for this session.
  }
};

/**
 * Purges retired/codename model IDs (hydrogen/neon/carbon/argon) from discovered cache & saved settings,
 * migrates them immediately to the top healthy Flash model, and merges any legacy `vscript_gemini_backup_key_v1`
 * once into the unified `geminiApiKey` list before deleting the legacy key.
 */
export function sanitizeGeminiStorage() {
  // 1. Clean discovered model cache first so valid Flash discoveries can inform migration
  let cleanDiscovered = [];
  const rawDiscovered = lsGet(LS_DISCOVERED_MODELS);
  if (rawDiscovered !== null) {
    try {
      const parsed = JSON.parse(rawDiscovered);
      if (Array.isArray(parsed)) {
        cleanDiscovered = parsed
          .filter((m) => typeof m === 'string' && !isInvalidGeminiModel(m))
          .map((m) => (m.startsWith('models/') ? m : `models/${m}`));
        if (cleanDiscovered.length !== parsed.length) {
          lsSet(LS_DISCOVERED_MODELS, cleanDiscovered.length ? JSON.stringify(cleanDiscovered) : null);
        }
      } else {
        lsSet(LS_DISCOVERED_MODELS, null);
      }
    } catch {
      lsSet(LS_DISCOVERED_MODELS, null);
    }
  }

  // 2. Merge legacy backup key once into unified settings.geminiApiKey & remove legacy slot
  let s = loadSettings();
  const patch = {};
  const rawLegacyBackup = lsGet(LS_LEGACY_BACKUP_KEY);
  if (rawLegacyBackup !== null) {
    const legacyKeys = parseApiKeys(rawLegacyBackup);
    if (legacyKeys.length) {
      const merged = [...new Set([...parseApiKeys(s.geminiApiKey), ...legacyKeys])];
      patch.geminiApiKey = merged.join('\n');
    }
    lsSet(LS_LEGACY_BACKUP_KEY, null);
  }

  // 3. Purge invalid/codename selected model or custom override -> migrate to top healthy Flash model
  const badModel =
    (s.geminiModel && isInvalidGeminiModel(s.geminiModel)) ||
    (s.geminiModelLabel && INVALID_CODENAME_MODELS.test(s.geminiModelLabel));
  const badOverride = Boolean(s.geminiModelOverride && isInvalidGeminiModel(s.geminiModelOverride));

  if (badModel) {
    const bestFlash =
      cleanDiscovered.find((m) => /gemini-2\.[05]-flash/i.test(m)) || MODEL_CHAIN[0];
    patch.geminiModel = bestFlash;
    patch.geminiModelLabel = bestFlash.replace(/^models\//, '');
  }
  if (badOverride) {
    patch.geminiModelOverride = '';
  }

  if (Object.keys(patch).length > 0) {
    try {
      s = saveSettings(patch);
    } catch {
      s = { ...s, ...patch };
    }
  }
  return s;
}

// Execute boot guard immediately when the module loads in the browser
if (typeof window !== 'undefined') {
  sanitizeGeminiStorage();
}

/**
 * Returns deduplicated list of all configured API keys (accepts AQ.*, AIza*, and any non-empty trimmed key string)
 * ready for automatic Key 1 -> Key 2 -> Key N rotation on 429/403/401.
 */
export function getConfiguredApiKeys(explicitApiKey) {
  const s = sanitizeGeminiStorage();
  const base =
    explicitApiKey !== undefined && explicitApiKey !== null && String(explicitApiKey).trim()
      ? parseApiKeys(explicitApiKey)
      : parseApiKeys(s.geminiApiKey);
  return [...new Set(base.map((k) => String(k || '').trim()).filter(Boolean))];
}

// ---------------------------------------------------------------------------
// Small helpers & HTTP transport (x-goog-api-key header ONLY — never query string)
// ---------------------------------------------------------------------------

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const asString = (v, fallback = '') => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const normalizeModelName = (m) => (String(m).startsWith('models/') ? m : `models/${m}`);
const shortModel = (m) => String(m || '').replace(/^models\//, '');

async function requestJson(url, init = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  let data = null;
  try {
    res = await fetch(url, { ...init, signal: controller.signal });
    try {
      data = await res.json();
    } catch {
      // Non-JSON body; handled below.
    }
  } catch (e) {
    if (e?.name === 'AbortError') {
      const err = new Error(`Gemini request timed out after ${Math.round(timeoutMs / 1000)}s.`);
      err.kind = 'timeout';
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const msg = data?.error?.message || res.statusText || 'Request failed';
    const err = new Error(`Gemini ${res.status}: ${msg}`);
    err.status = res.status;
    try {
      err.detail = JSON.stringify(data?.error?.details || '');
    } catch {
      err.detail = '';
    }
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
// Session Circuit Breaker (4-minute in-memory model health tracker)
// ---------------------------------------------------------------------------

const sessionCircuitBreaker = new Map(); // normalizedModelName -> { until, reason }

export function isModelInSessionCooldown(modelName) {
  const norm = normalizeModelName(modelName);
  const entry = sessionCircuitBreaker.get(norm);
  if (!entry) return false;
  if (entry.until <= Date.now()) {
    sessionCircuitBreaker.delete(norm);
    return false;
  }
  return true;
}

export function tripModelCircuit(modelName, reason = '503', durationMs = SESSION_COOLDOWN_MS) {
  const norm = normalizeModelName(modelName);
  sessionCircuitBreaker.set(norm, { until: Date.now() + durationMs, reason: String(reason) });
}

export function resetSessionCircuitBreaker() {
  sessionCircuitBreaker.clear();
}

export function getCircuitBreakerSnapshot() {
  const now = Date.now();
  const out = {};
  for (const [model, entry] of sessionCircuitBreaker.entries()) {
    if (entry.until > now) out[model] = { ...entry, remainingMs: entry.until - now };
    else sessionCircuitBreaker.delete(model);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Model auto-discovery & Smart Cascade chain builder
// ---------------------------------------------------------------------------

function scoreModel(m) {
  const id = `${m.name} ${m.displayName || ''}`.toLowerCase();
  const version = parseFloat((id.match(/gemini[- ](\d+(?:\.\d+)?)/) || [])[1] || '0');
  let score = version * 1000;
  if (/flash/.test(id) && !/lite/.test(id)) score += 30; // balanced Flash first
  else if (/flash/.test(id) && /lite/.test(id)) score += 20; // high-availability Flash-Lite right behind Flash
  else if (/pro/.test(id)) score += 10;
  if (/preview|exp/.test(id)) score -= 8; // stable beats preview at equal version
  return score;
}

function readDiscoveredModels() {
  sanitizeGeminiStorage();
  try {
    const arr = JSON.parse(lsGet(LS_DISCOVERED_MODELS) || '[]');
    return Array.isArray(arr) ? arr.filter((m) => typeof m === 'string' && !isInvalidGeminiModel(m)) : [];
  } catch {
    return [];
  }
}

/**
 * GET /v1beta/models, keep generateContent-capable text models, newest first.
 * Automatically purges invalid/codename IDs and rotates across configured keys on 429/403/401.
 * Returns [{ name: 'models/...', displayName, description, score }]. Always fetches fresh.
 */
export async function fetchAvailableGeminiModels(apiKeyInput) {
  const keys = getConfiguredApiKeys(apiKeyInput);
  if (!keys.length) throw new Error('Gemini API key missing.');

  let raw = [];
  let lastErr = null;
  let succeeded = false;
  for (let ki = 0; ki < keys.length; ki++) {
    const apiKey = keys[ki];
    try {
      const collected = [];
      let pageToken = '';
      do {
        const url =
          `${API_BASE}/models?pageSize=1000` +
          (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
        const data = await requestJson(
          url,
          { headers: { 'x-goog-api-key': apiKey } },
          MODEL_LIST_TIMEOUT_MS
        );
        collected.push(...(data.models || []));
        pageToken = data.nextPageToken || '';
      } while (pageToken);
      raw = collected;
      succeeded = true;
      break;
    } catch (e) {
      lastErr = e;
      if ((e?.status === 429 || isKeyProblem(e)) && ki + 1 < keys.length) {
        await sleep(CASCADE_DELAY_MS);
        continue;
      }
      throw e;
    }
  }
  if (!succeeded && lastErr) throw lastErr;

  const list = raw
    .filter(
      (m) =>
        m.supportedGenerationMethods?.includes('generateContent') &&
        !isInvalidGeminiModel(`${m.name} ${m.displayName || ''}`)
    )
    .map((m) => ({
      name: normalizeModelName(m.name),
      displayName: m.displayName || shortModel(m.name),
      description: m.description || '',
      score: scoreModel(m),
    }))
    .sort((a, b) => b.score - a.score);

  if (list.length) {
    lsSet(LS_DISCOVERED_MODELS, JSON.stringify(list.slice(0, 8).map((m) => m.name)));
    // If stored selection was empty or invalid, migrate immediately to top valid Flash model
    const cur = loadSettings();
    if (!cur.geminiModel || isInvalidGeminiModel(cur.geminiModel)) {
      const topFlash = list.find((m) => /gemini-2\.[05]-flash/i.test(m.name)) || list[0];
      saveSelectedModel({ name: topFlash.name, displayName: topFlash.displayName });
    }
  } else {
    lsSet(LS_DISCOVERED_MODELS, null);
  }
  return list;
}

/** Fetches models and saves the best Flash/healthy model as the selected model. Use for Settings "Detect" button. */
export async function detectAndSaveBestModel(apiKey = loadSettings().geminiApiKey) {
  sanitizeGeminiStorage();
  const models = await fetchAvailableGeminiModels(apiKey);
  const top = models.find((m) => /gemini-2\.[05]-flash/i.test(m.name)) || models[0];
  if (top) saveSelectedModel({ name: top.name, displayName: top.displayName });
  else saveSelectedModel({ name: MODEL_CHAIN[0], displayName: shortModel(MODEL_CHAIN[0]) });
  return models;
}

function buildRawCandidateChain(settings = sanitizeGeminiStorage(), preferred = '') {
  const userPicked = [preferred, settings?.geminiModelOverride, settings?.geminiModel]
    .map((m) => String(m || '').trim())
    .filter(Boolean)
    .map(normalizeModelName)
    .filter((m) => !isInvalidGeminiModel(m));
  const discovered = readDiscoveredModels().filter((m) => /flash/i.test(m) && !isInvalidGeminiModel(m));
  const seen = new Set();
  const chain = [];
  for (const m of [...userPicked, ...MODEL_CHAIN, ...discovered]) {
    if (!seen.has(m)) {
      seen.add(m);
      chain.push(m);
    }
  }
  return chain.length ? chain : [...MODEL_CHAIN];
}

/**
 * Models to try, in order: explicit preferred > manual override > saved selected model,
 * followed by MODEL_CHAIN (Flash -> Flash-Lite) and any discovered Flash fallbacks.
 */
export async function buildModelChain(_apiKey, preferred) {
  return buildRawCandidateChain(sanitizeGeminiStorage(), preferred);
}

/** Synchronous status summary for TopBar showing the currently active healthy model & cascade state. */
export function getActiveHealthyModelLabel(settings) {
  const cleanSettings = sanitizeGeminiStorage();
  const merged = settings ? { ...settings, geminiModel: cleanSettings.geminiModel, geminiModelOverride: cleanSettings.geminiModelOverride } : cleanSettings;
  const chain = buildRawCandidateChain(merged);
  const healthy = chain.find((m) => !isModelInSessionCooldown(m)) || chain[0];
  return {
    model: healthy,
    short: shortModel(healthy),
    cascaded: healthy !== chain[0],
  };
}

/** The healthy model that would be tried first right now. */
export async function resolveModel(apiKey = loadSettings().geminiApiKey) {
  const chain = await buildModelChain(apiKey);
  return chain.find((m) => !isModelInSessionCooldown(m)) || chain[0];
}

// ---------------------------------------------------------------------------
// Core Gemini call: Fast-Fail (16s), Session Circuit Breaker, Backup Key Rotation, & Auto-Cascade
// ---------------------------------------------------------------------------

const isOverloadOrModelFailure = (e) =>
  e?.status === 503 ||
  e?.status === 500 ||
  e?.status === 502 ||
  e?.status === 504 ||
  e?.status === 404 ||
  e?.kind === 'timeout' ||
  e?.kind === 'empty' ||
  e?.kind === 'parse';

const isKeyProblem = (e) =>
  e?.status === 401 ||
  e?.status === 403 ||
  (e?.status === 400 && /api key|API_KEY/i.test(e?.message || ''));

async function requestOnce(apiKey, modelName, system, parts, temperature) {
  const url = `${API_BASE}/${modelName}:generateContent`;
  const data = await requestJson(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json', temperature },
      }),
    },
    REQUEST_TIMEOUT_MS
  );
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

// ---------------------------------------------------------------------------
// Sliding-window per-(key, model) 5-RPM guard + per-key quota cooldowns
// ---------------------------------------------------------------------------

const keyHash = (k) => {
  let h = 5381;
  for (let i = 0; i < k.length; i++) h = ((h << 5) + h + k.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

const slotTimestamps = new Map(); // "keyHash|model" -> number[]

async function paceSlot(apiKey, modelName, onStatus) {
  const slot = `${keyHash(apiKey)}|${modelName}`;
  for (;;) {
    const now = Date.now();
    const recent = (slotTimestamps.get(slot) || []).filter((ts) => now - ts < RPM_WINDOW_MS);
    if (recent.length < RPM_MAX_PER_SLOT) {
      recent.push(now);
      slotTimestamps.set(slot, recent);
      return;
    }
    const waitMs = recent[0] + RPM_WINDOW_MS - now + 100;
    if (waitMs <= 0) continue;
    const secs = Math.ceil(waitMs / 1000);
    onStatus?.({
      type: 'wait',
      seconds: secs,
      message: `Menjaga batas RPM free-tier (${secs}d) pada ${shortModel(modelName)}...`,
    });
    await sleep(Math.min(waitMs, 1000));
  }
}

const readCooldowns = () => {
  try {
    const o = JSON.parse(lsGet(LS_COOLDOWNS) || '{}');
    const now = Date.now();
    return Object.fromEntries(Object.entries(o).filter(([, until]) => Number(until) > now));
  } catch {
    return {};
  }
};
const coolKey = (apiKey, model) => `${keyHash(apiKey)}|${model}`;
const cooldownUntil = (apiKey, model) => {
  const c = readCooldowns();
  return Math.max(c[coolKey(apiKey, model)] || 0, c[coolKey(apiKey, '*')] || 0);
};
function setCooldown(apiKey, model, until) {
  const c = readCooldowns();
  c[coolKey(apiKey, model)] = until;
  lsSet(LS_COOLDOWNS, JSON.stringify(c));
}
function nextQuotaReset() {
  const d = new Date();
  d.setUTCHours(7, 0, 0, 0);
  if (d.getTime() <= Date.now()) d.setUTCDate(d.getUTCDate() + 1);
  return d.getTime();
}
function cooldownFor429(e) {
  const text = `${e.message} ${e.detail || ''}`;
  if (/per\s*day|perday|daily|RequestsPerDay/i.test(text)) return { until: nextQuotaReset(), daily: true };
  const m = text.match(/retryDelay\W+(\d+(?:\.\d+)?)\s*s/i);
  const secs = Math.max(60, m ? Math.ceil(Number(m[1])) + 1 : 0);
  return { until: Date.now() + secs * 1000, daily: false };
}

/**
 * Fast-Fail Smart Cascade:
 *  - 16s timeout per attempt; zero repeated retries on a stuck/503 model.
 *  - Session Circuit Breaker skips models that failed 503/429/5xx/timeout within the last 4 minutes.
 *  - On 429/401/403: rotates to Backup API Key if configured & healthy; otherwise cascades to next model (~350ms).
 *  - On 503/500/502/504/404/timeout/empty/parse: trips 4-min circuit breaker and jumps to next model (~350ms).
 */
async function generateJson({ apiKey, model, system, parts, temperature = 0.7, onStatus }) {
  const keys = getConfiguredApiKeys(apiKey);
  if (!keys.length) throw new Error('Gemini API key missing.');
  const fullChain = await buildModelChain(apiKey, model);
  const primaryModel = fullChain[0];

  const healthyChain = fullChain.filter((m) => !isModelInSessionCooldown(m));
  // If every model tripped recently and user explicitly retried, probe ordered by earliest-expiring cooldown (half-open).
  const activeChain =
    healthyChain.length > 0
      ? healthyChain
      : [...fullChain].sort(
          (a, b) => (sessionCircuitBreaker.get(a)?.until || 0) - (sessionCircuitBreaker.get(b)?.until || 0)
        );

  let lastError = null;
  let sawQuota = false;
  let attempted = 0;

  for (let i = 0; i < activeChain.length; i++) {
    const modelName = activeChain[i];
    const nextModel = activeChain[i + 1] || null;
    const healthyKeysForModel = keys.filter((k) => cooldownUntil(k, modelName) <= Date.now());
    // Half-open fallback if all keys had short 429 timers and no healthy model/key remains
    const candidateKeys = healthyKeysForModel.length ? healthyKeysForModel : sawQuota && i === activeChain.length - 1 ? [keys[0]] : [];
    if (!candidateKeys.length) {
      sawQuota = true;
      continue;
    }

    for (let ki = 0; ki < candidateKeys.length; ki++) {
      const key = candidateKeys[ki];
      const hasBackupKeyNext = ki + 1 < candidateKeys.length;
      if (attempted === 0) {
        onStatus?.({
          type: 'send',
          model: modelName,
          message:
            modelName !== primaryModel
              ? `Menganalisis via model sehat ${shortModel(modelName)}...`
              : `Menganalisis dengan ${shortModel(modelName)}...`,
        });
      }
      await paceSlot(key, modelName, onStatus);
      attempted++;

      try {
        const json = await requestOnce(key, modelName, system, parts, temperature);
        sessionCircuitBreaker.delete(normalizeModelName(modelName));
        return { json, modelUsed: modelName, fellBack: modelName !== primaryModel || ki > 0 };
      } catch (e) {
        lastError = e;
        if (isOverloadOrModelFailure(e)) {
          const reason = e.kind === 'timeout' ? 'timeout 16d' : String(e.status || e.kind || '503');
          tripModelCircuit(modelName, reason);
          if (nextModel) {
            onStatus?.({
              type: 'fallback',
              from: modelName,
              to: nextModel,
              status: e.status || 503,
              message: `Model ${shortModel(modelName)} sibuk (${reason}) · pindah ke model cadangan ${shortModel(nextModel)}...`,
            });
            await sleep(CASCADE_DELAY_MS);
          }
          break; // Fast-fail: never retry or rotate keys on an overloaded/broken model
        }

        if (e.status === 429 || isKeyProblem(e)) {
          if (e.status === 429) {
            sawQuota = true;
            const { until, daily } = cooldownFor429(e);
            setCooldown(key, modelName, until);
            e.daily = daily;
          } else {
            setCooldown(key, '*', Date.now() + 60 * 60 * 1000);
          }

          if (hasBackupKeyNext) {
            onStatus?.({
              type: 'rotate',
              model: modelName,
              message: `Key ${ki + 1} terkena batas (${e.status || 'kuota'}) · rotasi otomatis ke Key ${ki + 2}...`,
            });
            await sleep(CASCADE_DELAY_MS);
            continue;
          }

          tripModelCircuit(modelName, String(e.status || '429'));
          if (nextModel) {
            onStatus?.({
              type: 'fallback',
              from: modelName,
              to: nextModel,
              status: e.status,
              message: `Kuota ${shortModel(modelName)} penuh (${e.status}) · pindah ke ${shortModel(nextModel)}...`,
            });
            await sleep(CASCADE_DELAY_MS);
          }
          break;
        }

        throw e; // Blocked prompt or malformed payload: another model/key will not fix it
      }
    }
  }

  const err = lastError || new Error('Semua model Gemini sedang penuh atau kuota habis.');
  const tried = activeChain.map(shortModel).join(' → ');
  err.message = lastError
    ? `${lastError.message} (dicoba: ${tried}${keys.length > 1 ? `, ${keys.length} keys` : ''})`
    : `Semua API key/model sedang cooldown kuota (dicoba: ${tried}).`;
  if (sawQuota || err.status === 429 || err.status === 503) err.kind = 'quota';
  err.triedModels = activeChain;
  throw err;
}

const textParts = (prompt) => [{ text: prompt }];
const meta = (g) => ({ modelUsed: g.modelUsed, fellBack: g.fellBack });

// Runs the online path when a key exists, else (or on failure) the offline path.
// Result always has `offline`. Offline results have modelUsed null; a failed online attempt also adds `error`.
async function runOrFallback(options, online, offline) {
  const keys = getConfiguredApiKeys(options.apiKey);
  if (!keys.length) return { ...(await offline()), offline: true, modelUsed: null, fellBack: false };
  try {
    return { ...(await online(keys.join('\n'))), offline: false };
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

/** Lean shared gateway so external feature modules (e.g. releaseKit.js) reuse the healthy model cascade & multi-key rotation. */
export async function runGeminiJson({ prompt, system = SYSTEM_PROMPT, temperature = 0.65, apiKey, model, onStatus }) {
  return generateJson({ apiKey, model, system, parts: textParts(prompt), temperature, onStatus });
}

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
  const rawHook = asString(t?.mainHook, fallbackHook);
  const cleanHook = /\[[^\]]*\]|\d{1,2}:\d{2}\s*[-–—~]\s*\d{1,2}:\d{2}/.test(rawHook)
    ? sanitizeTitleCandidate(rawHook, 48)
    : rawHook;
  const rawBottom = asString(t?.bottomTag, '— [Slice of Life] [Comfort] —');
  return {
    topTag: asString(t?.topTag, 'Roleplay / POV'),
    mainHook: cleanHook,
    bottomTag: sanitizeBottomTag(rawBottom) || '— [Slice of Life] [Comfort] —',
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

/**
 * Smart Local Structurer (0 API quota, < 1s):
 * Deterministically structures a raw script (or paragraph array) into 5 Acts, infers natural vocal registers,
 * preserves/extracts [SFX: ...] cues + English Pixabay keywords, generates per-Act EQ & ambience mix estimates,
 * runs style & canon checks, and drafts a Mobile-safe CTR title (<= 56 chars) + 2-4 word thumbnail hook.
 */
export function architectOffline(rawOrParagraphs, options = {}) {
  const pronounRegister = options.pronounRegister || 'aku - kamu';
  const formal = /saya|anda/i.test(pronounRegister);
  const rawText = Array.isArray(rawOrParagraphs)
    ? rawOrParagraphs.join('\n\n')
    : String(rawOrParagraphs || '');
  const numbered = numberScript(rawText);

  if (numbered.count > 0) {
    const enriched = {
      ...numbered,
      lines: numbered.lines.map((l) => ({
        ...l,
        register: l.tagged ? l.register : toV3Register(guessRegisterFromText(l.dialog), l.register || 'SOFT'),
        dialog: safetyNet(l.dialog, { formal }).text,
      })),
    };
    const assembled = assembleFromLineIndex(enriched, null, { pronounRegister });
    const blocks = blocksFromPhases(assembled.phases);
    const draft = assembled.packagingDraft || { title: assembled.title || '', mainHook: '' };
    const firstSpoken = assembled.phases.flatMap((p) => p.lines).find((l) => l.dialog)?.dialog || '';
    const spokenSummary = assembled.phases
      .flatMap((p) => p.lines.map((l) => l.dialog))
      .join(' ')
      .slice(0, 300);
    const tags = ['asmr indonesia', 'audio roleplay', 'boyfriend pov', 'comfort story', 'storytelling', 'voice acting'];
    const sfxKeywords = assembled.production?.keywords || [];

    return {
      ...assembled,
      title: draft.title,
      description: spokenSummary,
      hashtags: '#ASMRIndonesia #AudioRoleplay #BoyfriendPOV #ComfortStory',
      tags,
      seoTags: tags.join(', '),
      thumbnail: normalizeThumbnailLayers(null, draft.mainHook),
      notionProps: normalizeNotionProps({ hook: firstSpoken.slice(0, 140), scriptStatus: 'Draft' }),
      shortsCut: { dialogue: '', promoText: '', timing: '' },
      sfxKeywords,
      blocks,
      polish: null,
      manual: false,
      smartLocal: true,
      offline: true,
      modelUsed: null,
      fellBack: false,
    };
  }

  // Fallback for ultra-minimal input with no spoken lines
  const paragraphs = Array.isArray(rawOrParagraphs) ? rawOrParagraphs : splitParagraphs(rawText);
  const blocks = paragraphs.slice(0, 5).map((text, idx) =>
    normalizeBlock({
      act: idx + 1,
      actTitle: `Act ${idx + 1}`,
      register: guessRegisterFromText(text),
      kind: 'core',
      title: `Act ${idx + 1}`,
      text,
    })
  );
  const tags = ['asmr indonesia', 'audio roleplay', 'boyfriend pov', 'comfort story'];
  return {
    title: '',
    description: '',
    hashtags: '',
    tags,
    seoTags: tags.join(', '),
    thumbnail: normalizeThumbnailLayers(null, ''),
    notionProps: normalizeNotionProps({ hook: '', scriptStatus: 'Draft' }),
    shortsCut: { dialogue: '', promoText: '', timing: '' },
    sfxKeywords: [],
    blocks,
    phases: [],
    lore: [],
    issues: [],
    production: { phases: [], sfx: [], keywords: [], source: 'local' },
    warnings: [],
    packagingDraft: { title: '', mainHook: '' },
    headers: {},
    locked: false,
    notes: {},
    polish: null,
    manual: false,
    smartLocal: true,
    offline: true,
    modelUsed: null,
    fellBack: false,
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
    () => architectOffline(raw, options)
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
${seriesPromptBlock(options.seriesContext)}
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

// Canon beats the AI. Fixes what can be fixed in code and reports the rest as warnings.
// v1.5.0 canon: ONE tiny black dot ear stud + minimalist silver rings + thin silver chain. No dangling/hoop earrings.
function enforcePacketRules(packets) {
  const warnings = [];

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

    const enforced = enforceDioPrompts(p.positivePrompt, p.negativePrompt);
    if (enforced.changes.length) warnings.push(`Option ${i + 1}: ${enforced.changes.join(' ')}`);
    const { positivePrompt, negativePrompt } = enforced;
    return { ...p, youtubeTitle: title, positivePrompt, negativePrompt };
  });
  return { packets: fixed, warnings };
}

async function packetsOnline(apiKey, input, loreRules, options) {
  const { base64, mimeType, title, scriptText, notes } = input;
  const prompt = `You receive ONE character reference image and the character canon. Do three things.

1) Analyze the image: hair, eyes, expression, outfit, lighting mood. Describe each in short English.
2) Merge those traits with the canon below. The canon always wins: if the image contradicts it (for example dangling earrings or hoops), follow the canon.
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
- positivePrompt and negativePrompt are English only. negativePrompt must include: dangling earrings, hoop earrings, flashy ear jewelry. Include the character's traits from the image and the canon's visual rules. Always include these accessories in positivePrompt: ${DIO_ACCESSORY_PROMPT}. Never use dangling earrings, hoop earrings or flashy ear jewelry. Use motorcycle or helmet elements only when they fit the concept.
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
  const enforced = enforcePacketRules(packets);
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

// Structure step (AI only when the script has no FASE/ACT/BABAK headers): ONE call. The AI sees numbered lines [L001]...
// and returns only line numbers. assembleFromLineIndex() rebuilds the phases from the user's own lines.
async function structureOnline(apiKey, numbered, options) {
  const prompt = buildCompactPrompt({ numbered, loreContext: buildLorePromptContext(), seriesContext: options.seriesContext });
  const g = await generateJson({ apiKey, model: options.model, system: SYSTEM_PROMPT, parts: textParts(prompt), temperature: 0.3, onStatus: options.onStatus });
  return { ...assembleFromLineIndex(numbered, g.json, { pronounRegister: options.pronounRegister }), manual: false, ...meta(g) };
}

// AI Script Doctor: ONE request polishes all 5 (already fixed) phases.
async function doctorOnline(apiKey, base, options) {
  const prompt = buildDoctorPrompt({
    phases: base.phases,
    headers: base.headers,
    pronounRegister: options.pronounRegister,
    loreContext: buildLorePromptContext(),
    seriesContext: options.seriesContext,
  });
  const g = await generateJson({ apiKey, model: options.model, system: SYSTEM_PROMPT, parts: textParts(prompt), temperature: 0.6, onStatus: options.onStatus });
  return { ...applyDoctor(base, g.json, { pronounRegister: options.pronounRegister, modelUsed: g.modelUsed }), ...meta(g) };
}

/**
 * Full pasted script -> {
 *   phases: [{ key, beatSummary, lines }] x5 (polished), rawPhases (the unpolished 5-phase split),
 *   lore, issues, production: { phases, sfx, keywords }, warnings, title, headers, locked,
 *   polish: { log, stats, applied, warnings, polishedCount, modelUsed } | null,
 *   offline, modelUsed, fellBack, error? }.
 * options: { apiKey?, model?, onStatus?, seriesContext?, pronounRegister?, polish? (default true) }
 *
 * 1. Script with FASE/ACT/BABAK 1-5 headers: phases are locked locally 1:1 (no AI can move a line).
 *    No headers: Gemini splits it into 5 acts at natural scene / mood transitions.
 * 2. Then the AI Script Doctor polishes the phases (one request). No key or a failed request: the raw split is kept
 *    (offline: true, error set when a request failed).
 */
export async function structureFullScript(rawScript, options = {}) {
  const raw = String(rawScript || '').trim();
  if (!raw) throw new Error('Script is empty.');
  const numbered = numberScript(raw);
  if (!numbered.count) throw new Error('The script has no spoken lines to structure.');
  const local = () => architectOffline(raw, { pronounRegister: options.pronounRegister });

  const keys = getConfiguredApiKeys(options.apiKey);
  if (!keys.length) {
    return {
      ...local(),
      offline: true,
      cloudFailed: true,
      noApiKey: true,
      modelUsed: null,
      fellBack: false,
      error: 'Belum ada Gemini API key yang tersimpan.',
    };
  }
  const apiKey = keys.join('\n');

  let base;
  try {
    // Locked scripts are split locally with zero AI. Only unlabeled scripts need the AI to find the 5 acts.
    base = numbered.locked
      ? { ...assembleFromLineIndex(numbered, null, { pronounRegister: options.pronounRegister }), manual: false, polish: null, modelUsed: null, fellBack: false }
      : await structureOnline(apiKey, numbered, options);
  } catch (e) {
    return {
      ...local(),
      offline: true,
      cloudFailed: true,
      modelUsed: null,
      fellBack: false,
      error: e.message,
    };
  }
  if (options.polish === false) {
    return { ...base, offline: numbered.locked, cloudFailed: false, polish: null };
  }

  try {
    const doc = await doctorOnline(apiKey, base, options);
    if (!doc.polish?.applied && !numbered.locked && base.modelUsed) {
      // Structure step already succeeded on a healthy cloud model; keep clean structure without spurious keep-warnings.
      return { ...base, offline: false, cloudFailed: false, manual: false, polish: null };
    }
    return {
      ...base,
      ...doc,
      packagingDraft: base.packagingDraft,
      offline: false,
      cloudFailed: false,
      manual: false,
    };
  } catch (e) {
    if (!numbered.locked && base.modelUsed) {
      return {
        ...base,
        offline: false,
        cloudFailed: false,
        polish: null,
      };
    }
    return {
      ...local(),
      offline: true,
      cloudFailed: true,
      polish: null,
      modelUsed: null,
      fellBack: false,
      error: e.message,
    };
  }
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
      const prompt = `Read the text below (script, brainstorm notes, or livestream/chat transcript) and find NEW lore about Dio or his world: character traits, habits, preferences, backstory, relationships, appearance details, or world rules. Include facts that were stated on purpose and ones that slipped out by accident.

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

// ---------------------------------------------------------------------------
// YouTube release package: description parts + premiere post, comment replies
// Same pacer / key rotation / model chain as everything else. Prompts live in releaseText.js so the
// "Copy Prompt" button sends exactly what the API call sends.
// ---------------------------------------------------------------------------

const requireKeys = (options) => {
  const keys = getConfiguredApiKeys(options?.apiKey);
  if (!keys.length) throw new Error('No Gemini API key saved. Use Copy Prompt to run this in a free web chat instead.');
  return keys.join('\n');
};

/**
 * input: { title, script, regulars?: string[], seriesContext? }
 * Returns { openingQuote, quoteFallback, synopsis, hashtags, premierePost, modelUsed, fellBack }.
 * The opening quote is checked against the script (verbatim lines only); the premiere post is forced to lowercase.
 */
export async function generateReleaseText(input, options = {}) {
  const apiKey = requireKeys(options);
  const prompt = buildReleasePrompt({ ...input, loreText: buildLorePromptContext() });
  const g = await generateJson({ apiKey, model: options.model, system: SYSTEM_PROMPT, parts: textParts(prompt), temperature: 0.6, onStatus: options.onStatus });
  return { ...normalizeReleaseJson(g.json, input.script), ...meta(g) };
}

/**
 * v1.7.0 AI Video Motion Prompt polish. ONE request. Takes the local preset prompt and rewrites it for the chosen tool.
 * input: { mood, tool, draft (local prompt text), scene (optional script excerpt) }. Returns { positive, negative, note, tool, modelUsed, fellBack }.
 * The canon lock (stud, rings, necklace, no dangling/hoop earrings, no singing) is re-applied in code afterwards.
 */
export async function polishMotionPrompt(input, options = {}) {
  const apiKey = requireKeys(options);
  const mood = moodOf(input.mood);
  const tool = toolOf(input.tool);
  const prompt = `Rewrite this image-to-video motion prompt for ${tool.label}. Keep it in English, one tight paragraph of 70-110 words, concrete and physical (camera move, small facial and body motion, light). Mood: ${mood.label} (${mood.feel}).
Keep it subtle and realistic. Vertical 9:16. The character is Dio Vesper speaking softly; he NEVER sings. Never add earrings other than the single tiny black dot stud. Do not invent new accessories, text or logos.
${input.scene ? `Scene the clip accompanies (do not quote it): ${String(input.scene).slice(0, 300)}\n` : ''}
CURRENT PROMPT:
${input.draft}

Return ONLY JSON: { "prompt": string, "negative": string (comma separated tags) }`;
  const g = await generateJson({ apiKey, model: options.model, system: SYSTEM_PROMPT, parts: textParts(prompt), temperature: 0.7, onStatus: options.onStatus });
  const j = g.json && typeof g.json === 'object' ? g.json : {};
  if (!String(j.prompt || '').trim()) throw new Error('The AI returned no prompt. Try again or use the local preset.');
  return { ...lockMotionPrompt({ positive: String(j.prompt), negative: String(j.negative || '') }, tool.id), ...meta(g) };
}

/**
 * v1.6.0 TikTok & IG Studio. input: { mode, register, topic, comment, tone, soundStyle, cliffhanger, promote, episodeTitle }.
 * ONE request through the same 5-RPM pacer, key rotation and model chain (no flash-lite).
 * Returns { hook, body, caption, hashtags, pinned, mode, modelUsed, fellBack }.
 */
export async function generateShortForm(input, options = {}) {
  const apiKey = requireKeys(options);
  const prompt = buildShortPrompt({ ...input, loreText: buildLorePromptContext() });
  const g = await generateJson({ apiKey, model: options.model, system: SYSTEM_PROMPT, parts: textParts(prompt), temperature: 0.85, onStatus: options.onStatus });
  return { ...normalizeShortJson(g.json, { mode: input.mode }), ...meta(g) };
}

/** input: { comment, viewerName?, title? }. Returns { reply (100% lowercase), modelUsed, fellBack }. */
export async function generateCommentReply(input, options = {}) {
  const apiKey = requireKeys(options);
  const prompt = buildReplyPrompt({ ...input, loreText: buildLorePromptContext() });
  const g = await generateJson({ apiKey, model: options.model, system: SYSTEM_PROMPT, parts: textParts(prompt), temperature: 0.7, onStatus: options.onStatus });
  return { reply: lowercaseCommunity(g.json?.reply), ...meta(g) };
}

// ---------------------------------------------------------------------------
// Episode Review + Polish Phase (one request each)
// ---------------------------------------------------------------------------

/**
 * input: { episode, rulesBlock?, seriesContext? }. ONE request. Returns { review, modelUsed, fellBack }.
 * The caller shows progress from onStatus (pacer wait, 503 retry, key or model switch).
 */
export async function generateEpisodeReview(input, options = {}) {
  const apiKey = requireKeys(options);
  const prompt = buildReviewPrompt(input.episode, { loreText: buildLorePromptContext(), rulesBlock: input.rulesBlock, seriesContext: input.seriesContext });
  const g = await generateJson({ apiKey, model: options.model, system: SYSTEM_PROMPT, parts: textParts(prompt), temperature: 0.4, onStatus: options.onStatus });
  return { review: normalizeReviewJson(g.json, { modelUsed: g.modelUsed }), ...meta(g) };
}

/**
 * input: { act, text, mode?: 'polish' | 'expand', pronounRegister?, seriesContext?, rulesBlock? }.
 * ONE request for ONE phase. Returns { text, modelUsed, fellBack }. Throws when the answer has no usable text.
 */
export async function polishPhaseText(input, options = {}) {
  const apiKey = requireKeys(options);
  const prompt = buildPolishPrompt({ ...input, loreText: buildLorePromptContext() });
  const g = await generateJson({ apiKey, model: options.model, system: SYSTEM_PROMPT, parts: textParts(prompt), temperature: 0.7, onStatus: options.onStatus });
  const text = parsePolishJson(g.json);
  if (!text) throw new Error('The AI returned no usable phase text. Try again or use Copy Prompt.');
  return { text, ...meta(g) };
}

// ---------------------------------------------------------------------------
// v1.8.0 Live Studio: 2-character bedtime story (one request, same 5-RPM pacer, key rotation and model chain)
// ---------------------------------------------------------------------------

/**
 * input: { characters, premise, trope, register, minutes }. ONE request. Returns { title, outline, script, modelUsed, fellBack }.
 * Throws when the answer has no usable script.
 */
export async function generateBedtimeStory(input, options = {}) {
  const apiKey = requireKeys(options);
  const prompt = buildStoryPrompt({ ...input, loreText: buildLorePromptContext() });
  const g = await generateJson({ apiKey, model: options.model, system: SYSTEM_PROMPT, parts: textParts(prompt), temperature: 0.85, onStatus: options.onStatus });
  const story = normalizeStoryJson(g.json);
  if (!story.script) throw new Error('The AI returned no usable story script. Try again or use Copy Prompt.');
  return { ...story, ...meta(g) };
}

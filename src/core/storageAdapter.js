// VScript V3 (Batch 1A) - localStorage helpers.
//   vscript_episodes_v2    -> array of episodes (5-phase schema; upgraded automatically on read)
//   vscript_settings_v2    -> { geminiApiKey, geminiModel, geminiModelLabel, geminiModelOverride, googleClientId, ... }
//   vscript_lore_v2        -> array of Character & Lore rules
//   vscript_yt_cache_v2    -> { version, savedAt, data } YouTube sync snapshot
//   vscript_continuity_v2  -> array of Series Continuity & Universe presets
//   vscript_livestream_v2  -> array of Live Stream decks
//   vscript_live_sessions_v1 -> array of Live Studio sessions (v1.8.0 rundown + bedtime story)
//   vscript_swipe_file_v1  -> array of Swipe File entries (v1.8.0)
//   vscript_schedule_prefs_v1 -> { perWeek } Release Schedule preferences (v1.8.0)
//   vscript_calendar_plans_v1 -> array of standalone calendar plans (v1.9.0)
//   vscript_qa_deck_v1     -> array of Live Studio Q&A questions (v1.9.0)
//   vscript_supporters_v1  -> { supporters, jokes, reminders } Regular Supporters cheat-sheet (v1.9.0)
//   vscript_focus_v1 / vscript_daily_words_v1 -> Focus Sprint Timer and Daily Word Target (v1.9.0, device-local, not in backups)
// Reads never throw: corrupt or missing data returns defaults. Writes throw an Error with a readable
// message when storage is full or blocked, so callers should wrap saves in try/catch.
// Unknown settings keys are preserved.

import { normalizePlans } from './calendarPlans.js';
import { normalizeDailyWords, normalizeTimer } from './focusTimer.js';
import { normalizeQaDeck, normalizeSupporterSheet, starterSupporterSheet } from './qaDeck.js';
import { normalizeIdeaVault } from './ideaVault.js';
import { normalizeLiveSessions } from './liveStudio.js';
import { normalizeSchedulePrefs } from './schedule.js';
import { normalizeSwipeFile, starterBank } from './swipeFile.js';
import { normalizeShortDraft } from './shortForm.js';
import {
  STORAGE_KEYS,
  SCHEMA_VERSION,
  DEFAULT_SETTINGS,
  DEFAULT_LORE_RULES,
  createLoreRule,
  defaultLoreRules,
  migrateScriptSchema,
  normalizeContinuityPreset,
  normalizeEpisode,
  normalizeLiveStreamDeck,
  normalizeLoreRules,
  normalizeSettings,
  upgradeLegacyLoreRules,
} from './schema.js';

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    throw new Error(`Could not save to localStorage (${e?.name || 'error'}). Storage may be full or blocked.`);
  }
}

const newestFirst = (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt));

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/**
 * Multi-key support. `geminiApiKey` stays ONE string in storage: one key per line.
 * A legacy single key is just a one-line string, so old saves keep working.
 * Accepts a string or an array; splits on newlines, commas, semicolons and spaces; drops duplicates.
 */
export function parseApiKeys(raw) {
  const list = Array.isArray(raw) ? raw : String(raw || '').split(/[\s,;]+/);
  return [...new Set(list.map((k) => String(k).trim()).filter(Boolean))];
}

/** Saved settings merged over defaults. Always returns every known key. */
export function loadSettings() {
  return normalizeSettings({ ...DEFAULT_SETTINGS, ...read(STORAGE_KEYS.settings, {}) });
}

/** Merges a partial update into saved settings and returns the result. */
/** Every configured Gemini API key, in the order the user wrote them. */
export const loadApiKeys = () => parseApiKeys(loadSettings().geminiApiKey);

export function saveSettings(patch) {
  const next = normalizeSettings({ ...loadSettings(), ...patch });
  write(STORAGE_KEYS.settings, next);
  return next;
}

/** Saves the model picked from the dropdown (or auto-detected): its API name and its display label. */
export function saveSelectedModel({ name, displayName } = {}) {
  return saveSettings({ geminiModel: name || '', geminiModelLabel: displayName || name || '' });
}

export function resetSettings() {
  try {
    localStorage.removeItem(STORAGE_KEYS.settings);
  } catch {
    // Storage blocked: nothing to reset.
  }
  return loadSettings();
}

// ---------------------------------------------------------------------------
// Character & Lore profile
// ---------------------------------------------------------------------------
// Rules are plain sentences ({ id, text, isDefault }) that the AI must treat as canon.
// Nothing is stored until the user changes something. Before that, and after a reset,
// the factory rules are returned. Once stored, the stored list is the truth, even when empty,
// so deleting every rule stays deleted.

/** Current rules: stored list if one exists, else the factory defaults. */
export function loadLoreRules() {
  const raw = read(STORAGE_KEYS.lore, null);
  // v1.5.0: untouched v1.4.0 ear / necklace factory rules are upgraded to the new canon on read.
  return Array.isArray(raw) ? normalizeLoreRules(upgradeLegacyLoreRules(raw)) : defaultLoreRules();
}

export function saveLoreRules(rules) {
  const clean = normalizeLoreRules(rules);
  write(STORAGE_KEYS.lore, clean);
  return clean;
}

/** Appends a new rule. Throws on empty text. Returns the updated list. */
export function addLoreRule(text) {
  const rule = createLoreRule(text);
  if (!rule.text) throw new Error('Rule text is empty.');
  return saveLoreRules([...loadLoreRules(), rule]);
}

/** Edits one rule's text. Throws on empty text. Returns the updated list. */
export function updateLoreRule(id, text) {
  const next = String(text ?? '').trim();
  if (!next) throw new Error('Rule text is empty. Delete the rule instead.');
  return saveLoreRules(loadLoreRules().map((r) => (r.id === id ? { ...r, text: next } : r)));
}

export function deleteLoreRule(id) {
  return saveLoreRules(loadLoreRules().filter((r) => r.id !== id));
}

/**
 * Puts one factory rule back to its original text. If it was deleted, it is added again at its
 * original position among the other factory rules. Returns the updated list. Unknown ids do nothing.
 */
export function restoreDefaultLoreRule(id) {
  const original = DEFAULT_LORE_RULES.find((r) => r.id === id);
  if (!original) return loadLoreRules();
  const current = loadLoreRules();
  if (current.some((r) => r.id === id)) {
    return saveLoreRules(current.map((r) => (r.id === id ? { ...r, text: original.text } : r)));
  }
  const defaultOrder = DEFAULT_LORE_RULES.map((r) => r.id);
  const restored = { id, text: original.text, isDefault: true };
  // Insert before the first rule that belongs later in the default order; custom rules stay where they are.
  const at = current.findIndex((r) => defaultOrder.indexOf(r.id) > defaultOrder.indexOf(id));
  const next = [...current];
  if (at === -1) next.push(restored);
  else next.splice(at, 0, restored);
  return saveLoreRules(next);
}

/** Discards every edit, addition and deletion: back to the factory rules. */
export function resetLoreRules() {
  try {
    localStorage.removeItem(STORAGE_KEYS.lore);
  } catch {
    // Storage blocked: defaults are returned anyway.
  }
  return defaultLoreRules();
}

// ---------------------------------------------------------------------------
// Discovered lore (user-approved facts, Dio Vesper lore database)
// ---------------------------------------------------------------------------
// Stored as a raw array; loreStore.js normalizes it. Built-in Core Lore is code, never stored.

export function loadDiscoveredLoreRaw() {
  const raw = read(STORAGE_KEYS.discoveredLore, []);
  return Array.isArray(raw) ? raw : [];
}

export function saveDiscoveredLoreRaw(list) {
  write(STORAGE_KEYS.discoveredLore, Array.isArray(list) ? list : []);
}

// ---------------------------------------------------------------------------
// Episodes
// ---------------------------------------------------------------------------

/**
 * All episodes, normalized, newest edit first. Every episode goes through migrateScriptSchema, so V2.1
 * episodes get their 5-phase `phases` and `releasePackage` on read. If anything was upgraded, the upgraded
 * list is written back once (settings and lore are never touched). A failed write-back is ignored:
 * reads never throw, and the upgrade simply runs again next time.
 */
export function loadEpisodes() {
  const raw = read(STORAGE_KEYS.episodes, []);
  const list = Array.isArray(raw) ? raw : [];
  const episodes = list.map(migrateScriptSchema).sort(newestFirst);

  const needsPersist = list.some((e) => !(Number(e?.schemaVersion) >= SCHEMA_VERSION));
  if (needsPersist) {
    try {
      write(STORAGE_KEYS.episodes, episodes);
    } catch {
      // Storage full or blocked: keep the in-memory result.
    }
  }
  return episodes;
}

export function saveEpisodes(episodes) {
  write(STORAGE_KEYS.episodes, episodes.map(normalizeEpisode));
}

export function getEpisode(id) {
  return loadEpisodes().find((e) => e.id === id) || null;
}

/** Inserts or replaces by id, stamps updatedAt, and returns the saved episode. */
export function upsertEpisode(episode) {
  const saved = normalizeEpisode({ ...episode, updatedAt: new Date().toISOString() });
  const others = loadEpisodes().filter((e) => e.id !== saved.id);
  saveEpisodes([saved, ...others]);
  return saved;
}

export function deleteEpisode(id) {
  saveEpisodes(loadEpisodes().filter((e) => e.id !== id));
}

// ---------------------------------------------------------------------------
// YouTube sync snapshot cache
// ---------------------------------------------------------------------------
// Stores the last YouTube sync result so the app can show it instantly after a reload.
// Stored as { version, savedAt, data }.

/** { savedAt, data } or null when nothing is cached. */
export function loadYouTubeCache() {
  const raw = read(STORAGE_KEYS.ytCache, null);
  if (!raw || typeof raw !== 'object' || !('data' in raw) || raw.data == null) return null;
  return { savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : '', data: raw.data };
}

/** Replaces the cached snapshot. Saving null or undefined clears the cache. Returns { savedAt, data } or null. */
export function saveYouTubeCache(data) {
  if (data === null || data === undefined) {
    clearYouTubeCache();
    return null;
  }
  const entry = { version: 1, savedAt: new Date().toISOString(), data };
  write(STORAGE_KEYS.ytCache, entry);
  return { savedAt: entry.savedAt, data };
}

export function clearYouTubeCache() {
  try {
    localStorage.removeItem(STORAGE_KEYS.ytCache);
  } catch {
    // Storage blocked: nothing to clear.
  }
}

// ---------------------------------------------------------------------------
// Series Continuity & Universe presets, Live Stream decks
// ---------------------------------------------------------------------------

function loadList(key, normalize) {
  const raw = read(key, []);
  return (Array.isArray(raw) ? raw : []).map(normalize).sort(newestFirst);
}

function upsertInList(key, normalize, item) {
  const saved = normalize({ ...(item && typeof item === 'object' ? item : {}), updatedAt: new Date().toISOString() });
  const others = loadList(key, normalize).filter((i) => i.id !== saved.id);
  write(key, [saved, ...others]);
  return saved;
}

function removeFromList(key, normalize, id) {
  const next = loadList(key, normalize).filter((i) => i.id !== id);
  write(key, next);
  return next;
}

/** All continuity presets, newest edit first. */
export function loadContinuityPresets() {
  return loadList(STORAGE_KEYS.continuity, normalizeContinuityPreset);
}

/** Inserts or replaces by id, stamps updatedAt, returns the saved preset. */
export function saveContinuityPreset(preset) {
  return upsertInList(STORAGE_KEYS.continuity, normalizeContinuityPreset, preset);
}

/** Returns the remaining presets. Unknown ids do nothing. */
export function deleteContinuityPreset(id) {
  return removeFromList(STORAGE_KEYS.continuity, normalizeContinuityPreset, id);
}

/** All live stream decks, newest edit first. */
export function loadLiveStreamDecks() {
  return loadList(STORAGE_KEYS.liveStream, normalizeLiveStreamDeck);
}

/** Inserts or replaces by id, stamps updatedAt, returns the saved deck. */
export function upsertLiveStreamDeck(deck) {
  return upsertInList(STORAGE_KEYS.liveStream, normalizeLiveStreamDeck, deck);
}

/** Returns the remaining decks. Unknown ids do nothing. */
export function deleteLiveStreamDeck(id) {
  return removeFromList(STORAGE_KEYS.liveStream, normalizeLiveStreamDeck, id);
}

// ---------------------------------------------------------------------------
// Backup
// ---------------------------------------------------------------------------

/**
 * JSON string with all episodes, Character & Lore rules, continuity presets, live stream decks and
 * non-secret settings. The Gemini API key is never included. The YouTube cache is not included
 * (it is re-created by syncing).
 */
/** Director rules pinned from an Episode Review: { rules, episodeId, episodeTitle, pinnedAt } or null. */
export function loadPinnedRules() {
  const v = read(STORAGE_KEYS.pinnedRules, null);
  if (!v || typeof v !== 'object' || !Array.isArray(v.rules)) return null;
  const rules = v.rules.map((r) => String(r).trim()).filter(Boolean).slice(0, 3);
  return rules.length ? { rules, episodeId: String(v.episodeId || ''), episodeTitle: String(v.episodeTitle || ''), pinnedAt: String(v.pinnedAt || '') } : null;
}

export function savePinnedRules(pinned) {
  if (!pinned) {
    try {
      localStorage.removeItem(STORAGE_KEYS.pinnedRules);
    } catch {
      // blocked storage: nothing to clear
    }
    return null;
  }
  write(STORAGE_KEYS.pinnedRules, pinned);
  return loadPinnedRules();
}

// v1.6.0: Comment-to-Idea Vault, TikTok & IG Studio draft, backup timestamp.
export const loadIdeaVault = () => normalizeIdeaVault(read(STORAGE_KEYS.ideaVault, []));

export function saveIdeaVault(list) {
  const clean = normalizeIdeaVault(list);
  write(STORAGE_KEYS.ideaVault, clean);
  return clean;
}

export const loadShortDraft = () => normalizeShortDraft(read(STORAGE_KEYS.shortDraft, null));
export const saveShortDraft = (draft) => write(STORAGE_KEYS.shortDraft, normalizeShortDraft(draft));

// v1.8.0: Live Studio sessions, Swipe File, Release Schedule preferences.
export const loadLiveSessions = () => normalizeLiveSessions(read(STORAGE_KEYS.liveSessions, [])).sort(newestFirst);

export function saveLiveSessions(list) {
  const clean = normalizeLiveSessions(list);
  write(STORAGE_KEYS.liveSessions, clean);
  return clean;
}

// v1.9.0 Hook & Title Bank: never saved yet -> 3 starter @diovesper templates. A saved empty list stays empty.
export const loadSwipeFile = () => {
  const raw = read(STORAGE_KEYS.swipeFile, null);
  return Array.isArray(raw) ? normalizeSwipeFile(raw) : starterBank();
};

export function saveSwipeFile(list) {
  const clean = normalizeSwipeFile(list);
  write(STORAGE_KEYS.swipeFile, clean);
  return clean;
}

export const loadSchedulePrefs = () => normalizeSchedulePrefs(read(STORAGE_KEYS.schedulePrefs, null));
export const saveSchedulePrefs = (prefs) => write(STORAGE_KEYS.schedulePrefs, normalizeSchedulePrefs(prefs));

// v1.9.0: standalone calendar plans, Live Studio Q&A deck, Regular Supporters cheat-sheet.
export const loadCalendarPlans = () => normalizePlans(read(STORAGE_KEYS.calendarPlans, []));
export function saveCalendarPlans(list) {
  const clean = normalizePlans(list);
  write(STORAGE_KEYS.calendarPlans, clean);
  return clean;
}

export const loadQaDeck = () => normalizeQaDeck(read(STORAGE_KEYS.qaDeck, []));
export function saveQaDeck(list) {
  const clean = normalizeQaDeck(list);
  write(STORAGE_KEYS.qaDeck, clean);
  return clean;
}

// Never saved yet -> the two starter regulars. A saved empty sheet stays empty.
export const loadSupporters = () => {
  const raw = read(STORAGE_KEYS.supporters, null);
  return raw && typeof raw === 'object' ? normalizeSupporterSheet(raw) : starterSupporterSheet();
};
export function saveSupporters(sheet) {
  const clean = normalizeSupporterSheet(sheet);
  write(STORAGE_KEYS.supporters, clean);
  return clean;
}

// v1.9.0 device-local productivity state (not part of the backup).
export const loadFocusTimer = () => normalizeTimer(read(STORAGE_KEYS.focus, null));
export const saveFocusTimer = (t) => {
  try {
    localStorage.setItem(STORAGE_KEYS.focus, JSON.stringify({ mode: t.mode, status: t.status, endAt: t.endAt, remainingMs: t.remainingMs, sessions: t.sessions, date: t.date, sound: t.sound }));
  } catch {
    // Storage blocked: the timer still works for this session.
  }
};
export const loadDailyWords = () => normalizeDailyWords(read(STORAGE_KEYS.dailyWords, null));
export const saveDailyWords = (s) => {
  try {
    localStorage.setItem(STORAGE_KEYS.dailyWords, JSON.stringify({ date: s.date, baseline: s.baseline, goal: s.goal }));
  } catch {
    // Storage blocked: today's count still works for this session.
  }
};

/** ISO time of the last Export Full Backup, or ''. */
export function loadLastBackup() {
  const v = read(STORAGE_KEYS.backupMeta, null);
  return v && typeof v.lastBackupAt === 'string' ? v.lastBackupAt : '';
}

export function recordBackupTime(iso = new Date().toISOString()) {
  write(STORAGE_KEYS.backupMeta, { lastBackupAt: iso });
  return iso;
}

/**
 * v1.9.0 full workspace backup (file format version 6): episodes (with release schedule dates and WPM calibration), Character & Lore rules,
 * discovered lore, series presets, live decks, Live Studio sessions, Hook & Title Bank (`swipeFile`), calendar plans, Q&A deck,
 * Regular Supporters sheet, Release Schedule preferences, Idea Vault, pinned rules, TikTok & IG draft and non-secret settings. The Gemini API key is never included.
 */
export function exportBackup() {
  const { geminiApiKey, ...safeSettings } = loadSettings();
  return JSON.stringify(
    {
      app: 'VScript',
      version: 6,
      exportedAt: new Date().toISOString(),
      episodes: loadEpisodes(),
      loreRules: loadLoreRules(),
      discoveredLore: loadDiscoveredLoreRaw(),
      continuityPresets: loadContinuityPresets(),
      liveStreamDecks: loadLiveStreamDecks(),
      liveSessions: loadLiveSessions(),
      swipeFile: loadSwipeFile(),
      schedulePrefs: loadSchedulePrefs(),
      calendarPlans: loadCalendarPlans(),
      qaDeck: loadQaDeck(),
      supporterSheet: loadSupporters(),
      ideaVault: loadIdeaVault(),
      pinnedRules: loadPinnedRules(),
      shortDraft: loadShortDraft(),
      settings: safeSettings,
    },
    null,
    2
  );
}

/** Reads a backup string WITHOUT touching storage. Returns { exportedAt, version, counts } or throws a readable Error. */
export function inspectBackup(json) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }
  if (!data || data.app !== 'VScript' || !Array.isArray(data.episodes)) throw new Error('This file is not a VScript backup.');
  const n = (v) => (Array.isArray(v) ? v.length : 0);
  return {
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : '',
    version: Number(data.version) || 0,
    counts: { episodes: n(data.episodes), lore: n(data.loreRules), series: n(data.continuityPresets), ideas: n(data.ideaVault), pinned: data.pinnedRules ? 1 : 0, live: n(data.liveSessions), swipes: n(data.swipeFile), plans: n(data.calendarPlans), questions: n(data.qaDeck), supporters: Array.isArray(data.supporterSheet?.supporters) ? data.supporterSheet.supporters.length : 0 },
  };
}

function snapshotVScriptStorage() {
  const snap = new Map();
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith('vscript_')) {
      const value = localStorage.getItem(key);
      if (value !== null) snap.set(key, value);
    }
  }
  return snap;
}

function restoreVScriptStorage(snapshot) {
  const currentKeys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith('vscript_')) currentKeys.push(key);
  }
  // Remove new or modified keys first to free quota before writing back the snapshot.
  for (const key of currentKeys) {
    if (!snapshot.has(key) || localStorage.getItem(key) !== snapshot.get(key)) {
      localStorage.removeItem(key);
    }
  }
  for (const [key, value] of snapshot.entries()) {
    if (localStorage.getItem(key) !== value) {
      localStorage.setItem(key, value);
    }
  }
}

/**
 * Imports a backup made by exportBackup (any version, including v4-v6). mode 'merge' (default) keeps existing episodes,
 * presets and decks and lets the imported one win on the same id; 'replace' discards the existing ones first.
 * Older episodes are upgraded on the way in. Lore rules in the file replace the current rules.
 * Presets and decks are only touched if the file contains them. Backup settings never overwrite the saved API key.
 * Atomic: takes an in-memory snapshot of all `vscript_*` keys before writing and rolls back if any write fails.
 * Returns { imported, total, continuityPresets, liveStreamDecks, ideas, liveSessions, swipes, plans, questions }.
 */
export function importBackup(json, { mode = 'merge' } = {}) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }
  if (!data || typeof data !== 'object' || data.app !== 'VScript' || !Array.isArray(data.episodes)) {
    throw new Error('This file is not a VScript backup.');
  }
  if (mode !== 'merge' && mode !== 'replace') {
    throw new Error(`Unsupported import mode: ${mode}.`);
  }

  // Prepare and normalize all payloads in memory before mutating localStorage.
  const incoming = data.episodes.map(migrateScriptSchema);
  const epIds = new Set(incoming.map((e) => e.id));
  const kept = mode === 'replace' ? [] : loadEpisodes().filter((e) => !epIds.has(e.id));
  const nextEpisodes = [...incoming, ...kept];

  let nextIdeas = null;
  let ideas = 0;
  if (Array.isArray(data.ideaVault)) {
    const incomingIdeas = normalizeIdeaVault(data.ideaVault);
    const ideaIds = new Set(incomingIdeas.map((i) => i.id));
    const keptIdeas = mode === 'replace' ? [] : loadIdeaVault().filter((i) => !ideaIds.has(i.id));
    nextIdeas = [...incomingIdeas, ...keptIdeas];
    ideas = incomingIdeas.length;
  }

  let nextLive = null;
  let liveSessions = 0;
  if (Array.isArray(data.liveSessions)) {
    const incomingLive = normalizeLiveSessions(data.liveSessions);
    const liveIds = new Set(incomingLive.map((i) => i.id));
    const keptLive = mode === 'replace' ? [] : loadLiveSessions().filter((i) => !liveIds.has(i.id));
    nextLive = [...incomingLive, ...keptLive];
    liveSessions = incomingLive.length;
  }

  let nextSwipes = null;
  let swipes = 0;
  if (Array.isArray(data.swipeFile)) {
    const incomingSwipes = normalizeSwipeFile(data.swipeFile);
    const swipeIds = new Set(incomingSwipes.map((i) => i.id));
    const keptSwipes = mode === 'replace' ? [] : loadSwipeFile().filter((i) => !swipeIds.has(i.id));
    nextSwipes = [...incomingSwipes, ...keptSwipes];
    swipes = incomingSwipes.length;
  }

  let nextPlans = null;
  let plans = 0;
  if (Array.isArray(data.calendarPlans)) {
    const incomingPlans = normalizePlans(data.calendarPlans);
    const planIds = new Set(incomingPlans.map((i) => i.id));
    const keptPlans = mode === 'replace' ? [] : loadCalendarPlans().filter((i) => !planIds.has(i.id));
    nextPlans = [...incomingPlans, ...keptPlans];
    plans = incomingPlans.length;
  }

  let nextQa = null;
  let questions = 0;
  if (Array.isArray(data.qaDeck)) {
    const incomingQa = normalizeQaDeck(data.qaDeck);
    const qaIds = new Set(incomingQa.map((i) => i.id));
    const keptQa = mode === 'replace' ? [] : loadQaDeck().filter((i) => !qaIds.has(i.id));
    nextQa = [...incomingQa, ...keptQa];
    questions = incomingQa.length;
  }

  let nextSupporters = null;
  if (data.supporterSheet && typeof data.supporterSheet === 'object') {
    const incomingSheet = normalizeSupporterSheet(data.supporterSheet);
    if (mode === 'replace') nextSupporters = incomingSheet;
    else {
      const cur = loadSupporters();
      const supIds = new Set(incomingSheet.supporters.map((x) => x.id));
      nextSupporters = {
        supporters: [...incomingSheet.supporters, ...cur.supporters.filter((x) => !supIds.has(x.id))],
        jokes: incomingSheet.jokes || cur.jokes,
        reminders: incomingSheet.reminders || cur.reminders,
      };
    }
  }

  let nextSettingsPatch = null;
  if (data.settings && typeof data.settings === 'object') {
    const { geminiApiKey: _omitted, ...rest } = data.settings;
    nextSettingsPatch = rest;
  }

  const prepareList = (key, normalize, list) => {
    if (!Array.isArray(list)) return { count: 0, items: null };
    const items = list.map(normalize);
    const itemIds = new Set(items.map((i) => i.id));
    const existing = mode === 'replace' ? [] : loadList(key, normalize).filter((i) => !itemIds.has(i.id));
    return { count: items.length, items: [...items, ...existing].sort(newestFirst) };
  };
  const nextContinuity = prepareList(STORAGE_KEYS.continuity, normalizeContinuityPreset, data.continuityPresets);
  const nextLiveDecks = prepareList(STORAGE_KEYS.liveStream, normalizeLiveStreamDeck, data.liveStreamDecks);

  // Snapshot all existing vscript_* keys so any mid-import failure can roll back cleanly.
  const snapshot = snapshotVScriptStorage();
  try {
    saveEpisodes(nextEpisodes);
    if (Array.isArray(data.loreRules)) saveLoreRules(data.loreRules);
    if (data.pinnedRules) savePinnedRules(data.pinnedRules);
    if (Array.isArray(data.discoveredLore)) saveDiscoveredLoreRaw(data.discoveredLore);
    if (nextIdeas) saveIdeaVault(nextIdeas);
    if (data.shortDraft) saveShortDraft(data.shortDraft);
    if (nextLive) saveLiveSessions(nextLive);
    if (nextSwipes) saveSwipeFile(nextSwipes);
    if (data.schedulePrefs) saveSchedulePrefs(data.schedulePrefs);
    if (nextPlans) saveCalendarPlans(nextPlans);
    if (nextQa) saveQaDeck(nextQa);
    if (nextSupporters) saveSupporters(nextSupporters);
    if (nextSettingsPatch) saveSettings(nextSettingsPatch);
    if (nextContinuity.items) write(STORAGE_KEYS.continuity, nextContinuity.items);
    if (nextLiveDecks.items) write(STORAGE_KEYS.liveStream, nextLiveDecks.items);
  } catch (err) {
    try {
      restoreVScriptStorage(snapshot);
    } catch (rbErr) {
      throw new Error(
        `Backup import failed (${err?.message || 'storage error'}) and rollback could not complete (${rbErr?.message || 'error'}).`
      );
    }
    throw new Error(
      `Backup import failed (${err?.message || 'storage error'}). Your previous workspace data was safely restored.`
    );
  }

  return {
    imported: incoming.length,
    total: nextEpisodes.length,
    continuityPresets: nextContinuity.count,
    liveStreamDecks: nextLiveDecks.count,
    ideas,
    liveSessions,
    swipes,
    plans,
    questions,
  };
}

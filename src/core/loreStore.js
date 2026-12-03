// VScript - Dio Vesper lore database.
//   Core Canon Lore: built in, read-only, always injected into Gemini prompts.
//   Discovered Lore: user-approved facts, persisted through storageAdapter.js (key vscript_lore_discovered_v1).
// This file must not import geminiService.js (geminiService imports this file).

import { CANONICAL_DIO_PROFILE, makeId } from './schema.js';
import { DIO_ACCESSORY_PROMPT } from './dioCanon.js';
import { loadDiscoveredLoreRaw, saveDiscoveredLoreRaw } from './storageAdapter.js';

export const LORE_CATEGORIES = Object.freeze([
  'Habits',
  'Backstory',
  'Preferences',
  'Appearance',
  'Relationships',
  'World Rules',
]);

const core = (id, category, label, text) => Object.freeze({ id, category, label, text, builtIn: true });

/** Built-in canon. Order matters: it is the order shown in the manager and the prompt. */
export const CORE_LORE = Object.freeze([
  core(
    'core_persona',
    'Backstory',
    'Persona',
    'Dio Vesper / Dio V. (@diovesper): laki-laki Indonesia usia 25–29 tahun. Channel ASMR audio roleplay M4F ("safe place" dan "tempat pulang"), 100% akting suara manusia.'
  ),
  core('core_birthday', 'Backstory', 'Ulang tahun', 'Ulang tahun Dio: 24 Desember.'),
  core(
    'core_tear_allergy',
    'Habits',
    'Alergi air mata',
    'Alergi air mata: mata Dio langsung memerah dan perih saat menangis.'
  ),
  core(
    'core_motorcycle',
    'Preferences',
    'Motor',
    'Identik dengan motor, termasuk Vespa matic di skenario slice-of-life / kos.'
  ),
  core('core_no_singing', 'World Rules', 'Pantangan menyanyi', 'Pantangan menyanyi: Dio TIDAK PERNAH menyanyi.'),
  core(
    'core_appearance',
    'Appearance',
    'Visual kanon (2D anime-manhwa)',
    'Rambut slicked-back pink dusty dengan akar gelap yang tumbuh, dua helai poni depan lepas, sayatan tipis di alis kanan, mata biru es, kulit mulus tanpa tahi lalat, kalung rantai perak tipis, dan cincin perak minimalis (minimalist silver rings).'
  ),
  core(
    'core_ear_stud',
    'Appearance',
    'Tindik telinga (stud)',
    'Telinga: Dio hanya memakai satu tindik stud titik hitam kecil minimalis di daun telinga (single tiny black dot stud piercing on the earlobe). DILARANG dangling earrings, hoop earrings, atau perhiasan telinga mencolok (flashy ear jewelry).'
  ),
  core(
    'core_pronouns',
    'World Rules',
    'Register kata ganti AU',
    'aku – kamu (default / comfort / militer); gue – lu (SMA / playful / enemies-to-lovers); saya – kamu (bos kantor / CEO).'
  ),
]);

/** English image prompt, copied from the single source of truth in schema.js. */
export const DIO_VISUAL_PROMPT =
  'Dio V., 25-29 year old Indonesian man, 2D anime-manhwa illustration, slicked-back dusty pink hair with dark grown-out roots, ' +
  'two loose front strands falling over the forehead, thin slit on the right eyebrow, icy-blue eyes, smooth skin with no moles, ' +
  `${DIO_ACCESSORY_PROMPT}.\n` +
  `Negative prompt: ${CANONICAL_DIO_PROFILE.negativeImagePrompt}`;

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const nowIso = () => new Date().toISOString();

export function normalizeLoreEntry(e) {
  const x = e && typeof e === 'object' ? e : {};
  const text = str(x.text);
  if (!text) return null;
  return {
    id: str(x.id) || makeId('dlore'),
    category: LORE_CATEGORIES.includes(x.category) ? x.category : 'Habits',
    text,
    source: str(x.source).slice(0, 600),
    createdAt: str(x.createdAt) || nowIso(),
    updatedAt: str(x.updatedAt) || str(x.createdAt) || nowIso(),
  };
}

function normalizeList(list) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const e = normalizeLoreEntry(raw);
    if (!e) continue;
    if (seen.has(e.id)) e.id = makeId('dlore');
    seen.add(e.id);
    out.push(e);
  }
  return out;
}

export const loadDiscoveredLore = () => normalizeList(loadDiscoveredLoreRaw());

export function saveDiscoveredLore(list) {
  const clean = normalizeList(list);
  saveDiscoveredLoreRaw(clean);
  return clean;
}

export function addDiscoveredLore({ text, category, source }) {
  const entry = normalizeLoreEntry({ text, category, source, id: makeId('dlore') });
  if (!entry) throw new Error('Lore text is empty.');
  return saveDiscoveredLore([...loadDiscoveredLore(), entry]);
}

export function updateDiscoveredLore(id, changes) {
  const list = loadDiscoveredLore().map((e) => {
    if (e.id !== id) return e;
    const next = normalizeLoreEntry({ ...e, ...changes, id, updatedAt: nowIso() });
    if (!next) throw new Error('Lore text is empty. Delete the entry instead.');
    return next;
  });
  return saveDiscoveredLore(list);
}

export const deleteDiscoveredLore = (id) => saveDiscoveredLore(loadDiscoveredLore().filter((e) => e.id !== id));

// ---------------------------------------------------------------------------
// Matching and prompt context
// ---------------------------------------------------------------------------

const normText = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

/** True when `text` is already covered by core or discovered lore (exact or token-overlap duplicate). */
export function isKnownLore(text, discovered = loadDiscoveredLore()) {
  const a = normText(text);
  if (!a) return true;
  const tokens = new Set(a.split(' ').filter((t) => t.length > 2));
  const pool = [...CORE_LORE.map((c) => c.text), ...discovered.map((d) => d.text)];
  return pool.some((p) => {
    const b = normText(p);
    if (b === a || b.includes(a) || a.includes(b)) return true;
    const bt = new Set(b.split(' ').filter((t) => t.length > 2));
    if (!tokens.size || !bt.size) return false;
    let shared = 0;
    for (const t of tokens) if (bt.has(t)) shared++;
    return shared / Math.min(tokens.size, bt.size) >= 0.8;
  });
}

/** Compact canon text for Gemini prompts: core lore plus every discovered fact. */
export function buildLorePromptContext(discovered = loadDiscoveredLore()) {
  const lines = CORE_LORE.map((c) => `- [CORE/${c.category}] ${c.text}`);
  for (const d of discovered) lines.push(`- [DISCOVERED/${d.category}] ${d.text}`);
  return lines.join('\n');
}

/** Only the discovered facts, as "- text" lines. Used to extend the older lore-rule prompt block. */
export const discoveredLoreLines = (discovered = loadDiscoveredLore()) => discovered.map((d) => `- ${d.text}`);

// ---------------------------------------------------------------------------
// Backup
// ---------------------------------------------------------------------------

export function exportLoreJson() {
  return JSON.stringify({ app: 'VScript', type: 'dio-lore', version: 1, exportedAt: nowIso(), discovered: loadDiscoveredLore() }, null, 2);
}

/** Merges imported entries into the store (skips known text). Returns { added, skipped, list }. Throws on bad JSON. */
export function importLoreJson(json) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('File is not valid JSON.');
  }
  const incoming = Array.isArray(data) ? data : data?.discovered;
  if (!Array.isArray(incoming)) throw new Error('No "discovered" list found in this file.');
  const current = loadDiscoveredLore();
  const ids = new Set(current.map((e) => e.id));
  let added = 0;
  let skipped = 0;
  const next = [...current];
  for (const raw of incoming) {
    const entry = normalizeLoreEntry(raw);
    if (!entry || ids.has(entry.id) || isKnownLore(entry.text, next)) {
      skipped++;
      continue;
    }
    ids.add(entry.id);
    next.push(entry);
    added++;
  }
  return { added, skipped, list: saveDiscoveredLore(next) };
}

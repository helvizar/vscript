import { useEffect, useRef, useState } from 'react';
import {
  addLoreRule,
  deleteLoreRule,
  loadLoreRules,
  resetLoreRules,
  restoreDefaultLoreRule,
  updateLoreRule,
} from '../core/storageAdapter.js';
import { CANONICAL_DIO_PROFILE, DEFAULT_LORE_RULES } from '../core/schema.js';
import {
  CORE_LORE,
  DIO_VISUAL_PROMPT,
  LORE_CATEGORIES,
  addDiscoveredLore,
  deleteDiscoveredLore,
  exportLoreJson,
  importLoreJson,
  loadDiscoveredLore,
  updateDiscoveredLore,
} from '../core/loreStore.js';
import { BUTTON_GHOST, BUTTON_PRIMARY, Badge, CARD, CopyButton, INPUT } from './formKit.jsx';

// Lore tab (inline, top-aligned). One card with a fixed header bar (title, counts, Export/Import JSON),
// a fixed sub-tab bar, and a panel with a constant min-height, so switching sub-tabs never moves or resizes
// the layout, even when Discovered Lore is empty.
//   Core Lore       built-in canon (read-only) + 1-click visual prompt copy
//   Discovered Lore user-approved facts (add / edit / delete)
//   Canon Rules     editable rule sentences the AI receives (moved here from Settings)

// ---------------------------------------------------------------------------
// Canon Rules (moved from Settings: Character & Lore)
// ---------------------------------------------------------------------------

function profileRows(p) {
  const birthday = new Date(2000, p.birthday.month - 1, p.birthday.day).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  const earsPlain = p.ears.plain && !p.ears.earrings && !p.ears.piercings;
  return [
    ['Identity', `${p.name}, ${p.gender}, ${p.age.min}–${p.age.max} years old`],
    ['Art style', p.artStyle],
    ['Hair', `${p.hair.style}, ${p.hair.color}, ${p.hair.roots}, ${p.hair.bangs}`],
    ['Eyebrow', p.face.eyebrow],
    ['Eyes', p.face.eyes],
    ['Skin', p.face.skin],
    ['Ears', earsPlain ? 'Always plain. Earrings and piercings are banned.' : 'See lore rules'],
    ['Necklace', p.necklace.description],
    ['Birthday', birthday],
    ['Tear allergy', p.tearAllergy.label],
    ['Motorcycle', p.motorcycle.label],
    ['Singing', `Strict taboo (${p.singingTaboo.label})`],
  ];
}

// Read-only reference for the canonical look. The editable rules below are what the AI receives as canon.
function DioProfileCard() {
  const p = CANONICAL_DIO_PROFILE;
  return (
    <div className="rounded-lg border border-amber-500/20 bg-[#09090b] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-zinc-100">Canonical profile: {p.name}</h4>
        <Badge tone="warn">Read-only reference</Badge>
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
        {profileRows(p).map(([label, value]) => (
          <div key={label} className="flex gap-2 text-sm">
            <dt className="w-24 shrink-0 text-zinc-500">{label}</dt>
            <dd className="min-w-0 text-zinc-200">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-zinc-500">Never draw:</span>
        {p.forbiddenVisuals.map((v) => (
          <span key={v} className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-xs text-rose-400">
            {v}
          </span>
        ))}
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-xs text-zinc-400 hover:text-zinc-200">Image prompts (English)</summary>
        <div className="mt-2 space-y-3">
          {[
            ['Positive prompt', p.imagePrompt],
            ['Negative prompt', p.negativeImagePrompt],
          ].map(([label, text]) => (
            <div key={label}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-300">{label}</span>
                <CopyButton text={text} label="Copy" />
              </div>
              <p className="mt-1 rounded-lg border border-[#27272a] bg-[#121215] p-2 text-xs leading-relaxed text-zinc-400">{text}</p>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

function RuleRow({ rule, onSave, onDelete, onRestore }) {
  const original = DEFAULT_LORE_RULES.find((d) => d.id === rule.id)?.text;
  const modified = original !== undefined && original !== rule.text;
  const [draft, setDraft] = useState(rule.text);

  // Saves when the field loses focus. An emptied field goes back to the saved text (use Delete to remove a rule).
  const commit = () => {
    const text = draft.trim();
    if (text === rule.text) return;
    if (!text) {
      setDraft(rule.text);
      return;
    }
    onSave(rule.id, text);
  };

  return (
    <li className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        rows={2}
        aria-label="Lore rule text"
        className={`${INPUT} resize-y`}
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {rule.isDefault && <Badge tone="idle">Default</Badge>}
          {modified && <Badge tone="warn">Edited</Badge>}
        </div>
        <div className="flex gap-2">
          {modified && (
            <button type="button" onClick={() => onRestore(rule.id)} className={BUTTON_GHOST}>
              Restore original
            </button>
          )}
          <button type="button" onClick={() => onDelete(rule.id)} className={`${BUTTON_GHOST} hover:text-rose-400`}>
            Delete
          </button>
        </div>
      </div>
    </li>
  );
}

// Character & Lore rules. Unlike the key fields, every change here is saved immediately.
function CanonRulesSection({ refreshKey }) {
  const [rules, setRules] = useState([]);
  const [newText, setNewText] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setRules(loadLoreRules());
    setNewText('');
    setError('');
  }, [refreshKey]);

  // Runs a storage action that returns the updated list. Returns true on success.
  const run = (action) => {
    try {
      setRules(action());
      setError('');
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  };

  const add = () => {
    if (newText.trim() && run(() => addLoreRule(newText))) setNewText('');
  };

  const reset = () => {
    if (window.confirm('Reset all lore rules to the factory defaults? Your edits and added rules will be lost.')) {
      run(resetLoreRules);
    }
  };

  const deletedDefaults = DEFAULT_LORE_RULES.filter((d) => !rules.some((r) => r.id === d.id));
  const activeDefaults = DEFAULT_LORE_RULES.length - deletedDefaults.length;
  const earringRuleMissing = !rules.some((r) => r.id === 'lore_no_earrings');

  return (
    <section aria-labelledby="lore-rules-title" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="lore-rules-title" className="text-sm font-medium text-zinc-200">
            Character & Lore Rules
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">
            The AI treats these rules as canon when it writes scripts, expansions, descriptions and thumbnail packages. Write rules in Bahasa Indonesia.
            Changes save instantly.
          </p>
        </div>
        <button type="button" onClick={reset} className={BUTTON_GHOST}>
          Reset all to defaults
        </button>
      </div>

      <DioProfileCard />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium text-zinc-200">Active rules</h4>
        <Badge tone={activeDefaults === DEFAULT_LORE_RULES.length ? 'ok' : 'warn'}>
          {activeDefaults}/{DEFAULT_LORE_RULES.length} canonical rules active
        </Badge>
      </div>

      {earringRuleMissing && (
        <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400" role="alert">
          The earrings and piercings ban is not active. The AI may add ear jewelry to Dio. Restore it below.
        </p>
      )}

      {rules.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[#27272a] px-3 py-4 text-center text-sm text-zinc-500">No active rules. Add one below or restore a default.</p>
      ) : (
        <ul className="space-y-2">
          {rules.map((r) => (
            <RuleRow
              key={`${r.id}:${r.text}`}
              rule={r}
              onSave={(id, text) => run(() => updateLoreRule(id, text))}
              onDelete={(id) => run(() => deleteLoreRule(id))}
              onRestore={(id) => run(() => restoreDefaultLoreRule(id))}
            />
          ))}
        </ul>
      )}

      {deletedDefaults.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs text-zinc-500">Deleted default rules</p>
          <ul className="space-y-1.5">
            {deletedDefaults.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-[#27272a] px-3 py-2">
                <span className="min-w-0 truncate text-sm text-zinc-500" title={d.text}>
                  {d.text}
                </span>
                <button type="button" onClick={() => run(() => restoreDefaultLoreRule(d.id))} className={`${BUTTON_GHOST} shrink-0`}>
                  Restore
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-2">
        <input
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="Add a rule in Bahasa, for example: Dio tidak pernah memakai jam tangan"
          aria-label="New lore rule"
          className={INPUT}
        />
        <button type="button" onClick={add} disabled={!newText.trim()} className={BUTTON_GHOST}>
          Add rule
        </button>
      </div>

      {error && (
        <p className="text-xs text-rose-400" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Core Lore
// ---------------------------------------------------------------------------

function CoreLorePanel() {
  return (
    <ul className="w-full space-y-3">
      {CORE_LORE.map((c) => {
        const isVisual = c.id === 'core_appearance';
        return (
          <li key={c.id} className="rounded-lg border border-[#27272a] bg-[#09090b] p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-zinc-100">{c.label}</h3>
              <span className="rounded-full border border-[#27272a] px-2 py-0.5 text-xs text-zinc-500">{c.category}</span>
              <span className="rounded-full border border-emerald-500/30 px-2 py-0.5 text-xs text-emerald-400">Built-in</span>
              {isVisual && <CopyButton text={DIO_VISUAL_PROMPT} label="Copy Prompt" className="ml-auto" />}
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-300">{c.text}</p>
            {isVisual && (
              <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-[#27272a] bg-[#121215] p-3 text-xs leading-relaxed text-zinc-400">
                {DIO_VISUAL_PROMPT}
              </pre>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Discovered Lore
// ---------------------------------------------------------------------------

function DiscoveredPanel({ list, commit }) {
  const [draft, setDraft] = useState({ text: '', category: LORE_CATEGORIES[0] });
  const [editId, setEditId] = useState(null);
  const [editDraft, setEditDraft] = useState({ text: '', category: LORE_CATEGORIES[0] });

  return (
    <div className="w-full space-y-4">
      <form
        className="space-y-3 rounded-lg border border-[#27272a] bg-[#09090b] p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (commit(() => addDiscoveredLore({ ...draft, source: 'Manual' }), 'Lore ditambahkan.')) setDraft((d) => ({ ...d, text: '' }));
        }}
      >
        <h3 className="text-sm font-semibold text-zinc-100">Tambah lore manual</h3>
        <div>
          <label htmlFor="lore-new-text" className="mb-1 block text-xs font-medium text-zinc-400">Fakta lore</label>
          <textarea id="lore-new-text" value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} rows={2} placeholder="Contoh: Dio selalu ngopi hitam tanpa gula." className={`${INPUT} resize-y`} />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="lore-new-cat" className="mb-1 block text-xs font-medium text-zinc-400">Kategori</label>
            <select id="lore-new-cat" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} className={INPUT}>
              {LORE_CATEGORIES.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </div>
          <button type="submit" disabled={!draft.text.trim()} className={BUTTON_PRIMARY}>Tambah</button>
        </div>
      </form>

      {list.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[#27272a] p-6 text-center text-sm text-zinc-500">
          Belum ada lore tambahan. Tempel script di tab 5-Act Script & Pacing, lalu setujui saran lore yang muncul. Atau tambah manual di atas.
        </p>
      ) : (
        <ul className="space-y-2">
          {list.map((d) => (
            <li key={d.id} className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
              {editId === d.id ? (
                <div className="space-y-3">
                  <textarea aria-label="Edit fact" value={editDraft.text} onChange={(e) => setEditDraft({ ...editDraft, text: e.target.value })} rows={2} className={`${INPUT} resize-y`} />
                  <div className="flex flex-wrap items-center gap-2">
                    <select aria-label="Category" value={editDraft.category} onChange={(e) => setEditDraft({ ...editDraft, category: e.target.value })} className={`${INPUT} !w-auto`}>
                      {LORE_CATEGORIES.map((k) => <option key={k} value={k}>{k}</option>)}
                    </select>
                    <button type="button" disabled={!editDraft.text.trim()} onClick={() => commit(() => updateDiscoveredLore(d.id, editDraft), 'Lore diperbarui.') && setEditId(null)} className={BUTTON_PRIMARY}>Simpan</button>
                    <button type="button" onClick={() => setEditId(null)} className={BUTTON_GHOST}>Batal</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-[#27272a] px-2 py-0.5 text-xs text-zinc-400">{d.category}</span>
                    <span className="text-xs text-zinc-600">{new Date(d.createdAt).toLocaleDateString()}</span>
                    <div className="ml-auto flex gap-2">
                      <button type="button" onClick={() => { setEditId(d.id); setEditDraft({ text: d.text, category: d.category }); }} className={BUTTON_GHOST}>Edit</button>
                      <button type="button" onClick={() => window.confirm('Hapus lore ini?') && commit(() => deleteDiscoveredLore(d.id), 'Lore dihapus.')} className={`${BUTTON_GHOST} hover:text-rose-400`}>Hapus</button>
                    </div>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-100">{d.text}</p>
                  {d.source && <p className="mt-1 text-xs italic leading-relaxed text-zinc-500">“{d.source}”</p>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab
// ---------------------------------------------------------------------------

const SUBTABS = [
  ['core', 'Core Lore'],
  ['discovered', 'Discovered Lore'],
  ['rules', 'Canon Rules'],
];

export default function LoreTab({ notify, refreshKey = 0 }) {
  const [sub, setSub] = useState('core');
  const [discovered, setDiscovered] = useState(loadDiscoveredLore);
  const fileRef = useRef(null);

  // Reload when Settings closes (a backup import there can change lore rules).
  useEffect(() => {
    setDiscovered(loadDiscoveredLore());
  }, [refreshKey]);

  // Runs a storage action that returns the new list. Returns true on success.
  const commit = (fn, okMessage) => {
    try {
      setDiscovered(fn());
      if (okMessage) notify?.('ok', okMessage);
      return true;
    } catch (e) {
      notify?.('error', e.message);
      return false;
    }
  };

  const download = () => {
    const blob = new Blob([exportLoreJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dio-lore-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const onImport = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const r = importLoreJson(await file.text());
      setDiscovered(r.list);
      notify?.('ok', `Import selesai: ${r.added} baru, ${r.skipped} dilewati (sudah ada).`);
      setSub('discovered');
    } catch (err) {
      notify?.('error', err.message);
    }
  };

  return (
    <div className="flex flex-col items-start gap-5">
      <section aria-label="Lore Dio" className={`${CARD} w-full`}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#27272a] px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-zinc-100">Lore Dio</h2>
            <p className="text-xs text-zinc-500">{CORE_LORE.length} core · {discovered.length} discovered</p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button type="button" onClick={download} className={BUTTON_GHOST}>Export JSON</button>
            <button type="button" onClick={() => fileRef.current?.click()} className={BUTTON_GHOST}>Import JSON</button>
            <input ref={fileRef} type="file" accept="application/json,.json" onChange={onImport} className="hidden" aria-label="Import lore JSON file" />
          </div>
        </div>

        <div role="tablist" aria-label="Lore sections" className="flex gap-1 overflow-x-auto border-b border-[#27272a] px-3 sm:px-4">
          {SUBTABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`lore-tab-${id}`}
              aria-selected={sub === id}
              aria-controls="lore-panel"
              onClick={() => setSub(id)}
              className={`vs-touch -mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${
                sub === id ? 'border-amber-500 text-amber-400' : 'border-transparent text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {id === 'discovered' ? `${label} (${discovered.length})` : label}
            </button>
          ))}
        </div>

        <div id="lore-panel" role="tabpanel" aria-labelledby={`lore-tab-${sub}`} className="min-h-[34rem] w-full px-5 py-5 sm:px-6">
          {sub === 'core' && <CoreLorePanel />}
          {sub === 'discovered' && <DiscoveredPanel list={discovered} commit={commit} />}
          {sub === 'rules' && <CanonRulesSection refreshKey={refreshKey} />}
        </div>
      </section>
    </div>
  );
}

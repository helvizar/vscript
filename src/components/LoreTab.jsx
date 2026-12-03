import { useEffect, useRef, useState } from 'react';
import {
  addLoreRule,
  deleteLoreRule,
  loadLoreRules,
  resetLoreRules,
  restoreDefaultLoreRule,
  updateLoreRule,
} from '../core/storageAdapter.js';
import { CANONICAL_DIO_PROFILE, DEFAULT_LORE_RULES, PRONOUN_REGISTERS } from '../core/schema.js';
import {
  LORE_CATEGORIES,
  addDiscoveredLore,
  deleteDiscoveredLore,
  exportLoreJson,
  importLoreJson,
  loadDiscoveredLore,
  updateDiscoveredLore,
} from '../core/loreStore.js';
import { BUTTON_GHOST, BUTTON_PRIMARY, Badge, CopyButton, INPUT } from './formKit.jsx';
import LoreSuggestions from './LoreSuggestions.jsx';
import { GRID_50_50, Panel } from './ui.jsx';

// Dashboard > Lore, balanced 50% / 50%.
//   Left   Core Canon (read-only profile + editable canon rules) and Pronoun Registers
//   Right  Discovered lore candidates (approve / dismiss), Quick Add form, approved lore list, Export / Import JSON

// -----------------------------------------------------------------------
// Canon Rules (moved from Settings: Character & Lore)
// ---------------------------------------------------------------------------

function profileRows(p) {
  const birthday = new Date(2000, p.birthday.month - 1, p.birthday.day).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  return [
    ['Identity', `${p.name}, ${p.gender}, ${p.age.min}–${p.age.max} years old`],
    ['Art style', p.artStyle],
    ['Hair', `${p.hair.style}, ${p.hair.color}, ${p.hair.roots}, ${p.hair.bangs}`],
    ['Eyebrow', p.face.eyebrow],
    ['Eyes', p.face.eyes],
    ['Skin', p.face.skin],
    ['Ears', `One tiny black dot stud on the earlobe (${p.ears.stud}). Banned: ${p.ears.banned.join(', ')}.`],
    ['Necklace', p.necklace.description],
    ['Rings', p.rings.description],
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
    <div className="rounded-lg border border-amber-500/20 bg-[#09090b] p-3">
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
        <span className="text-[13px] text-zinc-500">Never draw:</span>
        {p.forbiddenVisuals.map((v) => (
          <span key={v} className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[13px] text-rose-400">
            {v}
          </span>
        ))}
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-[13px] text-zinc-400 hover:text-zinc-200">Image prompts (English)</summary>
        <div className="mt-2 space-y-3">
          {[
            ['Positive prompt', p.imagePrompt],
            ['Negative prompt', p.negativeImagePrompt],
          ].map(([label, text]) => (
            <div key={label}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-zinc-300">{label}</span>
                <CopyButton text={text} label="Copy" />
              </div>
              <p className="mt-1 rounded-lg border border-[#27272a] bg-[#121215] p-2 text-[13px] leading-relaxed text-zinc-400">{text}</p>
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
function CanonRulesSection({ refreshKey, showAdd = true }) {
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
    <section aria-labelledby="lore-rules-title" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="lore-rules-title" className="text-sm font-medium text-zinc-200">
            Character & Lore Rules
          </h3>
          <p className="mt-0.5 text-[13px] leading-relaxed text-zinc-500">
            The AI treats these rules as canon when it writes scripts, expansions, descriptions and thumbnail packages. Write rules in Bahasa Indonesia.
            Changes save instantly.
          </p>
        </div>
        <button type="button" onClick={reset} className={BUTTON_GHOST}>
          Reset all to defaults
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium text-zinc-200">Active rules</h4>
        <Badge tone={activeDefaults === DEFAULT_LORE_RULES.length ? 'ok' : 'warn'}>
          {activeDefaults}/{DEFAULT_LORE_RULES.length} canonical rules active
        </Badge>
      </div>

      {earringRuleMissing && (
        <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[13px] text-rose-400" role="alert">
          The ear canon rule (one tiny black dot stud, no dangling or hoop earrings) is not active. The AI may add flashy ear jewelry to Dio. Restore it below.
        </p>
      )}

      {rules.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[#27272a] px-3 py-4 text-center text-sm text-zinc-500">No active rules. Add one below or restore a default.</p>
      ) : (
        <ul className="space-y-1.5">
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
          <p className="text-[13px] text-zinc-500">Deleted default rules</p>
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

      {showAdd && (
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
      )}

      {error && (
        <p className="text-[13px] text-rose-400" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Discovered Lore
// ---------------------------------------------------------------------------

function DiscoveredList({ list, commit }) {
  const [editId, setEditId] = useState(null);
  const [editDraft, setEditDraft] = useState({ text: '', category: LORE_CATEGORIES[0] });

  return (
    <div className="w-full space-y-2">
      {list.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[#27272a] p-4 text-center text-sm text-zinc-500">
          Belum ada lore tambahan. Setujui saran lore dari AI Auto Structure, atau tambah manual lewat Quick Add.
        </p>
      ) : (
        <ul className="max-h-[22rem] space-y-1.5 overflow-y-auto pr-0.5">
          {list.map((d) => (
            <li key={d.id} className="rounded-lg border border-[#27272a] bg-[#09090b] p-2.5">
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
                    <span className="rounded-full border border-[#27272a] px-2 py-0.5 text-[13px] text-zinc-400">{d.category}</span>
                    <span className="text-[13px] text-zinc-600">{new Date(d.createdAt).toLocaleDateString()}</span>
                    <div className="ml-auto flex gap-2">
                      <button type="button" onClick={() => { setEditId(d.id); setEditDraft({ text: d.text, category: d.category }); }} className={BUTTON_GHOST}>Edit</button>
                      <button type="button" onClick={() => window.confirm('Hapus lore ini?') && commit(() => deleteDiscoveredLore(d.id), 'Lore dihapus.')} className={`${BUTTON_GHOST} hover:text-rose-400`}>Hapus</button>
                    </div>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-100">{d.text}</p>
                  {d.source && <p className="mt-1 text-[13px] italic leading-relaxed text-zinc-500">“{d.source}”</p>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------
// Pronoun registers
// -----------------------------------------------------------------------

const REGISTER_NOTES = {
  'aku - kamu': 'Default. Comfort, safe place, militer. Warm and close.',
  'gue - lu': 'SMA, playful, enemies-to-lovers. Casual street talk.',
  'saya - kamu': 'Boss kantor, CEO. Formal-intimate, "tidak" is allowed.',
  'anda - saya': 'Fully formal. Strangers, clients, ceremony.',
};

function PronounRegisters() {
  return (
    <Panel title="Pronoun Registers" hint="Pick one per episode in Script HUD. The auditor flags mixed pronouns.">
      <ul className="space-y-1.5">
        {PRONOUN_REGISTERS.map((r) => (
          <li key={r} className="flex items-baseline gap-3 rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-sm">
            <code className="w-24 shrink-0 font-semibold text-amber-300">{r.replace(/\s/g, '')}</code>
            <span className="text-zinc-400">{REGISTER_NOTES[r] || 'Custom register.'}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// -----------------------------------------------------------------------
// Quick Add
// -----------------------------------------------------------------------

function QuickAdd({ onAddRule, onAddLore }) {
  const [text, setText] = useState('');
  const [target, setTarget] = useState('rule');
  const submit = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    const ok = target === 'rule' ? onAddRule(text) : onAddLore({ text, category: target });
    if (ok) setText('');
  };
  return (
    <Panel title="Quick Add Lore" hint="Canon rules are always sent to the AI. Discovered lore is a categorized fact.">
      <form onSubmit={submit} className="space-y-2">
        <label htmlFor="quick-lore" className="sr-only">Lore text</label>
        <textarea id="quick-lore" value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Contoh: Dio selalu ngopi hitam tanpa gula." className={`${INPUT} resize-y`} />
        <div className="flex flex-wrap items-center gap-2">
          <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Add as" className={`${INPUT} !w-auto`}>
            <option value="rule">Canon rule</option>
            {LORE_CATEGORIES.map((k) => <option key={k} value={k}>Lore: {k}</option>)}
          </select>
          <button type="submit" disabled={!text.trim()} className={`${BUTTON_PRIMARY} !py-1.5`}>Add</button>
        </div>
      </form>
    </Panel>
  );
}

// -----------------------------------------------------------------------
// Tab
// -----------------------------------------------------------------------

/**
 * Props: notify, refreshKey, candidates (lore found by AI Auto Structure),
 *        onSaveCandidate(c, {text, category}), onDismissCandidate(id), onDismissAll()
 */
export default function LoreTab({ notify, refreshKey = 0, candidates = [], onSaveCandidate, onDismissCandidate, onDismissAll }) {
  const [discovered, setDiscovered] = useState(loadDiscoveredLore);
  const [rulesKey, setRulesKey] = useState(0); // bumps when Quick Add adds a canon rule, so the left list reloads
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

  const addRule = (text) => {
    try {
      addLoreRule(text);
      setRulesKey((k) => k + 1);
      notify?.('ok', 'Canon rule ditambahkan.');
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
    } catch (err) {
      notify?.('error', err.message);
    }
  };

  return (
    <div className={GRID_50_50} aria-label="Lore">
      <div className="min-w-0 space-y-3.5">
        <Panel title="Core Canon" hint="Dio Vesper's fixed look and habits. Editable rules below are what the AI receives as canon.">
          <div className="space-y-3">
            <DioProfileCard />
            <CanonRulesSection refreshKey={`${refreshKey}:${rulesKey}`} showAdd={false} />
          </div>
        </Panel>
        <PronounRegisters />
      </div>

      <div className="min-w-0 space-y-3.5">
        {candidates.length > 0 ? (
          <LoreSuggestions candidates={candidates} onSave={onSaveCandidate} onDismiss={onDismissCandidate} onDismissAll={onDismissAll} />
        ) : (
          <Panel title="Discovered lore candidates" hint="New facts the AI finds in your script appear here. Approve or dismiss each one.">
            <p className="rounded-lg border border-dashed border-[#27272a] px-3 py-3 text-center text-sm text-zinc-500">Nothing waiting. Run AI Auto Structure in Episode Studio to scan a script.</p>
          </Panel>
        )}
        <QuickAdd onAddRule={addRule} onAddLore={({ text, category }) => commit(() => addDiscoveredLore({ text, category, source: 'Manual' }), 'Lore ditambahkan.')} />
        <Panel
          title={`Approved lore (${discovered.length})`}
          action={
            <span className="flex gap-2">
              <button type="button" onClick={download} className={`${BUTTON_GHOST} !px-2.5 !py-1 text-[13px]`}>Export JSON</button>
              <button type="button" onClick={() => fileRef.current?.click()} className={`${BUTTON_GHOST} !px-2.5 !py-1 text-[13px]`}>Import JSON</button>
              <input ref={fileRef} type="file" accept="application/json,.json" onChange={onImport} className="hidden" aria-label="Import lore JSON file" />
            </span>
          }
        >
          <DiscoveredList list={discovered} commit={commit} />
        </Panel>
      </div>
    </div>
  );
}

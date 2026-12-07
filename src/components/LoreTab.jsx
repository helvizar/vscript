import { useEffect, useId, useRef, useState } from 'react';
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
import { shortLabel, useActionLock } from '../core/uiFeedback.js';
import { BUTTON_GHOST, BUTTON_PRIMARY, Badge, CopyButton, INPUT } from './formKit.jsx';
import LoreSuggestions from './LoreSuggestions.jsx';
import { GRID_50_50, Panel } from './ui.jsx';

// Dashboard > Lore (50/50 layout preserved; upgraded with 3-layer Add/Delete feedback,
// anti-double-click locks, Crimson Delete separation, brand hygiene, and complete id/name form attributes).

function profileRows(p) {
  const birthday = new Date(2000, p.birthday.month - 1, p.birthday.day).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  return [
    ['Identity', `Dio, ${p.gender}, ${p.age.min}–${p.age.max} years old`],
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

function DioProfileCard() {
  const p = CANONICAL_DIO_PROFILE;
  return (
    <div className="rounded-lg border border-white/[0.08] bg-[#09090B] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-[#FAFAFA]">Canonical profile: Dio</h4>
        <Badge tone="idle">Read-only reference</Badge>
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
        {profileRows(p).map(([label, value]) => (
          <div key={label} className="flex gap-2 text-sm">
            <dt className="w-24 shrink-0 text-zinc-400">{label}</dt>
            <dd className="min-w-0 text-zinc-200">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="text-[13px] text-zinc-400">Never draw:</span>
        {p.forbiddenVisuals.map((v) => (
          <span key={v} className="rounded-full border border-[#FB7185]/35 bg-[#E11D48]/15 px-2 py-0.5 text-[13px] text-[#FB7185]">
            {v}
          </span>
        ))}
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-[13px] text-zinc-300 hover:text-[#FAFAFA]">Image prompts (English)</summary>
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
              <p className="mt-1 rounded-lg border border-white/[0.06] bg-[#111114] p-2 text-[13px] leading-relaxed text-zinc-400">{text}</p>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

function RuleRow({ rule, isNew, onSave, onDelete, onRestore }) {
  const original = DEFAULT_LORE_RULES.find((d) => d.id === rule.id)?.text;
  const modified = original !== undefined && original !== rule.text;
  const [draft, setDraft] = useState(rule.text);
  const [confirming, setConfirming] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [deleteLocked, guardDelete] = useActionLock(320);
  const taId = `lore-rule-${rule.id}`;

  const commit = () => {
    const text = draft.trim();
    if (text === rule.text) return;
    if (!text) {
      setDraft(rule.text);
      return;
    }
    onSave(rule.id, text);
  };

  const handleConfirmDelete = () => {
    guardDelete(() => {
      setExiting(true);
      setTimeout(() => onDelete(rule), 150);
    });
  };

  return (
    <li className={`rounded-lg border border-white/[0.06] bg-[#09090B] p-3 ${isNew ? 'vs-item-enter vs-flash-new' : ''} ${exiting ? 'vs-item-exit' : ''}`}>
      <textarea
        id={taId}
        name={taId}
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
        <div className="flex items-center gap-2">
          {modified && (
            <button type="button" onClick={() => onRestore(rule)} className={BUTTON_GHOST}>
              Restore original
            </button>
          )}
          {confirming ? (
            <span className="vs-pop-in flex items-center gap-1.5 text-xs text-zinc-300">
              Delete rule?
              <button
                type="button"
                disabled={deleteLocked}
                onClick={handleConfirmDelete}
                className="vs-spring rounded-md bg-[#E11D48] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#F43F5E] active:scale-[0.96]"
              >
                Delete
              </button>
              <button type="button" onClick={() => setConfirming(false)} className={`${BUTTON_GHOST} !px-2.5 !py-1 !text-xs`}>
                Cancel
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className={`${BUTTON_GHOST} !border-[#FB7185]/30 !text-[#FB7185] hover:!border-[#FB7185]/60 hover:!bg-[#E11D48]/15 hover:!text-rose-200`}
            >
              Delete
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

function CanonRulesSection({ refreshKey, notify, showAdd = true }) {
  const [rules, setRules] = useState([]);
  const [newText, setNewText] = useState('');
  const [error, setError] = useState('');
  const [newRuleIds, setNewRuleIds] = useState(() => new Set());
  const prevRuleIdsRef = useRef([]);
  const newRuleInputId = useId();
  const [addLocked, guardAdd] = useActionLock(300);

  useEffect(() => {
    const loaded = loadLoreRules();
    const prev = new Set(prevRuleIdsRef.current);
    if (prev.size > 0) {
      const added = loaded.map((r) => r.id).filter((id) => !prev.has(id));
      if (added.length) {
        setNewRuleIds((cur) => new Set([...cur, ...added]));
        setTimeout(() => {
          setNewRuleIds((cur) => {
            const next = new Set(cur);
            added.forEach((id) => next.delete(id));
            return next;
          });
        }, 700);
      }
    }
    prevRuleIdsRef.current = loaded.map((r) => r.id);
    setRules(loaded);
    setNewText('');
    setError('');
  }, [refreshKey]);

  const run = (action, toastKind, toastMsg) => {
    try {
      const next = action();
      prevRuleIdsRef.current = next.map((r) => r.id);
      setRules(next);
      setError('');
      if (toastMsg) notify?.(toastKind || 'ok', toastMsg);
      return true;
    } catch (e) {
      setError(e.message);
      notify?.('error', e.message);
      return false;
    }
  };

  const add = () => {
    const trimmed = newText.trim();
    if (!trimmed) return;
    guardAdd(() => {
      if (run(() => addLoreRule(trimmed), 'created', `Canon rule “${shortLabel(trimmed, 36)}” added.`)) {
        setNewText('');
      }
    });
  };

  const reset = () => {
    if (window.confirm('Reset all lore rules to the factory defaults? Your edits and added rules will be lost.')) {
      run(resetLoreRules, 'saved', 'All canon rules reset to factory defaults.');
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
            Character &amp; Lore Rules
          </h3>
          <p className="mt-0.5 text-[13px] leading-relaxed text-zinc-400">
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
        <p className="rounded-lg border border-[#FB7185]/35 bg-[#E11D48]/15 px-3 py-2 text-[13px] text-[#FB7185]" role="alert">
          The ear canon rule (one tiny black dot stud, no dangling or hoop earrings) is not active. The AI may add flashy ear jewelry to Dio. Restore it below.
        </p>
      )}

      {rules.length === 0 ? (
        <p className="rounded-lg border border-dashed border-white/[0.10] px-3 py-4 text-center text-sm text-zinc-400">No active rules. Add one below or restore a default.</p>
      ) : (
        <ul className="space-y-1.5">
          {rules.map((r) => (
            <RuleRow
              key={`${r.id}:${r.text}`}
              rule={r}
              isNew={newRuleIds.has(r.id)}
              onSave={(id, text) => run(() => updateLoreRule(id, text), 'saved', `Canon rule “${shortLabel(text, 36)}” updated.`)}
              onDelete={(item) => run(() => deleteLoreRule(item.id), 'deleted', `Canon rule “${shortLabel(item.text, 36)}” deleted.`)}
              onRestore={(item) => run(() => restoreDefaultLoreRule(item.id), 'saved', `Canon rule “${shortLabel(item.text, 36)}” restored.`)}
            />
          ))}
        </ul>
      )}

      {deletedDefaults.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[13px] text-zinc-400">Deleted default rules</p>
          <ul className="space-y-1.5">
            {deletedDefaults.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-white/[0.10] px-3 py-2">
                <span className="min-w-0 truncate text-sm text-zinc-400" title={d.text}>
                  {d.text}
                </span>
                <button type="button" onClick={() => run(() => restoreDefaultLoreRule(d.id), 'created', `Canon rule “${shortLabel(d.text, 36)}” restored.`)} className={`${BUTTON_GHOST} shrink-0`}>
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
            id={newRuleInputId}
            name="new-lore-rule"
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
            placeholder="Add a rule in Bahasa, for example: Dio tidak pernah memakai jam tangan"
            aria-label="New lore rule"
            className={INPUT}
          />
          <button type="button" onClick={add} disabled={!newText.trim() || addLocked} className={BUTTON_GHOST}>
            Add rule
          </button>
        </div>
      )}

      {error && (
        <p className="text-[13px] text-[#FB7185]" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function DiscoveredList({ list, newIds, commit }) {
  const [editId, setEditId] = useState(null);
  const [editDraft, setEditDraft] = useState({ text: '', category: LORE_CATEGORIES[0] });
  const [confirmId, setConfirmId] = useState(null);
  const [exitingId, setExitingId] = useState(null);

  const handleDelete = (item) => {
    if (exitingId === item.id) return;
    setExitingId(item.id);
    setConfirmId(null);
    const label = shortLabel(item.text, 36);
    setTimeout(() => {
      commit(() => deleteDiscoveredLore(item.id), 'deleted', `Lore “${label}” dihapus.`);
      setExitingId((cur) => (cur === item.id ? null : cur));
    }, 150);
  };

  return (
    <div className="w-full space-y-2">
      {list.length === 0 ? (
        <p className="rounded-lg border border-dashed border-white/[0.10] p-4 text-center text-sm text-zinc-400">
          Belum ada lore tambahan. Setujui saran lore dari AI Auto Structure, atau tambah manual lewat Quick Add.
        </p>
      ) : (
        <ul className="max-h-[22rem] space-y-1.5 overflow-y-auto pr-0.5">
          {list.map((d) => {
            const taId = `edit-lore-text-${d.id}`;
            const catId = `edit-lore-cat-${d.id}`;
            return (
              <li
                key={d.id}
                className={`rounded-lg border border-white/[0.06] bg-[#09090B] p-2.5 ${
                  newIds.has(d.id) ? 'vs-item-enter vs-flash-new' : ''
                } ${exitingId === d.id ? 'vs-item-exit' : ''}`}
              >
                {editId === d.id ? (
                  <div className="space-y-3">
                    <textarea id={taId} name={taId} aria-label="Edit fact" value={editDraft.text} onChange={(e) => setEditDraft({ ...editDraft, text: e.target.value })} rows={2} className={`${INPUT} resize-y`} />
                    <div className="flex flex-wrap items-center gap-2">
                      <select id={catId} name={catId} aria-label="Category" value={editDraft.category} onChange={(e) => setEditDraft({ ...editDraft, category: e.target.value })} className={`${INPUT} !w-auto`}>
                        {LORE_CATEGORIES.map((k) => <option key={k} value={k}>{k}</option>)}
                      </select>
                      <button type="button" disabled={!editDraft.text.trim()} onClick={() => commit(() => updateDiscoveredLore(d.id, editDraft), 'saved', `Lore “${shortLabel(editDraft.text, 36)}” diperbarui.`) && setEditId(null)} className={BUTTON_PRIMARY}>Simpan</button>
                      <button type="button" onClick={() => setEditId(null)} className={BUTTON_GHOST}>Batal</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-white/[0.10] bg-[#18181D] px-2 py-0.5 text-xs text-zinc-300">{d.category}</span>
                      <span className="text-xs tabular-nums text-zinc-500">{new Date(d.createdAt).toLocaleDateString()}</span>
                      <div className="ml-auto flex items-center gap-1.5">
                        {confirmId === d.id ? (
                          <span className="vs-pop-in flex items-center gap-1.5 text-xs text-zinc-300">
                            Hapus?
                            <button
                              type="button"
                              disabled={exitingId === d.id}
                              onClick={() => handleDelete(d)}
                              className="vs-spring rounded-md bg-[#E11D48] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#F43F5E] active:scale-[0.96]"
                            >
                              Hapus
                            </button>
                            <button type="button" onClick={() => setConfirmId(null)} className={`${BUTTON_GHOST} !px-2 !py-1 !text-xs`}>
                              Batal
                            </button>
                          </span>
                        ) : (
                          <>
                            <button type="button" onClick={() => { setEditId(d.id); setEditDraft({ text: d.text, category: d.category }); setConfirmId(null); }} className={`${BUTTON_GHOST} !px-2.5 !py-1 !text-xs`}>Edit</button>
                            <button
                              type="button"
                              onClick={() => setConfirmId(d.id)}
                              className={`${BUTTON_GHOST} !border-[#FB7185]/30 !px-2.5 !py-1 !text-xs !text-[#FB7185] hover:!border-[#FB7185]/60 hover:!bg-[#E11D48]/15 hover:!text-rose-200`}
                            >
                              Hapus
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-[#FAFAFA]">{d.text}</p>
                    {d.source && <p className="mt-1 text-[13px] italic leading-relaxed text-zinc-400">“{d.source}”</p>}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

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
          <li key={r} className="flex items-baseline gap-3 rounded-lg border border-white/[0.06] bg-[#09090B] px-3 py-1.5 text-sm">
            <code className="w-24 shrink-0 font-semibold text-[#F5A6BA]">{r.replace(/\s/g, '')}</code>
            <span className="text-zinc-400">{REGISTER_NOTES[r] || 'Custom register.'}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function QuickAdd({ onAddRule, onAddLore }) {
  const [text, setText] = useState('');
  const [target, setTarget] = useState('rule');
  const [locked, guard] = useActionLock(300);
  const selectId = useId();

  const submit = (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    guard(() => {
      const ok = target === 'rule' ? onAddRule(trimmed) : onAddLore({ text: trimmed, category: target });
      if (ok) setText('');
    });
  };
  return (
    <Panel title="Quick Add Lore" hint="Canon rules are always sent to the AI. Discovered lore is a categorized fact.">
      <form onSubmit={submit} className="space-y-2">
        <label htmlFor="quick-lore" className="sr-only">Lore text</label>
        <textarea id="quick-lore" name="quick-lore" value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Contoh: Dio selalu ngopi hitam tanpa gula." className={`${INPUT} resize-y`} />
        <div className="flex flex-wrap items-center gap-2">
          <select id={selectId} name="quick-lore-target" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Add as" className={`${INPUT} !w-auto`}>
            <option value="rule">Canon rule</option>
            {LORE_CATEGORIES.map((k) => <option key={k} value={k}>Lore: {k}</option>)}
          </select>
          <button type="submit" disabled={!text.trim() || locked} className={`${BUTTON_PRIMARY} !py-1.5`}>Add</button>
        </div>
      </form>
    </Panel>
  );
}

export default function LoreTab({ notify, refreshKey = 0, candidates = [], onSaveCandidate, onDismissCandidate, onDismissAll }) {
  const [discovered, setDiscovered] = useState(loadDiscoveredLore);
  const [newLoreIds, setNewLoreIds] = useState(() => new Set());
  const prevLoreIdsRef = useRef(discovered.map((d) => d.id));
  const [rulesKey, setRulesKey] = useState(0);
  const fileRef = useRef(null);
  const fileInputId = useId();

  useEffect(() => {
    setDiscovered(loadDiscoveredLore());
  }, [refreshKey]);

  useEffect(() => {
    const prev = new Set(prevLoreIdsRef.current);
    const added = discovered.map((d) => d.id).filter((id) => !prev.has(id));
    prevLoreIdsRef.current = discovered.map((d) => d.id);
    if (!added.length) return undefined;
    setNewLoreIds((cur) => new Set([...cur, ...added]));
    const t = setTimeout(() => {
      setNewLoreIds((cur) => {
        const next = new Set(cur);
        added.forEach((id) => next.delete(id));
        return next;
      });
    }, 700);
    return () => clearTimeout(t);
  }, [discovered]);

  const commit = (fn, toastKind, okMessage) => {
    try {
      setDiscovered(fn());
      if (okMessage) notify?.(toastKind || 'ok', okMessage);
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
      notify?.('created', `Canon rule “${shortLabel(text, 36)}” ditambahkan.`);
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
      notify?.('created', `Import selesai: ${r.added} baru, ${r.skipped} dilewati (sudah ada).`);
    } catch (err) {
      notify?.('error', err.message);
    }
  };

  return (
    <div className={GRID_50_50} aria-label="Lore">
      <div className="min-w-0 space-y-3.5">
        <Panel title="Core Canon" hint="Dio's fixed look and habits. Editable rules below are what the AI receives as canon.">
          <div className="space-y-3">
            <DioProfileCard />
            <CanonRulesSection refreshKey={`${refreshKey}:${rulesKey}`} notify={notify} showAdd={false} />
          </div>
        </Panel>
        <PronounRegisters />
      </div>

      <div className="min-w-0 space-y-3.5">
        {candidates.length > 0 ? (
          <LoreSuggestions candidates={candidates} onSave={onSaveCandidate} onDismiss={onDismissCandidate} onDismissAll={onDismissAll} />
        ) : (
          <Panel title="Discovered lore candidates" hint="New facts the AI finds in your script appear here. Approve or dismiss each one.">
            <p className="rounded-lg border border-dashed border-white/[0.10] px-3 py-3 text-center text-sm text-zinc-400">Nothing waiting. Run AI Auto Structure in Episode Studio to scan a script.</p>
          </Panel>
        )}
        <QuickAdd
          onAddRule={addRule}
          onAddLore={({ text, category }) =>
            commit(() => addDiscoveredLore({ text, category, source: 'Manual' }), 'created', `Lore “${shortLabel(text, 36)}” ditambahkan.`)
          }
        />
        <Panel
          title={`Approved lore (${discovered.length})`}
          action={
            <span className="flex gap-2">
              <button type="button" onClick={download} className={`${BUTTON_GHOST} !px-2.5 !py-1 text-[13px]`}>Export JSON</button>
              <button type="button" onClick={() => fileRef.current?.click()} className={`${BUTTON_GHOST} !px-2.5 !py-1 text-[13px]`}>Import JSON</button>
              <input id={fileInputId} name="import-lore-json" ref={fileRef} type="file" accept="application/json,.json" onChange={onImport} className="hidden" aria-label="Import lore JSON file" />
            </span>
          }
        >
          <DiscoveredList list={discovered} newIds={newLoreIds} commit={commit} />
        </Panel>
      </div>
    </div>
  );
}

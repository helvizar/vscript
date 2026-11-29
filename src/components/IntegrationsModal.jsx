import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchAvailableGeminiModels } from '../core/geminiService.js';
import {
  addLoreRule,
  deleteContinuityPreset,
  deleteLoreRule,
  exportBackup,
  importBackup,
  loadContinuityPresets,
  loadLoreRules,
  loadSettings,
  resetLoreRules,
  restoreDefaultLoreRule,
  saveContinuityPreset,
  saveSelectedModel,
  saveSettings,
  updateLoreRule,
} from '../core/storageAdapter.js';
import {
  CANONICAL_DIO_PROFILE,
  DEFAULT_LORE_RULES,
  DEFAULT_PRONOUN_REGISTER,
  PLAYLIST_PILLARS,
  PRONOUN_REGISTERS,
  SCENE_SETTINGS,
  createContinuityPreset,
} from '../core/schema.js';

// Dark Audio Workstation tokens: canvas #09090b, cards #121215, borders #27272a, amber + emerald accents.
// Props: { open, onClose, onSaved } (unchanged). Lore rules, continuity presets and backups save instantly;
// only the API fields on the first tab use the "Save settings" button.

const INPUT =
  'w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 ' +
  'focus:border-amber-500/60 focus:outline-none focus:ring-1 focus:ring-amber-500/40 disabled:cursor-not-allowed disabled:opacity-50';

const BUTTON_GHOST =
  'rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';

const BUTTON_PRIMARY =
  'rounded-lg bg-amber-500 px-3 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-60';

const TONES = {
  ok: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  warn: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
  bad: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
  idle: 'border-zinc-700 bg-zinc-800/50 text-zinc-400',
};
const DOTS = { ok: 'bg-emerald-400', warn: 'bg-amber-400', bad: 'bg-rose-400', idle: 'bg-zinc-500' };

function Badge({ tone, children }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${DOTS[tone]}`} aria-hidden="true" />
      {children}
    </span>
  );
}

function geminiBadge(status) {
  switch (status.state) {
    case 'checking':
      return { tone: 'warn', label: 'Checking key...' };
    case 'ok':
      return { tone: 'ok', label: `Connected, ${status.count} models found` };
    case 'empty':
      return { tone: 'warn', label: 'Key works, no usable models' };
    case 'invalid':
      return { tone: 'bad', label: 'Key rejected' };
    case 'error':
      return { tone: 'bad', label: 'Could not connect' };
    case 'unchecked':
      return { tone: 'idle', label: 'Key entered, not checked' };
    default:
      return { tone: 'idle', label: 'No API key' };
  }
}

function googleBadge(clientId) {
  const id = clientId.trim();
  if (!id) return { tone: 'idle', label: 'Not set' };
  if (/\.apps\.googleusercontent\.com$/.test(id)) return { tone: 'ok', label: 'Client ID format is valid' };
  return { tone: 'warn', label: 'Check the format' };
}

function Field({ id, label, badge, hint, children }) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-zinc-200">
          {label}
        </label>
        {badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
      </div>
      {children}
      {hint && <p className="text-xs leading-relaxed text-zinc-500">{hint}</p>}
    </div>
  );
}

function CopyButton({ text, label }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <button type="button" onClick={copy} className={`${BUTTON_GHOST} !px-2.5 !py-1 text-xs`}>
      {copied ? 'Copied' : label}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Character & Lore tab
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
function LoreSection({ open, dataVersion }) {
  const [rules, setRules] = useState([]);
  const [newText, setNewText] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setRules(loadLoreRules());
    setNewText('');
    setError('');
  }, [open, dataVersion]);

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
    <section aria-labelledby="lore-title" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="lore-title" className="text-sm font-medium text-zinc-200">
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
// Series Continuity & Universe Presets tab
// ---------------------------------------------------------------------------

// The block the AI receives for a Part 2+ episode (Bahasa Indonesia, because it is creator content).
function buildContinuityContext(p) {
  const lines = [`Kontinuitas seri: ${p.seriesName || '(tanpa nama)'}`];
  if (p.universeSetting) lines.push(`Latar semesta: ${p.universeSetting}`);
  if (p.pillar) lines.push(`Pilar konten: ${p.pillar}`);
  lines.push(`Kata ganti: ${p.pronounRegister}`);
  if (p.previousEvents.length) {
    lines.push('Kejadian di bagian sebelumnya (wajib dianggap canon):');
    p.previousEvents.forEach((e) => lines.push(`- ${e}`));
  }
  if (p.activeNotes) lines.push(`Catatan aktif: ${p.activeNotes}`);
  return lines.join('\n');
}

const toDraft = (p, isNew) => ({
  id: p.id,
  seriesName: p.seriesName,
  universeSetting: p.universeSetting,
  pillar: p.pillar,
  pronounRegister: p.pronounRegister,
  eventsText: p.previousEvents.join('\n'),
  activeNotes: p.activeNotes,
  isNew,
});

const cleanEvents = (text) =>
  String(text)
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
    .filter(Boolean);

function PresetCard({ preset, onEdit, onDelete }) {
  const shown = preset.previousEvents.slice(0, 3);
  const extra = preset.previousEvents.length - shown.length;
  const updated = new Date(preset.updatedAt);
  return (
    <li className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate text-sm font-semibold text-zinc-100">{preset.seriesName || 'Untitled series'}</h4>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {preset.universeSetting && <Badge tone="idle">{preset.universeSetting}</Badge>}
            {preset.pillar && <Badge tone="idle">{preset.pillar}</Badge>}
            <Badge tone="idle">{preset.pronounRegister}</Badge>
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => onEdit(preset)} className={BUTTON_GHOST}>
            Edit
          </button>
          <button type="button" onClick={() => onDelete(preset)} className={`${BUTTON_GHOST} hover:text-rose-400`}>
            Delete
          </button>
        </div>
      </div>

      {shown.length > 0 ? (
        <ul className="mt-2.5 space-y-1 text-sm text-zinc-400">
          {shown.map((e, i) => (
            <li key={i} className="flex gap-2">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
              <span>{e}</span>
            </li>
          ))}
          {extra > 0 && <li className="text-xs text-zinc-500">+{extra} more events</li>}
        </ul>
      ) : (
        <p className="mt-2.5 text-xs text-zinc-500">No previous events yet.</p>
      )}

      {preset.activeNotes && <p className="mt-2 text-xs leading-relaxed text-zinc-500">Notes: {preset.activeNotes}</p>}

      <details className="mt-2">
        <summary className="cursor-pointer text-xs text-zinc-400 hover:text-zinc-200">Preview what the AI receives</summary>
        <pre className="mt-1.5 whitespace-pre-wrap rounded-lg border border-[#27272a] bg-[#121215] p-2 text-xs leading-relaxed text-zinc-400">
          {buildContinuityContext(preset)}
        </pre>
      </details>

      {!Number.isNaN(updated.getTime()) && <p className="mt-2 text-xs text-zinc-600">Updated {updated.toLocaleDateString()}</p>}
    </li>
  );
}

function ContinuitySection({ open, dataVersion }) {
  const [presets, setPresets] = useState([]);
  const [draft, setDraft] = useState(null); // null = list view; object = create/edit form
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setPresets(loadContinuityPresets());
    setDraft(null);
    setError('');
  }, [open, dataVersion]);

  const set = (key, value) => setDraft((d) => ({ ...d, [key]: value }));

  const startNew = () => {
    setError('');
    setDraft(
      toDraft(
        createContinuityPreset({
          universeSetting: SCENE_SETTINGS[0],
          pillar: PLAYLIST_PILLARS[0],
          pronounRegister: DEFAULT_PRONOUN_REGISTER,
        }),
        true
      )
    );
  };

  const save = () => {
    if (!draft.seriesName.trim()) {
      setError('Series name is required.');
      return;
    }
    try {
      saveContinuityPreset({
        id: draft.id,
        seriesName: draft.seriesName,
        universeSetting: draft.universeSetting,
        pillar: draft.pillar,
        pronounRegister: draft.pronounRegister,
        previousEvents: cleanEvents(draft.eventsText),
        activeNotes: draft.activeNotes,
      });
      setPresets(loadContinuityPresets());
      setDraft(null);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  };

  const remove = (preset) => {
    if (!window.confirm(`Delete the continuity preset "${preset.seriesName || 'Untitled series'}"? Episodes linked to it keep their text but lose the link.`)) return;
    try {
      setPresets(deleteContinuityPreset(preset.id));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  };

  const eventCount = draft ? cleanEvents(draft.eventsText).length : 0;

  return (
    <section aria-labelledby="continuity-title" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id="continuity-title" className="text-sm font-medium text-zinc-200">
            Series Continuity & Universe Presets
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">
            Save what happened in Part 1 once. Attach the preset to a Part 2+ episode and the AI treats those events as canon, with the same universe,
            pillar and pronouns. Write events and notes in Bahasa Indonesia. Changes save instantly.
          </p>
        </div>
        {!draft && (
          <button type="button" onClick={startNew} className={BUTTON_PRIMARY}>
            New preset
          </button>
        )}
      </div>

      {draft && (
        <div className="space-y-3 rounded-lg border border-amber-500/30 bg-[#09090b] p-4">
          <h4 className="text-sm font-semibold text-zinc-100">{draft.isNew ? 'New continuity preset' : 'Edit continuity preset'}</h4>

          <Field id="cont-name" label="Series name">
            <input
              id="cont-name"
              value={draft.seriesName}
              onChange={(e) => set('seriesName', e.target.value)}
              placeholder="e.g. Hujan di Kost Dio"
              autoComplete="off"
              className={INPUT}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="cont-universe" label="Universe setting" hint="Pick a preset or type your own.">
              <input
                id="cont-universe"
                list="cont-universe-list"
                value={draft.universeSetting}
                onChange={(e) => set('universeSetting', e.target.value)}
                autoComplete="off"
                className={INPUT}
              />
              <datalist id="cont-universe-list">
                {SCENE_SETTINGS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </Field>
            <Field id="cont-pillar" label="Content pillar" hint="Pick a preset or type your own.">
              <input
                id="cont-pillar"
                list="cont-pillar-list"
                value={draft.pillar}
                onChange={(e) => set('pillar', e.target.value)}
                autoComplete="off"
                className={INPUT}
              />
              <datalist id="cont-pillar-list">
                {PLAYLIST_PILLARS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </Field>
          </div>

          <Field id="cont-pronoun" label="Pronoun register" hint="How Dio and the listener address each other.">
            <input
              id="cont-pronoun"
              list="cont-pronoun-list"
              value={draft.pronounRegister}
              onChange={(e) => set('pronounRegister', e.target.value)}
              autoComplete="off"
              className={INPUT}
            />
            <datalist id="cont-pronoun-list">
              {PRONOUN_REGISTERS.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>

          <Field
            id="cont-events"
            label="Previous events"
            badge={{ tone: eventCount ? 'ok' : 'idle', label: `${eventCount} ${eventCount === 1 ? 'event' : 'events'}` }}
            hint="One event per line, in order. Leading bullets or numbers are removed."
          >
            <textarea
              id="cont-events"
              value={draft.eventsText}
              onChange={(e) => set('eventsText', e.target.value)}
              rows={6}
              placeholder={'Dio menemani kamu saat demam di kost\nKamu tahu Dio alergi air mata\nDio berjanji datang lagi hari Minggu'}
              className={`${INPUT} resize-y`}
            />
          </Field>

          <Field id="cont-notes" label="Active notes" hint="Open threads, promises or mood the next part must keep.">
            <textarea
              id="cont-notes"
              value={draft.activeNotes}
              onChange={(e) => set('activeNotes', e.target.value)}
              rows={3}
              placeholder="Janji Minggu belum ditepati, Dio masih canggung soal itu"
              className={`${INPUT} resize-y`}
            />
          </Field>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setDraft(null); setError(''); }} className={BUTTON_GHOST}>
              Cancel
            </button>
            <button type="button" onClick={save} className={BUTTON_PRIMARY}>
              {draft.isNew ? 'Create preset' : 'Save changes'}
            </button>
          </div>
        </div>
      )}

      {!draft &&
        (presets.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#27272a] px-3 py-4 text-center text-sm text-zinc-500">
            No presets yet. Create one for each series that continues across episodes.
          </p>
        ) : (
          <ul className="space-y-2">
            {presets.map((p) => (
              <PresetCard key={p.id} preset={p} onEdit={(x) => { setError(''); setDraft(toDraft(x, false)); }} onDelete={remove} />
            ))}
          </ul>
        ))}

      {error && (
        <p className="text-xs text-rose-400" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// JSON backup
// ---------------------------------------------------------------------------

function BackupSection({ onImported }) {
  const [mode, setMode] = useState('merge');
  const [message, setMessage] = useState({ kind: 'idle', text: '' });
  const fileInput = useRef(null);

  const handleExport = () => {
    try {
      const blob = new Blob([exportBackup()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vscript-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage({ kind: 'ok', text: 'Backup downloaded. It includes episodes, lore rules, continuity presets and live decks, never your API key.' });
    } catch (e) {
      setMessage({ kind: 'error', text: e.message });
    }
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // lets the same file be picked again
    if (!file) return;
    if (mode === 'replace' && !window.confirm('Replace mode deletes your current episodes, presets and decks before importing. Continue?')) return;
    try {
      const result = importBackup(await file.text(), { mode });
      setMessage({
        kind: 'ok',
        text: `Imported ${result.imported} episodes (${result.total} in total), ${result.continuityPresets} continuity presets and ${result.liveStreamDecks} live decks.`,
      });
      onImported?.();
    } catch (err) {
      setMessage({ kind: 'error', text: err.message });
    }
  };

  return (
    <section aria-labelledby="backup-title" className="space-y-3">
      <div>
        <h3 id="backup-title" className="text-sm font-medium text-zinc-200">
          JSON backup
        </h3>
        <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">
          Everything lives in this browser, so export a backup before clearing site data or switching computers.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={handleExport} className={BUTTON_GHOST}>
          Export backup
        </button>
        <button type="button" onClick={() => fileInput.current?.click()} className={BUTTON_GHOST}>
          Import backup
        </button>
        <label className="flex items-center gap-2 text-xs text-zinc-500">
          <span>Import mode</span>
          <select value={mode} onChange={(e) => setMode(e.target.value)} className="rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-1.5 text-sm text-zinc-200">
            <option value="merge">Merge with current data</option>
            <option value="replace">Replace current data</option>
          </select>
        </label>
        <input ref={fileInput} type="file" accept="application/json,.json" onChange={handleFile} className="hidden" aria-label="Backup file" />
      </div>
      {message.text && (
        <p className={`text-xs ${message.kind === 'ok' ? 'text-emerald-400' : 'text-rose-400'}`} role={message.kind === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

const TABS = [
  ['api', 'API & backup'],
  ['lore', 'Character & Lore'],
  ['continuity', 'Series continuity'],
];

export default function IntegrationsModal({ open, onClose, onSaved }) {
  const [tab, setTab] = useState('api');
  const [dataVersion, setDataVersion] = useState(0); // bumped after a backup import so the other tabs reload
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [clientId, setClientId] = useState('');
  const [models, setModels] = useState([]);
  const [selected, setSelected] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [status, setStatus] = useState({ state: 'none' });
  const [saveState, setSaveState] = useState({ kind: 'idle', message: '' });

  const requestId = useRef(0); // ignores answers from outdated requests
  const lastCheckedKey = useRef('');
  const keyInput = useRef(null);

  // Fetches models for a key. `force` always selects the newest model; otherwise a still-valid selection is kept.
  const detect = useCallback(async (key, force) => {
    const id = ++requestId.current;
    setStatus({ state: 'checking' });
    try {
      const list = await fetchAvailableGeminiModels(key);
      if (id !== requestId.current) return;
      setModels(list);
      setSelected((prev) => (force || !prev || !list.some((m) => m.name === prev) ? list[0]?.name || '' : prev));
      setStatus(list.length ? { state: 'ok', count: list.length } : { state: 'empty' });
    } catch (e) {
      if (id !== requestId.current) return;
      setStatus({ state: e.status === 400 || e.status === 403 ? 'invalid' : 'error', message: e.message });
    }
  }, []);

  // Load saved settings each time the modal opens.
  useEffect(() => {
    if (!open) return;
    const s = loadSettings();
    const key = s.geminiApiKey.trim();
    setTab('api');
    setApiKey(s.geminiApiKey);
    setShowKey(false);
    setClientId(s.googleClientId);
    setCustomModel(s.geminiModelOverride);
    setSelected(s.geminiModel);
    setModels(s.geminiModel ? [{ name: s.geminiModel, displayName: s.geminiModelLabel || s.geminiModel }] : []);
    setSaveState({ kind: 'idle', message: '' });
    setStatus({ state: key ? 'unchecked' : 'none' });
    lastCheckedKey.current = key;
    if (key) detect(key, false);
    keyInput.current?.focus();
  }, [open, detect]);

  // Auto-detect models shortly after the user stops typing a key. Gemini keys are about 39 characters.
  useEffect(() => {
    if (!open) return undefined;
    const key = apiKey.trim();
    if (key.length < 30 || key === lastCheckedKey.current) return undefined;
    const timer = setTimeout(() => {
      lastCheckedKey.current = key;
      detect(key, false);
    }, 700);
    return () => clearTimeout(timer);
  }, [apiKey, open, detect]);

  // Close on Escape.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleKeyChange = (value) => {
    setApiKey(value);
    setSaveState({ kind: 'idle', message: '' });
    if (!value.trim()) {
      requestId.current += 1; // drop any request still in flight
      setModels([]);
      setSelected('');
      setStatus({ state: 'none' });
    }
  };

  const handleDetectClick = () => {
    const key = apiKey.trim();
    if (!key) {
      setStatus({ state: 'invalid', message: 'Enter your Gemini API key first.' });
      keyInput.current?.focus();
      return;
    }
    lastCheckedKey.current = key;
    detect(key, true);
  };

  const handleSave = () => {
    try {
      let next = saveSettings({
        geminiApiKey: apiKey.trim(),
        googleClientId: clientId.trim(),
        geminiModelOverride: customModel.trim(),
      });
      if (selected) {
        const picked = models.find((m) => m.name === selected);
        next = saveSelectedModel({ name: selected, displayName: picked?.displayName || selected });
      }
      onSaved?.(next);
      setSaveState({ kind: 'ok', message: 'Saved in this browser.' });
    } catch (e) {
      setSaveState({ kind: 'error', message: e.message });
    }
  };

  // A backup import can change non-secret settings, lore rules and presets. The API key is never touched.
  const handleImported = () => {
    const s = loadSettings();
    setClientId(s.googleClientId);
    setCustomModel(s.geminiModelOverride);
    if (s.geminiModel) {
      setSelected(s.geminiModel);
      setModels((prev) => (prev.some((m) => m.name === s.geminiModel) ? prev : [{ name: s.geminiModel, displayName: s.geminiModelLabel || s.geminiModel }, ...prev]));
    }
    setDataVersion((v) => v + 1);
    onSaved?.(s);
  };

  const gBadge = geminiBadge(status);
  const oBadge = googleBadge(clientId);
  const effectiveModel = customModel.trim() || selected;
  const effectiveLabel = customModel.trim() || models.find((m) => m.name === selected)?.displayName || selected;
  const checking = status.state === 'checking';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="integrations-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#27272a] bg-[#121215] shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#27272a] px-6 py-4">
          <div>
            <h2 id="integrations-title" className="text-lg font-semibold text-zinc-100">
              API and integrations
            </h2>
            <p className="mt-0.5 text-sm text-zinc-500">Your keys stay in this browser. VScript has no server.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>

        <div role="tablist" aria-label="Settings sections" className="flex gap-1 border-b border-[#27272a] px-6 pt-2">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`panel-${id}`}
              onClick={() => setTab(id)}
              className={`-mb-px rounded-t-lg border-b-2 px-3 py-2 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${
                tab === id ? 'border-amber-500 text-amber-400' : 'border-transparent text-zinc-500 hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {tab === 'api' && (
            <div className="space-y-6">
              {/* Gemini */}
              <section className="space-y-4">
                <Field
                  id="gemini-key"
                  label="Gemini API key"
                  badge={gBadge}
                  hint={
                    <>
                      Get a free key at{' '}
                      <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" className="text-amber-400 underline-offset-2 hover:underline">
                        aistudio.google.com/apikey
                      </a>
                      , then paste it here.
                    </>
                  }
                >
                  <div className="flex gap-2">
                    <input
                      id="gemini-key"
                      ref={keyInput}
                      type={showKey ? 'text' : 'password'}
                      value={apiKey}
                      onChange={(e) => handleKeyChange(e.target.value)}
                      placeholder="AIza..."
                      autoComplete="off"
                      spellCheck={false}
                      className={INPUT}
                    />
                    <button type="button" onClick={() => setShowKey((v) => !v)} className={BUTTON_GHOST} aria-pressed={showKey}>
                      {showKey ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  {status.message && (status.state === 'invalid' || status.state === 'error') && (
                    <p className="text-xs text-rose-400" role="alert">
                      {status.message}
                    </p>
                  )}
                </Field>

                <Field
                  id="gemini-model"
                  label="Gemini model"
                  badge={effectiveModel ? { tone: 'ok', label: `Using ${effectiveLabel}` } : { tone: 'idle', label: 'No model chosen' }}
                  hint="Not sure? Click Detect and VScript picks the newest model for you."
                >
                  <button
                    type="button"
                    onClick={handleDetectClick}
                    disabled={checking}
                    className="w-full rounded-lg bg-amber-500 px-3 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {checking ? 'Detecting models...' : 'Detect and select latest model (Hydrogen / Flash)'}
                  </button>
                  <select
                    id="gemini-model"
                    value={selected}
                    onChange={(e) => setSelected(e.target.value)}
                    disabled={!models.length}
                    className={INPUT}
                  >
                    {!models.length && <option value="">Models appear here after detection</option>}
                    {models.map((m, i) => (
                      <option key={m.name} value={m.name}>
                        {i === 0 && models.length > 1 ? 'Newest: ' : ''}
                        {m.displayName} ({m.name.replace('models/', '')})
                      </option>
                    ))}
                  </select>
                </Field>

                <Field
                  id="gemini-custom-model"
                  label="Custom model ID (optional)"
                  hint="Only fill this if you want a specific model. It overrides the list above, for example models/gemini-3-flash."
                >
                  <input
                    id="gemini-custom-model"
                    type="text"
                    value={customModel}
                    onChange={(e) => setCustomModel(e.target.value)}
                    placeholder="Leave empty to use the selected model"
                    autoComplete="off"
                    spellCheck={false}
                    className={INPUT}
                  />
                </Field>
              </section>

              <div className="border-t border-[#27272a]" />

              {/* Google OAuth */}
              <section>
                <Field
                  id="google-client-id"
                  label="Google OAuth client ID"
                  badge={oBadge}
                  hint={
                    <>
                      In{' '}
                      <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer" className="text-amber-400 underline-offset-2 hover:underline">
                        Google Cloud Console
                      </a>{' '}
                      create an OAuth client ID of type Web application, and add{' '}
                      <code className="rounded bg-zinc-800 px-1 py-0.5 text-zinc-300">{window.location.origin}</code> as an authorized JavaScript origin.
                    </>
                  }
                >
                  <input
                    id="google-client-id"
                    type="text"
                    value={clientId}
                    onChange={(e) => {
                      setClientId(e.target.value);
                      setSaveState({ kind: 'idle', message: '' });
                    }}
                    placeholder="123456789-abc.apps.googleusercontent.com"
                    autoComplete="off"
                    spellCheck={false}
                    className={INPUT}
                  />
                  <p className="text-xs leading-relaxed text-zinc-500">
                    Also enable the YouTube Data API v3 and YouTube Analytics API for the project, and add your Google account as a test user.
                  </p>
                </Field>
              </section>

              <div className="border-t border-[#27272a]" />

              <BackupSection onImported={handleImported} />
            </div>
          )}

          {tab === 'lore' && <LoreSection open={open} dataVersion={dataVersion} />}
          {tab === 'continuity' && <ContinuitySection open={open} dataVersion={dataVersion} />}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#27272a] px-6 py-4">
          {tab === 'api' ? (
            <p
              className={`text-sm ${saveState.kind === 'ok' ? 'text-emerald-400' : saveState.kind === 'error' ? 'text-rose-400' : 'text-transparent'}`}
              role="status"
              aria-live="polite"
            >
              {saveState.message || 'Ready'}
            </p>
          ) : (
            <p className="text-sm text-zinc-500">Changes on this tab save instantly.</p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={BUTTON_GHOST}>
              Close
            </button>
            {tab === 'api' && (
              <button
                type="button"
                onClick={handleSave}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
              >
                Save settings
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}

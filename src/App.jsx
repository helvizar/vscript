// VScript V3 (Batch 3C) - Studio shell: top mode switcher, live linter, 3-stage script workspace.
// UI language: English. Creator content (scripts, beats, lore, titles) stays Bahasa Indonesia.
// Persistence: every change goes through upsertEpisode (see commitEpisode). Text fields debounce 350 ms,
// flush on blur and flush again on unmount, so nothing typed is lost.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TeleprompterModal from './components/TeleprompterModal.jsx'; // Recording Studio
import ReleasePackagingPanel from './components/ReleasePackagingPanel.jsx';
import LiveStreamDeckPanel from './components/LiveStreamDeckPanel.jsx';
import AnalyticsPanel from './components/AnalyticsPanel.jsx';
import {
  CANONICAL_DIO_PROFILE,
  DEFAULT_PRONOUN_REGISTER,
  PLAYLIST_PILLARS,
  PRONOUN_REGISTERS,
  SCENE_SETTINGS,
  V3_REGISTER_KEYS,
  createContinuityPreset,
  createEpisode,
  createPhaseLine,
  normalizeEpisode,
} from './core/schema.js';
import {
  deleteContinuityPreset,
  deleteEpisode,
  loadContinuityPresets,
  loadEpisodes,
  loadLoreRules,
  loadSettings,
  saveContinuityPreset,
  saveSettings,
  upsertEpisode,
} from './core/storageAdapter.js';
import { auditEpisodeV3, V3_RUNTIME_RANGE_SECONDS } from './core/aiCoachEngine.js';
import {
  detectAndSaveBestModel,
  expandSinglePhase,
  fetchAvailableGeminiModels,
  generatePhaseBlueprint,
} from './core/geminiService.js';
import { applySopToEpisode, parseSopOutput } from './core/sopParser.js';

// ---------------------------------------------------------------------------
// Styling tokens (dark studio: #09090b canvas, #121215 cards, amber + pink accents)
// ---------------------------------------------------------------------------

const CARD = 'rounded-xl border border-[#27272a] bg-[#121215]';
const INPUT =
  'w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 ' +
  'focus:border-amber-500/60 focus:outline-none focus:ring-1 focus:ring-amber-500/40';
const BTN =
  'rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-sm font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';
const BTN_SM =
  'rounded-md border border-[#27272a] bg-[#09090b] px-2 py-1 text-xs font-medium text-zinc-300 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-40';
const BTN_AMBER =
  'rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-60';
const BTN_PINK =
  'rounded-lg border border-[#f28da8]/50 bg-[#f28da8]/10 px-3 py-1.5 text-sm font-semibold text-[#f28da8] transition-colors ' +
  'hover:bg-[#f28da8]/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f28da8]/60 disabled:cursor-not-allowed disabled:opacity-50';
const TOAST = {
  ok: 'border-emerald-500/40 text-emerald-300',
  warn: 'border-amber-500/40 text-amber-300',
  error: 'border-rose-500/40 text-rose-300',
};

const STAGES = [
  { n: 1, title: 'Blueprint & Continuity' },
  { n: 2, title: 'Phase-by-Phase Dialogue Editor' },
  { n: 3, title: 'Release & Packaging' },
];
const MODES = [
  { id: 'script', label: 'Script Studio' },
  { id: 'live', label: 'Live Stream Deck' },
  { id: 'analytics', label: 'Analytics' },
];
const PALETTE = [
  { label: '[PAUSE 1s]', text: '[PAUSE 1s]', back: 0 },
  { label: '[PAUSE 2s]', text: '[PAUSE 2s]', back: 0 },
  { label: '[PAUSE 3s]', text: '[PAUSE 3s]', back: 0 },
  { label: '[SFX: ]', text: '[SFX: ]', back: 1 },
];
const DEFAULT_MODEL = 'models/gemini-2.5-flash';

const pad = (n) => String(n).padStart(2, '0');
const fmt = (sec) => {
  const t = Math.max(0, Math.round(Number(sec) || 0));
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
};
const label = (ep) => `${ep.title || 'Untitled episode'}${ep.pillar ? ` (${ep.pillar})` : ''}`;

function initEpisodes() {
  let list = [];
  try {
    list = loadEpisodes().map(normalizeEpisode);
  } catch {
    list = [];
  }
  if (!list.length) {
    const fresh = createEpisode({});
    try {
      list = [upsertEpisode(fresh)];
    } catch {
      list = [fresh];
    }
  }
  return list;
}

/** Human reference for a lint issue: phase and line number, title/thumbnail letter, or release item. */
function issueRef(issue, ep) {
  const id = issue.lineId || '';
  if (id.startsWith('title-')) return `Title ${id.slice(6)}`;
  if (id.startsWith('thumb-')) return `Thumbnail ${id.slice(6)}`;
  if (id === 'premierePost') return 'Premiere post';
  for (const p of ep.phases) {
    const i = p.lines.findIndex((l) => l.id === id);
    if (i >= 0) return `${p.title}, line ${i + 1}`;
  }
  if (ep.releasePackage.step5Community.savedReplies.some((r) => r.id === id)) return 'Saved reply';
  const phase = ep.phases.find((p) => p.key === issue.phaseKey);
  return phase ? phase.title : '';
}

// ---------------------------------------------------------------------------
// Small shared components
// ---------------------------------------------------------------------------

function Modal({ title, subtitle, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-xl border border-[#27272a] bg-[#121215] shadow-2xl ${wide ? 'max-w-3xl' : 'max-w-xl'}`}>
        <header className="flex items-start justify-between gap-4 border-b border-[#27272a] px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-zinc-100">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-zinc-500">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className={BTN}>Close</button>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#27272a] px-6 py-4">{footer}</footer>}
      </div>
    </div>
  );
}

function Field({ label: text, hint, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-zinc-400">{text}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-zinc-600">{hint}</span>}
    </label>
  );
}

/**
 * Text field that edits a local draft and commits 350 ms after the last keystroke, on blur and on unmount.
 * `registry` + `insertKey` let the Cue & Pause Palette insert text at this field's caret.
 */
function DraftText({ value, onCommit, multiline, rows = 3, className = '', placeholder, ariaLabel, onFocus, insertKey, registry, inputMode, delay = 350 }) {
  const [draft, setDraft] = useState(value ?? '');
  const elRef = useRef(null);
  const timer = useRef(null);
  const committed = useRef(value ?? '');
  const live = useRef({ draft: value ?? '', onCommit });
  live.current.onCommit = onCommit;

  useEffect(() => {
    const v = value ?? '';
    if (v !== committed.current) {
      committed.current = v;
      live.current.draft = v;
      setDraft(v);
    }
  }, [value]);

  const flush = (text) => {
    clearTimeout(timer.current);
    timer.current = null;
    if (text === committed.current) return;
    committed.current = text;
    live.current.onCommit(text);
  };

  useEffect(
    () => () => {
      if (timer.current) flush(live.current.draft);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const insert = (text, back = 0) => {
    const el = elRef.current;
    const cur = el ? el.value : live.current.draft;
    const s = el?.selectionStart ?? cur.length;
    const e = el?.selectionEnd ?? s;
    const before = cur.slice(0, s);
    const sep = before && !/\s$/.test(before) ? ' ' : '';
    const next = before + sep + text + cur.slice(e);
    const pos = before.length + sep.length + text.length - back;
    live.current.draft = next;
    setDraft(next);
    flush(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };

  useEffect(() => {
    if (!registry || !insertKey) return undefined;
    registry.current[insertKey] = insert;
    return () => {
      if (registry.current[insertKey] === insert) delete registry.current[insertKey];
    };
  });

  const props = {
    ref: elRef,
    value: draft,
    placeholder,
    inputMode,
    'aria-label': ariaLabel,
    className,
    onFocus,
    onChange: (e) => {
      const v = e.target.value;
      live.current.draft = v;
      setDraft(v);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => flush(v), delay);
    },
    onBlur: () => flush(live.current.draft),
  };
  return multiline ? <textarea rows={rows} {...props} /> : <input type="text" {...props} />;
}

// ---------------------------------------------------------------------------
// Live linter badge + popover
// ---------------------------------------------------------------------------

function LinterBadge({ lint, episode, open, onToggle, onJump }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && onToggle(false);
    const onKey = (e) => e.key === 'Escape' && onToggle(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onToggle]);

  const issues = lint?.issues || [];
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.length - errors;
  const secs = lint?.estimatedSeconds || 0;
  const [lo, hi] = V3_RUNTIME_RANGE_SECONDS;
  const inRange = secs >= lo && secs <= hi;
  const pill = !issues.length
    ? { cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300', text: '0 Issues' }
    : errors
      ? { cls: 'border-rose-500/40 bg-rose-500/10 text-rose-300', text: `${errors} ${errors === 1 ? 'Error' : 'Errors'}${warnings ? `, ${warnings} Warn` : ''}` }
      : { cls: 'border-amber-500/40 bg-amber-500/10 text-amber-300', text: `${warnings} ${warnings === 1 ? 'Warning' : 'Warnings'}` };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => onToggle(!open)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="flex items-center gap-2 rounded-lg border border-[#27272a] bg-[#121215] px-3 py-1.5 text-sm shadow-lg shadow-black/40 hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
      >
        <span className={`font-mono font-semibold ${secs === 0 ? 'text-zinc-500' : inRange ? 'text-emerald-300' : 'text-amber-300'}`}>{fmt(secs)}</span>
        <span className="hidden text-xs text-zinc-500 xl:inline">/ {fmt(lo)}–{fmt(hi)}</span>
        <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${pill.cls}`}>{pill.text}</span>
      </button>

      {open && (
        <div role="dialog" aria-label="Linter details" className="absolute right-0 top-full z-50 mt-2 w-[min(28rem,92vw)] overflow-hidden rounded-xl border border-[#27272a] bg-[#121215] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[#27272a] px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-zinc-100">Live Linter</p>
              <p className="text-xs text-zinc-500">
                Score {lint?.score ?? 0}/100, hook: {lint?.hookStatus || 'not-checked'}, target {fmt(lo)}–{fmt(hi)}
              </p>
            </div>
            <button type="button" onClick={() => onToggle(false)} className={BTN_SM}>Close</button>
          </div>
          <ul className="max-h-[60vh] divide-y divide-[#1d1d22] overflow-y-auto">
            {issues.length === 0 && <li className="px-4 py-6 text-center text-sm text-emerald-300">No active warnings. The script is clean.</li>}
            {issues.map((i, idx) => {
              const ref2 = issueRef(i, episode);
              return (
                <li key={`${i.id}-${idx}`} className="flex items-start gap-3 px-4 py-2.5">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i.severity === 'error' ? 'bg-rose-400' : 'bg-amber-400'}`} aria-label={i.severity} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-zinc-200">{i.message}</p>
                    <p className="mt-0.5 text-[11px] text-zinc-500">
                      {i.category}
                      {ref2 ? `, ${ref2}` : ''}
                    </p>
                  </div>
                  <button type="button" onClick={() => onJump(i)} className={BTN_SM}>Go</button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings modal (Gemini key + model, read-only lore vault)
// ---------------------------------------------------------------------------

function SettingsModal({ onClose, onSaved, notify }) {
  const initial = useMemo(() => loadSettings(), []);
  const [tab, setTab] = useState('api');
  const [apiKey, setApiKey] = useState(initial.geminiApiKey);
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState(initial.geminiModelOverride || initial.geminiModel || DEFAULT_MODEL);
  const [models, setModels] = useState([]);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const rules = useMemo(() => loadLoreRules(), []);
  const p = CANONICAL_DIO_PROFILE;

  const options = useMemo(() => {
    const map = new Map([[DEFAULT_MODEL, 'gemini-2.5-flash (default)']]);
    models.forEach((m) => map.set(m.name, m.displayName));
    if (!map.has(model)) map.set(model, model.replace('models/', ''));
    return [...map.entries()];
  }, [models, model]);

  const fetchModels = async (detect) => {
    if (!apiKey.trim()) return setMsg('Enter an API key first.');
    setBusy(detect ? 'detect' : 'fetch');
    setMsg('');
    try {
      const list = detect ? await detectAndSaveBestModel(apiKey.trim()) : await fetchAvailableGeminiModels(apiKey.trim());
      setModels(list);
      if (detect && list[0]) setModel(list[0].name);
      setMsg(`${list.length} models found${detect && list[0] ? `. Best: ${list[0].displayName}` : ''}.`);
    } catch (e) {
      setMsg(e?.message || 'Could not load models.');
    } finally {
      setBusy('');
    }
  };

  const save = () => {
    try {
      const display = options.find(([name]) => name === model)?.[1] || model;
      const next = saveSettings({ geminiApiKey: apiKey.trim(), geminiModel: model, geminiModelLabel: display, geminiModelOverride: '' });
      onSaved(next);
      notify('ok', 'Settings saved.');
      onClose();
    } catch (e) {
      setMsg(e?.message || 'Could not save settings.');
    }
  };

  const facts = [
    ['Name', p.name],
    ['Age range', `${p.age.min}-${p.age.max}`],
    ['Art style', p.artStyle],
    ['Hair', `${p.hair.style}, ${p.hair.color}, ${p.hair.roots}; ${p.hair.bangs}`],
    ['Face', `${p.face.eyes} eyes; ${p.face.eyebrow}; ${p.face.skin}`],
    ['Ears', 'Plain: never earrings or piercings'],
    ['Necklace', p.necklace.label],
    ['Birthday', p.birthday.label],
    ['Allergy', p.tearAllergy.label],
    ['Taboo', p.singingTaboo.label],
  ];

  return (
    <Modal
      title="Settings"
      subtitle="Stored in this browser only (localStorage)."
      onClose={onClose}
      footer={
        tab === 'api' ? (
          <>
            <p className="text-xs text-zinc-500">{msg}</p>
            <button type="button" onClick={save} className={BTN_AMBER}>Save Settings</button>
          </>
        ) : null
      }
    >
      <div role="tablist" className="flex gap-1 rounded-lg border border-[#27272a] bg-[#09090b] p-1">
        {[['api', 'Gemini API'], ['lore', 'Canonical Lore Vault']].map(([id, text]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${tab === id ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'}`}>
            {text}
          </button>
        ))}
      </div>

      {tab === 'api' ? (
        <>
          <Field label="Gemini API key" hint="Never included in backups. Get one at Google AI Studio.">
            <div className="flex gap-2">
              <input type={showKey ? 'text' : 'password'} value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="AIza..." autoComplete="off" className={INPUT} />
              <button type="button" onClick={() => setShowKey((v) => !v)} className={BTN}>{showKey ? 'Hide' : 'Show'}</button>
            </div>
          </Field>
          <Field label="Gemini model" hint="Defaults to gemini-2.5-flash. Choosing a model here replaces any manual override.">
            <select value={model} onChange={(e) => setModel(e.target.value)} className={INPUT}>
              {options.map(([name, text]) => (
                <option key={name} value={name}>{text}</option>
              ))}
            </select>
          </Field>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => fetchModels(false)} disabled={Boolean(busy)} className={BTN}>{busy === 'fetch' ? 'Loading...' : 'Load Available Models'}</button>
            <button type="button" onClick={() => fetchModels(true)} disabled={Boolean(busy)} className={BTN}>{busy === 'detect' ? 'Detecting...' : 'Auto-Detect Best Model'}</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-xs text-zinc-500">Read-only. The AI treats all of this as canon in every generation.</p>
          <dl className="divide-y divide-[#1d1d22] rounded-lg border border-[#27272a] bg-[#09090b] text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[7rem_1fr] gap-3 px-3 py-2">
                <dt className="text-zinc-500">{k}</dt>
                <dd className="text-zinc-200">{v}</dd>
              </div>
            ))}
          </dl>
          <div>
            <p className="mb-2 text-sm font-semibold text-zinc-200">Character &amp; Lore rules ({rules.length})</p>
            <ul className="space-y-1.5">
              {rules.map((r) => (
                <li key={r.id} className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-zinc-300">
                  {r.text}
                  {r.isDefault && <span className="ml-2 rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">default</span>}
                </li>
              ))}
              {!rules.length && <li className="text-sm text-zinc-500">No rules stored.</li>}
            </ul>
          </div>
          <div>
            <p className="mb-1 text-sm font-semibold text-zinc-200">Image prompt</p>
            <p className="rounded-lg border border-[#27272a] bg-[#09090b] p-3 font-mono text-xs leading-relaxed text-zinc-400">{p.imagePrompt}</p>
          </div>
        </>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Import SOP modal
// ---------------------------------------------------------------------------

const SOP_SECTIONS = [
  ['fileNaming', 'File name'],
  ['youtubeTitle', 'YouTube title'],
  ['abTest', 'A/B packages'],
  ['notion', 'Notion'],
  ['script', 'Script (5 phases)'],
  ['shorts', 'Shorts cut'],
  ['sfx', 'SFX keywords'],
  ['metadata', 'Metadata'],
];
const RELEASE_STEPS = [['step2A', 'Step 2A'], ['step2B', 'Step 2B'], ['step3', 'Step 3'], ['step4', 'Step 4'], ['step5', 'Step 5']];

function SopImportModal({ episode, loreRules, onClose, onImport }) {
  const [text, setText] = useState('');
  const [target, setTarget] = useState('new');
  const [replace, setReplace] = useState(true);
  const parsed = useMemo(() => (text.trim() ? parseSopOutput(text, { loreRules }) : null), [text, loreRules]);
  const p = parsed?.episode;
  const lineCount = (p?.phases || []).reduce((a, ph) => a + (ph.lines?.length || 0), 0);
  const hasRelease = parsed ? Object.values(parsed.foundRelease || {}).some(Boolean) : false;
  const canImport = Boolean(parsed) && (parsed.matchedSections > 0 || hasRelease);
  const chip = (ok, text2) => (
    <li key={text2} className={`rounded-lg border px-2.5 py-1 text-xs ${ok ? 'border-emerald-500/30 text-emerald-400' : 'border-[#27272a] text-zinc-600'}`}>{text2}</li>
  );

  return (
    <Modal
      wide
      title="Import SOP"
      subtitle="Paste the full SOP markdown (for example the Gemini Gem output or a VScript production export)."
      onClose={onClose}
      footer={
        <>
          <p className="text-xs text-zinc-500">Empty sections never erase existing content.</p>
          <button type="button" disabled={!canImport} onClick={() => onImport(parsed, target, replace)} className={BTN_AMBER}>
            {target === 'new' ? 'Parse & Create Episode' : 'Parse & Apply to Current'}
          </button>
        </>
      }
    >
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} placeholder="Paste SOP markdown here, including its section headings." aria-label="SOP markdown" className={`${INPUT} resize-y font-mono text-xs leading-relaxed`} />
      {parsed && (
        <>
          <ul className="flex flex-wrap gap-2" aria-label="Detected sections">
            {SOP_SECTIONS.map(([k, t]) => chip(parsed.found[k], t))}
            {RELEASE_STEPS.map(([k, t]) => chip(parsed.foundRelease?.[k], t))}
          </ul>
          <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3 text-sm text-zinc-300">
            <p><span className="text-zinc-500">Title:</span> {p.title || 'not found'}</p>
            <p className="mt-1 text-xs text-zinc-500">{lineCount} dialogue lines, {p.sfxKeywords?.length || 0} SFX keywords</p>
          </div>
          {parsed.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3" role="status">
              <p className="text-sm font-medium text-amber-300">{parsed.warnings.length} {parsed.warnings.length === 1 ? 'warning' : 'warnings'}</p>
              <ul className="mt-1.5 max-h-28 space-y-1 overflow-y-auto text-xs text-amber-200/90">
                {parsed.warnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </div>
          )}
          <fieldset className="space-y-2 text-sm text-zinc-300">
            <legend className="mb-1 text-xs font-medium text-zinc-400">Import as</legend>
            <label className="flex items-center gap-2"><input type="radio" name="sop-target" checked={target === 'new'} onChange={() => setTarget('new')} className="accent-amber-500" /> New episode</label>
            <label className="flex items-center gap-2"><input type="radio" name="sop-target" checked={target === 'current'} onChange={() => setTarget('current')} className="accent-amber-500" /> Merge into current: {label(episode)}</label>
            {target === 'current' && lineCount > 0 && (
              <label className="ml-6 flex items-center gap-2 text-xs"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="accent-amber-500" /> Replace current script lines with the imported ones</label>
            )}
          </fieldset>
        </>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Stage 1: Blueprint & Continuity
// ---------------------------------------------------------------------------

function PresetEditor({ preset, onSave }) {
  const set = (field) => (v) => onSave({ ...preset, [field]: v });
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <Field label="Series name"><DraftText value={preset.seriesName} onCommit={set('seriesName')} className={INPUT} placeholder="Contoh: Kost Lantai Tiga" /></Field>
      <Field label="Universe / setting"><DraftText value={preset.universeSetting} onCommit={set('universeSetting')} className={INPUT} placeholder="Dunia dan suasana seri ini" /></Field>
      <div className="sm:col-span-2">
        <Field label="Previous events (one per line)" hint="Part 1 and earlier. The AI treats these as canon and never contradicts them.">
          <DraftText multiline rows={4} value={preset.previousEvents.join('\n')} onCommit={set('previousEvents')} className={INPUT} placeholder="Part 1: Dio dan kamu bertengkar soal telat pulang." />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label="Active notes"><DraftText multiline rows={2} value={preset.activeNotes} onCommit={set('activeNotes')} className={INPUT} placeholder="Catatan yang harus dijaga di Part berikutnya" /></Field>
      </div>
    </div>
  );
}

function Stage1({ episode, presets, preset, busy, premiseNote, onPatch, onPhaseBeat, onAttach, onNewPreset, onSavePreset, onDeletePreset, onBlueprint, onNext }) {
  const pillars = PLAYLIST_PILLARS.includes(episode.pillar) || !episode.pillar ? PLAYLIST_PILLARS : [episode.pillar, ...PLAYLIST_PILLARS];
  const registers = PRONOUN_REGISTERS.includes(episode.pronounRegister) ? PRONOUN_REGISTERS : [episode.pronounRegister, ...PRONOUN_REGISTERS];
  return (
    <div className="space-y-5">
      <section className={`${CARD} p-5`}>
        <h2 className="mb-4 text-base font-semibold text-zinc-100">Episode Setup</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Working title"><DraftText value={episode.title} onCommit={(v) => onPatch({ title: v })} className={INPUT} placeholder="Judul sementara" /></Field>
          <Field label="Playlist pillar">
            <select value={episode.pillar} onChange={(e) => onPatch({ pillar: e.target.value })} className={INPUT}>
              <option value="">Choose a pillar</option>
              {pillars.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="Pronoun AU register">
            <select value={episode.pronounRegister} onChange={(e) => onPatch({ pronounRegister: e.target.value })} className={INPUT}>
              {registers.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          <Field label="Scene setting" hint="Pick a preset or type your own.">
            <DraftText value={episode.sceneSetting} onCommit={(v) => onPatch({ sceneSetting: v })} className={INPUT} placeholder="Indonesian Domestic / Rumah / Kost" />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {SCENE_SETTINGS.map((s) => (
                <button key={s} type="button" onClick={() => onPatch({ sceneSetting: s })} className={BTN_SM}>{s}</button>
              ))}
            </div>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Story premise / concept" hint="Saved in the episode's rawScript field. The blueprint is generated from this.">
              <DraftText multiline rows={4} value={episode.rawScript} onCommit={(v) => onPatch({ rawScript: v })} className={INPUT} placeholder="Tulis ide cerita dalam beberapa kalimat. Contoh: kamu pulang larut dan Dio masih menunggu di ruang tamu." />
            </Field>
          </div>
        </div>
      </section>

      <section className={`${CARD} p-5`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Continuity Vault</h2>
            <p className="text-xs text-zinc-500">Attach series memory (Part 1 and earlier) so the AI keeps canon.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={onNewPreset} className={BTN}>+ New Entry</button>
            <button type="button" onClick={onDeletePreset} disabled={!preset} className={BTN}>Delete Entry</button>
          </div>
        </div>
        <select value={episode.continuityPresetId} onChange={(e) => onAttach(e.target.value)} aria-label="Attached continuity entry" className={INPUT}>
          <option value="">No continuity attached</option>
          {presets.map((p) => <option key={p.id} value={p.id}>{p.seriesName || 'Untitled series'}</option>)}
        </select>
        {preset ? <PresetEditor key={preset.id} preset={preset} onSave={onSavePreset} /> : <p className="mt-3 text-sm text-zinc-500">No entry attached. Create one to inject series memory into generation.</p>}
      </section>

      <section className={`${CARD} p-5`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">5-Phase Beat Sheet</h2>
            <p className="text-xs text-zinc-500">One beat summary per phase. Plans only, no dialogue yet.</p>
          </div>
          <button type="button" onClick={onBlueprint} disabled={busy === 'blueprint'} className={BTN_AMBER}>
            {busy === 'blueprint' ? 'Generating...' : 'Generate 5-Phase Blueprint'}
          </button>
        </div>
        {premiseNote && <p className="mb-3 rounded-lg border border-[#f28da8]/30 bg-[#f28da8]/10 p-3 text-sm text-[#f7b4c6]">{premiseNote}</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {episode.phases.map((p, i) => (
            <div key={p.key} className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold text-zinc-200">{i + 1}. {p.title}</p>
                <span className="text-[11px] text-zinc-500">{p.lines.length} lines, {p.status}</span>
              </div>
              <DraftText multiline rows={4} value={p.beatSummary} onCommit={(v) => onPhaseBeat(p.key, v)} ariaLabel={`${p.title} beat summary`} className={INPUT} placeholder="Apa yang terjadi dan apa yang dirasakan pendengar di fase ini" />
            </div>
          ))}
        </div>
        <div className="mt-5 flex justify-end">
          <button type="button" onClick={onNext} className={BTN_AMBER}>Continue to Stage 2: Dialogue Editor -&gt;</button>
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Stage 2: Phase-by-Phase Dialogue Editor
// ---------------------------------------------------------------------------

function LineEditor({ line, index, count, focused, registry, onFocus, onChange, onMove, onDelete }) {
  const registers = V3_REGISTER_KEYS.includes(line.register) ? V3_REGISTER_KEYS : [line.register, ...V3_REGISTER_KEYS];
  return (
    <div id={`line-${line.id}`} className={`rounded-lg border bg-[#09090b] p-3 ${focused ? 'border-amber-500/50' : 'border-[#27272a]'}`}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="w-7 text-xs text-zinc-500">#{index + 1}</span>
        <select value={line.register} onChange={(e) => onChange({ register: e.target.value })} aria-label={`Line ${index + 1} vocal register`} className="rounded-md border border-[#27272a] bg-[#121215] px-2 py-1 text-xs text-zinc-200 focus:outline-none focus:ring-1 focus:ring-amber-500/40">
          {registers.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <DraftText value={line.cue} onCommit={(v) => onChange({ cue: v.replace(/[\[\]]/g, '') })} ariaLabel={`Line ${index + 1} vocal or SFX cue`} placeholder="Cue (bisik, SFX: rain on window)" className={`${INPUT} !w-auto min-w-[11rem] flex-1 !py-1 text-xs`} />
        <label className="flex items-center gap-1 text-xs text-zinc-500">
          <DraftText value={String(line.pauseSeconds)} inputMode="decimal" onCommit={(v) => onChange({ pauseSeconds: parseFloat(v.replace(',', '.')) || 0 })} ariaLabel={`Line ${index + 1} pause in seconds`} className={`${INPUT} !w-14 !py-1 text-center text-xs`} />
          sec
        </label>
        <button type="button" aria-pressed={line.retakeFlag} onClick={() => onChange({ retakeFlag: !line.retakeFlag })} className={`rounded-md border px-2 py-1 text-[11px] font-bold tracking-wide ${line.retakeFlag ? 'border-rose-500/60 bg-rose-500/15 text-rose-300' : 'border-[#27272a] text-zinc-500 hover:text-zinc-300'}`}>
          RETAKE
        </button>
        <div className="ml-auto flex gap-1">
          <button type="button" onClick={() => onMove(-1)} disabled={index === 0} aria-label="Move line up" className={BTN_SM}>Up</button>
          <button type="button" onClick={() => onMove(1)} disabled={index === count - 1} aria-label="Move line down" className={BTN_SM}>Down</button>
          <button type="button" onClick={onDelete} aria-label="Delete line" className={`${BTN_SM} hover:!border-rose-500/50 hover:!text-rose-300`}>Delete</button>
        </div>
      </div>
      <DraftText multiline rows={2} value={line.dialog} onCommit={(v) => onChange({ dialog: v })} insertKey={line.id} registry={registry} onFocus={onFocus} ariaLabel={`Line ${index + 1} dialog`} placeholder="Dialog Bahasa Indonesia" className={`${INPUT} leading-relaxed`} />
      <p className="mt-1 text-[11px] text-zinc-600">{line.words} words, {line.seconds}s</p>
    </div>
  );
}

function Stage2({ episode, lint, busy, open, onToggle, focusedId, registry, hdrH, onFocusLine, onInsert, onPhaseBeat, onExpand, onLineChange, onLineMove, onLineDelete, onLineAdd, onStudio, onNext }) {
  const totalLines = episode.phases.reduce((a, p) => a + p.lines.length, 0);
  return (
    <div className="space-y-4">
      <div style={{ top: hdrH }} className="sticky z-30 rounded-xl border border-[#27272a] bg-[#121215]/95 p-3 shadow-lg shadow-black/40 backdrop-blur">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div>
            <p className="text-[11px] text-zinc-500">Duration (WPM-weighted)</p>
            <p className="font-mono text-lg font-semibold text-zinc-100">{fmt(lint?.estimatedSeconds)} <span className="text-xs font-normal text-zinc-500">/ 12:00–14:00</span></p>
          </div>
          <div>
            <p className="text-[11px] text-zinc-500">Lines</p>
            <p className="font-mono text-lg font-semibold text-zinc-100">{totalLines}</p>
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            <button type="button" onClick={onStudio} className={BTN_PINK}>Open Recording Studio</button>
            <button type="button" onClick={onNext} className={BTN_AMBER}>Continue to Stage 3: Packaging -&gt;</button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[#27272a] pt-2">
          <span className="text-xs text-zinc-500">Cue &amp; pause palette:</span>
          {PALETTE.map((c) => (
            <button key={c.label} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onInsert(c)} className={`${BTN_SM} font-mono`}>{c.label}</button>
          ))}
          <span className="text-[11px] text-zinc-600">{focusedId ? 'Inserts at the cursor of the selected line' : 'Click a dialog box first'}</span>
        </div>
      </div>

      {episode.phases.map((phase) => {
        const stats = lint?.phaseStats?.find((s) => s.key === phase.key);
        const [lo, hi] = phase.targetLineRange;
        const count = phase.lines.length;
        const inRange = count >= lo && count <= hi;
        const isOpen = open.has(phase.key);
        return (
          <section key={phase.key} id={`phase-${phase.key}`} className={CARD}>
            <div className="flex flex-wrap items-center gap-3 p-4">
              <button type="button" onClick={() => onToggle(phase.key)} aria-expanded={isOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">
                <span className={`text-zinc-500 transition-transform ${isOpen ? 'rotate-90' : ''}`} aria-hidden="true">&gt;</span>
                <span className="text-base font-semibold text-zinc-100">{phase.title}</span>
                <span className="text-xs text-zinc-500">target {lo}–{hi} lines</span>
                <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${count === 0 ? 'border-[#27272a] text-zinc-500' : inRange ? 'border-emerald-500/40 text-emerald-300' : 'border-amber-500/40 text-amber-300'}`}>{count} lines</span>
                <span className="font-mono text-xs text-zinc-400">{fmt(stats?.seconds)}</span>
              </button>
              <button type="button" onClick={() => onExpand(phase.key)} disabled={Boolean(busy)} className={BTN_PINK}>
                {busy === `phase:${phase.key}` ? 'Expanding...' : 'AI Expand Phase (16–19 Lines)'}
              </button>
            </div>
            {isOpen && (
              <div className="space-y-3 border-t border-[#27272a] p-4">
                <Field label="Beat summary">
                  <DraftText multiline rows={2} value={phase.beatSummary} onCommit={(v) => onPhaseBeat(phase.key, v)} className={INPUT} placeholder="Ringkasan fase ini" />
                </Field>
                {phase.lines.map((line, i) => (
                  <LineEditor
                    key={line.id}
                    line={line}
                    index={i}
                    count={count}
                    focused={focusedId === line.id}
                    registry={registry}
                    onFocus={() => onFocusLine(line.id)}
                    onChange={(changes) => onLineChange(phase.key, line.id, changes)}
                    onMove={(dir) => onLineMove(phase.key, line.id, dir)}
                    onDelete={() => onLineDelete(phase.key, line)}
                  />
                ))}
                {count === 0 && <p className="rounded-lg border border-dashed border-[#27272a] p-4 text-center text-sm text-zinc-500">No lines yet. Expand this phase with AI or add a line.</p>}
                <button type="button" onClick={() => onLineAdd(phase.key)} className={BTN}>+ Add Line</button>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

export default function App() {
  const [episodes, setEpisodes] = useState(initEpisodes);
  const [activeId, setActiveId] = useState(() => episodes[0].id);
  const [topMode, setTopMode] = useState('script');
  const [stage, setStage] = useState(1);
  const [presets, setPresets] = useState(() => {
    try {
      return loadContinuityPresets();
    } catch {
      return [];
    }
  });
  const [isStudioOpen, setIsStudioOpen] = useState(false);
  const [sopOpen, setSopOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lintOpen, setLintOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [premiseNote, setPremiseNote] = useState('');
  const [openPhases, setOpenPhases] = useState(() => new Set(['open_loop']));
  const [focusedId, setFocusedId] = useState('');
  const [toast, setToast] = useState(null);
  const [hdrH, setHdrH] = useState(64);
  const [, setSettings] = useState(loadSettings);

  const episodesRef = useRef(episodes);
  episodesRef.current = episodes;
  const registry = useRef({});
  const toastTimer = useRef(null);
  const headerRef = useRef(null);

  const activeEpisode = episodes.find((e) => e.id === activeId) || episodes[0];
  const preset = presets.find((p) => p.id === activeEpisode.continuityPresetId) || null;

  const notify = useCallback((kind, message) => {
    clearTimeout(toastTimer.current);
    setToast({ kind, message });
    toastTimer.current = setTimeout(() => setToast(null), 6500);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setHdrH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Rules reload after Settings closes so the linter sees edits.
  const loreRules = useMemo(() => loadLoreRules(), [settingsOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const lintResult = useMemo(() => {
    try {
      return auditEpisodeV3(activeEpisode, loreRules);
    } catch {
      return null;
    }
  }, [activeEpisode, loreRules]);

  // ----- persistence: every change is saved immediately through upsertEpisode -----

  const commitEpisode = useCallback(
    (next) => {
      let saved;
      try {
        saved = upsertEpisode(next);
      } catch (e) {
        saved = normalizeEpisode({ ...next, updatedAt: new Date().toISOString() });
        notify('error', e?.message || 'Could not save. Your changes are kept in memory only.');
      }
      const cur = episodesRef.current;
      const list = cur.some((x) => x.id === saved.id) ? cur.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...cur];
      episodesRef.current = list;
      setEpisodes(list);
      return saved;
    },
    [notify]
  );

  const handleUpdateEpisode = useCallback((next) => commitEpisode(next), [commitEpisode]);

  /** Patch by id so slow AI answers and delayed field flushes always land on the right episode. */
  const updateById = useCallback(
    (id, fn) => {
      const cur = episodesRef.current.find((e) => e.id === id);
      if (cur) commitEpisode(fn(cur));
    },
    [commitEpisode]
  );
  const epId = activeEpisode.id;
  const patchEpisode = (changes) => updateById(epId, (e) => ({ ...e, ...changes }));
  const patchPhase = (key, fn) => updateById(epId, (e) => ({ ...e, phases: e.phases.map((p) => (p.key === key ? fn(p) : p)) }));

  // ----- episode list actions -----

  const newEpisode = () => {
    const saved = commitEpisode(createEpisode({}));
    setActiveId(saved.id);
    setTopMode('script');
    setStage(1);
    setPremiseNote('');
  };

  const removeEpisode = () => {
    if (!window.confirm(`Delete "${activeEpisode.title || 'Untitled episode'}"? This cannot be undone.`)) return;
    try {
      deleteEpisode(epId);
    } catch (e) {
      notify('error', e?.message || 'Could not delete the episode.');
      return;
    }
    let list = episodesRef.current.filter((e) => e.id !== epId);
    if (!list.length) {
      const fresh = createEpisode({});
      try {
        list = [upsertEpisode(fresh)];
      } catch {
        list = [fresh];
      }
    }
    episodesRef.current = list;
    setEpisodes(list);
    setActiveId(list[0].id);
    setStage(1);
    notify('ok', 'Episode deleted.');
  };

  const selectEpisode = (id) => {
    setActiveId(id);
    setPremiseNote('');
    setFocusedId('');
  };

  // ----- continuity -----

  const refreshPreset = (saved) => setPresets((list) => (list.some((p) => p.id === saved.id) ? list.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...list]));

  const newPreset = () => {
    try {
      const saved = saveContinuityPreset(createContinuityPreset({ seriesName: activeEpisode.title || 'New series', pillar: activeEpisode.pillar, pronounRegister: activeEpisode.pronounRegister }));
      refreshPreset(saved);
      patchEpisode({ continuityPresetId: saved.id });
    } catch (e) {
      notify('error', e?.message || 'Could not save the continuity entry.');
    }
  };
  const savePreset = (p) => {
    try {
      refreshPreset(saveContinuityPreset(p));
    } catch (e) {
      notify('error', e?.message || 'Could not save the continuity entry.');
    }
  };
  const removePreset = () => {
    if (!preset || !window.confirm(`Delete the continuity entry "${preset.seriesName || 'Untitled series'}"? Episodes using it will be detached.`)) return;
    try {
      const remaining = deleteContinuityPreset(preset.id);
      setPresets(remaining);
      episodesRef.current.filter((e) => e.continuityPresetId === preset.id).forEach((e) => commitEpisode({ ...e, continuityPresetId: '' }));
    } catch (e) {
      notify('error', e?.message || 'Could not delete the continuity entry.');
    }
  };

  // ----- AI -----

  const runBlueprint = async () => {
    const ep = episodesRef.current.find((e) => e.id === epId);
    if (ep.phases.some((p) => p.beatSummary) && !window.confirm('Replace the current beat summaries with a new AI blueprint?')) return;
    setBusy('blueprint');
    try {
      const r = await generatePhaseBlueprint({
        premise: ep.rawScript,
        pillar: ep.pillar,
        pronounRegister: ep.pronounRegister,
        sceneSetting: ep.sceneSetting,
        continuityPreset: presets.find((p) => p.id === ep.continuityPresetId) || undefined,
      });
      updateById(epId, (e) => ({
        ...e,
        sfxKeywords: r.sfxKeywords.length ? r.sfxKeywords : e.sfxKeywords,
        phases: e.phases.map((p) => {
          const hit = r.phases.find((x) => x.key === p.key);
          return hit ? { ...p, beatSummary: hit.beatSummary } : p;
        }),
      }));
      setPremiseNote(r.premiseSummary ? `AI premise summary: ${r.premiseSummary}` : '');
      notify('ok', `Blueprint generated${r.fellBack ? ' (fallback model)' : ''}.`);
    } catch (e) {
      notify('error', e?.message || 'Blueprint generation failed.');
    } finally {
      setBusy('');
    }
  };

  const expandPhase = async (key) => {
    const ep = episodesRef.current.find((e) => e.id === epId);
    const phase = ep.phases.find((p) => p.key === key);
    if (phase.lines.length && !window.confirm(`Replace the ${phase.lines.length} existing lines in ${phase.title} with an AI draft?`)) return;
    if (!phase.beatSummary) notify('warn', `${phase.title} has no beat summary. The draft will be less focused.`);
    setBusy(`phase:${key}`);
    try {
      const r = await expandSinglePhase({ episode: ep, phaseKey: key }, { continuityPreset: presets.find((p) => p.id === ep.continuityPresetId) || undefined });
      patchPhaseFor(epId, key, (p) => ({ ...p, status: 'drafted', lines: r.lines }));
      setOpenPhases((s) => new Set(s).add(key));
      if (r.warnings?.length) notify('warn', `${phase.title}: ${r.warnings.slice(0, 2).join(' ')}${r.warnings.length > 2 ? ` (+${r.warnings.length - 2} more in the linter)` : ''}`);
      else notify('ok', `${phase.title}: ${r.lineCount} lines drafted (${fmt(r.estimatedSeconds)}).`);
    } catch (e) {
      notify('error', e?.message || 'Phase expansion failed.');
    } finally {
      setBusy('');
    }
  };
  const patchPhaseFor = (id, key, fn) => updateById(id, (e) => ({ ...e, phases: e.phases.map((p) => (p.key === key ? fn(p) : p)) }));

  // ----- line editing -----

  const changeLine = (key, lineId, changes) => patchPhase(key, (p) => ({ ...p, lines: p.lines.map((l) => (l.id === lineId ? { ...l, ...changes } : l)) }));
  const moveLine = (key, lineId, dir) =>
    patchPhase(key, (p) => {
      const i = p.lines.findIndex((l) => l.id === lineId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= p.lines.length) return p;
      const lines = [...p.lines];
      [lines[i], lines[j]] = [lines[j], lines[i]];
      return { ...p, lines };
    });
  const deleteLine = (key, line) => {
    if (line.dialog.trim() && !window.confirm('Delete this line?')) return;
    patchPhase(key, (p) => ({ ...p, lines: p.lines.filter((l) => l.id !== line.id) }));
  };
  const addLine = (key) => {
    const line = createPhaseLine({ register: 'SOFT' });
    patchPhase(key, (p) => ({ ...p, status: p.status === 'pending' ? 'drafted' : p.status, lines: [...p.lines, line] }));
    setFocusedId(line.id);
  };
  const insertCue = ({ text, back }) => {
    const fn = registry.current[focusedId];
    if (fn) fn(text, back);
    else notify('warn', 'Click inside a dialog box first, then pick a cue.');
  };

  // ----- linter jump -----

  const jumpToIssue = (issue) => {
    setLintOpen(false);
    setTopMode('script');
    const id = issue.lineId || '';
    const inRelease = /^(title-|thumb-)/.test(id) || id === 'premierePost' || ['title', 'thumbnail', 'community'].includes(issue.category);
    if (inRelease) return setStage(3);
    setStage(2);
    const phase = activeEpisode.phases.find((p) => p.lines.some((l) => l.id === id)) || activeEpisode.phases.find((p) => p.key === issue.phaseKey);
    if (phase) setOpenPhases((s) => new Set(s).add(phase.key));
    setTimeout(() => document.getElementById(id ? `line-${id}` : `phase-${phase?.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120);
    return undefined;
  };

  // ----- SOP import -----

  const importSop = (parsed, target, replaceBlocks) => {
    try {
      const base = target === 'new' ? createEpisode({}) : activeEpisode;
      const next = applySopToEpisode(base, parsed, { replaceBlocks: target === 'new' ? true : replaceBlocks });
      const saved = commitEpisode(next);
      setActiveId(saved.id);
      setTopMode('script');
      setStage(saved.phases.some((p) => p.lines.length) ? 2 : 1);
      setSopOpen(false);
      notify(parsed.warnings.length ? 'warn' : 'ok', `SOP imported${parsed.warnings.length ? ` with ${parsed.warnings.length} warnings` : ''}.`);
    } catch (e) {
      notify('error', e?.message || 'Could not import the SOP.');
    }
  };

  // ----- render -----

  const done = [activeEpisode.phases.every((p) => p.beatSummary), activeEpisode.phases.every((p) => p.lines.length > 0), activeEpisode.releasePackage.step2A.isTitleLocked];

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <header ref={headerRef} className="sticky top-0 z-40 border-b border-[#27272a] bg-[#09090b]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="mr-1 flex items-center gap-2" aria-label="VScript">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="1" y="1" width="22" height="22" rx="6" fill="#121215" stroke="#f59e0b" />
                <path d="M5 12h2m2-4v8m3-10v12m3-9v6m3-4h1" stroke="#f28da8" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <span className="text-lg font-bold tracking-tight">V<span className="text-amber-500">Script</span></span>
            </div>
            <select value={activeEpisode.id} onChange={(e) => selectEpisode(e.target.value)} aria-label="Episode" className={`${INPUT} !w-auto max-w-[16rem]`}>
              {episodes.map((e) => <option key={e.id} value={e.id}>{label(e)}</option>)}
            </select>
            <button type="button" onClick={removeEpisode} aria-label="Delete episode" title="Delete episode" className={`${BTN_SM} hover:!border-rose-500/50 hover:!text-rose-300`}>Delete</button>
            <button type="button" onClick={newEpisode} className={BTN}>+ New Episode</button>
            <button type="button" onClick={() => setSopOpen(true)} className={BTN}>Import SOP</button>
          </div>

          <nav role="tablist" aria-label="Studio mode" className="mx-auto flex rounded-lg border border-[#27272a] bg-[#121215] p-1">
            {MODES.map((m) => (
              <button key={m.id} type="button" role="tab" aria-selected={topMode === m.id} onClick={() => setTopMode(m.id)} className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${topMode === m.id ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'}`}>
                {m.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <LinterBadge lint={lintResult} episode={activeEpisode} open={lintOpen} onToggle={setLintOpen} onJump={jumpToIssue} />
            <button type="button" onClick={() => setIsStudioOpen(true)} className={BTN_AMBER}>Recording Studio</button>
            <button type="button" onClick={() => setSettingsOpen(true)} aria-label="Settings" title="Settings" className={BTN}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        {topMode === 'script' && (
          <>
            <ol className="mb-5 grid gap-2 md:grid-cols-3" aria-label="Workflow stages">
              {STAGES.map((s) => {
                const active = stage === s.n;
                return (
                  <li key={s.n}>
                    <button type="button" onClick={() => setStage(s.n)} aria-current={active ? 'step' : undefined} className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${active ? 'border-amber-500/60 bg-amber-500/10' : 'border-[#27272a] bg-[#121215] hover:border-zinc-600'}`}>
                      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-bold ${done[s.n - 1] ? 'bg-emerald-500 text-zinc-950' : active ? 'bg-amber-500 text-zinc-950' : 'bg-zinc-800 text-zinc-400'}`}>{done[s.n - 1] ? '✓' : s.n}</span>
                      <span>
                        <span className="block text-[11px] text-zinc-500">Stage {s.n}</span>
                        <span className={`block text-sm font-semibold ${active ? 'text-amber-300' : 'text-zinc-200'}`}>{s.title}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>

            {stage === 1 && (
              <Stage1
                episode={activeEpisode}
                presets={presets}
                preset={preset}
                busy={busy}
                premiseNote={premiseNote}
                onPatch={patchEpisode}
                onPhaseBeat={(key, v) => patchPhase(key, (p) => ({ ...p, beatSummary: v }))}
                onAttach={(id) => patchEpisode({ continuityPresetId: id })}
                onNewPreset={newPreset}
                onSavePreset={savePreset}
                onDeletePreset={removePreset}
                onBlueprint={runBlueprint}
                onNext={() => setStage(2)}
              />
            )}
            {stage === 2 && (
              <Stage2
                episode={activeEpisode}
                lint={lintResult}
                busy={busy}
                open={openPhases}
                onToggle={(key) => setOpenPhases((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; })}
                focusedId={focusedId}
                registry={registry}
                hdrH={hdrH}
                onFocusLine={setFocusedId}
                onInsert={insertCue}
                onPhaseBeat={(key, v) => patchPhase(key, (p) => ({ ...p, beatSummary: v }))}
                onExpand={expandPhase}
                onLineChange={changeLine}
                onLineMove={moveLine}
                onLineDelete={deleteLine}
                onLineAdd={addLine}
                onStudio={() => setIsStudioOpen(true)}
                onNext={() => setStage(3)}
              />
            )}
            {stage === 3 && <ReleasePackagingPanel episode={activeEpisode} onUpdateEpisode={handleUpdateEpisode} lintResult={lintResult} />}
          </>
        )}
        {topMode === 'live' && <LiveStreamDeckPanel onBackToScript={() => setTopMode('script')} />}
        {topMode === 'analytics' && <AnalyticsPanel episodes={episodes} activeEpisode={activeEpisode} />}
      </main>

      <TeleprompterModal episode={activeEpisode} isOpen={isStudioOpen} open={isStudioOpen} onClose={() => setIsStudioOpen(false)} onUpdateEpisode={handleUpdateEpisode} />
      {sopOpen && <SopImportModal episode={activeEpisode} loreRules={loreRules} onClose={() => setSopOpen(false)} onImport={importSop} />}
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} onSaved={setSettings} notify={notify} />}

      {toast && (
        <div role="status" aria-live="polite" className={`fixed bottom-4 right-4 z-[60] max-w-sm rounded-lg border bg-[#121215] px-4 py-3 text-sm shadow-xl ${TOAST[toast.kind]}`}>
          {toast.message}
        </div>
      )}
    </div>
  );
}

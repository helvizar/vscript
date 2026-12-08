import { useCallback, useEffect, useRef, useState } from 'react';
import { MODEL_CHAIN, fetchAvailableGeminiModels, isInvalidGeminiModel, sanitizeGeminiStorage } from '../core/geminiService.js';
import { parseApiKeys } from '../core/storageAdapter.js';
import { downloadWorkspaceBackup } from '../core/backupDownload.js';
import {
  importBackup,
  inspectBackup,
  loadLastBackup,
  loadSettings,
  saveSelectedModel,
  saveSettings,
} from '../core/storageAdapter.js';

const buildSafeModelOptions = (currentModel, currentLabel) => {
  const base = MODEL_CHAIN.map((name) => ({ name, displayName: name.replace(/^models\//, '') }));
  if (currentModel && !isInvalidGeminiModel(currentModel) && !base.some((m) => m.name === currentModel)) {
    return [{ name: currentModel, displayName: currentLabel || currentModel.replace(/^models\//, '') }, ...base];
  }
  return base;
};

// Dark Audio Workstation tokens: canvas #09090b, cards #121215, borders #27272a, amber + emerald accents.
// Props: { open, onClose, onSaved } (unchanged). Settings holds API, sync and backup only.
// Lore and Series live in their own tabs in the main app.

const INPUT =
  'w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 ' +
  'focus:border-[#F0789E]/55 focus:outline-none focus:ring-1 focus:ring-[#F0789E]/40 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100';

const BUTTON_GHOST =
  'rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100';


const TONES = {
  ok: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  warn: 'border-[#D4A359]/30 bg-[#D4A359]/10 text-[#D4A359]',
  bad: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
  idle: 'border-zinc-700 bg-zinc-800/50 text-zinc-400',
};
const DOTS = { ok: 'bg-emerald-400', warn: 'bg-[#D4A359]', bad: 'bg-rose-400', idle: 'bg-zinc-500' };

function Badge({ tone, children }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[13px] font-medium ${TONES[tone]}`}>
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
      {hint && <p className="text-[13px] leading-relaxed text-zinc-500">{hint}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Masked credentials (v1.9.0). Keys and the OAuth client ID are hidden by default, each with its own Show / Hide toggle,
// so nothing sensitive appears in a screenshot or on a livestream. Only the first characters are ever previewed.
// ---------------------------------------------------------------------------

/** "AIza••••••••", "AQ.••••••••", "sk-••••••••" or "abc••••••••". Never shows the end of the key. */
export function maskSecret(value) {
  const v = String(value || '').trim();
  if (!v) return '';
  const head = v.startsWith('AIza') ? 'AIza' : v.startsWith('AQ.') ? 'AQ.' : v.startsWith('sk-') ? 'sk-' : v.slice(0, 3);
  return `${head}${'••••••••••••'}`;
}

const EyeIcon = ({ off }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {off ? (
      <>
        <path d="M17.9 17.9A10.9 10.9 0 0112 20c-7 0-10-8-10-8a18.4 18.4 0 015.1-5.9M9.9 4.2A10.4 10.4 0 0112 4c7 0 10 8 10 8a18.5 18.5 0 01-2.2 3.2M1 1l22 22" />
        <path d="M14.1 14.1a3 3 0 11-4.2-4.2" />
      </>
    ) : (
      <>
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z" />
        <circle cx="12" cy="12" r="3" />
      </>
    )}
  </svg>
);

const ICON_BTN =
  'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#27272a] bg-[#09090b] text-zinc-300 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60';

/** One masked secret input with its own eye toggle. With maskedPreview, a hidden filled key shows e.g. "AIza••••"; without it the field is a plain type="password" input. */
function SecretInput({ id, label, value, onChange, shown, onToggle, placeholder, inputRef, onPaste, right, maskedPreview = true }) {
  const preview = maskedPreview && !shown && value.trim();
  return (
    <div className="flex items-center gap-2">
      {preview ? (
        <input
          id={id}
          name={id}
          type="text"
          readOnly
          value={maskSecret(value)}
          aria-label={`${label}: hidden`}
          className={`${INPUT} font-mono tracking-wide text-zinc-300`}
        />
      ) : (
        <input
          id={id}
          name={id}
          ref={inputRef}
          type={shown ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={onPaste}
          placeholder={placeholder}
          aria-label={label}
          autoComplete="new-password"
          data-1p-ignore="true"
          data-lpignore="true"
          spellCheck={false}
          className={`${INPUT} font-mono`}
        />
      )}
      <button type="button" onClick={onToggle} className={ICON_BTN} aria-pressed={shown} aria-label={`${shown ? 'Hide' : 'Show'} ${label}`} title={shown ? 'Hide' : 'Show'}>
        <EyeIcon off={shown} />
      </button>
      {right}
    </div>
  );
}

let rowSeq = 0;
const newRow = (value = '') => ({ id: `k${++rowSeq}`, value, shown: false });

// ---------------------------------------------------------------------------
// JSON backup
// ---------------------------------------------------------------------------

function BackupSection({ onImported }) {
  const [mode, setMode] = useState('merge');
  const [message, setMessage] = useState({ kind: 'idle', text: '' });
  const [pending, setPending] = useState(null); // { text, info, name } waiting for the user to confirm
  const [lastBackup, setLastBackup] = useState(loadLastBackup);
  const fileInput = useRef(null);

  const handleExport = () => {
    try {
      setLastBackup(downloadWorkspaceBackup());
      setMessage({ kind: 'ok', text: 'Full backup downloaded: episodes and release dates, calendar plans, lore, series presets, Live Studio sessions, Q&A deck, supporters sheet, Hook & Title Bank, Idea Vault and pinned rules. Your API key is never included.' });
    } catch (e) {
      setMessage({ kind: 'error', text: e.message });
    }
  };

  // Step 1: read and validate the file without changing anything.
  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // lets the same file be picked again
    if (!file) return;
    try {
      const text = await file.text();
      setPending({ text, info: inspectBackup(text), name: file.name });
      setMessage({ kind: 'idle', text: '' });
    } catch (err) {
      setPending(null);
      setMessage({ kind: 'error', text: err.message });
    }
  };

  // Step 2: the user confirmed.
  const confirmImport = () => {
    if (!pending) return;
    try {
      const result = importBackup(pending.text, { mode });
      setMessage({
        kind: 'ok',
        text: `Restored ${result.imported} episodes (${result.total} in total), ${result.continuityPresets} series presets, ${result.liveStreamDecks} live decks and ${result.ideas} saved ideas, ${result.liveSessions} live sessions, ${result.swipes} Hook Bank entries, ${result.plans} calendar plans and ${result.questions} Q&A questions.`,
      });
      setPending(null);
      onImported?.();
    } catch (err) {
      setMessage({ kind: 'error', text: err.message });
    }
  };

  const c = pending?.info.counts;

  return (
    <section aria-labelledby="backup-title" className="space-y-3">
      <div>
        <h3 id="backup-title" className="text-sm font-medium text-zinc-200">
          Workspace Backup &amp; Restore
        </h3>
        <p className="mt-0.5 text-[13px] leading-relaxed text-zinc-500">
          Everything lives in this browser, so export a backup before clearing site data or switching computers. The file holds episodes (with release dates), calendar plans, lore, series presets, Live Studio sessions with the Q&A deck and supporters sheet, the Hook & Title Bank, the Idea Vault and pinned rules.
        </p>
        <p className="mt-1 text-[13px] text-zinc-400" aria-live="polite">
          Last backed up: <span className={lastBackup ? 'text-emerald-400' : 'text-[#D4A359]'}>{lastBackup ? new Date(lastBackup).toLocaleString() : 'never'}</span>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={handleExport} className={BUTTON_GHOST}>
          Export Full Backup (.json)
        </button>
        <button type="button" onClick={() => fileInput.current?.click()} className={BUTTON_GHOST}>
          Import Backup (.json)
        </button>
        <label htmlFor="backup-import-mode" className="flex items-center gap-2 text-[13px] text-zinc-400">
          <span>Import mode</span>
          <select id="backup-import-mode" name="backup-import-mode" value={mode} onChange={(e) => setMode(e.target.value)} className="rounded-lg border border-white/[0.08] bg-[#18181D] px-2 py-1.5 text-sm text-zinc-200">
            <option value="merge">Merge with current data</option>
            <option value="replace">Replace current data</option>
          </select>
        </label>
        <input id="backup-file-input" name="backup-file-input" ref={fileInput} type="file" accept="application/json,.json" onChange={handleFile} className="hidden" aria-label="Backup file" />
      </div>

      {pending && (
        <div role="alertdialog" aria-label="Confirm backup import" className="space-y-2 rounded-lg border border-[#D4A359]/30 bg-[#D4A359]/5 p-3">
          <p className="text-sm text-zinc-200">
            <b>{pending.name}</b>
            {pending.info.exportedAt ? ` · exported ${new Date(pending.info.exportedAt).toLocaleString()}` : ''}
          </p>
          <p className="text-[13px] text-zinc-400">
            {c.episodes} episodes · {c.lore} lore rules · {c.series} series presets · {c.ideas} saved ideas · {c.live} live sessions · {c.swipes} Hook Bank entries · {c.plans} calendar plans · {c.questions} Q&A questions · {c.supporters} supporters · {c.pinned} pinned rule set
          </p>
          <p className={`text-[13px] ${mode === 'replace' ? 'text-rose-300' : 'text-zinc-500'}`}>
            {mode === 'replace' ? 'Replace mode deletes your current episodes, presets, decks and ideas first.' : 'Merge keeps your current data. The file wins when the same episode or idea exists in both.'}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={confirmImport} className="rounded-lg bg-[#FAFAFA] px-3 py-1.5 text-sm font-semibold text-[#09090B] hover:bg-[#E4E4E7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
              {mode === 'replace' ? 'Replace and restore' : 'Restore backup'}
            </button>
            <button type="button" onClick={() => setPending(null)} className={BUTTON_GHOST}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {message.text && (
        <p className={`text-[13px] ${message.kind === 'ok' ? 'text-emerald-400' : 'text-rose-400'}`} role={message.kind === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

export default function IntegrationsModal({ open, onClose, onSaved, onRestored }) {
  const [keyRows, setKeyRows] = useState(() => [newRow()]); // one masked row per Gemini key
  const [clientId, setClientId] = useState('');
  const [showClientId, setShowClientId] = useState(false);
  const [models, setModels] = useState([]);
  const [selected, setSelected] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [status, setStatus] = useState({ state: 'none' });
  const [saveState, setSaveState] = useState({ kind: 'idle', message: '' });

  const apiKey = keyRows.map((r) => r.value).join('\n'); // saved as one key per line
  const requestId = useRef(0); // ignores answers from outdated requests
  const lastCheckedKey = useRef('');
  const keyInput = useRef(null);

  // Fetches models for configured keys. `force` always selects & saves the top healthy Flash model.
  const detect = useCallback(
    async (keysInput, force) => {
      const id = ++requestId.current;
      setStatus({ state: 'checking' });
      try {
        const list = (await fetchAvailableGeminiModels(keysInput)).filter(
          (m) => !isInvalidGeminiModel(`${m.name} ${m.displayName || ''}`)
        );
        if (id !== requestId.current) return;
        const safeList = list.length ? list : buildSafeModelOptions(MODEL_CHAIN[0]);
        setModels(safeList);
        const topFlash =
          safeList.find((m) => /gemini-2\.[05]-flash/i.test(m.name)) || safeList[0];
        setSelected((prev) => {
          const keepPrev =
            !force &&
            prev &&
            !isInvalidGeminiModel(prev) &&
            safeList.some((m) => m.name === prev);
          const nextModel = keepPrev ? prev : topFlash?.name || MODEL_CHAIN[0];
          if ((force || !keepPrev) && topFlash) {
            const picked = safeList.find((m) => m.name === nextModel) || topFlash;
            const saved = saveSelectedModel({ name: picked.name, displayName: picked.displayName });
            onSaved?.({ ...saved });
          }
          return nextModel;
        });
        setStatus(list.length ? { state: 'ok', count: list.length } : { state: 'empty' });
      } catch (e) {
        if (id !== requestId.current) return;
        setModels((prev) => (prev.length ? prev.filter((m) => !isInvalidGeminiModel(m.name)) : buildSafeModelOptions(MODEL_CHAIN[0])));
        setSelected((prev) => (!prev || isInvalidGeminiModel(prev) ? MODEL_CHAIN[0] : prev));
        setStatus({ state: e.status === 400 || e.status === 403 ? 'invalid' : 'error', message: e.message });
      }
    },
    [onSaved]
  );

  // Load & sanitize saved settings each time the modal opens (merges legacy backup key once & purges codenames).
  useEffect(() => {
    if (!open) return;
    const s = sanitizeGeminiStorage();
    onSaved?.({ ...s });
    const savedKeys = parseApiKeys(s.geminiApiKey);
    const joinedKeys = savedKeys.join('\n');
    setKeyRows(savedKeys.length ? savedKeys.map((k) => newRow(k)) : [newRow()]);
    setShowClientId(false);
    setClientId(s.googleClientId);
    setCustomModel(s.geminiModelOverride && !isInvalidGeminiModel(s.geminiModelOverride) ? s.geminiModelOverride : '');
    const cleanSelected = s.geminiModel && !isInvalidGeminiModel(s.geminiModel) ? s.geminiModel : MODEL_CHAIN[0];
    setSelected(cleanSelected);
    setModels(buildSafeModelOptions(cleanSelected, s.geminiModelLabel));
    setSaveState({ kind: 'idle', message: '' });
    setStatus({ state: savedKeys.length ? 'unchecked' : 'none' });
    lastCheckedKey.current = joinedKeys;
    if (savedKeys.length) detect(joinedKeys, false);
    keyInput.current?.focus();
  }, [open, detect, onSaved]);

  // Auto-detect models shortly after the user stops typing a key (supports AQ.* and AIza* formats).
  useEffect(() => {
    if (!open) return undefined;
    const keys = parseApiKeys(apiKey);
    const joined = keys.join('\n');
    if (!keys.length || keys[0].length < 8 || joined === lastCheckedKey.current) return undefined;
    const timer = setTimeout(() => {
      lastCheckedKey.current = joined;
      detect(joined, false);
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

  const handleKeysEdited = (rows) => {
    setKeyRows(rows);
    setSaveState({ kind: 'idle', message: '' });
    if (!rows.some((r) => r.value.trim())) {
      requestId.current += 1; // drop any request still in flight
      setModels(buildSafeModelOptions(MODEL_CHAIN[0]));
      setSelected(MODEL_CHAIN[0]);
      setStatus({ state: 'none' });
    }
  };
  const setRow = (id, patchRow) => handleKeysEdited(keyRows.map((r) => (r.id === id ? { ...r, ...patchRow } : r)));
  const removeRow = (id) => handleKeysEdited(keyRows.length > 1 ? keyRows.filter((r) => r.id !== id) : [newRow()]);
  const addRow = () => setKeyRows((rows) => [...rows, newRow()]);
  // Pasting several keys at once (one per line, or separated by commas) fills one row per key.
  const pasteKeys = (id) => (e) => {
    const text = e.clipboardData?.getData('text') || '';
    const list = parseApiKeys(text);
    if (list.length < 2) return;
    e.preventDefault();
    const at = keyRows.findIndex((r) => r.id === id);
    const rest = keyRows.filter((r, i) => i !== at && r.value.trim()).map((r) => r.value);
    handleKeysEdited([...new Set([...rest, ...list])].map((k) => newRow(k)));
  };

  const handleDetectClick = () => {
    const keys = parseApiKeys(apiKey);
    if (!keys.length) {
      setStatus({ state: 'invalid', message: 'Enter your Gemini API key first.' });
      keyInput.current?.focus();
      return;
    }
    const joined = keys.join('\n');
    lastCheckedKey.current = joined;
    detect(joined, true);
  };

  const handleSave = () => {
    try {
      const rawCustom = customModel.trim();
      const safeCustom = rawCustom && !isInvalidGeminiModel(rawCustom) ? rawCustom : '';
      if (rawCustom && !safeCustom) setCustomModel('');
      const safeSelected = selected && !isInvalidGeminiModel(selected) ? selected : MODEL_CHAIN[0];
      if (safeSelected !== selected) setSelected(safeSelected);

      let next = saveSettings({
        geminiApiKey: parseApiKeys(apiKey).join('\n'),
        googleClientId: clientId.trim(),
        geminiModelOverride: safeCustom,
      });
      if (safeSelected) {
        const picked = models.find((m) => m.name === safeSelected);
        next = saveSelectedModel({
          name: safeSelected,
          displayName: picked?.displayName || safeSelected.replace(/^models\//, ''),
        });
      }
      onSaved?.({ ...next });
      setSaveState({ kind: 'ok', message: 'Saved in this browser.' });
    } catch (e) {
      setSaveState({ kind: 'error', message: e.message });
    }
  };

  // A backup import can change non-secret settings, lore rules and presets. The API key is never touched.
  const handleImported = () => {
    const s = sanitizeGeminiStorage();
    setClientId(s.googleClientId);
    setCustomModel(s.geminiModelOverride);
    if (s.geminiModel && !isInvalidGeminiModel(s.geminiModel)) {
      setSelected(s.geminiModel);
      setModels(buildSafeModelOptions(s.geminiModel, s.geminiModelLabel));
    }
    onSaved?.(s);
    onRestored?.(); // App reloads episodes, Idea Vault and pinned rules from storage
  };

  const primaryList = parseApiKeys(apiKey);
  const keyCount = primaryList.length;
  const gBadge = geminiBadge(status);
  const oBadge = googleBadge(clientId);
  const cleanCustom = customModel.trim() && !isInvalidGeminiModel(customModel.trim()) ? customModel.trim() : '';
  const effectiveModel = cleanCustom || selected;
  const effectiveLabel = cleanCustom || models.find((m) => m.name === selected)?.displayName || selected.replace(/^models\//, '');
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
            className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>

        <div id="panel-api" className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <div className="space-y-6">
            {/* Gemini */}
            <section className="space-y-4">
              <Field
                id="gemini-key"
                label={`Gemini API keys (${keyCount} ${keyCount === 1 ? 'key' : 'keys'})`}
                badge={gBadge}
                hint={
                  <>
                    Accepts <code className="rounded bg-zinc-800 px-1 py-0.5 text-zinc-300">AIza…</code> and{' '}
                    <code className="rounded bg-zinc-800 px-1 py-0.5 text-zinc-300">AQ.…</code> keys. Add multiple keys for automatic failover rotation (Key 1 → Key 2 → Key N) on HTTP 429/403/401. Get keys at{' '}
                    <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" className="text-[#D4A359] underline-offset-2 hover:underline">
                      aistudio.google.com/apikey
                    </a>
                    . Sent exclusively via secure <code className="rounded bg-zinc-800 px-1 py-0.5 text-zinc-300">x-goog-api-key</code> header.
                  </>
                }
              >
                <ul className="space-y-2" aria-label="Gemini API keys">
                  {keyRows.map((r, i) => (
                    <li key={r.id}>
                      <SecretInput
                        id={i === 0 ? 'gemini-key' : `gemini-key-${r.id}`}
                        label={`Gemini API key ${i + 1}`}
                        value={r.value}
                        onChange={(v) => setRow(r.id, { value: v.trim() })}
                        shown={r.shown}
                        onToggle={() => setRow(r.id, { shown: !r.shown })}
                        placeholder={`API key ${i + 1} (AIza... or AQ....)`}
                        inputRef={i === 0 ? keyInput : undefined}
                        onPaste={pasteKeys(r.id)}
                        right={
                          <button type="button" onClick={() => removeRow(r.id)} className={`${ICON_BTN} hover:!border-rose-500/50 hover:!text-rose-300`} aria-label={`Remove Gemini API key ${i + 1}`} title="Remove this key">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                          </button>
                        }
                      />
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={addRow} className={BUTTON_GHOST}>+ Add another key</button>
                {status.message && (status.state === 'invalid' || status.state === 'error') && (
                  <p className="text-[13px] text-rose-400" role="alert">
                    {status.message}
                  </p>
                )}
              </Field>

              <Field
                id="gemini-model"
                label="Gemini model"
                badge={effectiveModel ? { tone: 'ok', label: `Using ${effectiveLabel}` } : { tone: 'idle', label: 'Smart Cascade active' }}
                hint="If the primary model hits 503/timeout (16s fast-fail), VScript automatically cascades to Flash / Flash-Lite backups with a 4-minute session circuit breaker."
              >
                <button
                  type="button"
                  onClick={handleDetectClick}
                  disabled={checking}
                  className="vs-spring w-full rounded-lg bg-[#FAFAFA] px-3 py-2 text-sm font-semibold text-[#09090B] hover:bg-[#E4E4E7] active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/70 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100"
                >
                  {checking ? 'Detecting models...' : 'Detect and select latest model (Flash / Flash-Lite)'}
                </button>
                <select
                  id="gemini-model"
                  name="gemini-model"
                  value={selected}
                  onChange={(e) => setSelected(e.target.value)}
                  disabled={!models.length}
                  className={INPUT}
                >
                  {!models.length && <option value="">Models appear here after detection</option>}
                  {models
                    .filter((m) => !isInvalidGeminiModel(`${m.name} ${m.displayName || ''}`))
                    .map((m, i) => (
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
                hint="Only fill this if you want a specific model. It overrides the list above, for example models/gemini-2.5-flash."
              >
                <input
                  id="gemini-custom-model"
                  name="gemini-custom-model"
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
                    <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer" className="text-[#D4A359] underline-offset-2 hover:underline">
                      Google Cloud Console
                    </a>{' '}
                    create an OAuth client ID of type Web application, and add{' '}
                    <code className="rounded bg-zinc-800 px-1 py-0.5 text-zinc-300">{window.location.origin}</code> as an authorized JavaScript origin.
                  </>
                }
              >
                <SecretInput
                  id="google-client-id"
                  label="Google OAuth client ID"
                  value={clientId}
                  onChange={(v) => {
                    setClientId(v.trim());
                    setSaveState({ kind: 'idle', message: '' });
                  }}
                  shown={showClientId}
                  onToggle={() => setShowClientId((v) => !v)}
                  placeholder="123456789-abc.apps.googleusercontent.com"
                  maskedPreview={false}
                />
                <p className="text-[13px] leading-relaxed text-zinc-500">
                  Also enable the YouTube Data API v3 and YouTube Analytics API for the project, and add your Google account as a test user.
                </p>
              </Field>
            </section>

            <div className="border-t border-[#27272a]" />

            <BackupSection onImported={handleImported} />
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#27272a] px-6 py-4">
          <p
            className={`text-sm ${saveState.kind === 'ok' ? 'text-emerald-400' : saveState.kind === 'error' ? 'text-rose-400' : 'text-transparent'}`}
            role="status"
            aria-live="polite"
          >
            {saveState.message || 'Ready'}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={BUTTON_GHOST}>
              Close
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="vs-spring rounded-lg bg-[#FAFAFA] px-4 py-2 text-sm font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/70"
            >
              Save settings
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

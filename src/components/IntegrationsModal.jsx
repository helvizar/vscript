import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchAvailableGeminiModels } from '../core/geminiService.js';
import { parseApiKeys } from '../core/storageAdapter.js';
import {
  exportBackup,
  importBackup,
  inspectBackup,
  loadLastBackup,
  recordBackupTime,
  loadSettings,
  saveSelectedModel,
  saveSettings,
} from '../core/storageAdapter.js';

// Dark Audio Workstation tokens: canvas #09090b, cards #121215, borders #27272a, amber + emerald accents.
// Props: { open, onClose, onSaved } (unchanged). Settings holds API, sync and backup only.
// Lore and Series live in their own tabs in the main app.

const INPUT =
  'w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 ' +
  'focus:border-amber-500/60 focus:outline-none focus:ring-1 focus:ring-amber-500/40 disabled:cursor-not-allowed disabled:opacity-50';

const BUTTON_GHOST =
  'rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';


const TONES = {
  ok: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  warn: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
  bad: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
  idle: 'border-zinc-700 bg-zinc-800/50 text-zinc-400',
};
const DOTS = { ok: 'bg-emerald-400', warn: 'bg-amber-400', bad: 'bg-rose-400', idle: 'bg-zinc-500' };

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
      const blob = new Blob([exportBackup()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vscript-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setLastBackup(recordBackupTime());
      setMessage({ kind: 'ok', text: 'Full backup downloaded: episodes and release dates, lore, series presets, Live Studio sessions, Swipe File, Idea Vault and pinned rules. Your API key is never included.' });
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
        text: `Restored ${result.imported} episodes (${result.total} in total), ${result.continuityPresets} series presets, ${result.liveStreamDecks} live decks and ${result.ideas} saved ideas, ${result.liveSessions} live sessions and ${result.swipes} swipe entries.`,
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
          Everything lives in this browser, so export a backup before clearing site data or switching computers. The file holds episodes (with release dates), lore, series presets, Live Studio sessions, the Swipe File, the Idea Vault and pinned rules.
        </p>
        <p className="mt-1 text-[13px] text-zinc-400" aria-live="polite">
          Last backed up: <span className={lastBackup ? 'text-emerald-400' : 'text-amber-400'}>{lastBackup ? new Date(lastBackup).toLocaleString() : 'never'}</span>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={handleExport} className={BUTTON_GHOST}>
          Export Full Backup (.json)
        </button>
        <button type="button" onClick={() => fileInput.current?.click()} className={BUTTON_GHOST}>
          Import Backup (.json)
        </button>
        <label className="flex items-center gap-2 text-[13px] text-zinc-500">
          <span>Import mode</span>
          <select value={mode} onChange={(e) => setMode(e.target.value)} className="rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-1.5 text-sm text-zinc-200">
            <option value="merge">Merge with current data</option>
            <option value="replace">Replace current data</option>
          </select>
        </label>
        <input ref={fileInput} type="file" accept="application/json,.json" onChange={handleFile} className="hidden" aria-label="Backup file" />
      </div>

      {pending && (
        <div role="alertdialog" aria-label="Confirm backup import" className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
          <p className="text-sm text-zinc-200">
            <b>{pending.name}</b>
            {pending.info.exportedAt ? ` · exported ${new Date(pending.info.exportedAt).toLocaleString()}` : ''}
          </p>
          <p className="text-[13px] text-zinc-400">
            {c.episodes} episodes · {c.lore} lore rules · {c.series} series presets · {c.ideas} saved ideas · {c.live} live sessions · {c.swipes} swipe entries · {c.pinned} pinned rule set
          </p>
          <p className={`text-[13px] ${mode === 'replace' ? 'text-rose-300' : 'text-zinc-500'}`}>
            {mode === 'replace' ? 'Replace mode deletes your current episodes, presets, decks and ideas first.' : 'Merge keeps your current data. The file wins when the same episode or idea exists in both.'}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={confirmImport} className="rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-semibold text-zinc-950 hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300">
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
    const key = parseApiKeys(s.geminiApiKey)[0] || '';
    setApiKey(parseApiKeys(s.geminiApiKey).join('\n'));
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
    const key = parseApiKeys(apiKey)[0] || '';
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
    const key = parseApiKeys(apiKey)[0] || '';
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
        geminiApiKey: parseApiKeys(apiKey).join('\n'), // one key per line; a single old key is just one line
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
    onSaved?.(s);
    onRestored?.(); // App reloads episodes, Idea Vault and pinned rules from storage
  };

  const keyCount = parseApiKeys(apiKey).length;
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

        <div id="panel-api" className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {(
            <div className="space-y-6">
              {/* Gemini */}
              <section className="space-y-4">
                <Field
                  id="gemini-key"
                  label={`Gemini API keys (${keyCount} ${keyCount === 1 ? 'key' : 'keys'})`}
                  badge={gBadge}
                  hint={
                    <>
                      One key per line. Get free keys at{' '}
                      <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" className="text-amber-400 underline-offset-2 hover:underline">
                        aistudio.google.com/apikey
                      </a>
                      . Model detection uses the first key.
                    </>
                  }
                >
                  <div className="flex items-start gap-2">
                    <textarea
                      id="gemini-key"
                      ref={keyInput}
                      value={apiKey}
                      onChange={(e) => handleKeyChange(e.target.value)}
                      rows={3}
                      wrap="off"
                      placeholder={'AIza... (key 1)\nAIza... (key 2)'}
                      autoComplete="off"
                      spellCheck={false}
                      style={showKey ? undefined : { WebkitTextSecurity: 'disc' }}
                      className={`${INPUT} resize-y font-mono`}
                    />
                    <button type="button" onClick={() => setShowKey((v) => !v)} className={BUTTON_GHOST} aria-pressed={showKey}>
                      {showKey ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  <p className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-[13px] leading-relaxed text-zinc-400">
                    Google AI Studio enforces the Free Tier limits (5 requests per minute, 20 per day) per Project / Google account. Add keys from separate projects or Google accounts and VScript rotates to the next key
                    automatically when one hits 429 or its daily limit. Requests are also spaced about 13 seconds apart so you stay under 5 per minute.
                  </p>
                  {status.message && (status.state === 'invalid' || status.state === 'error') && (
                    <p className="text-[13px] text-rose-400" role="alert">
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
                  <p className="text-[13px] leading-relaxed text-zinc-500">
                    Also enable the YouTube Data API v3 and YouTube Analytics API for the project, and add your Google account as a test user.
                  </p>
                </Field>
              </section>

              <div className="border-t border-[#27272a]" />

              <BackupSection onImported={handleImported} />
            </div>
          )}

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
              className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              Save settings
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

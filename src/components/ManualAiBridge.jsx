import { useId, useMemo, useRef, useState } from 'react';
import { buildCompactPrompt, numberScript } from '../core/scriptStructurer.js';
import { buildLorePromptContext } from '../core/loreStore.js';

// Manual AI Bridge (0 Quota). Rendered inline directly below FullScriptPastePanel in the 5-Act Script & Pacing tab.
// Copy AI Prompt -> run it in any free web chat -> paste the JSON back -> Apply JSON to Editor.
// The prompt is the same one the direct Gemini call sends (buildCompactPrompt), and Apply runs the same
// scriptStructurer.js pipeline, so both routes give identical results.
//
// Props:
//   scriptText     the pasted Indonesian script (from the Full Script Input panel)
//   seriesContext  optional continuity text for sequel episodes ('' when the episode has no Series)
//   onApply(jsonText) -> Promise<string | void>   throws an Error with a readable message when the JSON is invalid
//   onClose        optional

const STEPS = [
  {
    title: 'Copy Prompt',
    body: (
      <>
        Paste your Indonesian script in <b className="text-zinc-200">Full Script Input</b> above, then click <b className="text-zinc-200">Copy AI Prompt</b>. It copies the numbered{' '}
        <code className="rounded bg-zinc-800 px-1 text-[13px]">[L001]</code> script, the active Dio Vesper lore rules and the strict JSON schema.
      </>
    ),
  },
  {
    title: 'Run in Free Web AI',
    body: (
      <>
        Paste the prompt into any free web chat (<b className="text-zinc-200">Gemini web</b> or <b className="text-zinc-200">Claude web</b>) and copy the JSON block it returns.
      </>
    ),
  },
  {
    title: 'Apply to VScript',
    body: (
      <>
        Paste the JSON below and click <b className="text-zinc-200">Apply JSON to Editor</b>. All 5 Acts, the Production Sheet and Lore suggestions fill in using{' '}
        <b className="text-emerald-300">0 API quota</b>.
      </>
    ),
  },
];

const BTN =
  'vs-touch rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-sm font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';
const BTN_PRIMARY =
  'vs-touch rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-50';

export default function ManualAiBridge({ scriptText = '', seriesContext = '', onApply, onClose }) {
  const [jsonText, setJsonText] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const timer = useRef(null);
  const jsonId = useId();

  const hasScript = scriptText.trim().length > 0;
  // Rebuilt only when the script or series context changes, so copying is instant.
  const prompt = useMemo(() => {
    if (!hasScript) return '';
    const numbered = numberScript(scriptText);
    if (!numbered.count) return '';
    return { text: buildCompactPrompt({ numbered, loreContext: buildLorePromptContext(), seriesContext, includeSystem: true }), lines: numbered.count };
  }, [scriptText, seriesContext, hasScript]);

  const copyPrompt = async () => {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt.text);
      setCopied(true);
      setCopyFailed(false);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyFailed(true); // the preview below lets the user select and copy by hand
    }
  };

  const apply = async () => {
    setError('');
    setDone('');
    setApplying(true);
    try {
      const message = await onApply?.(jsonText);
      setDone(message || 'Applied. Check the 5 Acts, the Production Sheet and the lore suggestions.');
      setJsonText('');
    } catch (e) {
      setError(e.message || 'Could not apply this JSON.');
    } finally {
      setApplying(false);
    }
  };

  return (
    <section aria-label="Manual AI Bridge" className="rounded-xl border border-emerald-500/30 bg-[#121215]">
      <div className="flex flex-wrap items-center gap-2 border-b border-[#27272a] px-4 py-3">
        <h3 className="text-base font-semibold text-zinc-100">Manual AI Bridge</h3>
        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[13px] font-medium text-emerald-300">0 API quota</span>
        {seriesContext && <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[13px] text-sky-300">Series recap included</span>}
        {onClose && (
          <button type="button" onClick={onClose} className="ml-auto rounded-md px-2 py-1 text-[13px] text-zinc-500 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">
            Close
          </button>
        )}
      </div>

      <ol className="grid gap-3 p-4 sm:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
            <p className="text-[13px] font-semibold uppercase tracking-wide text-amber-400">Step {i + 1}</p>
            <h4 className="mt-0.5 text-sm font-semibold text-zinc-100">{s.title}</h4>
            <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-400">{s.body}</p>
          </li>
        ))}
      </ol>

      <div className="space-y-4 border-t border-[#27272a] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={copyPrompt} disabled={!prompt} className={BTN_PRIMARY}>
            {copied ? 'Prompt copied' : 'Copy AI Prompt'}
          </button>
          <span className="text-[13px] text-zinc-500" aria-live="polite">
            {prompt ? `${prompt.lines} numbered lines · ${prompt.text.length.toLocaleString()} characters` : 'Paste a script in Full Script Input first.'}
          </span>
        </div>
        {copyFailed && prompt && (
          <div>
            <p className="mb-1 text-[13px] text-amber-300">Your browser blocked copying. Select all the text below and copy it by hand.</p>
            <textarea readOnly value={prompt.text} onFocus={(e) => e.target.select()} rows={6} className="w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 font-mono text-[13px] text-zinc-300" aria-label="AI prompt" />
          </div>
        )}

        <div>
          <label htmlFor={jsonId} className="mb-1.5 block text-[13px] font-medium text-zinc-400">
            JSON returned by the AI
          </label>
          <textarea
            id={jsonId}
            value={jsonText}
            onChange={(e) => {
              setJsonText(e.target.value);
              setError('');
            }}
            spellCheck={false}
            rows={8}
            placeholder={'{ "lineCount": 120, "phases": [ ... ] }'}
            className="max-h-96 w-full resize-y rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 font-mono text-[13px] leading-5 text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none focus:ring-1 focus:ring-amber-500/40"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={apply} disabled={!jsonText.trim() || !hasScript || applying} className={BTN_PRIMARY}>
            {applying ? 'Applying…' : 'Apply JSON to Editor'}
          </button>
          <button type="button" onClick={() => { setJsonText(''); setError(''); setDone(''); }} disabled={!jsonText} className={BTN}>
            Clear JSON
          </button>
        </div>

        {error && (
          <p role="alert" className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
            {error}
          </p>
        )}
        {done && (
          <p role="status" className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
            {done}
          </p>
        )}
      </div>
    </section>
  );
}

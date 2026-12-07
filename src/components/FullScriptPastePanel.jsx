import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { rawSpokenWords } from '../core/scriptStructurer.js';

// Full Script Input: top of the workspace. Starts collapsed.
// Rendered only inside the 5-Act Script & Pacing tab, so the Ctrl+V listener below exists only while that tab is open.
// Ctrl+V anywhere (focus not in an input, textarea or contenteditable) stores the pasted text here,
// updates the badges and starts a background lore scan without opening the panel.

const WPM = 130; // estimated spoken pace for the runtime badge

export const formatRuntime = (words) => {
  const total = Math.round((words / WPM) * 60);
  return `~${Math.floor(total / 60)}m ${String(total % 60).padStart(2, '0')}s`;
};

const SEVERITY_STYLE = {
  error: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
  warn: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  info: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
};
const TYPE_LABEL = { canon: 'Canon', banned: 'Kata dilarang', stiff: 'Kaku' };

const Chevron = ({ open }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);

function Badge({ children, tone = 'neutral', title }) {
  const tones = {
    neutral: 'border-[#27272a] bg-[#09090b] text-zinc-300',
    amber: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
    busy: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  };
  return (
    <span title={title} className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[13px] font-medium tabular-nums ${tones[tone]}`}>
      {children}
    </span>
  );
}

function Report({ report, onClose }) {
  const [showAll, setShowAll] = useState(false);
  const issues = report.issues;
  const shown = showAll ? issues : issues.slice(0, 8);
  const counts = { error: 0, warn: 0, info: 0 };
  issues.forEach((i) => counts[i.severity]++);

  return (
    <div className="mt-4 rounded-lg border border-[#27272a] bg-[#09090b] p-4" aria-label="Structure report">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-zinc-100">Hasil AI Auto Structure</h3>
        <span className="text-[13px] text-zinc-500">
          {report.lineCount} baris · {report.words} kata · {report.locked ? 'FASE = Act terkunci · ' : ''}{report.manual ? 'Manual AI Bridge (0 kuota)' : report.offline ? 'split lokal (tanpa AI)' : report.polish ? 'Gemini + AI Script Doctor' : 'Gemini'}
        </span>
        <button type="button" onClick={onClose} className="ml-auto rounded-md px-2 py-1 text-[13px] text-zinc-500 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">
          Tutup
        </button>
      </div>

      {report.warnings?.map((w) => (
        <p key={w} role="alert" className="mt-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[13px] text-amber-300">
          {w}
        </p>
      ))}
      {report.error && <p className="mt-3 text-[13px] text-amber-300">Gemini gagal: {report.error}</p>}

      <div className="mt-3 flex flex-wrap gap-2 text-[13px]">
        {report.phaseCounts.map((p) => (
          <span key={p.key} className="rounded-md border border-[#27272a] px-2 py-1 text-zinc-400">
            {p.title}: <span className="tabular-nums text-zinc-200">{p.lines}</span>
          </span>
        ))}
      </div>

      {issues.length === 0 ? (
        <p className="mt-3 text-sm text-emerald-300">Lolos cek gaya dan canon. Tidak ada temuan.</p>
      ) : (
        <>
          <p className="mt-3 text-[13px] text-zinc-400">
            {counts.error} canon error · {counts.warn} kata dilarang · {counts.info} catatan gaya
          </p>
          <ul className="mt-2 space-y-1.5">
            {shown.map((i) => (
              <li key={i.id} className={`flex flex-wrap items-baseline gap-x-2 rounded-md border px-3 py-1.5 text-[13px] ${SEVERITY_STYLE[i.severity]}`}>
                <span className="font-semibold">{TYPE_LABEL[i.type]}</span>
                <span className="text-zinc-400">
                  {i.phaseTitle} · baris {i.lineNumber}
                </span>
                <span className="basis-full sm:basis-auto">{i.message}</span>
              </li>
            ))}
          </ul>
          {issues.length > 8 && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-[13px] font-medium text-amber-400 hover:text-amber-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">
              {showAll ? 'Tampilkan lebih sedikit' : `Tampilkan semua (${issues.length})`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

export default function FullScriptPastePanel({
  text,
  onTextChange,
  onPasteText,
  onAutoStructure,
  onQuickSplit,
  onClear,
  busy = false,
  busyText = '',
  scanning = false,
  loreCount = 0,
  onReviewLore,
  report = null,
  onCloseReport,
  expanded: expandedProp,
  onExpandedChange,
  bridgeOpen = false,
  onToggleBridge,
  quotaHint = false,
}) {
  // Live progress from the Gemini pacer / retry / key rotation, shown while AI Auto Structure runs.
  const [status, setStatus] = useState('');
  const runAutoStructure = async () => {
    setStatus('');
    try {
      await onAutoStructure?.({ onStatusChange: setStatus });
    } finally {
      setStatus('');
    }
  };
  const showQuotaHint = !bridgeOpen && (quotaHint || /quota|429|503|busy|cooling|server/i.test(report?.error || ''));
  // Collapsed on load. App can own the state so it survives tab switches; otherwise it is local.
  const [localExpanded, setLocalExpanded] = useState(false);
  const expanded = expandedProp ?? localExpanded;
  const setExpanded = (fn) => {
    const next = typeof fn === 'function' ? fn(expanded) : fn;
    setLocalExpanded(next);
    onExpandedChange?.(next);
  };
  const bodyId = useId();
  const taId = useId();

  const words = useMemo(() => rawSpokenWords(text), [text]);
  const hasText = text.trim().length > 0;

  // Global Ctrl+V. Ignored while focus is in a field or dialog, so normal pasting keeps working there.
  const pasteRef = useRef(onPasteText);
  useEffect(() => {
    pasteRef.current = onPasteText;
  }, [onPasteText]);
  useEffect(() => {
    const handler = (e) => {
      const t = e.target instanceof Element ? e.target : document.activeElement;
      if (t?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="dialog"]') || t?.isContentEditable) return;
      const pasted = e.clipboardData?.getData('text/plain') || '';
      if (!pasted.trim()) return;
      e.preventDefault();
      pasteRef.current?.(pasted);
    };
    window.addEventListener('paste', handler);
    return () => window.removeEventListener('paste', handler);
  }, []);

  return (
    <section aria-label="Full Script Input" className="min-w-0 rounded-xl border border-[#27272a] bg-[#121215]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-3">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-controls={bodyId}
          className="vs-touch flex min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
        >
          <Chevron open={expanded} />
          <span className="whitespace-nowrap text-[15px] font-semibold text-zinc-100">Full Script Input</span>
          <span className="sr-only">{expanded ? 'Collapse' : 'Expand'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
          <Badge title="Kata yang diucapkan (tag [..] dan (..) tidak dihitung)">{words.toLocaleString()} kata</Badge>
          <Badge title={`Estimasi durasi bicara pada ~${WPM} WPM`}>{formatRuntime(words)}</Badge>
          {scanning && <Badge tone="busy">Scan lore…</Badge>}
          {!scanning && loreCount > 0 && (
            <button type="button" onClick={onReviewLore} className="rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">
              <Badge tone="amber" title="Lore baru terdeteksi. Klik untuk lihat.">
                {loreCount} lore baru
              </Badge>
            </button>
          )}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button type="button" onClick={onClear} disabled={!hasText || busy} className="vs-touch whitespace-nowrap rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1.5 text-sm font-medium text-zinc-200 transition-all duration-150 active:scale-[0.97] hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50">
            Clear
          </button>
          <button type="button" onClick={onQuickSplit} disabled={!hasText || busy} title="Quick Split (0 Quota): local split, locks FASE/ACT headers 1:1 with no AI call." className="vs-touch inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1.5 text-sm font-medium text-zinc-200 transition-all duration-150 active:scale-[0.97] hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50">
            <span>Quick Split</span>
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] font-medium text-zinc-400">0 quota</span>
          </button>
          <button type="button" onClick={onToggleBridge} aria-pressed={bridgeOpen} title="Manual AI Bridge (0 Quota): copy prompt to a free web chat and paste JSON back." className={`vs-touch inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-sm font-medium transition-all duration-150 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${bridgeOpen ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300' : 'border-[#27272a] bg-[#09090b] text-zinc-200 hover:border-zinc-600 hover:bg-zinc-900'}`}>
            <span>AI Bridge</span>
            <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${bridgeOpen ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-800 text-zinc-400'}`}>0 quota</span>
          </button>
          <button type="button" onClick={runAutoStructure} disabled={!hasText || busy} className="vs-touch whitespace-nowrap rounded-lg bg-amber-500 px-3.5 py-1.5 text-sm font-semibold text-zinc-950 transition-all duration-150 active:scale-[0.97] hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-50">
            {busy ? busyText || 'Menyusun…' : 'AI Auto Structure'}
          </button>
        </div>
      </div>

      {(busy || status) && (
        <p role="status" aria-live="polite" className="border-t border-[#27272a] px-4 py-2 text-[13px] text-sky-300">
          {status || busyText || 'Menyusun…'}
        </p>
      )}
      {showQuotaHint && (
        <p className="border-t border-[#27272a] px-4 py-2 text-[13px] text-amber-300">
          API quota or server is the problem right now.{' '}
          <button type="button" onClick={onToggleBridge} className="font-semibold underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">
            Open Manual AI Bridge (0 Quota)
          </button>{' '}
          to do the same job in a free web chat.
        </p>
      )}

      <div id={bodyId} hidden={!expanded} className="border-t border-[#27272a] p-4">
        <label htmlFor={taId} className="mb-2 block text-[13px] font-medium text-zinc-400">
          Script lengkap. Tempel dengan Ctrl+V, di mana saja di halaman ini.
        </label>
        <textarea
          id={taId}
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          spellCheck={false}
          placeholder="Tempel seluruh script (12–14 menit, ~1.500–1.850 kata) di sini…"
          className="vs-script-text max-h-80 min-h-[12rem] w-full resize-y overflow-y-auto rounded-lg border border-[#27272a] bg-[#09090b] px-4 py-3 text-[15px] leading-7 text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none focus:ring-1 focus:ring-amber-500/40"
        />
      </div>

      {report && (
        <div className="px-4 pb-4">
          <Report report={report} onClose={onCloseReport} />
        </div>
      )}
    </section>
  );
}

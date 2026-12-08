import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { rawSpokenWords } from '../core/scriptStructurer.js';

// Full Script Input: top of 5-Act Script & Pacing. Starts collapsed as a slim single-row bar
// so Act 1 stays high above the fold at 1024x904 and 1440px.
// Global Ctrl+V anywhere outside form fields stores the pasted script and updates counts immediately.

const WPM = 130;

export const formatRuntime = (words) => {
  const total = Math.round((words / WPM) * 60);
  return `~${Math.floor(total / 60)}m ${String(total % 60).padStart(2, '0')}s`;
};

const SEVERITY_STYLE = {
  error: 'border-[#FB7185]/40 bg-[#E11D48]/15 text-rose-200',
  warn: 'border-[#D4A359]/40 bg-[#D4A359]/10 text-[#D4A359]',
  info: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
};
const TYPE_LABEL = { canon: 'Canon', banned: 'Kata dilarang', stiff: 'Kaku' };

const Chevron = ({ open }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 text-zinc-400 vs-smooth ${open ? 'rotate-180' : ''}`}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);

function Badge({ children, tone = 'neutral', title }) {
  const tones = {
    neutral: 'border-white/[0.08] bg-[#18181D] text-zinc-200',
    amber: 'border-[#D4A359]/40 bg-[#D4A359]/10 text-[#D4A359]',
    busy: 'border-sky-500/35 bg-sky-500/10 text-sky-300',
  };
  return (
    <span title={title} className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-xs font-medium tabular-nums ${tones[tone]}`}>
      {children}
    </span>
  );
}

const QUOTA_BADGE = 'rounded border border-white/[0.12] bg-[#24242C] px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-zinc-200';

function Report({ report, onClose }) {
  const [showAll, setShowAll] = useState(false);
  const issues = report.issues;
  const shown = showAll ? issues : issues.slice(0, 8);
  const counts = { error: 0, warn: 0, info: 0 };
  issues.forEach((i) => counts[i.severity]++);

  const sourceLabel = report.manual
    ? 'Manual AI Bridge (0 kuota)'
    : report.smartLocal
      ? 'Smart Local Structurer (0 kuota)'
      : report.offline
        ? 'split lokal (tanpa AI)'
        : report.modelUsed
          ? `${report.modelUsed.replace(/^models\//, '')}${report.polish ? ' + Script Doctor' : ''}`
          : report.polish
            ? 'Gemini + AI Script Doctor'
            : 'Gemini';

  return (
    <div className="mt-3 rounded-lg border border-white/[0.06] bg-[#09090B] p-3.5" aria-label="Structure report">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-[#FAFAFA]">Hasil AI Auto Structure</h3>
        <span className="text-[13px] tabular-nums text-zinc-400">
          {report.lineCount} baris · {report.words} kata · {report.locked ? 'FASE = Act terkunci · ' : ''}{sourceLabel}
        </span>
        <button type="button" onClick={onClose} className="vs-spring ml-auto rounded-md px-2 py-1 text-[13px] text-zinc-400 hover:bg-[#18181D] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
          Tutup
        </button>
      </div>

      {report.warnings?.map((w) => (
        <p key={w} role="alert" className="mt-2.5 rounded-md border border-[#D4A359]/40 bg-[#D4A359]/10 px-3 py-2 text-[13px] text-[#D4A359]">
          {w}
        </p>
      ))}
      {report.error && <p className="mt-2.5 text-[13px] text-[#D4A359]">Gemini gagal: {report.error}</p>}

      <div className="mt-2.5 flex flex-wrap gap-1.5 text-[13px]">
        {report.phaseCounts.map((p) => (
          <span key={p.key} className="rounded-md border border-white/[0.08] bg-[#18181D] px-2 py-0.5 text-zinc-300">
            {p.title}: <span className="tabular-nums text-[#FAFAFA]">{p.lines}</span>
          </span>
        ))}
      </div>

      {issues.length === 0 ? (
        <p className="mt-2.5 text-sm text-[#34D399]">Lolos cek gaya dan canon. Tidak ada temuan.</p>
      ) : (
        <>
          <p className="mt-2.5 text-[13px] tabular-nums text-zinc-400">
            {counts.error} canon error · {counts.warn} kata dilarang · {counts.info} catatan gaya
          </p>
          <ul className="mt-2 space-y-1.5">
            {shown.map((i) => (
              <li key={i.id} className={`flex flex-wrap items-baseline gap-x-2 rounded-md border px-3 py-1.5 text-[13px] ${SEVERITY_STYLE[i.severity]}`}>
                <span className="font-semibold">{TYPE_LABEL[i.type]}</span>
                <span className="tabular-nums text-zinc-400">
                  {i.phaseTitle} · baris {i.lineNumber}
                </span>
                <span className="basis-full sm:basis-auto">{i.message}</span>
              </li>
            ))}
          </ul>
          {issues.length > 8 && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-[13px] font-medium text-[#F0789E] hover:text-[#F490B0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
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
  onSmartLocalStructure,
  onCopyPromptAndOpenBridge,
  onDismissFallback,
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
  fallback = null,
}) {
  const [status, setStatus] = useState('');
  const runAutoStructure = async () => {
    setStatus('');
    try {
      await onAutoStructure?.({ onStatusChange: setStatus });
    } finally {
      setStatus('');
    }
  };
  const showFallback = Boolean(fallback?.active) || (!bridgeOpen && (quotaHint || /quota|429|503|busy|cooling|server|timed out/i.test(report?.error || '')));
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
    <section aria-label="Full Script Input" className="min-w-0 rounded-xl border border-white/[0.06] bg-[#111114]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-controls={bodyId}
          className="vs-touch vs-spring flex min-w-0 items-center gap-1.5 rounded-lg px-1 py-0.5 text-left active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
        >
          <Chevron open={expanded} />
          <span className="whitespace-nowrap text-sm font-semibold text-[#FAFAFA]">Full Script Input</span>
          <span className="sr-only">{expanded ? 'Collapse' : 'Expand'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-1.5" aria-live="polite">
          <Badge title={`Kata diucapkan (tag [..] & (..) diabaikan) · estimasi pada ~${WPM} WPM`}>
            {words.toLocaleString()} kata · {formatRuntime(words)}
          </Badge>
          {scanning && <Badge tone="busy">Scan lore…</Badge>}
          {!scanning && loreCount > 0 && (
            <button type="button" onClick={onReviewLore} className="vs-spring rounded-full active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
              <Badge tone="amber" title="Lore baru terdeteksi. Klik untuk lihat.">
                {loreCount} lore baru
              </Badge>
            </button>
          )}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {hasText && (
            <button
              type="button"
              onClick={onClear}
              disabled={busy}
              className="vs-touch vs-spring whitespace-nowrap rounded-lg border border-white/[0.08] bg-[#18181D] px-2 py-1 text-xs font-medium text-zinc-200 hover:border-white/[0.14] hover:bg-[#202027] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onQuickSplit}
            disabled={!hasText || busy}
            title="Quick Split (0 Quota): local split, locks FASE/ACT headers 1:1 with no AI call."
            className="vs-touch vs-spring inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.08] bg-[#18181D] px-2.5 py-1 text-xs font-medium text-zinc-200 hover:border-white/[0.14] hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100 disabled:active:scale-100"
          >
            <span>Quick Split</span>
            <span className={QUOTA_BADGE}>0 quota</span>
          </button>
          <button
            type="button"
            onClick={onToggleBridge}
            aria-pressed={bridgeOpen}
            title="Manual AI Bridge (0 Quota): copy prompt to a free web chat and paste JSON back."
            className={`vs-touch vs-spring inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 ${
              bridgeOpen
                ? 'border-[#34D399]/50 bg-[#34D399]/12 text-[#34D399]'
                : 'border-white/[0.08] bg-[#18181D] text-zinc-200 hover:border-white/[0.14] hover:bg-[#202027] hover:text-[#FAFAFA]'
            }`}
          >
            <span>AI Bridge</span>
            <span className={bridgeOpen ? 'rounded border border-[#34D399]/35 bg-[#34D399]/15 px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#34D399]' : QUOTA_BADGE}>
              0 quota
            </span>
          </button>
          <button
            type="button"
            onClick={runAutoStructure}
            disabled={!hasText || busy}
            className="vs-touch vs-spring whitespace-nowrap rounded-lg bg-[#FAFAFA] px-3 py-1 text-xs font-semibold text-[#09090B] shadow-[0_1px_2px_rgba(0,0,0,0.35)] hover:bg-[#E4E4E7] active:bg-[#D4D4D8] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/70 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100 disabled:active:scale-100 sm:text-[13px]"
          >
            {busy ? busyText || 'Menyusun…' : 'AI Auto Structure'}
          </button>
        </div>
      </div>

      {(busy || status) && (
        <p role="status" aria-live="polite" className="border-t border-white/[0.06] px-3.5 py-2 text-[13px] text-sky-300">
          {status || busyText || 'Menyusun…'}
        </p>
      )}
      {showFallback && !busy && (
        <div
          role="region"
          aria-label="Zero Dead-End Fallback"
          data-testid="zero-dead-end-fallback"
          className="border-t border-[#F0789E]/25 bg-[#0D0D11] px-3.5 py-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#F4A5BE]">
                Cloud AI Sedang Penuh / Offline · Jalur Tanpa Buntu
              </p>
              <p className="mt-0.5 text-[13px] text-zinc-300">
                {fallback?.reason || report?.error || 'Semua model cloud mengembalikan 503 atau API key belum disetel.'} Pilih salah satu jalur instan di bawah:
              </p>
            </div>
            {onDismissFallback && (
              <button
                type="button"
                onClick={onDismissFallback}
                className="rounded-md px-2 py-0.5 text-xs text-zinc-500 hover:bg-[#18181D] hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
              >
                Tutup
              </button>
            )}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!hasText}
              onClick={onSmartLocalStructure || onQuickSplit}
              className="vs-touch vs-spring inline-flex items-center gap-1.5 rounded-lg bg-[#FAFAFA] px-3 py-1.5 text-xs font-semibold text-[#09090B] shadow-[0_1px_2px_rgba(0,0,0,0.35)] hover:bg-[#E4E4E7] active:bg-[#D4D4D8] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/70 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] sm:text-[13px]"
            >
              <span>Run Smart Local Structurer (0 Kuota)</span>
            </button>
            <button
              type="button"
              disabled={!hasText}
              onClick={onCopyPromptAndOpenBridge || onToggleBridge}
              className="vs-touch vs-spring inline-flex items-center gap-1.5 rounded-lg border border-white/[0.10] bg-[#18181D] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-white/[0.18] hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] sm:text-[13px]"
            >
              <span>Copy Prompt &amp; Open AI Bridge</span>
            </button>
          </div>
        </div>
      )}

      <div id={bodyId} hidden={!expanded} className="border-t border-white/[0.06] p-3.5">
        <label htmlFor={taId} className="mb-1.5 block text-[13px] font-medium text-zinc-300">
          Script lengkap. Tempel dengan Ctrl+V di mana saja di halaman ini.
        </label>
        <textarea
          id={taId}
          name="full-script-paste"
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          spellCheck={false}
          placeholder="Tempel seluruh script (12–14 menit, ~1.500–1.850 kata) di sini…"
          className="vs-script-text vs-smooth max-h-80 min-h-[10.5rem] w-full resize-y overflow-y-auto rounded-lg border border-white/[0.06] bg-[#18181D] px-3.5 py-2.5 text-[15px] leading-7 text-[#FAFAFA] placeholder:text-zinc-500 hover:border-white/[0.12] focus:border-[#F0789E]/50 focus:outline-none focus:ring-1 focus:ring-[#F0789E]/35"
        />
      </div>

      {report && (
        <div className="px-3.5 pb-3.5">
          <Report report={report} onClose={onCloseReport} />
        </div>
      )}
    </section>
  );
}

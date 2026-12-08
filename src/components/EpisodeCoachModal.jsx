import { useEffect, useMemo, useRef, useState } from 'react';
import { buildCoachReport, runAiCoach } from '../core/aiCoachEngine.js';
import { formatDuration } from '../core/retentionEngine.js';
import { BenchmarkSections } from './ContextSections.jsx';
import { BTN, BTN_AMBER, ModelBadge, Pill } from './ui.jsx';

const ACTION_BTN = 'active:scale-[0.97] transition-all duration-150';

const SEVERITY_TONE = {
  high: 'bad',
  medium: 'warn',
  low: 'idle',
  good: 'ok',
};

const ACTION_LABELS = {
  applyCut: 'Apply recommended cut',
  generateExpansions: 'AI Suggest Expansions',
  disableBlock: 'Disable expansion block',
  focusBlock: 'Inspect in 5-Act Script',
  generateThumbnail: 'Open Packaging & SEO',
  rebuildChapters: 'Rebuild YouTube Chapters',
};

export default function EpisodeCoachModal({
  open,
  onClose,
  episode,
  hasKey,
  busy,
  busyText,
  onAction,
  onMetricChange,
  notify,
}) {
  const [aiBusy, setAiBusy] = useState(false);
  const [aiStatus, setAiStatus] = useState('');
  const [aiAnalysis, setAiAnalysis] = useState(null);
  const closeRef = useRef(null);

  const report = useMemo(() => buildCoachReport(episode), [episode]);
  const hasSyncedData =
    episode.youtube.topComments.length > 0 ||
    episode.metrics.retentionCurve.length > 0 ||
    episode.metrics.averageViewPercentage !== null;

  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const counts = {
    high: report.items.filter((i) => i.severity === 'high').length,
    medium: report.items.filter((i) => i.severity === 'medium').length,
    low: report.items.filter((i) => i.severity === 'low').length,
  };

  const handleRunAi = async () => {
    if (!hasSyncedData) {
      notify?.('warn', 'Connect a published YouTube video in Episode Review first so AI Coach has comments or retention data.');
      return;
    }
    setAiBusy(true);
    setAiStatus('Preparing...');
    try {
      const { analysis } = await runAiCoach(episode, {
        onStatus: (s) => setAiStatus(s.message || 'Analyzing...'),
      });
      setAiAnalysis(analysis);
      if (analysis?.offline) {
        notify?.('warn', analysis.error ? `Offline fallback used: ${analysis.error}` : 'No Gemini key saved: offline summary shown.');
      } else {
        notify?.('ok', 'AI Coach analysis ready.');
      }
    } catch (e) {
      notify?.('error', e.message);
    } finally {
      setAiBusy(false);
      setAiStatus('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm transition-opacity duration-150"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="coach-modal-title"
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#27272a] bg-[#121215] shadow-2xl"
      >
        <div className="flex flex-wrap items-center gap-3 border-b border-[#27272a] px-5 py-4">
          <div className="min-w-0">
            <h2 id="coach-modal-title" className="text-lg font-semibold text-zinc-100">
              Episode Coach &amp; Pre-Publish Health
            </h2>
            <p className="truncate text-[13px] text-zinc-500">
              {episode.title || 'Untitled episode'} · Runtime {formatDuration(report.runtime.totalSeconds)} · Instant 0-quota audit
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRunAi}
              disabled={aiBusy || !hasSyncedData}
              title={
                !hasSyncedData
                  ? 'Connect a published YouTube video in Episode Review to enable AI Coach'
                  : hasKey
                    ? 'Run Gemini analysis on synced viewer comments and retention curve'
                    : 'No Gemini key saved: runs offline comment & retention summary'
              }
              className={`${BTN_AMBER} ${ACTION_BTN}`}
            >
              {aiBusy ? aiStatus || 'Analyzing...' : 'Run AI Coach'}
            </button>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close Episode Coach"
              className={`${BTN} ${ACTION_BTN}`}
            >
              Close
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-[#27272a] bg-[#09090b]/60 px-5 py-2.5 text-[13px]">
          <Pill tone={counts.high ? 'bad' : 'ok'}>{counts.high} High</Pill>
          <Pill tone={counts.medium ? 'warn' : 'idle'}>{counts.medium} Medium</Pill>
          <Pill tone="idle">{counts.low} Low</Pill>
          {!hasSyncedData && (
            <span className="ml-auto text-xs text-zinc-500">
              Tip: link a YouTube video in Episode Review to unlock retention &amp; AI Coach insights.
            </span>
          )}
        </div>

        <div className="grid flex-1 gap-4 overflow-y-auto p-5 lg:grid-cols-[1.45fr_1fr]">
          <div className="min-w-0 space-y-4">
            <ul className="space-y-2.5" aria-label="Coach findings">
              {report.items.map((it) => (
                <li
                  key={it.id}
                  className="rounded-xl border border-[#27272a] bg-[#09090b] p-3.5 transition-colors hover:border-zinc-700"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone={SEVERITY_TONE[it.severity] || 'idle'}>{it.severity.toUpperCase()}</Pill>
                    <span className="rounded-full border border-[#27272a] px-2 py-0.5 text-xs uppercase tracking-wide text-zinc-400">
                      {it.area}
                    </span>
                    <h3 className="text-sm font-semibold text-zinc-100">{it.title}</h3>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{it.detail}</p>
                  {it.action && (
                    <div className="mt-3">
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => onAction?.(it.action)}
                        className={`${it.severity === 'high' ? BTN_AMBER : BTN} ${ACTION_BTN}`}
                      >
                        {busy && it.action.type === 'generateExpansions'
                          ? busyText || 'Working...'
                          : ACTION_LABELS[it.action.type] || 'Fix now'}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>

            {aiAnalysis && (
              <section
                aria-label="AI Coach insights"
                className="space-y-3 rounded-xl border border-[#D4A359]/30 bg-[#D4A359]/5 p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#D4A359]">AI Comment &amp; Retention Coach</h3>
                  {aiAnalysis.offline ? (
                    <Pill tone="warn">Offline summary</Pill>
                  ) : (
                    <ModelBadge modelUsed={aiAnalysis.modelUsed} fellBack={aiAnalysis.fellBack} />
                  )}
                </div>

                {aiAnalysis.retentionInsights?.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Retention</h4>
                    <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-zinc-200">
                      {aiAnalysis.retentionInsights.map((line, idx) => (
                        <li key={idx}>{line}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {aiAnalysis.moodInsights?.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Audience Mood</h4>
                    <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-zinc-200">
                      {aiAnalysis.moodInsights.map((line, idx) => (
                        <li key={idx}>{line}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {aiAnalysis.topRequests?.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Top Viewer Requests</h4>
                    <ul className="mt-1 space-y-1 text-sm text-zinc-200">
                      {aiAnalysis.topRequests.map((req, idx) => (
                        <li key={idx} className="rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1.5">
                          <span className="font-medium text-zinc-100">{req.request}</span>
                          {req.mentions > 0 && <span className="ml-2 text-xs text-zinc-500">({req.mentions})</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {aiAnalysis.nextEpisodeIdeas?.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Next Episode Ideas</h4>
                    <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-zinc-200">
                      {aiAnalysis.nextEpisodeIdeas.map((idea, idx) => (
                        <li key={idx}>{idea}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}
          </div>

          <aside className="min-w-0 space-y-3" aria-label="ASMR benchmarks and manual metrics">
            <div className="overflow-hidden rounded-xl border border-[#27272a] bg-[#09090b]">
              <BenchmarkSections episode={episode} onMetricChange={onMetricChange} />
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

import { useMemo, useRef, useState } from 'react';
import { generateEpisodeReview } from '../core/geminiService.js';
import { buildLorePromptContext } from '../core/loreStore.js';
import { parseLooseJson } from '../core/releaseText.js';
import { analyzeRetention, formatDuration } from '../core/retentionEngine.js';
import { ACT_LABELS, HOOK_BENCHMARK_PERCENT, buildReviewPrompt, engagementRate, localAudit, normalizeReviewJson } from '../core/reviewEngine.js';
import ManualMetricFields from './ManualMetricFields.jsx';

// Episode Review (Episode Studio). Four blocks:
//   1 30s Hook Audit   2 Drop-Off Timeline   3 Manual YouTube Studio inputs   4 Comment Radar + 3 next-episode rules
// The numbers are audited locally (0 quota). One optional AI call (or a pasted answer from a free web chat) writes the diagnosis.

const CARD = 'rounded-xl border border-[#27272a] bg-[#121215]';
const BTN =
  'vs-touch inline-flex min-h-[2.25rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-sm font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';
const BTN_AMBER =
  'vs-touch inline-flex min-h-[2.25rem] items-center justify-center rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-60';
const TONES = {
  strong: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  ok: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
  weak: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
  unknown: 'border-zinc-700 bg-zinc-800/50 text-zinc-400',
};
const LABELS = { strong: 'On target', ok: 'Close', weak: 'Below target', unknown: 'No data' };

const STEPS = ['Reading video metrics & comments...', 'Rate-limit guard', 'Writing episode review...'];

function Block({ n, title, children, badge }) {
  return (
    <section aria-label={title} className={`${CARD} p-5`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-500/15 text-xs font-semibold text-amber-300">{n}</span>
        <h3 className="text-base font-semibold text-zinc-100">{title}</h3>
        {badge}
      </div>
      <div className="mt-3 space-y-3 text-sm">{children}</div>
    </section>
  );
}

const Badge = ({ tone }) => <span className={`ml-auto rounded-full border px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>{LABELS[tone]}</span>;

function Stat({ label, value, sub }) {
  return (
    <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums text-zinc-100">{value}</p>
      {sub && <p className="text-xs text-zinc-500">{sub}</p>}
    </div>
  );
}

const AiText = ({ text }) => (text ? <p className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2.5 leading-relaxed text-zinc-300">{text}</p> : null);

function ListBlock({ title, items }) {
  if (!items?.length) return null;
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</h4>
      <ul className="mt-1.5 space-y-1 text-zinc-300">
        {items.map((t, i) => (
          <li key={i} className="flex gap-2"><span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-amber-500" aria-hidden="true" /><span>{t}</span></li>
        ))}
      </ul>
    </div>
  );
}

function Stepper({ step, message }) {
  return (
    <div role="status" aria-live="polite" className={`${CARD} border-amber-500/30 p-4`}>
      <ol className="flex flex-wrap gap-2">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const state = n < step ? 'done' : n === step ? 'active' : 'todo';
          return (
            <li key={label} className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${state === 'active' ? 'border-amber-500/50 bg-amber-500/10 text-amber-300' : state === 'done' ? 'border-emerald-500/30 text-emerald-400' : 'border-[#27272a] text-zinc-600'}`}>
              <span className="tabular-nums">{n}/3</span>
              <span>{state === 'done' ? '✓' : state === 'active' ? '…' : ''}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-sm text-zinc-300">{message}</p>
    </div>
  );
}

/**
 * Props:
 *   episode, patch(fn), notify(kind, message)
 *   seriesContext, rulesBlock   text blocks added to the prompt
 *   hasKey                      at least one Gemini key saved
 *   onOpenAnalytics()           jump to the Channel Hub > Analytics view
 */
export default function EpisodeReviewPanel({ episode, patch, notify, seriesContext = '', rulesBlock = '', hasKey, onOpenAnalytics }) {
  const [step, setStep] = useState(0); // 0 = idle
  const [live, setLive] = useState('');
  const [paste, setPaste] = useState('');
  const runId = useRef(0);

  const audit = useMemo(() => localAudit(episode), [episode]);
  const retention = useMemo(() => analyzeRetention(episode), [episode]);
  const m = episode.metrics;
  const r = episode.review;
  const reviewed = Boolean(r.generatedAt);
  const connected = Boolean(episode.youtube.videoId);
  const canReview = audit.hasData || m.ctr !== null || m.impressions !== null;
  const eng = engagementRate(m);
  const running = step > 0;

  const setMetric = (key, value) => patch((e) => ({ ...e, metrics: { ...e.metrics, [key]: value } }));

  const promptText = () => buildReviewPrompt(episode, { loreText: buildLorePromptContext(), rulesBlock, seriesContext, includeSystem: true });

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(promptText());
      notify('ok', 'Prompt copied. Paste it into Gemini or Claude web chat, then paste the JSON answer below. 0 quota used.');
    } catch {
      notify('error', 'Could not copy automatically. Select the prompt text and copy it by hand.');
    }
  };

  const runReview = async () => {
    const id = ++runId.current;
    setStep(1);
    setLive('1/3 Reading video metrics & comments...');
    await new Promise((res) => setTimeout(res, 400));
    const onStatus = (s) => {
      if (id !== runId.current) return;
      if (s.type === 'wait') {
        setStep(2);
        setLive(`2/3 Rate-limit guard (waiting ${s.seconds}s)...`);
      } else if (s.type === 'send') {
        setStep(3);
        setLive('3/3 Writing episode review...');
      } else if (s.message) {
        setStep(2);
        setLive(`2/3 ${s.message}`);
      }
    };
    try {
      const out = await generateEpisodeReview({ episode, rulesBlock, seriesContext }, { onStatus });
      patch((e) => ({ ...e, review: out.review }));
      notify('ok', `Review ready.${out.fellBack ? ' A backup model answered.' : ''} Your 3 next-episode rules are saved.`);
    } catch (e) {
      notify('error', e.kind === 'quota' ? `${e.message} Use Copy Prompt (0 Quota) to run it in a free web chat.` : e.message);
    } finally {
      if (id === runId.current) {
        setStep(0);
        setLive('');
      }
    }
  };

  const applyPasted = () => {
    try {
      const json = parseLooseJson(paste);
      if (!json || typeof json !== 'object') throw new Error('No JSON found. Paste the whole answer from the web chat.');
      const review = normalizeReviewJson(json, { modelUsed: 'manual (web chat)' });
      patch((e) => ({ ...e, review }));
      setPaste('');
      notify('ok', 'Review applied. 0 API quota used.');
    } catch (e) {
      notify('error', e.message || 'That is not valid JSON.');
    }
  };

  const setRule = (i, text) => patch((e) => ({ ...e, review: { ...e.review, rules: Object.assign([...e.review.rules], { [i]: text }) } }));

  const actDrops = [1, 2, 3, 4, 5].map((act) => {
    const rows = retention.blocks.filter((b) => b.act === act);
    return { act, points: rows.reduce((s, b) => s + b.dropPoints, 0), has: rows.length > 0 };
  });
  const maxDrop = Math.max(1, ...actDrops.map((a) => a.points));

  return (
    <div className="space-y-4" aria-label="Episode Review">
      <div className={`${CARD} p-5`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-zinc-100">Episode Review</h2>
            <p className="mt-0.5 text-sm text-zinc-500">
              {connected ? 'Video connected. Numbers below are checked locally for free.' : 'No video connected yet.'} One AI request writes the diagnosis.
            </p>
          </div>
          {!connected && <button type="button" onClick={onOpenAnalytics} className={BTN}>Go to Analytics</button>}
          <button type="button" onClick={copyPrompt} disabled={!canReview} className={BTN}>Copy Prompt (0 Quota)</button>
          <button type="button" onClick={runReview} disabled={running || !canReview || !hasKey} title={!hasKey ? 'Add a Gemini key in Settings, or use Copy Prompt.' : undefined} className={BTN_AMBER}>
            {running ? 'Reviewing…' : reviewed ? 'Re-analyze' : 'Review Episode'}
          </button>
        </div>
        {!canReview && <p className="mt-3 text-sm text-amber-400">Connect a video in Analytics, or type CTR / Impressions below, to review this episode.</p>}
        {!hasKey && canReview && <p className="mt-3 text-xs text-zinc-500">No Gemini key saved. Use Copy Prompt (0 Quota) and paste the answer at the bottom.</p>}
      </div>

      {running && <Stepper step={step} message={live} />}

      <Block n={1} title="30s Hook Audit" badge={<Badge tone={audit.hook.status} />}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="Still watching at 30s" value={audit.hook.percent === null ? '—' : `${audit.hook.percent.toFixed(0)}%`} sub={`Target ${HOOK_BENCHMARK_PERCENT}%+ for ASMR roleplay`} />
          <Stat label="Engagement rate" value={eng === null ? '—' : `${eng.toFixed(2)}%`} sub="(likes + comments) / views" />
          <Stat label="Views" value={m.views === null ? '—' : m.views.toLocaleString()} />
        </div>
        <p className="text-zinc-400">{audit.hook.note}</p>
        <AiText text={r.hookAudit} />
      </Block>

      <Block n={2} title="Drop-Off Timeline Diagnosis">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="Avg view duration" value={m.averageViewDuration === null ? '—' : formatDuration(m.averageViewDuration)} />
          <Stat label="Video runtime" value={audit.duration.videoSec ? formatDuration(audit.duration.videoSec) : '—'} />
          <Stat label="Listeners stay" value={audit.duration.ratio === null ? '—' : `${(audit.duration.ratio * 100).toFixed(0)}%`} sub={audit.duration.leavingAt?.label} />
        </div>
        {actDrops.some((a) => a.has) ? (
          <ul className="space-y-1.5" aria-label="Audience lost per act">
            {actDrops.map((a) => (
              <li key={a.act} className="flex items-center gap-3 text-xs text-zinc-400">
                <span className="w-32 shrink-0">{ACT_LABELS[a.act - 1]}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-[#09090b]">
                  <span className={`block h-full rounded-full ${audit.weakestAct?.act === a.act ? 'bg-rose-400' : 'bg-amber-500/70'}`} style={{ width: `${a.has ? Math.max(3, (a.points / maxDrop) * 100) : 0}%` }} />
                </span>
                <span className="w-14 text-right tabular-nums">{a.has ? `−${a.points.toFixed(1)} pts` : '—'}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-zinc-600">No retention curve yet. YouTube can take 24 to 48 hours to report it.</p>
        )}
        <p className="text-zinc-400">{audit.duration.note}</p>
        <AiText text={r.dropOffDiagnosis} />
      </Block>

      <Block n={3} title="Manual YouTube Studio Inputs">
        <p className="text-zinc-500">YouTube does not share these with apps. Copy them from YouTube Studio so the review can judge your thumbnail and title too. Both are optional.</p>
        <ManualMetricFields metrics={m} resetKey={episode.id} idPrefix="review" onChange={setMetric} />
        <AiText text={r.packagingNote} />
      </Block>

      <Block n={4} title="Comment Radar & 3 Next-Episode Rules" badge={r.score !== null ? <span className="ml-auto rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-sm font-semibold tabular-nums text-amber-300">{r.score}/10</span> : null}>
        {!reviewed && <p className="text-zinc-600">Run Review Episode to see favorite moments, requests, audio feedback, an honest score and 3 rules for your next script.</p>}
        <ListBlock title="Favorite listener moments" items={r.favoriteMoments} />
        <ListBlock title="Sequel & trope requests" items={r.requests} />
        <ListBlock title="Audio feedback" items={r.audioFeedback} />
        {r.rules.length > 0 && (
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-amber-400">3 rules for the next episode</h4>
            <p className="text-xs text-zinc-500">Saved. They are added to future AI Auto Structure, Manual AI Bridge and Polish Phase prompts. Edit them if you disagree.</p>
            <ol className="mt-2 space-y-2">
              {r.rules.map((rule, i) => (
                <li key={i} className="flex gap-2">
                  <span className="mt-2 text-xs font-semibold tabular-nums text-amber-400">{i + 1}.</span>
                  <textarea value={rule} onChange={(e) => setRule(i, e.target.value)} rows={2} aria-label={`Rule ${i + 1}`} className="w-full resize-y rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-zinc-200 focus:border-amber-500/60 focus:outline-none" />
                </li>
              ))}
            </ol>
          </div>
        )}
        {reviewed && <p className="text-xs text-zinc-600">Reviewed {new Date(r.generatedAt).toLocaleString()}{r.modelUsed ? ` · ${r.modelUsed.replace('models/', '')}` : ''}</p>}
      </Block>

      <details className={`${CARD} p-5`}>
        <summary className="cursor-pointer text-sm font-medium text-zinc-300">Paste an AI answer from a free web chat (0 quota)</summary>
        <div className="mt-3 space-y-2">
          <p className="text-xs text-zinc-500">Copy Prompt (0 Quota), run it in Gemini or Claude web chat, paste the JSON answer here.</p>
          <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={5} placeholder='{ "hookAudit": "...", "rules": ["...", "...", "..."] }' aria-label="Pasted review JSON" className="w-full resize-y rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none" />
          <button type="button" onClick={applyPasted} disabled={!paste.trim()} className={BTN}>Apply review</button>
        </div>
      </details>
    </div>
  );
}

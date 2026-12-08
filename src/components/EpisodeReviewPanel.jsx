import { useMemo, useRef, useState } from 'react';
import { generateEpisodeReview } from '../core/geminiService.js';
import { buildLorePromptContext } from '../core/loreStore.js';
import { parseLooseJson } from '../core/releaseText.js';
import { analyzeRetention, formatDuration } from '../core/retentionEngine.js';
import { ACT_LABELS, HOOK_BENCHMARK_PERCENT, buildReviewPrompt, engagementRate, localAudit, normalizeReviewJson } from '../core/reviewEngine.js';
import { isPinnedFrom } from '../core/pinnedRules.js';
import { connectVideoToEpisode, sameTitle, unlinkVideoFromEpisode } from '../core/videoLink.js';
import { loadYouTubeCache } from '../core/storageAdapter.js';
import ManualMetricFields from './ManualMetricFields.jsx';
import { BTN, BTN_AMBER, CARD, GRID_65_35, INPUT, Panel, Pill, STICKY_COL, Stat } from './ui.jsx';

// Episode Studio > Episode Review, 65% / 35%, no duplicated inputs.
//   Left   Connect Published YouTube Video, Review Episode (+ live steps) / Copy Prompt, 4-block AI diagnosis, Pin Rules
//   Right  ASMR Roleplay Scorecard + the single manual YouTube Studio input card (CTR, Impressions)
// The numbers are audited locally (0 quota). One optional AI call (or a pasted answer from a free web chat) writes the diagnosis.

const TONES = {
  strong: ['ok', 'On target'],
  ok: ['warn', 'Close'],
  weak: ['bad', 'Below target'],
  unknown: ['idle', 'No data'],
};
const STEPS = ['Reading video metrics & comments...', 'Rate-limit guard', 'Writing episode review...'];
const AVG_VIEW_TARGET = 50;

function Block({ n, title, children, badge }) {
  return (
    <section aria-label={title} className={`${CARD} p-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#F0789E]/15 text-xs font-semibold text-[#F0789E]">{n}</span>
        <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
        {badge && <span className="ml-auto">{badge}</span>}
      </div>
      <div className="mt-2.5 space-y-2.5 text-sm">{children}</div>
    </section>
  );
}

const StatusPill = ({ tone }) => <Pill tone={TONES[tone][0]}>{TONES[tone][1]}</Pill>;
const AiText = ({ text }) => (text ? <p className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 leading-relaxed text-zinc-300">{text}</p> : null);

function ListBlock({ title, items }) {
  if (!items?.length) return null;
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</h4>
      <ul className="mt-1 space-y-1 text-zinc-300">
        {items.map((t, i) => <li key={i} className="flex gap-2"><span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[#D4A359]" aria-hidden="true" /><span>{t}</span></li>)}
      </ul>
    </div>
  );
}

// Live YouTube comments: shown the moment a video is connected. No AI call needed.
function LiveComments({ youtube, vault, videoTitle, episodeId }) {
  const list = youtube.topComments || [];
  if (!youtube.videoId) return <p className="text-zinc-500">Connect a published video above to see its top viewer comments here.</p>;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Live viewer comments</h4>
        <Pill tone={list.length ? 'ok' : 'idle'}>{list.length} synced</Pill>
        {youtube.syncedAt && <span className="text-[13px] text-zinc-600">as of {new Date(youtube.syncedAt).toLocaleDateString()}</span>}
      </div>
      {list.length === 0 ? (
        <p className="mt-1.5 text-zinc-600">No comments were returned for this video yet.</p>
      ) : (
        <ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto pr-1" aria-label="Top YouTube comments">
          {list.map((c, i) => (
            <li key={i} className="flex gap-3 rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="break-words text-zinc-200">{c.text}</p>
                {c.author && <p className="mt-0.5 text-xs text-zinc-500">{c.author}</p>}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1.5 self-start">
                <span className="rounded-full border border-[#27272a] px-2 py-0.5 text-xs tabular-nums text-zinc-400" title="Likes">♥ {c.likes}</span>
                {vault && (() => {
                  const idea = { videoId: youtube.videoId, episodeId, videoTitle, text: c.text, author: c.author, likes: c.likes, commentedAt: c.publishedAt };
                  const saved = vault.has(idea);
                  return (
                    <button type="button" disabled={saved} onClick={() => vault.onSave(idea)} className="rounded-md border border-[#27272a] px-2 py-0.5 text-xs font-medium text-[#D4A359] transition-colors hover:border-[#F0789E]/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:text-emerald-400 disabled:opacity-80">
                      {saved ? 'Saved ✓' : '+ Save to Idea Vault'}
                    </button>
                  );
                })()}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Stepper({ step, message }) {
  return (
    <div role="status" aria-live="polite" className={`${CARD} border-[#D4A359]/30 p-3`}>
      <ol className="flex flex-wrap gap-2">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const state = n < step ? 'done' : n === step ? 'active' : 'todo';
          return (
            <li key={label} title={label} className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[13px] ${state === 'active' ? 'border-[#D4A359]/50 bg-[#D4A359]/10 text-[#D4A359]' : state === 'done' ? 'border-emerald-500/30 text-emerald-400' : 'border-[#27272a] text-zinc-600'}`}>
              <span className="tabular-nums">{n}/3</span><span>{state === 'done' ? '✓' : state === 'active' ? '…' : ''}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-1.5 text-sm text-zinc-300">{message}</p>
    </div>
  );
}

// Connect Published YouTube Video: picks from the last Dashboard sync. Copies stats locally, 0 AI calls.
function ConnectVideo({ episode, episodes, patch, notify, onOpenAnalytics }) {
  const cache = useMemo(() => {
    const c = loadYouTubeCache();
    return c && Array.isArray(c.data?.videos) ? c : null;
  }, []);
  const videos = cache?.data.videos || [];
  const linked = episode.youtube.videoId;
  const guess = linked || videos.find((v) => episode.title && sameTitle(v.title, episode.title))?.id || videos[0]?.id || '';
  const [pick, setPick] = useState(guess);
  const owner = (id) => episodes.find((e) => e.youtube.videoId === id && e.id !== episode.id);
  const current = videos.find((v) => v.id === linked);

  const connect = () => {
    const v = videos.find((x) => x.id === pick);
    if (!v) return;
    patch((e) => connectVideoToEpisode(e, v, cache.data.syncedAt));
    notify('ok', `Stats, retention and ${v.topComments?.length || 0} top comments attached. 0 AI calls used.`);
  };

  return (
    <Panel title="Connect published YouTube video" hint="Attach this episode's live numbers in one click. Never calls Gemini.">
      {!videos.length ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-500">
          No synced videos yet. Sync your channel in Dashboard › Analytics first.
          <button type="button" onClick={onOpenAnalytics} className={BTN}>Go to Analytics</button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="video-pick" className="sr-only">YouTube video</label>
          <select id="video-pick" value={pick} onChange={(e) => setPick(e.target.value)} className={`${INPUT} min-w-0 flex-1`}>
            {videos.map((v) => {
              const o = owner(v.id);
              return <option key={v.id} value={v.id}>{v.title} · {new Date(v.publishedAt).toLocaleDateString()}{o ? ` (linked: ${o.title || 'untitled'})` : ''}</option>;
            })}
          </select>
          <button type="button" onClick={connect} disabled={!pick || (pick === linked && Boolean(current))} className={BTN}>{linked ? 'Refresh' : 'Connect Video'}</button>
          {linked && <button type="button" onClick={() => patch((e) => unlinkVideoFromEpisode(e))} className="text-[13px] text-zinc-500 underline-offset-2 hover:text-zinc-300 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">Unlink</button>}
        </div>
      )}
      {linked && <p className="mt-2 text-[13px] text-emerald-400">Connected ✓ {current ? current.title : `video ${linked}`}{episode.youtube.syncedAt ? ` · synced ${new Date(episode.youtube.syncedAt).toLocaleDateString()}` : ''}</p>}
    </Panel>
  );
}

function Bench({ label, target, yours, tone }) {
  return (
    <li className="rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-zinc-300">{label}</span>
        <StatusPill tone={tone} />
      </div>
      <p className="mt-1 text-[13px] text-zinc-500">Target <span className="font-semibold tabular-nums text-zinc-200">{target}</span> · Yours <span className="font-semibold tabular-nums text-zinc-100">{yours}</span></p>
    </li>
  );
}

const gapTone = (value, target) => (value === null ? 'unknown' : value >= target ? 'strong' : value >= target - 10 ? 'ok' : 'weak');

/**
 * Props: episode, episodes, patch(fn), notify(kind, message), seriesContext, rulesBlock, hasKey,
 *        pinned (global pinned rules or null), onPin(), onUnpin(), onOpenAnalytics()
 */
export default function EpisodeReviewPanel({ episode, episodes, patch, notify, seriesContext = '', rulesBlock = '', hasKey, pinned, onPin, onUnpin, onOpenAnalytics, vault }) {
  const [step, setStep] = useState(0); // 0 = idle
  const [live, setLive] = useState('');
  const [paste, setPaste] = useState('');
  const runId = useRef(0);

  const audit = useMemo(() => localAudit(episode), [episode]);
  const retention = useMemo(() => analyzeRetention(episode), [episode]);
  const m = episode.metrics;
  const r = episode.review;
  const reviewed = Boolean(r.generatedAt);
  const canReview = audit.hasData || m.ctr !== null || m.impressions !== null;
  const eng = engagementRate(m);
  const running = step > 0;
  const isPinned = isPinnedFrom(pinned, episode);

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
      notify('ok', `Review ready.${out.fellBack ? ' A backup model answered.' : ''} Pin the 3 rules to carry them into your next script.`);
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
      patch((e) => ({ ...e, review: normalizeReviewJson(json, { modelUsed: 'manual (web chat)' }) }));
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
    <div className={GRID_65_35} aria-label="Episode Review">
      <div className="min-w-0 space-y-3.5">
        <ConnectVideo key={episode.id} episode={episode} episodes={episodes} patch={patch} notify={notify} onOpenAnalytics={onOpenAnalytics} />

        <div className={`${CARD} p-4`}>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold text-zinc-100">AI diagnosis</h2>
              <p className="text-[13px] text-zinc-500">Numbers are checked locally for free. One AI request writes the diagnosis.</p>
            </div>
            <button type="button" onClick={copyPrompt} disabled={!canReview} className={BTN}>Copy Prompt (0 Quota)</button>
            <button type="button" onClick={runReview} disabled={running || !canReview || !hasKey} title={!hasKey ? 'Add a Gemini key in Settings, or use Copy Prompt.' : undefined} className={BTN_AMBER}>
              {running ? 'Reviewing…' : reviewed ? 'Re-analyze' : 'Review Episode'}
            </button>
          </div>
          {!canReview && <p className="mt-2 text-[13px] text-[#D4A359]">Connect a video above, or type CTR / Impressions on the right, to review this episode.</p>}
          {!hasKey && canReview && <p className="mt-2 text-[13px] text-zinc-500">No Gemini key saved. Use Copy Prompt (0 Quota) and paste the answer at the bottom.</p>}
        </div>

        {running && <Stepper step={step} message={live} />}

        <Block n={1} title="30s Hook Audit" badge={<StatusPill tone={audit.hook.status} />}>
          <p className="text-zinc-400">{audit.hook.note}</p>
          <AiText text={r.hookAudit} />
        </Block>

        <Block n={2} title="Drop-Off Timeline Diagnosis">
          <div className="grid grid-cols-3 gap-2.5">
            <Stat label="Avg view duration" value={m.averageViewDuration === null ? '—' : formatDuration(m.averageViewDuration)} />
            <Stat label="Video runtime" value={audit.duration.videoSec ? formatDuration(audit.duration.videoSec) : '—'} />
            <Stat label="Listeners stay" value={audit.duration.ratio === null ? '—' : `${(audit.duration.ratio * 100).toFixed(0)}%`} sub={audit.duration.leavingAt?.label} />
          </div>
          {actDrops.some((a) => a.has) ? (
            <ul className="space-y-1" aria-label="Audience lost per act">
              {actDrops.map((a) => (
                <li key={a.act} className="flex items-center gap-3 text-[13px] text-zinc-400">
                  <span className="w-28 shrink-0">{ACT_LABELS[a.act - 1]}</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#09090b]"><span className={`block h-full rounded-full ${audit.weakestAct?.act === a.act ? 'bg-rose-400' : 'bg-[#D4A359]/70'}`} style={{ width: `${a.has ? Math.max(3, (a.points / maxDrop) * 100) : 0}%` }} /></span>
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

        <Block n={3} title="Comment Radar" badge={r.score !== null ? <span className="rounded-full border border-[#D4A359]/30 bg-[#D4A359]/10 px-2 py-0.5 text-[13px] font-semibold tabular-nums text-[#D4A359]">{r.score}/10</span> : null}>
          <LiveComments youtube={episode.youtube} vault={vault} episodeId={episode.id} videoTitle={loadYouTubeCache()?.data?.videos?.find((v) => v.id === episode.youtube.videoId)?.title || episode.title} />
          {!reviewed && <p className="text-zinc-600">Run Review Episode to add the thematic summary, favorite moments, requests, audio feedback and an honest score on top of the live comments.</p>}
          <AiText text={r.packagingNote} />
          <ListBlock title="Favorite listener moments" items={r.favoriteMoments} />
          <ListBlock title="Sequel & trope requests" items={r.requests} />
          <ListBlock title="Audio feedback" items={r.audioFeedback} />
          {reviewed && <p className="text-[13px] text-zinc-600">Reviewed {new Date(r.generatedAt).toLocaleString()}{r.modelUsed ? ` · ${r.modelUsed.replace('models/', '')}` : ''}</p>}
        </Block>

        <Block
          n={4}
          title="3 Next-Episode Rules"
          badge={<button type="button" onClick={isPinned ? onUnpin : onPin} disabled={!r.rules.length} className={isPinned ? BTN : BTN_AMBER}>{isPinned ? 'Pinned ✓ Unpin' : 'Pin Rules to Next Episode'}</button>}
        >
          {r.rules.length === 0 ? (
            <p className="text-zinc-600">Run Review Episode to get 3 rules for your next script.</p>
          ) : (
            <>
              <p className="text-[13px] text-zinc-500">Pinning saves them in the studio. Every new or next script (AI Auto Structure, Manual AI Bridge, Polish Phase) receives them automatically. Edit them if you disagree.</p>
              <ol className="space-y-1.5">
                {r.rules.map((rule, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-1.5 text-[13px] font-semibold tabular-nums text-[#D4A359]">{i + 1}.</span>
                    <textarea id={`review-rule-${i + 1}`} name={`review-rule-${i + 1}`} value={rule} onChange={(e) => setRule(i, e.target.value)} rows={2} aria-label={`Rule ${i + 1}`} className={`${INPUT} resize-y`} />
                  </li>
                ))}
              </ol>
              {pinned && !isPinned && pinned.episodeId === episode.id && <p className="text-[13px] text-[#D4A359]">Rules changed since pinning. Pin again to update.</p>}
            </>
          )}
        </Block>

        <details className={`${CARD} p-4`}>
          <summary className="cursor-pointer text-sm font-medium text-zinc-300">Paste an AI answer from a free web chat (0 quota)</summary>
          <div className="mt-2.5 space-y-2">
            <p className="text-[13px] text-zinc-500">Copy Prompt (0 Quota), run it in Gemini or Claude web chat, paste the JSON answer here.</p>
            <textarea id="review-paste-json" name="review-paste-json" value={paste} onChange={(e) => setPaste(e.target.value)} rows={4} placeholder='{ "hookAudit": "...", "rules": ["...", "...", "..."] }' aria-label="Pasted review JSON" className={`${INPUT} resize-y font-mono text-[13px]`} />
            <button type="button" onClick={applyPasted} disabled={!paste.trim()} className={BTN}>Apply review</button>
          </div>
        </details>
      </div>

      <aside className={STICKY_COL} aria-label="Scorecard and manual inputs">
        <Panel title="ASMR Roleplay Scorecard" hint="Benchmarks for voice-acted M4F roleplay">
          <ul className="space-y-2">
            <Bench label="Still watching at 30s" target={`${HOOK_BENCHMARK_PERCENT}%+`} yours={audit.hook.percent === null ? '—' : `${audit.hook.percent.toFixed(0)}%`} tone={audit.hook.status} />
            <Bench label="Average view percentage" target={`${AVG_VIEW_TARGET}%+`} yours={m.averageViewPercentage === null ? '—' : `${m.averageViewPercentage.toFixed(0)}%`} tone={gapTone(m.averageViewPercentage, AVG_VIEW_TARGET)} />
          </ul>
          <div className="mt-2.5 rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2">
            <div className="flex items-baseline justify-between"><span className="text-sm text-zinc-300">Engagement rate</span><span className="text-lg font-semibold tabular-nums text-zinc-100">{eng === null ? '—' : `${eng.toFixed(2)}%`}</span></div>
            <p className="font-mono text-xs text-zinc-500">(likes + comments) ÷ views × 100</p>
            <p className="mt-1 text-[13px] text-zinc-500">{m.views === null ? 'Connect a video to see views.' : `${m.views.toLocaleString()} views`}</p>
          </div>
        </Panel>

        <Panel title="YouTube Studio inputs" hint="YouTube does not share these with apps. Copy them from Studio. Both optional.">
          <ManualMetricFields metrics={m} resetKey={episode.id} idPrefix="review" onChange={setMetric} />
          <p className="mt-2 text-[13px] text-zinc-500">CTR target 5%+. Under 2% is weak.</p>
        </Panel>
      </aside>
    </div>
  );
}

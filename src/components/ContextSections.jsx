import { useMemo } from 'react';
import { PRONOUN_REGISTERS, normalizePhases, phasesFromBlocks } from '../core/schema.js';
import { checkScriptCompliance, withPhaseTitles } from '../core/scriptStructurer.js';
import { loadDiscoveredLore } from '../core/loreStore.js';
import { loadLoreRules } from '../core/storageAdapter.js';
import { HOOK_BENCHMARK_PERCENT, engagementRate, localAudit } from '../core/reviewEngine.js';
import { PanelSection } from './AppShell.jsx';
import ManualMetricFields from './ManualMetricFields.jsx';

// Sections of the right context panel, per view. Pure display plus small edits, no AI calls.

const DOT = { error: 'bg-rose-400', warn: 'bg-amber-400', info: 'bg-zinc-500' };

/** Active Lore & Pronoun Rules (5-Act Script & Pacing). */
export function LorePronounSection({ pronounRegister, onPronounChange }) {
  const rules = useMemo(() => loadLoreRules(), []);
  const discovered = useMemo(() => loadDiscoveredLore(), []);
  const active = rules.filter((r) => r.enabled !== false);
  return (
    <PanelSection title="Active Lore & Pronoun Rules">
      <label htmlFor="ctx-pronoun-register" className="block text-[13px] text-zinc-400">
        Pronouns
        <select id="ctx-pronoun-register" name="ctx-pronoun-register" value={pronounRegister} onChange={(e) => onPronounChange(e.target.value)} className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#18181D] px-2 py-1.5 text-sm text-[#FAFAFA] focus:border-[#F5A6BA]/50 focus:outline-none">
          {PRONOUN_REGISTERS.map((p) => <option key={p} value={p}>{p}</option>)}
          {!PRONOUN_REGISTERS.includes(pronounRegister) && <option value={pronounRegister}>{pronounRegister}</option>}
        </select>
      </label>
      <p className="mt-3 text-[13px] text-zinc-500">{active.length} canon {active.length === 1 ? 'rule' : 'rules'}{discovered.length ? ` + ${discovered.length} discovered` : ''} go into every AI prompt.</p>
      <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto text-[13px] text-zinc-400">
        {active.slice(0, 12).map((r) => (
          <li key={r.id || r.text} className="flex gap-1.5"><span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-500" aria-hidden="true" /><span>{r.text}</span></li>
        ))}
        {active.length > 12 && <li className="text-zinc-600">+ {active.length - 12} more in Dashboard › Lore</li>}
        {!active.length && <li className="text-zinc-600">No canon rules set. Add them in Dashboard › Lore.</li>}
      </ul>
    </PanelSection>
  );
}

/** Style / Canon Audit Flags. Live check of the current phases, plus any extra flags the AI returned. */
export function AuditFlagsSection({ episode, extraIssues = [] }) {
  const flags = useMemo(() => {
    const live = checkScriptCompliance(withPhaseTitles(normalizePhases(phasesFromBlocks(episode.blocks, episode.phases))), { pronounRegister: episode.pronounRegister });
    const seen = new Set(live.map((i) => `${i.phaseKey}|${i.lineNumber}|${String(i.match).toLowerCase()}`));
    const extra = extraIssues.filter((i) => !seen.has(`${i.phaseKey}|${i.lineNumber}|${String(i.match).toLowerCase()}`));
    return [...live, ...extra];
  }, [episode.blocks, episode.phases, episode.pronounRegister, extraIssues]);
  const hasScript = episode.blocks.length > 0;
  const errors = flags.filter((f) => f.severity === 'error').length;
  return (
    <PanelSection title="Style & Canon Audit" action={flags.length ? <span className={`rounded-full border px-2 py-0.5 text-xs ${errors ? 'border-rose-500/30 text-rose-400' : 'border-amber-500/30 text-amber-400'}`}>{flags.length} {flags.length === 1 ? 'flag' : 'flags'}</span> : null}>
      {!hasScript ? (
        <p className="text-[13px] text-zinc-600">Write or structure a script to run the audit.</p>
      ) : !flags.length ? (
        <p className="text-[13px] text-emerald-400">No style or canon problems found.</p>
      ) : (
        <ul className="max-h-64 space-y-2 overflow-y-auto">
          {flags.map((f) => (
            <li key={f.id} className="flex gap-2 text-[13px]">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[f.severity] || DOT.info}`} aria-hidden="true" />
              <span>
                <span className="text-zinc-500">{f.phaseTitle} · line {f.lineNumber}</span>
                <span className="block text-zinc-300">{f.message}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </PanelSection>
  );
}

const bench = (label, target, note) => (
  <li className="flex items-baseline justify-between gap-3 text-[13px]">
    <span className="text-zinc-400">{label}</span>
    <span className="text-right"><span className="font-semibold tabular-nums text-zinc-100">{target}</span>{note && <span className="block text-zinc-600">{note}</span>}</span>
  </li>
);

/** ASMR Roleplay Retention Benchmarks + quick Manual Studio Metrics (Episode Review). */
export function BenchmarkSections({ episode, onMetricChange }) {
  const m = episode.metrics;
  const audit = localAudit(episode);
  const eng = engagementRate(m);
  return (
    <>
      <PanelSection title="ASMR Roleplay Benchmarks">
        <ul className="space-y-2.5">
          {bench('Still watching at 30s', `${HOOK_BENCHMARK_PERCENT}%+`, audit.hook.percent === null ? 'Yours: no data' : `Yours: ${audit.hook.percent.toFixed(0)}%`)}
          {bench('Average view percentage', '50%+', m.averageViewPercentage === null ? 'Under 30% is weak' : `Yours: ${m.averageViewPercentage.toFixed(0)}%`)}
          {bench('CTR', '5%+', m.ctr === null ? 'Under 2% is weak' : `Yours: ${m.ctr}%`)}
        </ul>
        <div className="mt-3 rounded-lg border border-[#27272a] bg-[#09090b] p-2.5">
          <p className="text-[13px] font-medium text-zinc-300">Engagement rate</p>
          <p className="mt-0.5 font-mono text-xs text-zinc-400">(likes + comments) ÷ views × 100</p>
          <p className="mt-1 text-sm font-semibold tabular-nums text-zinc-100">{eng === null ? '—' : `${eng.toFixed(2)}%`}</p>
        </div>
      </PanelSection>
      <PanelSection title="Manual Studio Metrics">
        <p className="mb-2 text-[13px] text-zinc-500">Copy from YouTube Studio. Optional.</p>
        <ManualMetricFields metrics={m} resetKey={episode.id} idPrefix="panel" onChange={onMetricChange} />
      </PanelSection>
    </>
  );
}

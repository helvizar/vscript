import { useId, useMemo } from 'react';
import { PRONOUN_REGISTERS } from '../core/schema.js';
import { formatDuration } from '../core/retentionEngine.js';
import { analyzeScript } from '../core/scriptHud.js';
import FreshnessCheck from './FreshnessCheck.jsx';
import { BTN_SMALL, Dot, Panel, Stat } from './ui.jsx';

// Live Script HUD (right column, 5-Act Script & Pacing). Pure display, no AI call.
// Dio canon summary is a 1-line collapsible <details> so Quick Cue Toolbar stays 100% above the fold at 1024x904.

function Check({ tone, label, value, detail }) {
  return (
    <li className="flex items-start gap-2 text-[13px]">
      <span className="mt-1.5"><Dot tone={tone} /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-zinc-300">{label}</span>
          <span className="shrink-0 font-semibold tabular-nums text-[#FAFAFA]">{value}</span>
        </span>
        {detail && <span className="block truncate text-xs text-zinc-400">{detail}</span>}
      </span>
    </li>
  );
}

export default function ScriptHud({ episode, episodes = [], extraIssues = [], onPronounChange, onOpenAudit, onOpenLore }) {
  const selectId = useId();
  const a = useMemo(() => analyzeScript(episode, extraIssues), [episode, extraIssues]);
  const has = episode.blocks.length > 0;
  const gap = a.seconds - 600;
  const sample = (list) => list.slice(0, 3).map((f) => `${f.phaseTitle} L${f.lineNumber}: ${f.match}`).join(' · ');
  const reg = episode.pronounRegister;
  const p = a.pronoun;
  const totalFlags = a.stiff.length + a.banned.length + p.mismatches + a.canon.length;

  return (
    <Panel
      title="Live Script HUD"
      className="!p-3.5"
      action={
        <select
          id={selectId}
          name="hud-pronoun-register"
          value={reg}
          onChange={(e) => onPronounChange(e.target.value)}
          aria-label="Pronoun register"
          className="vs-smooth min-w-0 max-w-full rounded-lg border border-white/[0.08] bg-[#18181D] px-2 py-1 text-xs text-[#FAFAFA] hover:border-white/[0.14] hover:bg-[#202027] focus:border-[#F5A6BA]/50 focus:outline-none xl:text-[13px]"
        >
          {PRONOUN_REGISTERS.map((r) => <option key={r} value={r}>{r}</option>)}
          {!PRONOUN_REGISTERS.includes(reg) && <option value={reg}>{reg}</option>}
        </select>
      }
    >
      <div className="grid grid-cols-2 gap-2">
        <Stat label="Spoken words" value={a.words.toLocaleString()} />
        <Stat label="Est. duration" value={formatDuration(a.seconds)} sub={has ? (gap >= 0 ? `+${formatDuration(gap)} over 10:00` : `${formatDuration(-gap)} short of 10:00`) : 'No script yet'} />
      </div>
      {!has ? (
        <p className="mt-2.5 text-xs text-zinc-400">Write or structure a script to run live style and canon checks.</p>
      ) : (
        <ul className="mt-2.5 space-y-1.5" aria-label="Script checks">
          <Check tone={a.stiff.length ? 'warn' : 'ok'} label={'Stiff "tidak" (use ga / ngga)'} value={a.stiff.length} detail={a.stiff.length ? sample(a.stiff) : /saya|anda/i.test(reg) ? 'Formal register: allowed' : undefined} />
          <Check tone={a.banned.length ? 'warn' : 'ok'} label="Banned poetic words" value={a.banned.length} detail={a.banned.length ? sample(a.banned) : undefined} />
          <Check tone={p.mismatches ? 'warn' : 'ok'} label={`Pronouns (${reg})`} value={p.mismatches ? `${p.mismatches} off` : 'Consistent'} detail={p.mismatches ? `casual ${p.counts.casual} · gue/lu ${p.counts.street} · saya/anda ${p.counts.formal}` : undefined} />
          <Check tone={a.canon.length ? 'bad' : 'ok'} label="Canon (ear jewelry, moles, singing)" value={a.canon.length} detail={a.canon.length ? sample(a.canon) : undefined} />
        </ul>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {has && onOpenAudit && (
          <button
            type="button"
            onClick={onOpenAudit}
            className={`${BTN_SMALL} !px-2 !py-0.5 !text-xs ${totalFlags ? '!border-amber-500/40 !text-amber-300 hover:!bg-amber-500/10' : ''}`}
          >
            View all flags{totalFlags > 0 ? ` (${totalFlags})` : ''}
          </button>
        )}
        {onOpenLore && (
          <button
            type="button"
            onClick={onOpenLore}
            className={`${BTN_SMALL} !px-2 !py-0.5 !text-xs`}
          >
            Lore &amp; Visual Prompt
          </button>
        )}
      </div>
      <FreshnessCheck episode={episode} episodes={episodes} />
      <details className="group mt-2.5 border-t border-white/[0.06] pt-2">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-md py-0.5 text-xs font-medium text-zinc-300 hover:text-[#FAFAFA] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A6BA]/60">
          <span>Dio Canon Summary</span>
          <span className="text-zinc-400 vs-smooth group-open:rotate-180" aria-hidden="true">▾</span>
        </summary>
        <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
          Single tiny black dot ear stud, thin silver chain, minimalist silver rings. No dangling or hoop earrings, no moles. Birthday 24 Dec, tear allergy, never sings.
        </p>
      </details>
    </Panel>
  );
}

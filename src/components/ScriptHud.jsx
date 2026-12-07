import { useMemo } from 'react';
import { PRONOUN_REGISTERS } from '../core/schema.js';
import { formatDuration } from '../core/retentionEngine.js';
import { analyzeScript } from '../core/scriptHud.js';
import FreshnessCheck from './FreshnessCheck.jsx';
import { BTN_SMALL, Dot, Panel, Stat } from './ui.jsx';

// Live Script HUD (right column, 5-Act Script & Pacing). Pure display, no AI call.
// Props: episode, episodes (all saved episodes, for the Freshness Check), extraIssues (flags returned by AI Auto Structure), onPronounChange(register), onOpenAudit(), onOpenLore()

function Check({ tone, label, value, detail }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      <span className="mt-1.5"><Dot tone={tone} /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-zinc-300">{label}</span>
          <span className="shrink-0 font-semibold tabular-nums text-zinc-100">{value}</span>
        </span>
        {detail && <span className="block truncate text-xs text-zinc-500">{detail}</span>}
      </span>
    </li>
  );
}

export default function ScriptHud({ episode, episodes = [], extraIssues = [], onPronounChange, onOpenAudit, onOpenLore }) {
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
      action={
        <select value={reg} onChange={(e) => onPronounChange(e.target.value)} aria-label="Pronoun register" className="min-w-0 max-w-full rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-1 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none xl:text-[13px]">
          {PRONOUN_REGISTERS.map((r) => <option key={r} value={r}>{r}</option>)}
          {!PRONOUN_REGISTERS.includes(reg) && <option value={reg}>{reg}</option>}
        </select>
      }
    >
      <div className="grid grid-cols-2 gap-2.5">
        <Stat label="Spoken words" value={a.words.toLocaleString()} />
        <Stat label="Est. duration" value={formatDuration(a.seconds)} sub={has ? (gap >= 0 ? `+${formatDuration(gap)} over 10:00` : `${formatDuration(-gap)} short of 10:00`) : 'No script yet'} />
      </div>
      {!has ? (
        <p className="mt-3 text-[13px] text-zinc-600">Write or structure a script to run the checks.</p>
      ) : (
        <ul className="mt-3 space-y-2" aria-label="Script checks">
          <Check tone={a.stiff.length ? 'warn' : 'ok'} label={'Stiff "tidak" (use ga / ngga)'} value={a.stiff.length} detail={a.stiff.length ? sample(a.stiff) : /saya|anda/i.test(reg) ? 'Formal register: allowed' : undefined} />
          <Check tone={a.banned.length ? 'warn' : 'ok'} label="Banned poetic words" value={a.banned.length} detail={a.banned.length ? sample(a.banned) : undefined} />
          <Check tone={p.mismatches ? 'warn' : 'ok'} label={`Pronouns (${reg})`} value={p.mismatches ? `${p.mismatches} off` : 'Consistent'} detail={p.mismatches ? `casual ${p.counts.casual} · gue/lu ${p.counts.street} · saya/anda ${p.counts.formal}` : undefined} />
          <Check tone={a.canon.length ? 'bad' : 'ok'} label="Canon (ear jewelry, moles, singing)" value={a.canon.length} detail={a.canon.length ? sample(a.canon) : undefined} />
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {has && onOpenAudit && (
          <button
            type="button"
            onClick={onOpenAudit}
            className={`${BTN_SMALL} active:scale-[0.97] transition-all duration-150 ${totalFlags ? '!border-amber-500/40 !text-amber-300 hover:!bg-amber-500/10' : ''}`}
          >
            View all flags{totalFlags > 0 ? ` (${totalFlags})` : ''}
          </button>
        )}
        {onOpenLore && (
          <button
            type="button"
            onClick={onOpenLore}
            className={`${BTN_SMALL} active:scale-[0.97] transition-all duration-150`}
          >
            Lore &amp; Visual Prompt
          </button>
        )}
      </div>
      <FreshnessCheck episode={episode} episodes={episodes} />
      <p className="mt-3 border-t border-[#27272a] pt-2.5 text-[13px] leading-relaxed text-zinc-500">
        Dio canon: single tiny black dot ear stud, thin silver chain, minimalist silver rings. No dangling or hoop earrings, no moles. Birthday 24 Dec, tear allergy, never sings.
      </p>
    </Panel>
  );
}

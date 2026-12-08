import { useId, useMemo } from 'react';
import { PRONOUN_REGISTERS } from '../core/schema.js';
import { formatDuration } from '../core/retentionEngine.js';
import { analyzeScript, canAutoFixRetention, diagnoseRetention } from '../core/scriptHud.js';
import { loadYouTubeCache } from '../core/storageAdapter.js';
import FreshnessCheck from './FreshnessCheck.jsx';
import { BTN_SMALL, Dot, Panel, Stat } from './ui.jsx';

// Live Script HUD (right column, 5-Act Script & Pacing). Pure display + 1-click 0-quota Auto-Fix Retention.
// Dio canon summary is a 1-line collapsible <details> so Quick Cue Toolbar stays 100% above the fold at 1024x904.

const RETENTION_PILL = {
  strong: 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]',
  watch: 'border-[#F0789E]/30 bg-[#F0789E]/10 text-[#F4A5BE]',
  risk: 'border-[#FB7185]/40 bg-[#E11D48]/15 text-[#FB7185]',
};
const RETENTION_LABEL = { strong: 'Strong', watch: 'Watch', risk: 'Risk' };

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

export default function ScriptHud({
  episode,
  episodes = [],
  extraIssues = [],
  rawScriptText = '',
  preferRaw = false,
  onPronounChange,
  onOpenAudit,
  onOpenLore,
  onAutoFixRetention,
  canUndoRetention = false,
  onUndoRetention,
}) {
  const selectId = useId();
  const a = useMemo(() => analyzeScript(episode, extraIssues), [episode, extraIssues]);
  const ytVideos = useMemo(() => loadYouTubeCache()?.data?.videos || [], []);
  const retention = useMemo(
    () => diagnoseRetention(episode, { rawText: rawScriptText, preferRaw, ytVideos }),
    [episode, rawScriptText, preferRaw, ytVideos]
  );
  const fixable = canAutoFixRetention(retention);
  const has = episode.blocks.length > 0;
  const gap = a.seconds - 600;
  const sample = (list) => list.slice(0, 3).map((f) => `${f.phaseTitle} L${f.lineNumber}: ${f.match}`).join(' · ');
  const reg = episode.pronounRegister;
  const p = a.pronoun;
  const totalFlags = a.stiff.length + a.banned.length + p.mismatches + a.canon.length + retention.findings.length;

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
          className="vs-smooth min-w-0 max-w-full rounded-lg border border-white/[0.08] bg-[#18181D] px-2 py-1 text-xs text-[#FAFAFA] hover:border-white/[0.14] hover:bg-[#202027] focus:border-[#F0789E]/50 focus:outline-none xl:text-[13px]"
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

      <section aria-label="AVD Retention Diagnostics" className="mt-2.5 rounded-lg border border-white/[0.06] bg-[#0D0D11] p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-xs font-semibold text-[#FAFAFA]">Retention Diagnostics</span>
            {retention.source === 'raw' ? (
              <span className="rounded border border-white/[0.10] bg-white/[0.05] px-1.5 py-px text-[10px] font-medium text-zinc-300">
                Raw
              </span>
            ) : (retention.source === 'blocks' || retention.source === 'phases') && retention.hasScript ? (
              <span className="rounded border border-[#F0789E]/25 bg-[#F0789E]/10 px-1.5 py-px text-[10px] font-medium text-[#F4A5BE]">
                5-Act
              </span>
            ) : null}
          </div>
          {retention.hasScript ? (
            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${RETENTION_PILL[retention.status]}`}>
              {retention.score}/100 · {RETENTION_LABEL[retention.status]}
            </span>
          ) : (
            <span className="shrink-0 text-[11px] text-zinc-500">0 quota</span>
          )}
        </div>

        {!retention.hasScript ? (
          <p className="mt-1 text-xs text-zinc-400">Tempel atau tulis naskah untuk audit Hook, Monotony &amp; Pacing secara lokal.</p>
        ) : retention.findings.length === 0 ? (
          <p className="mt-1 text-xs text-[#34D399]">Hook 0–30d, variasi cue, dan proporsi Act terlihat sehat.</p>
        ) : (
          <ul className="mt-1.5 space-y-1" aria-label="Retention warnings">
            {retention.findings.slice(0, 2).map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={onOpenAudit}
                  className="vs-smooth flex w-full items-start gap-1.5 rounded-md border border-white/[0.06] bg-[#141419] px-2 py-1 text-left text-xs hover:border-[#F0789E]/35 hover:bg-[#18181D] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
                >
                  <span
                    className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${f.severity === 'high' ? 'bg-[#FB7185]' : 'bg-[#F0789E]'}`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-[#FAFAFA]">{f.title}</span>
                    <span className="block truncate text-[11px] text-zinc-400">{f.detail}</span>
                  </span>
                </button>
              </li>
            ))}
            {retention.findings.length > 2 && onOpenAudit && (
              <li>
                <button
                  type="button"
                  onClick={onOpenAudit}
                  className="text-[11.5px] font-medium text-[#F4A5BE] hover:text-[#F0789E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
                >
                  +{retention.findings.length - 2} peringatan retensi lainnya → Buka detail
                </button>
              </li>
            )}
          </ul>
        )}

        {((fixable && onAutoFixRetention) || (canUndoRetention && onUndoRetention)) && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {fixable && onAutoFixRetention && (
              <button
                type="button"
                onClick={onAutoFixRetention}
                data-testid="auto-fix-retention-btn"
                title="Sisipkan jeda [PAUSE] & variasi cue vokal secara otonom pada blok monoton (0 kuota API, 100% dialog asli terjaga)"
                className="vs-spring inline-flex items-center gap-1.5 rounded-md bg-[#FAFAFA] px-2.5 py-1 text-[11.5px] font-semibold text-[#09090B] shadow-[0_1px_2px_rgba(0,0,0,0.35)] hover:bg-[#E4E4E7] active:bg-[#D4D4D8] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/70"
              >
                <span>Auto-Fix Retention</span>
                <span className="rounded bg-[#09090B]/10 px-1 py-px text-[10px] font-medium text-zinc-800">0 quota</span>
              </button>
            )}
            {canUndoRetention && onUndoRetention && (
              <button
                type="button"
                onClick={onUndoRetention}
                data-testid="undo-auto-fix-retention-btn"
                className="vs-spring rounded-md border border-white/[0.10] bg-[#18181D] px-2 py-1 text-[11.5px] font-medium text-zinc-300 hover:border-white/[0.16] hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
              >
                Undo Auto-Fix
              </button>
            )}
          </div>
        )}

        <p className="mt-1.5 whitespace-normal text-[11px] leading-snug text-zinc-500">
          <span className={retention.ytOverlay.connected ? 'font-medium text-[#F4A5BE]' : 'text-zinc-400'}>
            {retention.ytOverlay.connected ? `YT Overlay (${retention.ytOverlay.videoCount}): ` : 'YT Overlay: '}
          </span>
          {retention.ytOverlay.message}
        </p>
      </section>

      {!has ? (
        <p className="mt-2 text-xs text-zinc-400">Structure script ke 5 Act untuk cek gaya &amp; canon baris per baris.</p>
      ) : (
        <ul className="mt-2 space-y-1.5" aria-label="Script checks">
          <Check tone={a.stiff.length ? 'warn' : 'ok'} label={'Stiff "tidak" (use ga / ngga)'} value={a.stiff.length} detail={a.stiff.length ? sample(a.stiff) : /saya|anda/i.test(reg) ? 'Formal register: allowed' : undefined} />
          <Check tone={a.banned.length ? 'warn' : 'ok'} label="Banned poetic words" value={a.banned.length} detail={a.banned.length ? sample(a.banned) : undefined} />
          <Check tone={p.mismatches ? 'warn' : 'ok'} label={`Pronouns (${reg})`} value={p.mismatches ? `${p.mismatches} off` : 'Consistent'} detail={p.mismatches ? `casual ${p.counts.casual} · gue/lu ${p.counts.street} · saya/anda ${p.counts.formal}` : undefined} />
          <Check tone={a.canon.length ? 'bad' : 'ok'} label="Canon (ear jewelry, moles, singing)" value={a.canon.length} detail={a.canon.length ? sample(a.canon) : undefined} />
        </ul>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {(has || retention.hasScript) && onOpenAudit && (
          <button
            type="button"
            onClick={onOpenAudit}
            className={`${BTN_SMALL} !px-2 !py-0.5 !text-xs ${totalFlags ? '!border-[#F0789E]/35 !text-[#F4A5BE] hover:!bg-[#F0789E]/10' : ''}`}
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
      <details className="group mt-2 border-t border-white/[0.06] pt-2">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-md py-0.5 text-xs font-medium text-zinc-300 hover:text-[#FAFAFA] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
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

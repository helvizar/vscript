import { useMemo, useState } from 'react';
import { VOCAL_REGISTERS, pauseFromText } from '../core/schema.js';
import { formatDuration } from '../core/retentionEngine.js';
import { buildStudioRows } from './TeleprompterModal.jsx';
import { flagSegments } from '../core/scriptStructurer.js';
import { vocalCueOf } from '../core/cues.js';

// ONE card per phase (Act 1 to Act 5). All lines, [SFX: ...] cues and [PAUSE Xs] cues of the phase live in one text.
// Extra "scenes" (expansion blocks) sit inside the same card.

const BTN =
  'vs-touch inline-flex min-h-[2rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-[13px] font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';
const TEXTAREA =
  'w-full resize-y rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-[15px] leading-7 text-zinc-100 placeholder:text-zinc-600 ' +
  'focus:border-amber-500/60 focus:outline-none focus:ring-1 focus:ring-amber-500/40';

const Chevron = ({ open }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-zinc-500 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true">
    <path d="M9 18l6-6-6-6" />
  </svg>
);

/** Muted stage-direction badge. Used instead of raw [SFX: ...] / <span> text. */
function CueBadge({ children, cue }) {
  // v1.6.0: vocal register tags ([DEEP] [WARM] [WHISPER] [SOFT] [LOW VOICE]) get a subtle colored pill. Direction only, never counted as words.
  const v = cue ? vocalCueOf(cue.label) : null;
  if (v) {
    return (
      <span title={`Vocal register: ${v.key}`} className="inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium" style={{ color: v.hex, borderColor: `${v.hex}66`, backgroundColor: `${v.hex}14` }}>
        {v.key}
      </span>
    );
  }
  return <span className="inline-flex items-center rounded-full border border-zinc-700/60 px-2 py-0.5 text-xs text-zinc-500">{children}</span>;
}

/** Preview Cues: dialogue as plain text, cues and pauses as muted badges. Never shows raw HTML tags. */
const FLAG_STYLE = {
  stiff: 'rounded-sm bg-amber-500/20 px-0.5 text-amber-200 underline decoration-amber-400 decoration-dotted underline-offset-4',
  banned: 'rounded-sm bg-rose-500/20 px-0.5 text-rose-200 underline decoration-rose-400 decoration-wavy underline-offset-4',
};
const FLAG_TITLE = { stiff: 'Stiff "tidak": use "ga" or "ngga"', banned: 'Banned poetic word: use an everyday word' };

/** Dialogue with stiff "tidak" (amber) and banned poetic words (rose) marked. Color is not the only cue: underline + tooltip. */
function Flagged({ text, formal }) {
  return flagSegments(text, { formal }).map((seg, i) =>
    seg.kind ? (
      <mark key={i} title={FLAG_TITLE[seg.kind]} className={FLAG_STYLE[seg.kind]}>
        {seg.text}
      </mark>
    ) : (
      <span key={i}>{seg.text}</span>
    )
  );
}

export function CuePreview({ text, hex, formal = false }) {
  const rows = useMemo(() => buildStudioRows(text), [text]);
  if (!rows.length) return <p className="text-sm text-zinc-600">Nothing written yet.</p>;
  return (
    <div className="space-y-2 text-[15px] leading-relaxed text-zinc-100">
      {rows.map((r, i) => {
        if (r.type === 'gap') return <div key={i} className="h-1" />;
        if (r.type === 'pause') return <div key={i}><CueBadge>PAUSE {r.seconds}s</CueBadge></div>;
        if (r.type === 'cues') {
          return (
            <div key={i} className="flex flex-wrap gap-1.5">
              {r.cues.map((c, j) => <CueBadge key={j} cue={c}>{c.label}</CueBadge>)}
            </div>
          );
        }
        return (
          <p key={i} className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
            {r.cues.map((c, j) => <CueBadge key={j} cue={c}>{c.label}</CueBadge>)}
            <span style={{ borderLeft: `2px solid ${hex}66`, paddingLeft: 8 }}><Flagged text={r.text} formal={formal} /></span>
          </p>
        );
      })}
    </div>
  );
}

function RegisterSelect({ block, onChange }) {
  const names = Object.keys(VOCAL_REGISTERS);
  const isCustom = !names.includes(block.register);
  return (
    <span className="inline-flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: block.hex }} aria-hidden="true" />
      <select
        value={block.register}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Vocal register"
        className="rounded-md border border-[#27272a] bg-[#09090b] px-1.5 py-1 text-[13px] text-zinc-100 focus:border-amber-500/60 focus:outline-none"
      >
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
        {isCustom && <option value={block.register}>{block.register} (custom)</option>}
      </select>
      <span className="text-[13px] tabular-nums text-zinc-500">{block.wpm} WPM</span>
    </span>
  );
}

function SceneEditor({ block, actions, formal, onFocusField }) {
  const [mode, setMode] = useState('edit');
  const set = (changes) => actions.updateBlock(block.id, changes);
  return (
    <div className={`rounded-lg border bg-[#09090b] p-3 ${block.isEnabled ? 'border-[#27272a]' : 'border-[#27272a] opacity-60'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold uppercase tracking-wide text-amber-400">Scene</span>
        <span className="text-[13px] text-zinc-500">{block.expansionCategory}</span>
        <span className="text-[13px] tabular-nums text-zinc-500">{block.words} words • {formatDuration(block.seconds)}</span>
        <label className="ml-auto flex items-center gap-1.5 text-[13px] text-zinc-400">
          <input type="checkbox" checked={block.isEnabled} onChange={(e) => actions.toggleBlock(block.id, e.target.checked)} className="accent-amber-500" />
          In cut
        </label>
        <button type="button" onClick={() => setMode(mode === 'edit' ? 'preview' : 'edit')} className={BTN}>{mode === 'edit' ? 'Preview Cues' : 'Edit Text'}</button>
        <button type="button" onClick={() => actions.removeBlock(block.id)} className={`${BTN} hover:!text-rose-300`}>Remove</button>
      </div>
      <div className="mt-2">
        {mode === 'edit' ? (
          <textarea value={block.text} data-block-id={block.id} onFocus={(e) => onFocusField?.(e.currentTarget, block.act)} onChange={(e) => set({ text: e.target.value, pauseSeconds: pauseFromText(e.target.value) })} rows={4} aria-label="Scene text" placeholder="Extra scene. Write the lines here." className={TEXTAREA} />
        ) : (
          <CuePreview text={block.text} hex={block.hex} formal={formal} />
        )}
      </div>
    </div>
  );
}

/**
 * Props:
 *   act, title            1-5 and the phase name ("Open Loop")
 *   core                  the phase's one core block, or undefined when the phase is empty
 *   scenes                expansion blocks of this act
 *   range                 { startSec, endSec } of the act inside the cut
 *   open, onToggle
 *   actions               { updateBlock, toggleBlock, removeBlock, addBlock }
 *   polishing             { text } while this phase is being polished, else null
 *   anyBusy               true while any AI request runs (disables the AI buttons)
 *   onPolish(act, mode), onCopyPrompt(act, mode)
 */
export default function PhaseCard({ act, title, header, formal = false, onFocusField, core, scenes, range, open, onToggle, actions, polishing, anyBusy, onPolish, onCopyPrompt }) {
  const [mode, setMode] = useState('edit'); // 'edit' | 'preview'
  const words = (core?.words || 0) + scenes.filter((s) => s.isEnabled).reduce((n, s) => n + s.words, 0);
  const seconds = (core?.seconds || 0) + scenes.filter((s) => s.isEnabled).reduce((n, s) => n + s.seconds, 0);
  const stamp = `${formatDuration(range.startSec)}–${formatDuration(range.endSec)}`;
  const set = (changes) => core && actions.updateBlock(core.id, changes);

  return (
    <section aria-label={`Act ${act}: ${title}`} className="rounded-xl border border-[#27272a] bg-[#121215]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 items-center gap-2 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">
          <Chevron open={open} />
          <h3 className="text-base font-semibold text-zinc-100">Act {act}: {title}</h3>
        </button>
        {header && (header.label || header.time) && (
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[13px] text-amber-200" title={header.raw || undefined}>
            <span className="truncate">{header.label || `Act ${act}`}</span>
            {header.time && <span className="shrink-0 tabular-nums text-amber-300/80">{header.time}</span>}
          </span>
        )}
        <span className="flex flex-wrap items-center gap-x-2 text-[13px] tabular-nums text-zinc-500">
          <span>{stamp}</span><span aria-hidden="true">•</span>
          <span>{words} words</span><span aria-hidden="true">•</span>
          <span>{formatDuration(seconds)}</span>
        </span>
        {core && <span className="ml-auto"><RegisterSelect block={core} onChange={(register) => set({ register })} /></span>}
      </div>

      {open && (
        <div className="space-y-3 border-t border-[#27272a] px-4 py-4">
          {!core ? (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-[#27272a] p-4 text-sm text-zinc-500">
              This phase is empty. Paste your script above and run AI Auto Structure, or start writing here.
              <button type="button" onClick={() => actions.addBlock(act, 'core')} className={BTN}>Start writing</button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <div role="group" aria-label="View" className="inline-flex overflow-hidden rounded-lg border border-[#27272a]">
                  {[['edit', 'Edit Text'], ['preview', 'Preview Cues']].map(([id, label]) => (
                    <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)} className={`px-3 py-1 text-[13px] font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${mode === id ? 'bg-amber-500/15 text-amber-300' : 'bg-[#09090b] text-zinc-400 hover:text-zinc-200'}`}>
                      {label}
                    </button>
                  ))}
                </div>
                <span className="text-[13px] text-zinc-600">[SFX: ...] and [PAUSE 2s] stay in the text</span>
              </div>
              {mode === 'edit' ? (
                <textarea
                  value={core.text}
                  data-block-id={core.id}
                  onFocus={(e) => onFocusField?.(e.currentTarget, act)}
                  onChange={(e) => set({ text: e.target.value, pauseSeconds: pauseFromText(e.target.value) })}
                  rows={Math.min(22, Math.max(8, core.text.split('\n').length + 1))}
                  aria-label={`Act ${act} text`}
                  className={TEXTAREA}
                />
              ) : (
                <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3"><CuePreview text={core.text} hex={core.hex} formal={formal} /></div>
              )}
            </>
          )}

          {scenes.map((s) => <SceneEditor key={s.id} block={s} actions={actions} formal={formal} onFocusField={onFocusField} />)}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" onClick={() => actions.addBlock(act, 'expansion')} className={BTN}>+ Add Scene</button>
            {core && (
              <>
                <span className="mx-1 hidden h-4 w-px bg-[#27272a] sm:block" aria-hidden="true" />
                <button type="button" onClick={() => onPolish(act, 'polish')} disabled={anyBusy || !core.text.trim()} className={BTN}>
                  {polishing ? 'Polishing…' : 'Polish Phase'}
                </button>
                <button type="button" onClick={() => onPolish(act, 'expand')} disabled={anyBusy || !core.text.trim()} className={BTN}>Expand +25%</button>
                <button type="button" onClick={() => onCopyPrompt(act, 'polish')} disabled={!core.text.trim()} className={BTN}>Copy Prompt (0 Quota)</button>
              </>
            )}
          </div>
          {polishing?.text && <p role="status" aria-live="polite" className="text-[13px] text-amber-400">{polishing.text}</p>}
        </div>
      )}
    </section>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { VOCAL_REGISTERS, pauseFromText } from '../core/schema.js';
import { formatDuration } from '../core/retentionEngine.js';
import { buildStudioRows } from './TeleprompterModal.jsx';
import { flagSegments } from '../core/scriptStructurer.js';
import { vocalCueOf } from '../core/cues.js';
import { shortLabel, useActionLock } from '../core/uiFeedback.js';

// ONE card per phase (Act 1 to Act 5). All lines, [SFX: ...] cues and [PAUSE Xs] cues of the phase live in one text.
// Extra "scenes" (expansion blocks) sit inside the same card with 3-layer Add/Delete feedback and anti-double-click guards.

const BTN =
  'vs-touch vs-spring inline-flex min-h-[2rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.06] bg-[#18181D] px-2.5 py-1 text-[13px] font-medium text-zinc-200 ' +
  'hover:border-white/[0.12] hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/55 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100 disabled:active:scale-100';
const TEXTAREA =
  'vs-script-text vs-smooth w-full resize-y rounded-lg border border-white/[0.06] bg-[#18181D] px-3 py-2 text-[15px] leading-7 text-[#FAFAFA] placeholder:text-zinc-500 ' +
  'hover:border-white/[0.12] focus:border-[#F0789E]/50 focus:outline-none focus:ring-1 focus:ring-[#F0789E]/35';

const Chevron = ({ open }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-zinc-400 vs-smooth ${open ? 'rotate-90' : ''}`} aria-hidden="true">
    <path d="M9 18l6-6-6-6" />
  </svg>
);

function CueBadge({ children, cue }) {
  const v = cue ? vocalCueOf(cue.label) : null;
  if (v) {
    return (
      <span title={`Vocal register: ${v.key}`} className="inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium" style={{ color: v.hex, borderColor: `${v.hex}66`, backgroundColor: `${v.hex}14` }}>
        {v.key}
      </span>
    );
  }
  return <span className="inline-flex items-center rounded-full border border-white/[0.10] bg-[#18181D] px-2 py-0.5 text-xs text-zinc-400">{children}</span>;
}

const FLAG_STYLE = {
  stiff: 'rounded-sm bg-[#D4A359]/20 px-0.5 text-[#D4A359] underline decoration-[#D4A359] decoration-dotted underline-offset-4',
  banned: 'rounded-sm bg-[#E11D48]/20 px-0.5 text-rose-200 underline decoration-[#FB7185] decoration-wavy underline-offset-4',
};
const FLAG_TITLE = { stiff: 'Stiff "tidak": use "ga" or "ngga"', banned: 'Banned poetic word: use an everyday word' };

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
  if (!rows.length) return <p className="text-sm text-zinc-500">Nothing written yet.</p>;
  return (
    <div className="space-y-2 text-[15px] leading-relaxed text-[#FAFAFA]">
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
  const selectId = `reg-${block.id}`;
  return (
    <span className="inline-flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: block.hex }} aria-hidden="true" />
      <select
        id={selectId}
        name={selectId}
        value={block.register}
        onChange={(e) => onChange(e.target.value)}
        aria-label={`Act ${block.act} vocal register`}
        className="vs-smooth rounded-md border border-white/[0.08] bg-[#18181D] px-1.5 py-1 text-[13px] text-[#FAFAFA] hover:border-white/[0.14] focus:border-[#F0789E]/50 focus:outline-none"
      >
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
        {isCustom && <option value={block.register}>{block.register} (custom)</option>}
      </select>
      <span className="text-[13px] tabular-nums text-zinc-400">{block.wpm} WPM</span>
    </span>
  );
}

function SceneEditor({ block, actTitle, isNew, actions, notify, formal, onFocusField }) {
  const [mode, setMode] = useState('edit');
  const [exiting, setExiting] = useState(false);
  const [removeLocked, guardRemove] = useActionLock(320);
  const set = (changes) => actions.updateBlock(block.id, changes);
  const chkId = `scene-cut-${block.id}`;
  const taId = `scene-text-${block.id}`;

  const handleRemove = () => {
    guardRemove(() => {
      setExiting(true);
      const label = shortLabel(block.text || block.expansionCategory || 'Extra scene', 34);
      setTimeout(() => {
        actions.removeBlock(block.id);
        notify?.('deleted', `Scene “${label}” removed from Act ${block.act}: ${actTitle}.`);
      }, 150);
    });
  };

  return (
    <div
      className={`rounded-lg border bg-[#09090B] p-3 ${
        block.isEnabled ? 'border-white/[0.08]' : 'border-white/[0.05] opacity-60'
      } ${isNew ? 'vs-item-enter vs-flash-new' : ''} ${exiting ? 'vs-item-exit' : ''}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold uppercase tracking-wide text-[#F0789E]">Scene</span>
        <span className="text-[13px] text-zinc-400">{block.expansionCategory}</span>
        <span className="text-[13px] tabular-nums text-zinc-400">{block.words} words • {formatDuration(block.seconds)}</span>
        <label htmlFor={chkId} className="ml-auto flex cursor-pointer items-center gap-1.5 text-[13px] text-zinc-300">
          <input
            id={chkId}
            name={chkId}
            type="checkbox"
            checked={block.isEnabled}
            onChange={(e) => actions.toggleBlock(block.id, e.target.checked)}
            className="accent-[#34D399]"
          />
          In cut
        </label>
        <button type="button" onClick={() => setMode(mode === 'edit' ? 'preview' : 'edit')} className={BTN}>
          {mode === 'edit' ? 'Preview Cues' : 'Edit Text'}
        </button>
        <button
          type="button"
          disabled={removeLocked}
          onClick={handleRemove}
          className={`${BTN} !border-[#FB7185]/30 !text-[#FB7185] hover:!border-[#FB7185]/60 hover:!bg-[#E11D48]/15 hover:!text-rose-200`}
        >
          Remove
        </button>
      </div>
      <div className="mt-2">
        {mode === 'edit' ? (
          <textarea
            id={taId}
            name={taId}
            value={block.text}
            data-block-id={block.id}
            onFocus={(e) => onFocusField?.(e.currentTarget, block.act)}
            onChange={(e) => set({ text: e.target.value, pauseSeconds: pauseFromText(e.target.value) })}
            rows={4}
            aria-label={`Act ${block.act} extra scene text`}
            placeholder="Extra scene. Write the lines here."
            className={TEXTAREA}
          />
        ) : (
          <CuePreview text={block.text} hex={block.hex} formal={formal} />
        )}
      </div>
    </div>
  );
}

export default function PhaseCard({ act, title, header, formal = false, onFocusField, core, scenes, range, open, onToggle, actions, notify, polishing, anyBusy, onPolish, onCopyPrompt, flashSeq = 0 }) {
  const [mode, setMode] = useState('edit'); // 'edit' | 'preview'
  const [addLocked, guardAdd] = useActionLock(300);
  const [newBlockIds, setNewBlockIds] = useState(() => new Set());
  const prevSceneIdsRef = useRef(scenes.map((s) => s.id));
  const hadCoreRef = useRef(Boolean(core));
  const [coreFlashing, setCoreFlashing] = useState(false);
  const actFlashing = Boolean(flashSeq);

  // Detect newly added scenes or core block to trigger highlight flash.
  useEffect(() => {
    const prev = new Set(prevSceneIdsRef.current);
    const added = scenes.map((s) => s.id).filter((id) => !prev.has(id));
    prevSceneIdsRef.current = scenes.map((s) => s.id);
    if (!added.length) return undefined;
    setNewBlockIds((cur) => new Set([...cur, ...added]));
    const t = setTimeout(() => {
      setNewBlockIds((cur) => {
        const next = new Set(cur);
        added.forEach((id) => next.delete(id));
        return next;
      });
    }, 700);
    return () => clearTimeout(t);
  }, [scenes]);

  useEffect(() => {
    if (!hadCoreRef.current && core) {
      setCoreFlashing(true);
      const t = setTimeout(() => setCoreFlashing(false), 700);
      hadCoreRef.current = true;
      return () => clearTimeout(t);
    }
    hadCoreRef.current = Boolean(core);
    return undefined;
  }, [core]);

  const words = (core?.words || 0) + scenes.filter((s) => s.isEnabled).reduce((n, s) => n + s.words, 0);
  const seconds = (core?.seconds || 0) + scenes.filter((s) => s.isEnabled).reduce((n, s) => n + s.seconds, 0);
  const stamp = `${formatDuration(range.startSec)}–${formatDuration(range.endSec)}`;
  const set = (changes) => core && actions.updateBlock(core.id, changes);
  const coreTaId = core ? `act-core-${core.id}` : `act-core-${act}`;

  const handleStartWriting = () => {
    guardAdd(() => {
      actions.addBlock(act, 'core');
      notify?.('created', `Act ${act}: ${title} opened for writing.`);
    });
  };

  const handleAddScene = () => {
    guardAdd(() => {
      actions.addBlock(act, 'expansion');
      notify?.('created', `New scene added to Act ${act}: ${title}.`);
    });
  };

  return (
    <section aria-label={`Act ${act}: ${title}`} className={`rounded-xl border border-white/[0.06] bg-[#111114] ${actFlashing ? 'vs-flash-new' : ''}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="vs-spring flex min-w-0 items-center gap-2 rounded-lg text-left active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
        >
          <Chevron open={open} />
          <h3 className="text-[15px] font-semibold text-[#FAFAFA] sm:text-base">Act {act}: {title}</h3>
        </button>
        {header && (header.label || header.time) && (
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#F0789E]/35 bg-[#F0789E]/10 px-2.5 py-0.5 text-xs text-[#F0789E]" title={header.raw || undefined}>
            <span className="truncate">{header.label || `Act ${act}`}</span>
            {header.time && <span className="shrink-0 tabular-nums text-[#F490B0]/85">{header.time}</span>}
          </span>
        )}
        <span className="flex flex-wrap items-center gap-x-2 text-[13px] tabular-nums text-zinc-400">
          <span>{stamp}</span><span aria-hidden="true">•</span>
          <span>{words} words</span><span aria-hidden="true">•</span>
          <span>{formatDuration(seconds)}</span>
        </span>
        {core && <span className="ml-auto"><RegisterSelect block={core} onChange={(register) => set({ register })} /></span>}
      </div>

      {open && (
        <div className="space-y-3 border-t border-white/[0.06] px-4 py-3.5">
          {!core ? (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-white/[0.10] bg-[#09090B]/60 p-3.5 text-sm text-zinc-400">
              <span>This phase is empty. Paste your script above and run AI Auto Structure, or start writing directly.</span>
              <button type="button" disabled={addLocked} onClick={handleStartWriting} className={BTN}>
                + Start writing
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <div role="group" aria-label="View" className="inline-flex overflow-hidden rounded-lg border border-white/[0.08] bg-[#09090B] p-0.5">
                  {[['edit', 'Edit Text'], ['preview', 'Preview Cues']].map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={mode === id}
                      onClick={() => setMode(id)}
                      className={`vs-spring rounded-md px-2.5 py-1 text-xs font-medium active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 ${
                        mode === id ? 'bg-[#1E1E26] text-[#FAFAFA] shadow-[inset_0_-1.5px_0_0_#F0789E]' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="text-xs text-zinc-500">[SFX: ...] and [PAUSE 2s] stay in the text</span>
              </div>
              {mode === 'edit' ? (
                <textarea
                  id={coreTaId}
                  name={coreTaId}
                  value={core.text}
                  data-block-id={core.id}
                  onFocus={(e) => onFocusField?.(e.currentTarget, act)}
                  onChange={(e) => set({ text: e.target.value, pauseSeconds: pauseFromText(e.target.value) })}
                  rows={Math.min(22, Math.max(7, core.text.split('\n').length + 1))}
                  aria-label={`Act ${act} text`}
                  className={`${TEXTAREA} ${coreFlashing ? 'vs-item-enter vs-flash-new' : ''}`}
                />
              ) : (
                <div className="rounded-lg border border-white/[0.06] bg-[#09090B] p-3">
                  <CuePreview text={core.text} hex={core.hex} formal={formal} />
                </div>
              )}
            </>
          )}

          {scenes.map((s) => (
            <SceneEditor
              key={s.id}
              block={s}
              actTitle={title}
              isNew={newBlockIds.has(s.id)}
              actions={actions}
              notify={notify}
              formal={formal}
              onFocusField={onFocusField}
            />
          ))}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              disabled={addLocked}
              onClick={handleAddScene}
              className={`${BTN} !border-[#34D399]/35 !text-[#34D399] hover:!border-[#34D399]/60 hover:!bg-[#34D399]/10`}
            >
              + Add Scene
            </button>
            {core && (
              <>
                <span className="mx-1 hidden h-4 w-px bg-white/[0.08] sm:block" aria-hidden="true" />
                <button type="button" onClick={() => onPolish(act, 'polish')} disabled={anyBusy || !core.text.trim()} className={BTN}>
                  {polishing ? 'Polishing…' : 'Polish Phase'}
                </button>
                <button type="button" onClick={() => onPolish(act, 'expand')} disabled={anyBusy || !core.text.trim()} className={BTN}>Expand +25%</button>
                <button type="button" onClick={() => onCopyPrompt(act, 'polish')} disabled={!core.text.trim()} className={BTN}>Copy Prompt (0 Quota)</button>
              </>
            )}
          </div>
          {polishing?.text && <p role="status" aria-live="polite" className="text-[13px] text-[#F0789E]">{polishing.text}</p>}
        </div>
      )}
    </section>
  );
}

import { useState } from 'react';
import { IDEA_TAGS } from '../core/ideaVault.js';
import { BTN, BTN_AMBER, BTN_SMALL, CARD, GRID_60_40, INPUT, Panel, Pill } from './ui.jsx';

// Compact Idea Vault picker. Used in QuickIdeaPickerModal to pick an idea and turn it into a Draft without leaving the current view.
// Props: ideas, episodes, onDelete(id), onUpdate(id, changes), onNote?(id, note), onTurn(idea)

const ACTION_BTN = 'active:scale-[0.97] transition-all duration-150';
const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString() : '');

function IdeaCard({ idea, used, onDelete, onNote, onTurn }) {
  const [confirming, setConfirming] = useState(false);
  const isManual = idea.source === 'manual';
  return (
    <li className={`${CARD} space-y-2.5 p-3.5`}>
      <blockquote className="border-l-2 border-amber-500/60 pl-3 text-[15px] leading-relaxed text-zinc-100">{idea.text}</blockquote>
      <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-zinc-500">
        <span>
          {isManual ? (
            <>Manual idea{idea.sourceNote ? <> · <span className="text-zinc-400">{idea.sourceNote}</span></> : null}</>
          ) : (
            <>{idea.author || 'Unknown viewer'} · on <span className="text-zinc-400">{idea.videoTitle || 'unknown video'}</span>{idea.likes > 0 && <> · ♥ {idea.likes}</>}</>
          )}
          {' · saved '}
          {fmt(idea.savedAt)}
        </span>
        {idea.category && <Pill tone="warn">{idea.category}</Pill>}
        {idea.register && <Pill tone="idle">{idea.register}</Pill>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {IDEA_TAGS.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={idea.note === t}
            onClick={() => onNote(idea.id, idea.note === t ? '' : t)}
            className={`rounded-full border px-2.5 py-0.5 text-xs transition-all duration-150 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${idea.note === t ? 'border-amber-500/60 bg-amber-500/15 text-amber-300' : 'border-[#27272a] text-zinc-400 hover:text-zinc-200'}`}
          >
            {t}
          </button>
        ))}
        <input
          value={IDEA_TAGS.includes(idea.note) ? '' : idea.note || ''}
          onChange={(e) => onNote(idea.id, e.target.value)}
          placeholder="Own note"
          aria-label="Note"
          maxLength={120}
          className={`${INPUT} !w-40 !py-0.5 !text-[13px]`}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button type="button" onClick={() => onTurn(idea)} className={`${BTN_AMBER} ${ACTION_BTN}`}>Turn into Episode</button>
        {used && <Pill tone="ok" title="A Draft was already created from this idea">Episode created</Pill>}
        {confirming ? (
          <span className="ml-auto flex items-center gap-2 text-[13px] text-zinc-400">
            Delete this idea?
            <button type="button" onClick={() => onDelete(idea.id)} className={`${BTN_SMALL} ${ACTION_BTN} !border-rose-500/50 !text-rose-300`}>Delete</button>
            <button type="button" onClick={() => setConfirming(false)} className={`${BTN_SMALL} ${ACTION_BTN}`}>Keep</button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} aria-label="Delete idea" className={`${BTN} ${ACTION_BTN} ml-auto hover:!border-rose-500/50 hover:!text-rose-300`}>Delete</button>
        )}
      </div>
    </li>
  );
}

export default function IdeaVaultPanel({ ideas, episodes, onDelete, onUpdate, onNote, onTurn }) {
  const handleNote = (id, note) => {
    if (onUpdate) onUpdate(id, { note });
    else onNote?.(id, note);
  };
  const tags = IDEA_TAGS.map((t) => [t, ideas.filter((i) => i.note === t).length]).filter(([, n]) => n);
  return (
    <section className={GRID_60_40} aria-label="Idea Vault">
      <div className="min-w-0">
        {ideas.length === 0 ? (
          <div className={`${CARD} p-5 text-sm text-zinc-500`}>
            <p className="font-medium text-zinc-300">No ideas saved yet.</p>
            <p className="mt-1">Add ideas in <b className="text-zinc-300">Dashboard › Idea Vault</b> or press <b className="text-zinc-300">+ Save to Idea Vault</b> on a viewer comment in Episode Review.</p>
          </div>
        ) : (
          <ul className="space-y-3.5" aria-label="Saved ideas">
            {ideas.map((i) => (
              <IdeaCard
                key={i.id}
                idea={i}
                used={Boolean(i.usedEpisodeId) && episodes.some((e) => e.id === i.usedEpisodeId)}
                onDelete={onDelete}
                onNote={handleNote}
                onTurn={onTurn}
              />
            ))}
          </ul>
        )}
      </div>
      <div className="min-w-0 space-y-3.5">
        <Panel title="Idea Vault" hint="Audience feedback and saved premises">
          <p className="text-3xl font-semibold tabular-nums text-zinc-100">{ideas.length}</p>
          <p className="text-[13px] text-zinc-500">saved {ideas.length === 1 ? 'idea' : 'ideas'}</p>
          {tags.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{tags.map(([t, n]) => <Pill key={t} tone="idle">{t} {n}</Pill>)}</div>}
        </Panel>
        <Panel title="How it works">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-zinc-300">
            <li>Save viewer comments from <b>Episode Review › Comment Radar</b> or add manual ideas in <b>Dashboard › Idea Vault</b>.</li>
            <li>Tag or add quick notes here (Sequel, Trope, Skenario...).</li>
            <li><b>Turn into Episode</b> creates a new Draft seeded with the idea and opens it in Episode Studio.</li>
          </ol>
        </Panel>
      </div>
    </section>
  );
}

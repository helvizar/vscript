import { useState } from 'react';
import { IDEA_TAGS } from '../core/ideaVault.js';
import { BTN, BTN_AMBER, BTN_SMALL, CARD, GRID_60_40, INPUT, Panel, Pill } from './ui.jsx';

// Dashboard > Idea Vault. Channel-wide: viewer comments saved from Episode Review > Comment Radar.
// Dashboard stays free of episode dropdowns: "Turn into Episode" creates a NEW Draft and opens it in Episode Studio.
// Props: ideas, episodes, onDelete(id), onNote(id, note), onTurn(idea)

const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString() : '');

function IdeaCard({ idea, used, onDelete, onNote, onTurn }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <li className={`${CARD} space-y-2.5 p-3.5`}>
      <blockquote className="border-l-2 border-amber-500/60 pl-3 text-[15px] leading-relaxed text-zinc-100">{idea.text}</blockquote>
      <p className="text-[13px] text-zinc-500">
        {idea.author || 'Unknown viewer'} · on <span className="text-zinc-400">{idea.videoTitle || 'unknown video'}</span>
        {idea.likes > 0 && <> · ♥ {idea.likes}</>} · saved {fmt(idea.savedAt)}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {IDEA_TAGS.map((t) => (
          <button key={t} type="button" aria-pressed={idea.note === t} onClick={() => onNote(idea.id, idea.note === t ? '' : t)} className={`rounded-full border px-2.5 py-0.5 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${idea.note === t ? 'border-amber-500/60 bg-amber-500/15 text-amber-300' : 'border-[#27272a] text-zinc-400 hover:text-zinc-200'}`}>{t}</button>
        ))}
        <input value={IDEA_TAGS.includes(idea.note) ? '' : idea.note} onChange={(e) => onNote(idea.id, e.target.value)} placeholder="Own note" aria-label="Note" maxLength={120} className={`${INPUT} !w-40 !py-0.5 !text-[13px]`} />
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button type="button" onClick={() => onTurn(idea)} className={BTN_AMBER}>Turn into Episode</button>
        {used && <Pill tone="ok" title="A Draft was already created from this idea">Episode created</Pill>}
        {confirming ? (
          <span className="ml-auto flex items-center gap-2 text-[13px] text-zinc-400">
            Delete this idea?
            <button type="button" onClick={() => onDelete(idea.id)} className={`${BTN_SMALL} !border-rose-500/50 !text-rose-300`}>Delete</button>
            <button type="button" onClick={() => setConfirming(false)} className={BTN_SMALL}>Keep</button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} aria-label="Delete idea" className={`${BTN} ml-auto hover:!border-rose-500/50 hover:!text-rose-300`}>Delete</button>
        )}
      </div>
    </li>
  );
}

export default function IdeaVaultPanel({ ideas, episodes, onDelete, onNote, onTurn }) {
  const tags = IDEA_TAGS.map((t) => [t, ideas.filter((i) => i.note === t).length]).filter(([, n]) => n);
  return (
    <section className={GRID_60_40} aria-label="Idea Vault">
      <div className="min-w-0">
        {ideas.length === 0 ? (
          <div className={`${CARD} p-5 text-sm text-zinc-500`}>
            <p className="font-medium text-zinc-300">No ideas saved yet.</p>
            <p className="mt-1">Open an episode, go to Episode Review, connect its YouTube video and press <b className="text-zinc-300">+ Save to Idea Vault</b> on a viewer comment.</p>
          </div>
        ) : (
          <ul className="space-y-3.5" aria-label="Saved ideas">
            {ideas.map((i) => <IdeaCard key={i.id} idea={i} used={Boolean(i.usedEpisodeId) && episodes.some((e) => e.id === i.usedEpisodeId)} onDelete={onDelete} onNote={onNote} onTurn={onTurn} />)}
          </ul>
        )}
      </div>
      <div className="min-w-0 space-y-3.5">
        <Panel title="Idea Vault" hint="Audience feedback that feeds your next episodes">
          <p className="text-3xl font-semibold tabular-nums text-zinc-100">{ideas.length}</p>
          <p className="text-[13px] text-zinc-500">saved {ideas.length === 1 ? 'idea' : 'ideas'}</p>
          {tags.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{tags.map(([t, n]) => <Pill key={t} tone="idle">{t} {n}</Pill>)}</div>}
        </Panel>
        <Panel title="How it works">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-zinc-300">
            <li>Episode Review &gt; Comment Radar: press <b>+ Save to Idea Vault</b> on a comment.</li>
            <li>Tag it here (Sequel, Trope, Skenario...) if you like.</li>
            <li><b>Turn into Episode</b> makes a new Draft seeded with the idea. Every AI prompt for that episode receives it.</li>
          </ol>
        </Panel>
      </div>
    </section>
  );
}

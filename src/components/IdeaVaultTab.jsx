import { useEffect, useId, useRef, useState } from 'react';
import { IDEA_CATEGORIES, IDEA_REGISTERS, IDEA_SOURCES, IDEA_TAGS } from '../core/ideaVault.js';
import { useActionLock } from '../core/uiFeedback.js';
import { BTN, BTN_AMBER, BTN_SMALL, CARD, GRID_60_40, INPUT, Panel, Pill } from './ui.jsx';

// Dashboard > Idea Vault (60/40 layout preserved; upgraded with 3-layer Add/Delete feedback,
// anti-double-click guards, Crimson/Sakura separation, and complete id/name form attributes).

const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString() : '');
const SELECT = `${INPUT} !py-1.5`;

function AddIdeaCard({ onAdd }) {
  const ids = { text: useId(), cat: useId(), reg: useId(), note: useId() };
  const [text, setText] = useState('');
  const [category, setCategory] = useState(IDEA_CATEGORIES[0]);
  const [register, setRegister] = useState(IDEA_REGISTERS[0]);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [locked, guard] = useActionLock(300);

  const submit = () => {
    if (!text.trim()) {
      setError('Write the idea title or story premise first.');
      return;
    }
    guard(() => {
      const ok = onAdd({ text, category, register, note });
      if (ok === false) {
        setError('This idea is already in the vault.');
        return;
      }
      setText('');
      setNote('');
      setError('');
    });
  };

  return (
    <Panel title="+ Add Idea" hint="Works without YouTube. Press Ctrl+Enter in the premise box to add.">
      <div className="space-y-3">
        <div>
          <label htmlFor={ids.text} className="text-sm font-medium text-zinc-200">Idea title / story premise</label>
          <textarea
            id={ids.text}
            name="idea-premise"
            value={text}
            onChange={(e) => { setText(e.target.value); setError(''); }}
            onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submit(); }}
            rows={2}
            maxLength={600}
            placeholder="e.g. Pacar overprotective yang diam-diam nungguin kamu pulang malam"
            className={`${INPUT} mt-1 resize-y`}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={ids.cat} className="text-sm font-medium text-zinc-200">Trope / Category</label>
            <select id={ids.cat} name="idea-category" value={category} onChange={(e) => setCategory(e.target.value)} className={`${SELECT} mt-1`}>
              {IDEA_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={ids.reg} className="text-sm font-medium text-zinc-200">Pronoun Register</label>
            <select id={ids.reg} name="idea-register" value={register} onChange={(e) => setRegister(e.target.value)} className={`${SELECT} mt-1`}>
              {IDEA_REGISTERS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor={ids.note} className="text-sm font-medium text-zinc-200">Source note <span className="font-normal text-zinc-400">(optional)</span></label>
          <input id={ids.note} name="idea-source-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Discord, SidegigX, Self-idea..." list={`${ids.note}-src`} className={`${INPUT} mt-1`} />
          <datalist id={`${ids.note}-src`}>{IDEA_SOURCES.map((x) => <option key={x} value={x} />)}</datalist>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" disabled={locked} onClick={submit} className={BTN_AMBER}>+ Add Idea</button>
          {error && <p role="alert" className="text-[13px] text-[#FB7185]">{error}</p>}
        </div>
      </div>
    </Panel>
  );
}

function IdeaCard({ idea, isNew, used, onDelete, onUpdate, onTurn }) {
  const [confirming, setConfirming] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [deleteLocked, guardDelete] = useActionLock(320);
  const manual = idea.source === 'manual';
  const catId = `idea-cat-${idea.id}`;
  const regId = `idea-reg-${idea.id}`;
  const noteId = `idea-note-${idea.id}`;

  const handleConfirmDelete = () => {
    guardDelete(() => {
      setExiting(true);
      setTimeout(() => onDelete(idea.id), 150);
    });
  };

  return (
    <li className={`${CARD} space-y-2.5 p-3.5 ${isNew ? 'vs-item-enter vs-flash-new' : ''} ${exiting ? 'vs-item-exit' : ''}`}>
      <blockquote className="border-l-2 border-[#F0789E]/70 pl-3 text-[15px] leading-relaxed text-[#FAFAFA]">{idea.text}</blockquote>
      <p className="text-[13px] text-zinc-400">
        {manual ? 'Added manually' : <>{idea.author || 'Unknown viewer'} · on <span className="text-zinc-300">{idea.videoTitle || 'unknown video'}</span>{idea.likes > 0 && <> · ♥ {idea.likes}</>}</>} · saved {fmt(idea.savedAt)}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <select id={catId} name={catId} value={idea.category} onChange={(e) => onUpdate(idea.id, { category: e.target.value })} aria-label="Trope / category" className={SELECT}>
          <option value="">Category: none</option>
          {IDEA_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select id={regId} name={regId} value={idea.register} onChange={(e) => onUpdate(idea.id, { register: e.target.value })} aria-label="Pronoun register" className={SELECT}>
          <option value="">Register: default</option>
          {IDEA_REGISTERS.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {IDEA_TAGS.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={idea.note === t}
            onClick={() => onUpdate(idea.id, { note: idea.note === t ? '' : t })}
            className={`vs-spring rounded-full border px-2.5 py-0.5 text-xs active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 ${
              idea.note === t ? 'border-[#F0789E]/60 bg-[#F0789E]/15 text-[#F0789E]' : 'border-white/[0.08] bg-[#18181D] text-zinc-300 hover:text-[#FAFAFA]'
            }`}
          >
            {t}
          </button>
        ))}
        <input
          id={noteId}
          name={noteId}
          value={IDEA_TAGS.includes(idea.note) ? '' : idea.note}
          onChange={(e) => onUpdate(idea.id, { note: e.target.value })}
          placeholder="Own note"
          aria-label="Custom idea note"
          maxLength={120}
          className={`${INPUT} !w-40 !py-0.5 !text-[13px]`}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button type="button" onClick={() => onTurn(idea)} className={BTN_AMBER}>Turn into Episode</button>
        {used && <Pill tone="ok" title="A Draft was already created from this idea">Episode created</Pill>}
        {confirming ? (
          <span className="vs-pop-in ml-auto flex items-center gap-2 text-[13px] text-zinc-300">
            Delete this idea?
            <button
              type="button"
              disabled={deleteLocked}
              onClick={handleConfirmDelete}
              className="vs-spring rounded-md bg-[#E11D48] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#F43F5E] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FB7185] disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100"
            >
              Delete
            </button>
            <button type="button" onClick={() => setConfirming(false)} className={BTN_SMALL}>Keep</button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label="Delete idea"
            className={`${BTN} ml-auto !border-[#FB7185]/30 !text-[#FB7185] hover:!border-[#FB7185]/60 hover:!bg-[#E11D48]/15 hover:!text-rose-200`}
          >
            Delete
          </button>
        )}
      </div>
    </li>
  );
}

export default function IdeaVaultTab({ ideas, episodes, onAdd, onDelete, onUpdate, onTurn }) {
  const [newIds, setNewIds] = useState(() => new Set());
  const prevIdsRef = useRef(ideas.map((i) => i.id));

  useEffect(() => {
    const prev = new Set(prevIdsRef.current);
    const added = ideas.map((i) => i.id).filter((id) => !prev.has(id));
    prevIdsRef.current = ideas.map((i) => i.id);
    if (!added.length) return undefined;
    setNewIds((cur) => new Set([...cur, ...added]));
    const t = setTimeout(() => {
      setNewIds((cur) => {
        const next = new Set(cur);
        added.forEach((id) => next.delete(id));
        return next;
      });
    }, 700);
    return () => clearTimeout(t);
  }, [ideas]);

  const cats = IDEA_CATEGORIES.map((c) => [c, ideas.filter((i) => i.category === c).length]).filter(([, n]) => n);
  return (
    <section className={GRID_60_40} aria-label="Idea Vault">
      <div className="min-w-0 space-y-3.5">
        <AddIdeaCard onAdd={onAdd} />
        {ideas.length === 0 ? (
          <div className={`${CARD} p-5 text-sm text-zinc-400`}>
            <p className="font-medium text-zinc-200">No ideas saved yet.</p>
            <p className="mt-1">Add one above, or open Episode Review, connect its YouTube video and press <b className="text-zinc-200">+ Save to Idea Vault</b> on a viewer comment.</p>
          </div>
        ) : (
          <ul className="space-y-3.5" aria-label="Saved ideas">
            {ideas.map((i) => (
              <IdeaCard
                key={i.id}
                idea={i}
                isNew={newIds.has(i.id)}
                used={Boolean(i.usedEpisodeId) && episodes.some((e) => e.id === i.usedEpisodeId)}
                onDelete={onDelete}
                onUpdate={onUpdate}
                onTurn={onTurn}
              />
            ))}
          </ul>
        )}
      </div>
      <div className="min-w-0 space-y-3.5">
        <Panel title="Idea Vault" hint="Your next episodes start here">
          <p className="text-3xl font-semibold tabular-nums text-[#FAFAFA]">{ideas.length}</p>
          <p className="text-[13px] text-zinc-400">saved {ideas.length === 1 ? 'idea' : 'ideas'}</p>
          {cats.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{cats.map(([c, n]) => <Pill key={c} tone="idle">{c} {n}</Pill>)}</div>}
        </Panel>
        <Panel title="How it works">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-zinc-300">
            <li>Add an idea here, or press <b>+ Save to Idea Vault</b> on a comment in Episode Review.</li>
            <li>Pick the trope and the pronoun register.</li>
            <li><b>Turn into Episode</b> makes a Draft with the premise, trope note and register already set, then opens Episode Studio. Every AI prompt for that episode receives the idea.</li>
          </ol>
        </Panel>
      </div>
    </section>
  );
}

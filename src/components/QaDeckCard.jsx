import { useState } from 'react';
import { addQuestions, clearAnswered, filterQuestions, removeQuestion, setAnswered } from '../core/qaDeck.js';
import { BTN_AMBER, BTN_SMALL, INPUT, Panel, Pill } from './ui.jsx';

// Live Studio > Google Forms Q&A Deck. Paste viewer questions (one per line, optional sender), filter, and mark them answered live.
// Saved in this browser and included in the Full Workspace Backup.
// Props: questions, onChange(list), notify

const FILTERS = [['unanswered', 'Unanswered'], ['answered', 'Answered'], ['all', 'All']];

export default function QaDeckCard({ questions, onChange, notify }) {
  const [filter, setFilter] = useState('unanswered');
  const [bulk, setBulk] = useState('');
  const [sender, setSender] = useState('');
  const [addOpen, setAddOpen] = useState(questions.length === 0);
  const open = questions.filter((q) => !q.answered).length;
  const done = questions.length - open;
  const shown = filterQuestions(questions, filter);
  const lineCount = bulk.split(/\r?\n/).filter((l) => l.trim()).length;

  const add = (e) => {
    e.preventDefault();
    const r = addQuestions(questions, bulk, sender.trim());
    if (!r.added) return notify('warn', r.skipped ? 'Those questions are already in the deck.' : 'Paste at least one question first.');
    onChange(r.list);
    setBulk('');
    if (lineCount === 1) setSender('');
    setFilter('unanswered');
    notify('ok', `${r.added} ${r.added === 1 ? 'question' : 'questions'} added${r.skipped ? `, ${r.skipped} duplicate or empty skipped` : ''}.`);
  };

  return (
    <Panel
      title="Google Forms Q&A Deck"
      hint={`${open} unanswered · ${done} answered`}
      action={
        <span className="flex items-center gap-1.5">
          <button type="button" onClick={() => setAddOpen((v) => !v)} aria-expanded={addOpen} className={BTN_SMALL}>{addOpen ? 'Hide form' : '+ Add questions'}</button>
          {done > 0 && (
            <button type="button" onClick={() => { onChange(clearAnswered(questions)); notify('ok', 'Answered questions cleared.'); }} className={BTN_SMALL} title="Remove every answered question from the deck">Clear answered</button>
          )}
        </span>
      }
    >
      {addOpen && (
        <form onSubmit={add} className="mb-3 space-y-2 rounded-lg border border-[#27272a] bg-[#09090b] p-3">
          <label htmlFor="qa-bulk" className="text-[13px] font-medium text-zinc-300">Paste questions, one per line</label>
          <textarea
            id="qa-bulk"
            value={bulk}
            onChange={(e) => setBulk(e.target.value)}
            rows={4}
            placeholder={'Kak Dio, motor kamu apa?\nRara | Pernah ketiduran pas live ga?\nSelena: Lagu favorit pas nyetir malam?'}
            className={`${INPUT} resize-y`}
          />
          <p className="text-[13px] text-zinc-500">A sender is optional: write <span className="font-mono text-zinc-400">Nama | pertanyaan</span> or <span className="font-mono text-zinc-400">Nama: pertanyaan</span>. Rows pasted straight from Google Sheets work too.</p>
          <div className="flex flex-wrap items-end gap-2">
            {lineCount <= 1 && (
              <div>
                <label htmlFor="qa-sender" className="text-[13px] font-medium text-zinc-300">Sender <span className="font-normal text-zinc-500">(optional)</span></label>
                <input id="qa-sender" value={sender} onChange={(e) => setSender(e.target.value)} maxLength={60} placeholder="Nama pengirim" className={`${INPUT} mt-1 !w-48`} />
              </div>
            )}
            <button type="submit" disabled={!lineCount} className={BTN_AMBER}>{lineCount > 1 ? `Add ${lineCount} questions` : 'Add question'}</button>
          </div>
        </form>
      )}

      <div role="group" aria-label="Filter questions" className="mb-2.5 inline-flex overflow-hidden rounded-lg border border-[#27272a]">
        {FILTERS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={`px-3 py-1.5 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-500/60 ${filter === id ? 'bg-amber-500 text-zinc-950' : 'bg-[#09090b] text-zinc-300 hover:bg-zinc-900'}`}>
            {label} <span className="tabular-nums opacity-70">{id === 'all' ? questions.length : id === 'answered' ? done : open}</span>
          </button>
        ))}
      </div>

      {!shown.length ? (
        <p className="rounded-lg border border-dashed border-[#27272a] p-3 text-sm text-zinc-500">
          {!questions.length ? 'No questions yet. Paste the Google Forms answers above before you go live.' : filter === 'unanswered' ? 'Every question is answered. Nice.' : 'Nothing here yet.'}
        </p>
      ) : (
        <ul className="max-h-[26rem] space-y-1.5 overflow-y-auto pr-0.5" aria-label="Questions">
          {shown.map((q) => (
            <li key={q.id} className={`flex items-start gap-2 rounded-lg border p-2.5 ${q.answered ? 'border-emerald-500/20 bg-emerald-500/5' : 'border-[#27272a] bg-[#09090b]'}`}>
              <div className="min-w-0 flex-1">
                <p className={`text-sm leading-relaxed ${q.answered ? 'text-zinc-500 line-through decoration-zinc-600' : 'text-zinc-100'}`}>{q.text}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
                  {q.sender && <span className="text-amber-300/90">{q.sender}</span>}
                  {q.answered && <Pill tone="ok">Answered</Pill>}
                </p>
              </div>
              {q.answered ? (
                <button type="button" onClick={() => onChange(setAnswered(questions, q.id, false))} className={BTN_SMALL} aria-label={`Reopen question: ${q.text.slice(0, 40)}`}>Reopen</button>
              ) : (
                <button type="button" onClick={() => onChange(setAnswered(questions, q.id, true))} className="shrink-0 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[13px] font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60" aria-label={`Mark answered: ${q.text.slice(0, 40)}`}>
                  Mark Answered ✓
                </button>
              )}
              <button type="button" onClick={() => onChange(removeQuestion(questions, q.id))} aria-label={`Delete question: ${q.text.slice(0, 40)}`} className="shrink-0 rounded-md px-1.5 py-1 text-zinc-500 hover:text-rose-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">
                <span aria-hidden="true">✕</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

import BedtimeStoryEditor from './BedtimeStoryEditor.jsx';
import LiveRundown from './LiveRundown.jsx';
import QaDeckCard from './QaDeckCard.jsx';
import SupportersCard from './SupportersCard.jsx';
import { BTN, CARD, GRID_60_40, INPUT, STICKY_COL, segmentCls } from './ui.jsx';

// Top-level mode: Live Studio (60% / 40%).
//   Left   Timed Live Stream Rundown Builder + live countdown timer (LiveRundown.jsx)
//   Right  2-Character Bedtime Story Script Editor + generator (BedtimeStoryEditor.jsx), sticky
// v1.9.0: everything for a 1-hour stream on one screen. The left column adds the Google Forms Q&A Deck under the rundown;
// the right column adds the Regular Supporters & Inside Jokes cheat-sheet under the bedtime story editor.
// Sessions, the Q&A deck and the supporters sheet are saved in the local workspace and included in the Full Workspace Backup.
// Props: qa { questions, onChange }, supporters { sheet, onChange }, sessions, activeId, onSelect(id), onNew(), onDuplicate(), onDelete(), onUpdate(id, changes), notify, hasKey, onSendToRecording(episode)

export default function LiveStudioTab({ qa, supporters, sessions, activeId, onSelect, onNew, onDuplicate, onDelete, onUpdate, notify, hasKey, onSendToRecording }) {
  const session = sessions.find((s) => s.id === activeId) || sessions[0];
  if (!session) return null;
  const change = (changes) => onUpdate(session.id, changes);

  return (
    <div className="space-y-3.5">
      <section className={`${CARD} flex flex-wrap items-end gap-x-3 gap-y-2.5 px-4 py-3`} aria-label="Live session">
        <div className="min-w-[12rem]">
          <label htmlFor="live-session" className="text-xs font-medium text-zinc-500">Session</label>
          <select id="live-session" value={session.id} onChange={(e) => onSelect(e.target.value)} className={`${INPUT} mt-0.5`}>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>{s.title}{s.date ? ` · ${s.date}` : ''}</option>
            ))}
          </select>
        </div>
        <div className="min-w-[12rem] flex-1">
          <label htmlFor="live-title" className="text-xs font-medium text-zinc-500">Stream title</label>
          <input id="live-title" value={session.title} onChange={(e) => change({ title: e.target.value })} className={`${INPUT} mt-0.5`} />
        </div>
        <div>
          <label htmlFor="live-date" className="text-xs font-medium text-zinc-500">Date</label>
          <input id="live-date" type="date" value={session.date} onChange={(e) => change({ date: e.target.value })} className={`${INPUT} mt-0.5 !w-auto`} />
        </div>
        <div>
          <label htmlFor="live-time" className="text-xs font-medium text-zinc-500">Start time</label>
          <input id="live-time" type="time" value={session.startTime} onChange={(e) => change({ startTime: e.target.value })} className={`${INPUT} mt-0.5 !w-auto`} />
        </div>
        <div role="group" aria-label="Session status" className="flex overflow-hidden rounded-lg border border-[#27272a]">
          {[['planned', 'Planned'], ['done', 'Done']].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={session.status === id} onClick={() => change({ status: id })} className={segmentCls(session.status === id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" onClick={onNew} className={BTN}>New session</button>
          <button type="button" onClick={onDuplicate} className={BTN}>Duplicate</button>
          <button type="button" onClick={onDelete} className={`${BTN} hover:!border-rose-500/50 hover:!text-rose-300`}>Delete</button>
        </div>
      </section>

      <div className={GRID_60_40}>
        <div className="min-w-0 space-y-3.5">
          <LiveRundown session={session} onChange={change} notify={notify} />
          <QaDeckCard questions={qa.questions} onChange={qa.onChange} notify={notify} />
        </div>
        <aside className={STICKY_COL} aria-label="Bedtime story editor">
          <BedtimeStoryEditor key={session.id} session={session} onChange={change} notify={notify} hasKey={hasKey} onSendToRecording={onSendToRecording} />
          <SupportersCard sheet={supporters.sheet} onChange={supporters.onChange} />
        </aside>
      </div>
    </div>
  );
}

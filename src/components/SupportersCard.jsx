import { useState } from 'react';
import { normalizeSupporter } from '../core/qaDeck.js';
import { BTN_SMALL, INPUT, Panel } from './ui.jsx';

// Live Studio > Regular Supporters & Inside Jokes cheat-sheet. Compact and editable: greet regulars by name without switching tabs.
// Saved in this browser and included in the Full Workspace Backup.
// Props: sheet { supporters, jokes, reminders }, onChange(sheet)

export default function SupportersCard({ sheet, onChange }) {
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const set = (patch) => onChange({ ...sheet, ...patch });
  const setSupporter = (id, patch) => set({ supporters: sheet.supporters.map((s) => (s.id === id ? { ...s, ...patch } : s)) });

  const add = (e) => {
    e.preventDefault();
    const s = normalizeSupporter({ name, handle });
    if (!s.name && !s.handle) return;
    set({ supporters: [...sheet.supporters, s] });
    setName('');
    setHandle('');
  };

  return (
    <Panel title="Regular Supporters & Inside Jokes" hint="Your cheat-sheet for greeting regulars naturally. Edits save automatically.">
      <ul className="space-y-2" aria-label="Regular supporters">
        {sheet.supporters.map((s) => (
          <li key={s.id} className="rounded-lg border border-[#27272a] bg-[#09090b] p-2.5">
            <div className="flex items-center gap-2">
              <input id={`sup-name-${s.id}`} name={`sup-name-${s.id}`} aria-label="Supporter name" value={s.name} onChange={(e) => setSupporter(s.id, { name: e.target.value })} maxLength={60} placeholder="Nama" className={`${INPUT} !w-28 !py-1 font-medium`} />
              <input id={`sup-handle-${s.id}`} name={`sup-handle-${s.id}`} aria-label="Supporter handle" value={s.handle} onChange={(e) => setSupporter(s.id, { handle: e.target.value })} onBlur={(e) => setSupporter(s.id, normalizeSupporter({ ...s, handle: e.target.value }))} maxLength={50} placeholder="@handle" className={`${INPUT} min-w-0 flex-1 !py-1 text-[#D4A359]/90`} />
              <button type="button" onClick={() => set({ supporters: sheet.supporters.filter((x) => x.id !== s.id) })} aria-label={`Remove ${s.name || s.handle}`} className="shrink-0 rounded-md px-1.5 py-1 text-zinc-500 hover:text-rose-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"><span aria-hidden="true">✕</span></button>
            </div>
            <textarea id={`sup-note-${s.id}`} name={`sup-note-${s.id}`} aria-label={`Notes about ${s.name || s.handle}`} value={s.note} onChange={(e) => setSupporter(s.id, { note: e.target.value })} rows={2} maxLength={600} placeholder="Catatan: suka cerita motor, selalu nyapa duluan, lagi ujian minggu ini..." className={`${INPUT} mt-1.5 resize-y !py-1.5`} />
          </li>
        ))}
        {!sheet.supporters.length && <li className="rounded-lg border border-dashed border-[#27272a] p-3 text-sm text-zinc-500">No regulars yet. Add the first one below.</li>}
      </ul>

      <form onSubmit={add} className="mt-2 flex flex-wrap items-center gap-2">
        <input id="sup-new-name" name="sup-new-name" aria-label="New supporter name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Nama" className={`${INPUT} !w-28`} />
        <input id="sup-new-handle" name="sup-new-handle" aria-label="New supporter handle" value={handle} onChange={(e) => setHandle(e.target.value)} maxLength={50} placeholder="@handle" className={`${INPUT} min-w-0 flex-1`} />
        <button type="submit" disabled={!name.trim() && !handle.trim()} className={BTN_SMALL}>+ Add</button>
      </form>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="sup-jokes" className="text-[13px] font-medium text-zinc-300">Recurring chat jokes</label>
          <textarea id="sup-jokes" name="sup-jokes" value={sheet.jokes} onChange={(e) => set({ jokes: e.target.value })} rows={4} maxLength={4000} placeholder={'Satu per baris, mis.\n"Dio ga bisa nyanyi" jadi meme chat'} className={`${INPUT} mt-1 resize-y`} />
        </div>
        <div>
          <label htmlFor="sup-reminders" className="text-[13px] font-medium text-zinc-300">Stream reminders</label>
          <textarea id="sup-reminders" name="sup-reminders" value={sheet.reminders} onChange={(e) => set({ reminders: e.target.value })} rows={4} maxLength={4000} placeholder={'Mis. sebut jadwal upload, minta subscribe sekali saja, cek volume ambience'} className={`${INPUT} mt-1 resize-y`} />
        </div>
      </div>
    </Panel>
  );
}

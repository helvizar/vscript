import { useState } from 'react';
import { LORE_CATEGORIES } from '../core/loreStore.js';

// Proactive lore suggestions. One card per candidate: Masukin ke Lore / Edit Dulu / Abaikan.

const BTN = 'vs-touch rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100';

function Candidate({ c, onSave, onDismiss }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(c.text);
  const [category, setCategory] = useState(c.category);
  const valid = text.trim().length > 0;

  return (
    <li className="rounded-lg border border-[#D4A359]/30 bg-[#121215] p-4">
      <p className="text-sm font-semibold text-[#D4A359]">Bagian ini mau dimasukin jadi lore ga?</p>

      {editing ? (
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor={`lt-${c.id}`} className="mb-1 block text-[13px] font-medium text-zinc-400">Fakta lore</label>
            <textarea id={`lt-${c.id}`} name={`lt-${c.id}`} value={text} onChange={(e) => setText(e.target.value)} rows={2} className="w-full resize-y rounded-lg border border-white/[0.08] bg-[#18181D] px-3 py-2 text-sm leading-relaxed text-[#FAFAFA] focus:border-[#F0789E]/50 focus:outline-none focus:ring-1 focus:ring-[#F0789E]/35" />
          </div>
          <div>
            <label htmlFor={`lc-${c.id}`} className="mb-1 block text-[13px] font-medium text-zinc-400">Kategori</label>
            <select id={`lc-${c.id}`} name={`lc-${c.id}`} value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-lg border border-white/[0.08] bg-[#18181D] px-3 py-2 text-sm text-[#FAFAFA] focus:border-[#F0789E]/50 focus:outline-none">
              {LORE_CATEGORIES.map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
          </div>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap items-start gap-2">
          <span className="rounded-full border border-white/[0.08] bg-[#18181D] px-2 py-0.5 text-[13px] text-zinc-300">{c.category}</span>
          <p className="min-w-0 flex-1 text-sm leading-relaxed text-[#FAFAFA]">{c.text}</p>
        </div>
      )}

      {c.source && (
        <blockquote className="mt-3 border-l-2 border-white/[0.14] pl-3 text-[13px] italic leading-relaxed text-zinc-400">“{c.source}”</blockquote>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {editing ? (
          <>
            <button type="button" disabled={!valid} onClick={() => onSave(c, { text: text.trim(), category })} className={`${BTN} border-transparent bg-[#FAFAFA] font-semibold text-[#09090B] hover:bg-[#E4E4E7]`}>
              Simpan ke Lore
            </button>
            <button type="button" onClick={() => { setEditing(false); setText(c.text); setCategory(c.category); }} className={`${BTN} border-white/[0.08] bg-[#18181D] text-zinc-200 hover:border-white/[0.14]`}>
              Batal
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => onSave(c, { text: c.text, category: c.category })} className={`${BTN} border-transparent bg-[#FAFAFA] font-semibold text-[#09090B] hover:bg-[#E4E4E7]`}>
              Masukin ke Lore
            </button>
            <button type="button" onClick={() => setEditing(true)} className={`${BTN} border-white/[0.08] bg-[#18181D] text-zinc-200 hover:border-white/[0.14]`}>
              Edit Dulu
            </button>
            <button type="button" onClick={() => onDismiss(c.id)} className={`${BTN} border-transparent bg-transparent text-zinc-400 hover:text-zinc-200`}>
              Abaikan
            </button>
          </>
        )}
      </div>
    </li>
  );
}

export default function LoreSuggestions({ candidates, onSave, onDismiss, onDismissAll }) {
  if (!candidates.length) return null;
  return (
    <section id="lore-suggestions" aria-label="Lore baru terdeteksi" className="rounded-xl border border-[#D4A359]/30 bg-[#D4A359]/5 p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-zinc-100">{candidates.length} lore baru terdeteksi</h2>
        <button type="button" onClick={onDismissAll} className="ml-auto rounded-md px-2 py-1 text-[13px] text-zinc-500 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
          Abaikan semua
        </button>
      </div>
      <ul className="space-y-3">
        {candidates.map((c) => (
          <Candidate key={c.id} c={c} onSave={onSave} onDismiss={onDismiss} />
        ))}
      </ul>
    </section>
  );
}

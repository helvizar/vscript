import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CORE_LORE,
  DIO_VISUAL_PROMPT,
  LORE_CATEGORIES,
  addDiscoveredLore,
  deleteDiscoveredLore,
  exportLoreJson,
  importLoreJson,
  loadDiscoveredLore,
  updateDiscoveredLore,
} from '../core/loreStore.js';

// Lore Dio manager: Core Lore (read-only), Discovered Lore (add / edit / delete), visual prompt copy, JSON backup.

const FIELD = 'w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none focus:ring-1 focus:ring-amber-500/40';
const BTN = 'vs-touch rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-sm font-medium text-zinc-200 transition-all duration-150 active:scale-[0.97] hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';
const BTN_PRIMARY = 'vs-touch rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-semibold text-zinc-950 transition-all duration-150 active:scale-[0.97] hover:bg-amber-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-50';

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand?.('copy');
    ta.remove();
    return Boolean(ok);
  }
}

export default function LoreManagerModal({ open, onClose, onChanged, notify }) {
  const [tab, setTab] = useState('core');
  const [discovered, setDiscovered] = useState(() => loadDiscoveredLore());
  const [draft, setDraft] = useState({ text: '', category: LORE_CATEGORIES[0] });
  const [editId, setEditId] = useState(null);
  const [editDraft, setEditDraft] = useState({ text: '', category: LORE_CATEGORIES[0] });
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const fileRef = useRef(null);
  const closeRef = useRef(null);
  const copyTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(copyTimerRef.current), []);

  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const commit = useCallback(
    (fn, okMessage) => {
      try {
        const next = fn();
        setDiscovered(next);
        onChanged?.(next);
        if (okMessage) notify?.('ok', okMessage);
        return true;
      } catch (e) {
        notify?.('error', e.message);
        return false;
      }
    },
    [notify, onChanged]
  );

  if (!open) return null;

  const copyPrompt = async () => {
    const ok = await copyText(DIO_VISUAL_PROMPT);
    if (ok) {
      setCopiedPrompt(true);
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedPrompt(false), 2000);
    }
    notify?.(ok ? 'ok' : 'error', ok ? 'Prompt visual Dio disalin.' : 'Gagal menyalin. Salin manual dari kotak prompt.');
  };

  const download = () => {
    const blob = new Blob([exportLoreJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dio-lore-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const onImport = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const r = importLoreJson(await file.text());
      setDiscovered(r.list);
      onChanged?.(r.list);
      notify?.('ok', `Import selesai: ${r.added} baru, ${r.skipped} dilewati (sudah ada).`);
      setTab('discovered');
    } catch (err) {
      notify?.('error', err.message);
    }
  };

  const tabBtn = (id, label) => (
    <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`vs-touch whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${tab === id ? 'border-amber-500 text-amber-400' : 'border-transparent text-zinc-500 hover:text-zinc-300'}`}>
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm transition-opacity duration-150" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="lore-title" className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#27272a] bg-[#121215] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-[#27272a] px-5 py-4">
          <h2 id="lore-title" className="text-lg font-semibold text-zinc-100">Lore Dio &amp; Visual Canon</h2>
          <span className="text-[13px] text-zinc-500">{CORE_LORE.length} core · {discovered.length} discovered</span>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="vs-touch ml-auto rounded-lg px-3 py-1.5 text-sm text-zinc-400 transition-all duration-150 active:scale-[0.97] hover:text-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">
            Close
          </button>
        </div>

        <div role="tablist" aria-label="Lore sections" className="flex gap-1 overflow-x-auto border-b border-[#27272a] px-3">
          {tabBtn('core', 'Core Lore')}
          {tabBtn('discovered', `Discovered Lore (${discovered.length})`)}
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5" role="tabpanel">
          {tab === 'core' && (
            <>
              <ul className="space-y-2">
                {CORE_LORE.map((c) => (
                  <li key={c.id} className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-zinc-100">{c.label}</span>
                      <span className="rounded-full border border-[#27272a] px-2 py-0.5 text-[13px] text-zinc-500">{c.category}</span>
                      <span className="rounded-full border border-emerald-500/30 px-2 py-0.5 text-[13px] text-emerald-400">Built-in</span>
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-zinc-300">{c.text}</p>
                  </li>
                ))}
              </ul>

              <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-zinc-100">Prompt visual kanon (2D anime-manhwa)</h3>
                  <button
                    type="button"
                    onClick={copyPrompt}
                    className={`${BTN} ml-auto ${copiedPrompt ? '!border-emerald-500/50 !text-emerald-300' : ''}`}
                  >
                    {copiedPrompt ? 'Copied ✓' : 'Copy prompt'}
                  </button>
                </div>
                <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md border border-[#27272a] bg-[#121215] p-3 text-[13px] leading-relaxed text-zinc-300">{DIO_VISUAL_PROMPT}</pre>
              </div>
            </>
          )}

          {tab === 'discovered' && (
            <>
              <form
                className="space-y-3 rounded-lg border border-[#27272a] bg-[#09090b] p-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (commit(() => addDiscoveredLore({ ...draft, source: 'Manual' }), 'Lore ditambahkan.')) setDraft((d) => ({ ...d, text: '' }));
                }}
              >
                <h3 className="text-sm font-semibold text-zinc-100">Tambah lore manual</h3>
                <div>
                  <label htmlFor="lore-new-text" className="mb-1 block text-[13px] font-medium text-zinc-400">Fakta lore</label>
                  <textarea id="lore-new-text" value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} rows={2} placeholder="Contoh: Dio selalu ngopi hitam tanpa gula." className={`${FIELD} resize-y`} />
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label htmlFor="lore-new-cat" className="mb-1 block text-[13px] font-medium text-zinc-400">Kategori</label>
                    <select id="lore-new-cat" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} className={FIELD}>
                      {LORE_CATEGORIES.map((k) => <option key={k} value={k}>{k}</option>)}
                    </select>
                  </div>
                  <button type="submit" disabled={!draft.text.trim()} className={BTN_PRIMARY}>Tambah</button>
                </div>
              </form>

              {discovered.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#27272a] p-6 text-center text-sm text-zinc-500">
                  Belum ada lore tambahan. Tempel script atau transkrip, lalu setujui saran lore yang muncul.
                </p>
              ) : (
                <ul className="space-y-2">
                  {discovered.map((d) => (
                    <li key={d.id} className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
                      {editId === d.id ? (
                        <div className="space-y-3">
                          <textarea aria-label="Edit fact" value={editDraft.text} onChange={(e) => setEditDraft({ ...editDraft, text: e.target.value })} rows={2} className={`${FIELD} resize-y`} />
                          <div className="flex flex-wrap items-center gap-2">
                            <select aria-label="Category" value={editDraft.category} onChange={(e) => setEditDraft({ ...editDraft, category: e.target.value })} className={`${FIELD} w-auto`}>
                              {LORE_CATEGORIES.map((k) => <option key={k} value={k}>{k}</option>)}
                            </select>
                            <button type="button" disabled={!editDraft.text.trim()} onClick={() => commit(() => updateDiscoveredLore(d.id, editDraft), 'Lore diperbarui.') && setEditId(null)} className={BTN_PRIMARY}>Simpan</button>
                            <button type="button" onClick={() => setEditId(null)} className={BTN}>Batal</button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full border border-[#27272a] px-2 py-0.5 text-[13px] text-zinc-400">{d.category}</span>
                            <span className="text-[13px] text-zinc-600">{new Date(d.createdAt).toLocaleDateString()}</span>
                            <div className="ml-auto flex items-center gap-2">
                              {confirmDeleteId === d.id ? (
                                <>
                                  <span className="text-xs text-zinc-400">Hapus lore ini?</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (commit(() => deleteDiscoveredLore(d.id), 'Lore dihapus.')) setConfirmDeleteId(null);
                                    }}
                                    className={`${BTN} !border-rose-500/50 !text-rose-300`}
                                  >
                                    Hapus
                                  </button>
                                  <button type="button" onClick={() => setConfirmDeleteId(null)} className={BTN}>Batal</button>
                                </>
                              ) : (
                                <>
                                  <button type="button" onClick={() => { setEditId(d.id); setEditDraft({ text: d.text, category: d.category }); setConfirmDeleteId(null); }} className={BTN}>Edit</button>
                                  <button type="button" onClick={() => setConfirmDeleteId(d.id)} className={`${BTN} hover:!border-rose-500/50 hover:!text-rose-300`}>Hapus</button>
                                </>
                              )}
                            </div>
                          </div>
                          <p className="mt-2 text-sm leading-relaxed text-zinc-100">{d.text}</p>
                          {d.source && <p className="mt-1 text-[13px] italic leading-relaxed text-zinc-500">“{d.source}”</p>}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#27272a] px-5 py-3">
          <button type="button" onClick={download} className={BTN}>Export JSON</button>
          <button type="button" onClick={() => fileRef.current?.click()} className={BTN}>Import JSON</button>
          <input ref={fileRef} type="file" accept="application/json,.json" onChange={onImport} className="hidden" aria-label="Import lore JSON file" />
          <span className="text-[13px] text-zinc-500">Backup hanya untuk Discovered Lore. Core Lore bawaan kode.</span>
        </div>
      </div>
    </div>
  );
}

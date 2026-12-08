import { useCallback, useEffect, useId, useRef, useState } from 'react';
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
import { shortLabel, useActionLock } from '../core/uiFeedback.js';

// Lore Dio manager modal: Core Lore (read-only), Discovered Lore (add / edit / delete with 3-layer feedback), visual prompt copy, JSON backup.

const FIELD =
  'vs-smooth w-full rounded-lg border border-white/[0.08] bg-[#18181D] px-3 py-2 text-sm text-[#FAFAFA] placeholder:text-zinc-500 hover:border-white/[0.14] focus:border-[#F0789E]/50 focus:outline-none focus:ring-1 focus:ring-[#F0789E]/35';
const BTN =
  'vs-touch vs-spring rounded-lg border border-white/[0.08] bg-[#18181D] px-3 py-1.5 text-sm font-medium text-zinc-200 hover:border-white/[0.14] hover:bg-[#202027] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100';
const BTN_PRIMARY =
  'vs-touch vs-spring rounded-lg bg-[#FAFAFA] px-4 py-1.5 text-sm font-semibold text-[#09090B] hover:bg-[#E4E4E7] active:bg-[#D4D4D8] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/70 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100';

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
  const [exitingId, setExitingId] = useState(null);
  const [newIds, setNewIds] = useState(() => new Set());
  const prevIdsRef = useRef(discovered.map((d) => d.id));
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [addLocked, guardAdd] = useActionLock(300);
  const fileRef = useRef(null);
  const closeRef = useRef(null);
  const copyTimerRef = useRef(null);
  const fileInputId = useId();

  useEffect(() => () => clearTimeout(copyTimerRef.current), []);

  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    const prev = new Set(prevIdsRef.current);
    const added = discovered.map((d) => d.id).filter((id) => !prev.has(id));
    prevIdsRef.current = discovered.map((d) => d.id);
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
  }, [discovered]);

  const commit = useCallback(
    (fn, toastKind, okMessage) => {
      try {
        const next = fn();
        setDiscovered(next);
        onChanged?.(next);
        if (okMessage) notify?.(toastKind || 'ok', okMessage);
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
    notify?.(ok ? 'copied' : 'error', ok ? 'Prompt visual Dio disalin.' : 'Gagal menyalin. Salin manual dari kotak prompt.');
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
      notify?.('created', `Import selesai: ${r.added} baru, ${r.skipped} dilewati (sudah ada).`);
      setTab('discovered');
    } catch (err) {
      notify?.('error', err.message);
    }
  };

  const handleDelete = (item) => {
    if (exitingId === item.id) return;
    setExitingId(item.id);
    setConfirmDeleteId(null);
    const label = shortLabel(item.text, 36);
    setTimeout(() => {
      commit(() => deleteDiscoveredLore(item.id), 'deleted', `Lore “${label}” dihapus.`);
      setExitingId((cur) => (cur === item.id ? null : cur));
    }, 150);
  };

  const tabBtn = (id, label) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`vs-touch vs-spring whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 ${
        tab === id ? 'border-[#F0789E] bg-[#1E1E26]/65 text-[#FAFAFA]' : 'border-transparent text-zinc-400 hover:text-zinc-200'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="lore-title" className="vs-modal-in flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-white/[0.10] bg-[#111114] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-white/[0.06] px-5 py-4">
          <h2 id="lore-title" className="text-lg font-semibold text-[#FAFAFA]">Lore Dio &amp; Visual Canon</h2>
          <span className="text-[13px] tabular-nums text-zinc-400">{CORE_LORE.length} core · {discovered.length} discovered</span>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="vs-touch vs-spring ml-auto rounded-lg px-3 py-1.5 text-sm text-zinc-300 hover:bg-[#18181D] hover:text-[#FAFAFA] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">
            Close
          </button>
        </div>

        <div role="tablist" aria-label="Lore sections" className="flex gap-1 overflow-x-auto border-b border-white/[0.06] px-3">
          {tabBtn('core', 'Core Lore')}
          {tabBtn('discovered', `Discovered Lore (${discovered.length})`)}
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5" role="tabpanel">
          {tab === 'core' && (
            <>
              <ul className="space-y-2">
                {CORE_LORE.map((c) => (
                  <li key={c.id} className="rounded-lg border border-white/[0.06] bg-[#09090B] p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-[#FAFAFA]">{c.label}</span>
                      <span className="rounded-full border border-white/[0.10] bg-[#18181D] px-2 py-0.5 text-xs text-zinc-300">{c.category}</span>
                      <span className="rounded-full border border-[#34D399]/35 bg-[#34D399]/10 px-2 py-0.5 text-xs text-[#34D399]">Built-in</span>
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-zinc-300">{c.text.replace(/Dio Vesper/g, 'Dio')}</p>
                  </li>
                ))}
              </ul>

              <div className="rounded-lg border border-white/[0.06] bg-[#09090B] p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#FAFAFA]">Prompt visual kanon (2D anime-manhwa)</h3>
                  <button
                    type="button"
                    onClick={copyPrompt}
                    className={`${BTN} ml-auto ${copiedPrompt ? '!border-[#34D399]/50 !text-[#34D399]' : ''}`}
                  >
                    {copiedPrompt ? 'Copied ✓' : 'Copy prompt'}
                  </button>
                </div>
                <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md border border-white/[0.06] bg-[#111114] p-3 text-[13px] leading-relaxed text-zinc-300">{DIO_VISUAL_PROMPT}</pre>
              </div>
            </>
          )}

          {tab === 'discovered' && (
            <>
              <form
                className="space-y-3 rounded-lg border border-white/[0.06] bg-[#09090B] p-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = draft.text.trim();
                  if (!trimmed) return;
                  guardAdd(() => {
                    if (commit(() => addDiscoveredLore({ ...draft, text: trimmed, source: 'Manual' }), 'created', `Lore “${shortLabel(trimmed, 36)}” ditambahkan.`)) {
                      setDraft((d) => ({ ...d, text: '' }));
                    }
                  });
                }}
              >
                <h3 className="text-sm font-semibold text-[#FAFAFA]">Tambah lore manual</h3>
                <div>
                  <label htmlFor="lore-new-text" className="mb-1 block text-[13px] font-medium text-zinc-300">Fakta lore</label>
                  <textarea id="lore-new-text" name="lore-new-text" value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} rows={2} placeholder="Contoh: Dio selalu ngopi hitam tanpa gula." className={`${FIELD} resize-y`} />
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label htmlFor="lore-new-cat" className="mb-1 block text-[13px] font-medium text-zinc-300">Kategori</label>
                    <select id="lore-new-cat" name="lore-new-cat" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} className={FIELD}>
                      {LORE_CATEGORIES.map((k) => <option key={k} value={k}>{k}</option>)}
                    </select>
                  </div>
                  <button type="submit" disabled={!draft.text.trim() || addLocked} className={BTN_PRIMARY}>Tambah</button>
                </div>
              </form>

              {discovered.length === 0 ? (
                <p className="rounded-lg border border-dashed border-white/[0.10] p-6 text-center text-sm text-zinc-400">
                  Belum ada lore tambahan. Tempel script atau transkrip, lalu setujui saran lore yang muncul.
                </p>
              ) : (
                <ul className="space-y-2">
                  {discovered.map((d) => {
                    const editTaId = `modal-lore-text-${d.id}`;
                    const editCatId = `modal-lore-cat-${d.id}`;
                    return (
                      <li
                        key={d.id}
                        className={`rounded-lg border border-white/[0.06] bg-[#09090B] p-3 ${
                          newIds.has(d.id) ? 'vs-item-enter vs-flash-new' : ''
                        } ${exitingId === d.id ? 'vs-item-exit' : ''}`}
                      >
                        {editId === d.id ? (
                          <div className="space-y-3">
                            <textarea id={editTaId} name={editTaId} aria-label="Edit fact" value={editDraft.text} onChange={(e) => setEditDraft({ ...editDraft, text: e.target.value })} rows={2} className={`${FIELD} resize-y`} />
                            <div className="flex flex-wrap items-center gap-2">
                              <select id={editCatId} name={editCatId} aria-label="Category" value={editDraft.category} onChange={(e) => setEditDraft({ ...editDraft, category: e.target.value })} className={`${FIELD} w-auto`}>
                                {LORE_CATEGORIES.map((k) => <option key={k} value={k}>{k}</option>)}
                              </select>
                              <button type="button" disabled={!editDraft.text.trim()} onClick={() => commit(() => updateDiscoveredLore(d.id, editDraft), 'saved', `Lore “${shortLabel(editDraft.text, 36)}” diperbarui.`) && setEditId(null)} className={BTN_PRIMARY}>Simpan</button>
                              <button type="button" onClick={() => setEditId(null)} className={BTN}>Batal</button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full border border-white/[0.10] bg-[#18181D] px-2 py-0.5 text-xs text-zinc-300">{d.category}</span>
                              <span className="text-xs tabular-nums text-zinc-500">{new Date(d.createdAt).toLocaleDateString()}</span>
                              <div className="ml-auto flex items-center gap-2">
                                {confirmDeleteId === d.id ? (
                                  <span className="vs-pop-in flex items-center gap-2">
                                    <span className="text-xs text-zinc-300">Hapus lore ini?</span>
                                    <button
                                      type="button"
                                      disabled={exitingId === d.id}
                                      onClick={() => handleDelete(d)}
                                      className="vs-spring rounded-md bg-[#E11D48] px-3 py-1 text-xs font-semibold text-white hover:bg-[#F43F5E] active:scale-[0.96]"
                                    >
                                      Hapus
                                    </button>
                                    <button type="button" onClick={() => setConfirmDeleteId(null)} className={BTN}>Batal</button>
                                  </span>
                                ) : (
                                  <>
                                    <button type="button" onClick={() => { setEditId(d.id); setEditDraft({ text: d.text, category: d.category }); setConfirmDeleteId(null); }} className={BTN}>Edit</button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(d.id)}
                                      className={`${BTN} !border-[#FB7185]/30 !text-[#FB7185] hover:!border-[#FB7185]/60 hover:!bg-[#E11D48]/15 hover:!text-rose-200`}
                                    >
                                      Hapus
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                            <p className="mt-2 text-sm leading-relaxed text-[#FAFAFA]">{d.text}</p>
                            {d.source && <p className="mt-1 text-[13px] italic leading-relaxed text-zinc-400">“{d.source}”</p>}
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] px-5 py-3">
          <button type="button" onClick={download} className={BTN}>Export JSON</button>
          <button type="button" onClick={() => fileRef.current?.click()} className={BTN}>Import JSON</button>
          <input id={fileInputId} name="modal-import-lore-json" ref={fileRef} type="file" accept="application/json,.json" onChange={onImport} className="hidden" aria-label="Import lore JSON file" />
          <span className="text-[13px] text-zinc-400">Backup hanya untuk Discovered Lore. Core Lore bawaan kode.</span>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { parseSopOutput } from '../core/sopParser.js';
import { loadLoreRules } from '../core/storageAdapter.js';
import { BTN, BTN_AMBER, Dot, INPUT } from './ui.jsx';

// Modal: Smart SOP Importer. Props: open, onClose, episode, onApply(parsed, replaceBlocks)

const SOP_SECTIONS = [
  ['fileNaming', 'File name'],
  ['youtubeTitle', 'YouTube title'],
  ['abTest', 'A/B testing packages'],
  ['notion', 'Notion properties'],
  ['script', 'Roleplay script (FASE 1 to 5)'],
  ['shorts', 'TikTok / Shorts cut'],
  ['sfx', 'Pixabay SFX keywords'],
  ['metadata', 'YouTube metadata'],
];

export default function SopImportModal({ open, onClose, episode, onApply }) {
  const [text, setText] = useState('');
  const [replaceBlocks, setReplaceBlocks] = useState(true);
  const [loreRules, setLoreRules] = useState([]);

  useEffect(() => {
    if (!open) return;
    setText('');
    setReplaceBlocks(true);
    setLoreRules(loadLoreRules());
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const parsed = useMemo(() => (text.trim() ? parseSopOutput(text, { loreRules }) : null), [text, loreRules]);

  if (!open) return null;

  const p = parsed?.episode;
  const canApply = Boolean(parsed) && parsed.matchedSections > 0;
  const apply = () => {
    onApply(parsed, replaceBlocks);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="sop-title" className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#27272a] bg-[#121215] shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-[#27272a] px-5 py-3">
          <div>
            <h2 id="sop-title" className="text-base font-semibold text-zinc-100">Import SOP</h2>
            <p className="mt-0.5 text-[13px] text-zinc-500">Paste the full "execute sesuai format" output from your Gemini Gem. It is applied to: {episode.title || 'Untitled episode'}.</p>
          </div>
          <button type="button" onClick={onClose} className={BTN}>Close</button>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <textarea id="sop-import-text" name="sop-import-text" value={text} onChange={(e) => setText(e.target.value)} rows={9} placeholder="Paste the full SOP output here, including its section headings." aria-label="SOP output" className={`${INPUT} resize-y font-mono text-[13px] leading-relaxed`} />

          {parsed && (
            <>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Detected sections">
                {SOP_SECTIONS.map(([key, label]) => (
                  <li key={key} className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[13px] ${parsed.found[key] ? 'border-emerald-500/30 text-emerald-400' : 'border-[#27272a] text-zinc-500'}`}>
                    <Dot tone={parsed.found[key] ? 'ok' : 'idle'} />
                    <span>{label}</span>
                  </li>
                ))}
              </ul>

              <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3 text-sm text-zinc-300">
                <p><span className="text-zinc-500">Title:</span> {p.title || 'not found'}</p>
                <p className="mt-1 text-[13px] text-zinc-500">{p.blocks.length} script blocks, {p.abPackets.length} A/B packages, {p.chapters.length} timestamps, {p.sfxKeywords.length} SFX keywords, {p.tags.length} tags</p>
              </div>

              {parsed.warnings.length > 0 && (
                <div className="rounded-lg border border-[#D4A359]/30 bg-[#D4A359]/10 p-3" role="status">
                  <p className="text-sm font-medium text-[#D4A359]">{parsed.warnings.length} {parsed.warnings.length === 1 ? 'warning' : 'warnings'}</p>
                  <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto text-[13px] text-[#D4A359]/90">{parsed.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
                </div>
              )}

              {p.blocks.length > 0 && episode.blocks.length > 0 && (
                <label htmlFor="sop-replace-blocks" className="flex items-start gap-2 text-sm text-zinc-300">
                  <input id="sop-replace-blocks" name="sop-replace-blocks" type="checkbox" checked={replaceBlocks} onChange={(e) => setReplaceBlocks(e.target.checked)} className="mt-0.5 accent-[#F0789E]" />
                  <span>Replace the current {episode.blocks.length} script blocks with the imported ones</span>
                </label>
              )}
            </>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-[#27272a] px-5 py-3">
          <p className="text-[13px] text-zinc-500">Empty sections never erase what the episode already has.</p>
          <button type="button" onClick={apply} disabled={!canApply} className={BTN_AMBER}>Parse &amp; Apply to Episode</button>
        </footer>
      </div>
    </div>
  );
}

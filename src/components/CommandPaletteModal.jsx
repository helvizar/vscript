import { useEffect, useMemo, useRef, useState } from 'react';
import { SHORTCUTS, searchCommands } from '../core/commands.js';

// Ctrl+K / Cmd+K Command Palette and keyboard cheat-sheet.
// Type to filter, Up / Down to move, Enter to run, Esc to close. Focus is trapped inside and returns to where it was.
// Props: open, onClose(), commands [{ id, group, label, hint?, run() }]
// Keys pressed inside the palette never reach the rest of the app (so Space and M do not drive the teleprompter underneath).

const Kbd = ({ children }) => (
  <kbd className="rounded border border-[#3f3f46] bg-[#09090b] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-zinc-300">{children}</kbd>
);

export default function CommandPaletteModal({ open, onClose, commands }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const rootRef = useRef(null);
  const returnFocus = useRef(null);

  const results = useMemo(() => searchCommands(commands, query), [commands, query]);

  // Open: remember the focused element, reset the search, focus the input. Close: give focus back.
  useEffect(() => {
    if (!open) return undefined;
    returnFocus.current = document.activeElement;
    setQuery('');
    setActive(0);
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      clearTimeout(t);
      const el = returnFocus.current;
      if (el && el.isConnected && typeof el.focus === 'function') el.focus();
    };
  }, [open]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, results]);

  if (!open) return null;

  const run = (cmd) => {
    if (!cmd) return;
    onClose();
    setTimeout(() => cmd.run(), 0); // after the palette has released focus
  };

  const onKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    e.stopPropagation(); // keep Space, M, arrows and Esc away from modals underneath
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (results.length ? (i + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === 'Home' && e.target === inputRef.current && !query) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(results[active]);
    } else if (e.key === 'Tab') {
      // Focus trap: the palette has the input plus a few buttons.
      const focusable = [...rootRef.current.querySelectorAll('input, button:not([disabled])')];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  let lastGroup = '';
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/70 p-4 pt-[10vh] backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={rootRef} role="dialog" aria-modal="true" aria-label="Command palette and keyboard shortcuts" onKeyDown={onKeyDown} className="flex max-h-[78vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-[#27272a] bg-[#121215] shadow-2xl">
        <div className="flex items-center gap-2 border-b border-[#27272a] px-4 py-3">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-zinc-500" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
          <input
            ref={inputRef}
            id="cmd-palette-search"
            name="cmd-palette-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            role="combobox"
            aria-expanded="true"
            aria-controls="cmd-list"
            aria-activedescendant={results[active] ? `cmd-${results[active].id}` : undefined}
            aria-label="Search commands"
            placeholder="Type a command or tab name..."
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          <Kbd>Esc</Kbd>
        </div>

        <ul id="cmd-list" ref={listRef} role="listbox" aria-label="Commands" className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {!results.length && <li className="px-3 py-6 text-center text-sm text-zinc-500" role="presentation">No command matches “{query}”.</li>}
          {results.map((c, i) => {
            const header = c.group !== lastGroup && !query;
            lastGroup = c.group;
            return (
              <li key={c.id} role="presentation">
                {header && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{c.group}</p>}
                <div
                  id={`cmd-${c.id}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => i !== active && setActive(i)}
                  onClick={() => run(c)}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm ${i === active ? 'bg-[#1E1E26] text-[#FAFAFA] shadow-[inset_2px_0_0_0_#F0789E]' : 'text-zinc-300'}`}
                >
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  {c.hint && <span className="shrink-0 text-xs text-zinc-500">{c.hint}</span>}
                  {query && <span className="shrink-0 rounded-full border border-[#27272a] px-1.5 text-[11px] text-zinc-500">{c.group}</span>}
                </div>
              </li>
            );
          })}
        </ul>

        <section aria-label="Keyboard shortcuts" className="border-t border-[#27272a] bg-[#0e0e11] px-4 py-3">
          <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Keyboard shortcuts</h2>
          <ul className="grid gap-x-4 gap-y-1.5 text-[13px] text-zinc-300 sm:grid-cols-2">
            {SHORTCUTS.map((s) => (
              <li key={s.label} className="flex items-center gap-2">
                <span className="flex shrink-0 items-center gap-1">
                  {s.keys.map((k, i) => (
                    <span key={k} className="flex items-center gap-1">{i > 0 && <span className="text-zinc-600">+</span>}<Kbd>{k}</Kbd></span>
                  ))}
                </span>
                <span className="min-w-0 truncate text-zinc-400">{s.label}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

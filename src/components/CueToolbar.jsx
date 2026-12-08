import { PACING_CUES, VOCAL_CUES } from '../core/cues.js';
import { BTN_SMALL, Panel } from './ui.jsx';

// Quick Cue Toolbar (right HUD in 5-Act Script & Pacing and TikTok & IG Studio).
// Compact vertical rhythm so all vocal and pacing/SFX cues fit cleanly above the fold at 1024x904.

export default function CueToolbar({ target, onInsert }) {
  const where = target ? `Inserts at cursor in ${target.label || `Act ${target.act}`}` : 'Click inside a script text box first';
  return (
    <Panel title="Quick Cue Toolbar" hint={where} className="!p-3.5">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Vocal register</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Insert vocal register cue">
        {VOCAL_CUES.map((c) => (
          <button
            key={c.key}
            type="button"
            title={c.hint}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onInsert(c.tag, 0)}
            className="vs-spring rounded-full border px-2.5 py-0.5 font-mono text-xs font-medium hover:brightness-125 active:scale-[0.95] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60"
            style={{ color: c.hex, borderColor: `${c.hex}40`, backgroundColor: `${c.hex}1A` }}
          >
            {c.tag}
          </button>
        ))}
      </div>
      <p className="mb-1 mt-2.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Pacing &amp; sound</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Insert pause or SFX cue">
        {PACING_CUES.map(([label, tag, back]) => (
          <button
            key={label}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onInsert(tag, back)}
            className={`${BTN_SMALL} !px-2 !py-0.5 font-mono !text-xs`}
          >
            {label}
          </button>
        ))}
      </div>
    </Panel>
  );
}

/** Inserts `tag` at the caret of a controlled textarea. Returns { value, caret } for the caller to store. */
export function insertAtCaret(el, tag, caretBack = 0) {
  const s = el.selectionStart ?? el.value.length;
  const e = el.selectionEnd ?? s;
  const before = el.value.slice(0, s);
  const after = el.value.slice(e);
  const lead = before && !/[\s]$/.test(before) ? ' ' : '';
  const trail = after && !/^[\s]/.test(after) ? ' ' : '';
  const value = `${before}${lead}${tag}${trail}${after}`;
  const caret = before.length + lead.length + tag.length - caretBack;
  return { value, caret };
}

import { PACING_CUES, VOCAL_CUES } from '../core/cues.js';
import { BTN_SMALL, Panel } from './ui.jsx';

// Quick Cue Toolbar (right HUD in 5-Act Script & Pacing and TikTok & IG Studio). One click inserts a tag at the
// cursor of the text box you used last. onMouseDown is prevented so the text box keeps its focus and caret.
// v1.6.0: vocal register tags [DEEP] [WARM] [WHISPER] [SOFT] [LOW VOICE] with their own pill colors,
// next to [PAUSE 1.5s] [PAUSE 2s] [PAUSE 3s] [SFX: ].
// Props: target { act?, label?, blockId? } | null, onInsert(tag, caretBack)

export default function CueToolbar({ target, onInsert }) {
  const where = target ? `Inserts at the cursor in ${target.label || `Act ${target.act}`}` : 'Click inside a script text box first';
  return (
    <Panel title="Quick Cue Toolbar" hint={where}>
      <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-zinc-500">Vocal register</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Insert vocal register cue">
        {VOCAL_CUES.map((c) => (
          <button
            key={c.key}
            type="button"
            title={c.hint}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onInsert(c.tag, 0)}
            className="rounded-full border px-3 py-1 font-mono text-[13px] font-medium transition-colors hover:brightness-125 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
            style={{ color: c.hex, borderColor: `${c.hex}66`, backgroundColor: `${c.hex}14` }}
          >
            {c.tag}
          </button>
        ))}
      </div>
      <p className="mb-1.5 mt-3 text-xs font-medium uppercase tracking-wide text-zinc-500">Pacing and sound</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Insert pause or SFX cue">
        {PACING_CUES.map(([label, tag, back]) => (
          <button key={label} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onInsert(tag, back)} className={`${BTN_SMALL} font-mono`}>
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

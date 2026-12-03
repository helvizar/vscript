import { BTN_SMALL, Panel } from './ui.jsx';

// Quick Cue Toolbar (right HUD, 5-Act Script & Pacing). One click inserts a tag at the cursor of the phase text box
// you used last. onMouseDown is prevented so the text box keeps its focus and caret while you click.
// Props: target { act, blockId } | null, onInsert(tag, caretBack)

const CUES = [
  ['[PAUSE 1.5s]', '[PAUSE 1.5s]', 0],
  ['[PAUSE 2s]', '[PAUSE 2s]', 0],
  ['[PAUSE 3s]', '[PAUSE 3s]', 0],
  ['[WHISPER]', '[WHISPER]', 0],
  ['[SOFT]', '[SOFT]', 0],
  ['[LOW VOICE]', '[LOW VOICE]', 0],
  ['[SFX: ]', '[SFX: ]', 1],
];

export default function CueToolbar({ target, onInsert }) {
  return (
    <Panel title="Quick Cue Toolbar" hint={target ? `Inserts at the cursor in Act ${target.act}` : 'Click inside an Act text box first'}>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Insert cue">
        {CUES.map(([label, tag, back]) => (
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

import { useId, useMemo, useRef, useState } from 'react';
import { generateBedtimeStory } from '../core/geminiService.js';
import { STORY_TROPES, STORY_WPM } from '../core/liveStudio.js';
import { buildLorePromptContext } from '../core/loreStore.js';
import { buildStoryPrompt, generateLocalStory, normalizeStoryJson, storyStats, storyToEpisode } from '../core/storyScript.js';
import { buildSpeakerMap, cleanSpeakerName, insertSpeakerAt, isSpeakerName, parseSpeakerLine } from '../core/speakers.js';
import { BTN, BTN_AMBER, BTN_SMALL, INPUT, Panel, Pill } from './ui.jsx';

// Live Studio > Bedtime Story Script Editor (right 40%).
// Multi-character dialogue as [CHARACTER NAME]: dialogue, 1-click speaker insert, optional AI / 0-quota story generator,
// and Send to Recording Studio (color-coded teleprompter).
// Props: session, onChange(changes), notify, hasKey, onSendToRecording(episode)

const REGISTERS = ['aku - kamu', 'gue - lu', 'saya - kamu'];
const MAX_CHARACTERS = 5;

function Swatch({ hex }) {
  return <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: hex }} aria-hidden="true" />;
}

/** Script lines in their speaker colors. A speaker stays active until the next tag or a blank line. */
function ColorPreview({ script, colors }) {
  let current = null;
  const lines = script.split('\n');
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      current = null;
      rows.push(<div key={i} className="h-2" aria-hidden="true" />);
      continue;
    }
    const p = parseSpeakerLine(line);
    if (p) current = p.speaker;
    const hex = current ? colors.get(current)?.hex : undefined;
    if (!p && /^\s*\[[^\]]*\]\s*$/.test(line)) {
      rows.push(<p key={i} className="text-xs italic text-zinc-600">{line.trim()}</p>);
      continue;
    }
    rows.push(
      <p key={i} className="text-sm leading-relaxed" style={{ color: hex || '#d4d4d8' }}>
        {p && <span className="mr-1.5 rounded border px-1 py-px align-middle text-[11px] font-semibold tracking-wide" style={{ borderColor: `${hex}66`, backgroundColor: `${hex}1a` }}>{p.speaker}</span>}
        {p ? p.rest : line}
      </p>
    );
  }
  return <div className="max-h-72 space-y-0.5 overflow-y-auto rounded-lg border border-[#27272a] bg-[#09090b] p-3">{rows}</div>;
}

export default function BedtimeStoryEditor({ session, onChange, notify, hasKey, onSendToRecording }) {
  const story = session.story;
  const ids = { premise: useId(), trope: useId(), reg: useId(), min: useId(), script: useId(), outline: useId(), name: useId() };
  const area = useRef(null);
  const [register, setRegister] = useState('aku - kamu');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [showOutline, setShowOutline] = useState(false);

  const storyMinutes = useMemo(() => session.segments.filter((s) => s.kind === 'story').reduce((n, s) => n + s.minutes, 0) || 20, [session.segments]);
  const stats = useMemo(() => storyStats(story.script), [story.script]);
  const colors = useMemo(() => buildSpeakerMap(story.script, story.characters), [story.script, story.characters]);
  const setStory = (changes) => onChange({ story: { ...story, ...changes } });
  const lengthTone = !story.script.trim() ? 'idle' : Math.abs(stats.minutes - storyMinutes) <= storyMinutes * 0.25 ? 'ok' : 'warn';

  const insertSpeaker = (name) => {
    const el = area.current;
    const caret = el && document.activeElement === el ? el.selectionStart : el && el.dataset.caret ? Number(el.dataset.caret) : story.script.length;
    const r = insertSpeakerAt(story.script, caret, name);
    setStory({ script: r.value });
    requestAnimationFrame(() => {
      if (!area.current) return;
      area.current.focus();
      area.current.setSelectionRange(r.caret, r.caret);
    });
  };

  const addCharacter = () => {
    const name = cleanSpeakerName(newName);
    if (!isSpeakerName(name)) return notify('warn', 'Use a name that starts with a letter, up to 24 characters. Cue words like PAUSE or SFX are reserved.');
    if (story.characters.includes(name)) return notify('warn', `${name} is already in the cast.`);
    if (story.characters.length >= MAX_CHARACTERS) return notify('warn', `A story holds at most ${MAX_CHARACTERS} characters.`);
    setStory({ characters: [...story.characters, name] });
    setNewName('');
  };
  const removeCharacter = (name) => {
    if (story.characters.length <= 1) return;
    setStory({ characters: story.characters.filter((c) => c !== name) });
  };

  const input = () => ({ characters: story.characters, premise: story.premise, trope: story.trope, register, minutes: storyMinutes });
  const confirmReplace = (what) => !story.script.trim() || window.confirm(`${what} replaces the current story script. Continue?`);

  const runLocal = () => {
    if (!confirmReplace('The local template')) return;
    const r = generateLocalStory(input());
    setStory({ outline: r.outline, script: r.script });
    setShowOutline(true);
    notify('ok', 'Starter outline and script written. 0 quota used. Expand each beat, or use AI Generate for a full-length draft.');
  };

  const runAi = async () => {
    if (!confirmReplace('AI Generate')) return;
    setBusy(true);
    setBusyText('Preparing...');
    try {
      const r = await generateBedtimeStory(input(), { onStatus: (s) => setBusyText(s.message || 'Working...') });
      setStory({ outline: r.outline, script: r.script });
      setShowOutline(true);
      notify('ok', `Story draft ready (${storyStats(r.script).words.toLocaleString()} words).${r.fellBack ? ' A backup model answered.' : ''}`);
    } catch (e) {
      notify('error', e.kind === 'quota' ? `${e.message} Use Copy Prompt (0 Quota) or the Local Template instead.` : e.message);
    } finally {
      setBusy(false);
      setBusyText('');
    }
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(buildStoryPrompt({ ...input(), loreText: buildLorePromptContext(), includeSystem: true }));
      notify('ok', 'Story prompt copied. Paste it in a free web chat, then paste the JSON it returns into "Paste AI JSON" below. 0 quota used.');
    } catch {
      notify('error', 'Could not copy automatically.');
    }
  };

  const [pasted, setPasted] = useState('');
  const applyPasted = () => {
    try {
      const r = normalizeStoryJson(pasted);
      if (!r.script) throw new Error('The JSON has no "script" text.');
      if (!confirmReplace('The pasted story')) return;
      setStory({ outline: r.outline || story.outline, script: r.script });
      setPasted('');
      notify('ok', 'Pasted story applied. 0 quota used.');
    } catch (e) {
      notify('error', e.message);
    }
  };

  const send = () => {
    if (!story.script.trim()) return notify('warn', 'Write or generate the story script first.');
    onSendToRecording(storyToEpisode(session));
  };

  return (
    <div className="min-w-0 space-y-3.5">
      <Panel
        title="Bedtime Story Script"
        hint="Format each line as [CHARACTER NAME]: dialogue"
        action={
          <button type="button" onClick={send} disabled={!story.script.trim()} className={BTN_AMBER}>
            Send to Recording Studio
          </button>
        }
      >
        <div className="space-y-3">
          <div>
            <p className="text-sm font-medium text-zinc-200">Cast</p>
            <ul className="mt-1.5 flex flex-wrap items-center gap-1.5" aria-label="Characters">
              {story.characters.map((name) => {
                const hex = colors.get(name)?.hex || '#A1A1AA';
                return (
                  <li
                    key={name}
                    className="inline-flex items-center overflow-hidden rounded-full border"
                    style={{ borderColor: `${hex}40`, backgroundColor: `${hex}1A` }}
                  >
                    <button
                      type="button"
                      onClick={() => insertSpeaker(name)}
                      title={`Insert [${name}]: at the cursor`}
                      onMouseDown={(e) => e.preventDefault()}
                      className="vs-touch inline-flex items-center gap-1.5 py-1 pl-2.5 pr-2 text-[13px] font-semibold hover:brightness-125 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F0789E]/60"
                      style={{ color: hex }}
                    >
                      <Swatch hex={hex} />[{name}]:
                    </button>
                    {story.characters.length > 1 && (
                      <button type="button" onClick={() => removeCharacter(name)} aria-label={`Remove ${name} from the cast`} className="px-2 py-1 text-zinc-400 hover:text-[#FB7185] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F0789E]/60">
                        <span aria-hidden="true">✕</span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="mt-2 flex gap-2">
              <label htmlFor={ids.name} className="sr-only">New character name</label>
              <input id={ids.name} value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCharacter()} placeholder="Custom character, e.g. RAYA" maxLength={24} className={`${INPUT} !py-1.5`} />
              <button type="button" onClick={addCharacter} disabled={!newName.trim()} className={BTN}>Add</button>
            </div>
            <p className="mt-1.5 text-[13px] text-zinc-500">Click a name to insert its tag at the cursor. DIO is signature rose, the 2nd character ice sky blue, the 3rd soft mint, and the 4th+ soft lavender.</p>
          </div>

          <div>
            <label htmlFor={ids.script} className="text-sm font-medium text-zinc-200">Script</label>
            <textarea
              id={ids.script}
              ref={area}
              value={story.script}
              onChange={(e) => setStory({ script: e.target.value })}
              onSelect={(e) => { e.currentTarget.dataset.caret = String(e.currentTarget.selectionStart); }}
              rows={14}
              placeholder={`[${story.characters[0]}]: [SOFT] Malam ini ceritanya mulai pelan-pelan.\n[${story.characters[1] || story.characters[0]}]: [WARM] Duduk sini, jangan berdiri terus.`}
              className={`${INPUT} mt-1 resize-y font-mono !text-[13px] leading-relaxed`}
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px]">
              <Pill tone={lengthTone} title={`Estimated at ${STORY_WPM} WPM. The tags are not counted.`}>
                {stats.words.toLocaleString()} words · ~{stats.minutes.toFixed(1)} min
              </Pill>
              <span className="text-zinc-500">target {storyMinutes} min</span>
              {stats.speakers.map((s) => {
                const hex = colors.get(s.name)?.hex || '#A1A1AA';
                return (
                  <span
                    key={s.name}
                    className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums"
                    style={{ borderColor: `${hex}40`, backgroundColor: `${hex}1A`, color: hex }}
                  >
                    <Swatch hex={hex} />
                    {s.name} {s.lines}
                  </span>
                );
              })}
              {stats.untagged > 0 && <Pill tone="warn" title="Lines after a blank line need their own [NAME]: tag to get a speaker.">{stats.untagged} untagged</Pill>}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setShowPreview((v) => !v)} aria-expanded={showPreview} className={BTN_SMALL}>
              {showPreview ? 'Hide color preview' : 'Color preview'}
            </button>
            <button type="button" onClick={() => setShowOutline((v) => !v)} aria-expanded={showOutline} className={BTN_SMALL}>
              {showOutline ? 'Hide outline' : 'Outline'}
            </button>
          </div>
          {showPreview && (story.script.trim() ? <ColorPreview script={story.script} colors={colors} /> : <p className="text-[13px] text-zinc-500">Nothing to preview yet.</p>)}
          {showOutline && (
            <div>
              <label htmlFor={ids.outline} className="sr-only">Story outline</label>
              <textarea id={ids.outline} value={story.outline} onChange={(e) => setStory({ outline: e.target.value })} rows={7} placeholder="6-beat outline. Generate one below or write your own." className={`${INPUT} resize-y !text-[13px]`} />
            </div>
          )}
        </div>
      </Panel>

      <Panel title="Story generator" hint="Optional. Write the script yourself, or draft an outline and script here.">
        <div className="space-y-3">
          <div>
            <label htmlFor={ids.premise} className="text-sm font-medium text-zinc-200">Premise</label>
            <input id={ids.premise} value={story.premise} onChange={(e) => setStory({ premise: e.target.value })} placeholder="e.g. dua orang yang terjebak hujan di pos jaga" maxLength={600} className={`${INPUT} mt-1`} />
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label htmlFor={ids.trope} className="text-sm font-medium text-zinc-200">Trope</label>
              <select id={ids.trope} value={story.trope} onChange={(e) => setStory({ trope: e.target.value })} className={`${INPUT} mt-1`}>
                {STORY_TROPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={ids.reg} className="text-sm font-medium text-zinc-200">Pronoun register</label>
              <select id={ids.reg} value={register} onChange={(e) => setRegister(e.target.value)} className={`${INPUT} mt-1`}>
                {REGISTERS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={runAi} disabled={busy || !hasKey} className={BTN_AMBER}>
              {busy ? busyText || 'Writing...' : 'AI Generate'}
            </button>
            <button type="button" onClick={runLocal} disabled={busy} className={BTN}>Local Template (0 Quota)</button>
            <button type="button" onClick={copyPrompt} disabled={busy} className={BTN}>Copy Prompt (0 Quota)</button>
          </div>
          {!hasKey && <p className="text-[13px] text-[#D4A359]">AI Generate needs a Gemini key in Settings. The local template and Copy Prompt work without one.</p>}
          <details className="rounded-lg border border-white/[0.06] bg-[#09090B] px-3 py-2">
            <summary className="cursor-pointer text-[13px] font-medium text-zinc-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">Paste AI JSON (from Copy Prompt)</summary>
            <div className="mt-2 space-y-2">
              <label htmlFor={`${ids.script}-json`} className="sr-only">AI JSON</label>
              <textarea id={`${ids.script}-json`} value={pasted} onChange={(e) => setPasted(e.target.value)} rows={4} placeholder='{ "title": "...", "outline": "...", "script": "[DIO]: ..." }' className={`${INPUT} resize-y font-mono !text-xs`} />
              <button type="button" onClick={applyPasted} disabled={!pasted.trim()} className={BTN_SMALL}>Apply pasted story</button>
            </div>
          </details>
        </div>
      </Panel>
    </div>
  );
}

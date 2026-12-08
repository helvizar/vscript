import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { generateShortForm } from '../core/geminiService.js';
import { buildLorePromptContext } from '../core/loreStore.js';
import { parseLooseJson } from '../core/releaseText.js';
import {
  REPLY_TONES, SHORT_MODES, SHORT_REGISTERS, SOUND_STYLES, POV_SCENES, TEASER_WORDS,
  buildShortPrompt, checkShort, durationStatus, estimateShort, fitCliffhanger, generateLocalShort, modeOf, normalizeShortJson, pullCliffhanger, shortToEpisode,
} from '../core/shortForm.js';
import CueToolbar, { insertAtCaret } from './CueToolbar.jsx';
import { BTN, BTN_AMBER, CopyButton, GRID_60_40, INPUT, Panel, Pill, STICKY_COL, segmentCls } from './ui.jsx';

// Episode Studio > TikTok & IG Studio, 60% / 40%.
//   Left   mode picker, mode inputs, generate row (AI / 0-quota template / Manual AI Bridge), 4-part Output Card
//   Right  live 9:16 frame with the 3-second hook, duration meter, Send to Recording Studio, Quick Cue Toolbar
// Works with no episode content. "Pull Cliffhanger from Active Episode" is optional.
// Props: draft, setDraft(fn), episode (active, optional source), notify, hasKey, onSendToRecording(shortEpisode)

const SEG = 'inline-flex overflow-hidden rounded-lg border border-[#27272a]';

function Section({ n, title, hint, action, children }) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-full border border-[#F0789E]/35 bg-[#F0789E]/12 text-xs font-semibold text-[#F0789E]" aria-hidden="true">{n}</span>
        <h4 className="text-sm font-semibold text-zinc-100">{title}</h4>
        {hint && <span className="text-[13px] text-zinc-500">{hint}</span>}
        <span className="ml-auto">{action}</span>
      </div>
      {children}
    </div>
  );
}

/** Live 9:16 frame: the 3-second hook overlay as bold vertical text, caption mock at the bottom. */
function PhoneFrame({ hook, caption, hashtags }) {
  return (
    <div className="mx-auto w-full max-w-[260px]">
      <div
        className="relative aspect-[9/16] w-full overflow-hidden rounded-[1.4rem] border-2 border-zinc-700 bg-[#09090B]"
        style={{ containerType: 'inline-size', backgroundImage: 'radial-gradient(ellipse at 50% 38%, rgba(240,120,158,0.14), transparent 62%)' }}
        role="img"
        aria-label={`9:16 preview. Hook overlay: ${hook || 'empty'}`}
      >
        <span className="absolute left-3 top-3 rounded-full border border-zinc-700 bg-black/50 px-2 py-0.5 text-zinc-300" style={{ fontSize: '4.2cqw' }}>0:00 - 0:03 hook</span>
        <div className="absolute inset-x-0 top-[26%] flex justify-center px-[9%]">
          <p className={`text-center font-extrabold uppercase tracking-tight [text-shadow:0_2px_10px_rgba(0,0,0,0.9)] ${hook ? 'text-zinc-50' : 'text-zinc-700'}`} style={{ fontSize: '9.4cqw', lineHeight: 1.12 }}>
            {hook || 'Hook text goes here'}
          </p>
        </div>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-[6%] pb-[5%] pt-[18%]">
          <p className="font-semibold text-zinc-100" style={{ fontSize: '4.4cqw' }}>@diovesper</p>
          <p className="mt-0.5 line-clamp-2 text-zinc-300" style={{ fontSize: '4cqw', lineHeight: 1.3 }}>{caption || 'Caption appears here'}</p>
          <p className="mt-0.5 line-clamp-1 text-[#F0789E]/90" style={{ fontSize: '3.8cqw' }}>{hashtags}</p>
        </div>
        <div className="absolute bottom-[22%] right-[4%] flex flex-col items-center gap-[1.2cqw] text-zinc-500" aria-hidden="true" style={{ fontSize: '4cqw' }}>
          <span>♥</span><span>💬</span><span>↗</span>
        </div>
      </div>
    </div>
  );
}

/** 0-70s meter. The mode's target window is shaded; a marker shows the estimated spoken duration. */
function DurationMeter({ seconds, mode }) {
  const m = modeOf(mode);
  const status = durationStatus(seconds, mode);
  const SCALE = 70;
  const pct = (s) => `${Math.min(100, (s / SCALE) * 100)}%`;
  const tone = !seconds ? 'idle' : status === 'ok' ? 'ok' : 'warn';
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold tabular-nums text-zinc-100">{seconds}s</span>
        <Pill tone={tone}>{!seconds ? 'No script yet' : status === 'ok' ? `On target ${m.range}` : status === 'short' ? `Short of ${m.range}` : `Over ${m.range}`}</Pill>
      </div>
      <div className="relative mt-2 h-3 rounded-full bg-[#09090B] ring-1 ring-inset ring-white/[0.08]" role="meter" aria-valuemin={0} aria-valuemax={SCALE} aria-valuenow={Math.min(seconds, SCALE)} aria-label="Estimated spoken duration">
        <div className="absolute inset-y-0 rounded-full bg-zinc-700/40" style={{ left: pct(15), width: `calc(${pct(60)} - ${pct(15)})` }} title="15s-60s short-form range" />
        <div className="absolute inset-y-0 rounded-full bg-[#34D399]/35" style={{ left: pct(m.min), width: `calc(${pct(m.max)} - ${pct(m.min)})` }} title={`${m.label} target`} />
        <div className={`absolute -top-1 h-5 w-1 rounded ${status === 'ok' && seconds ? 'bg-[#34D399]' : 'bg-[#F0789E]'}`} style={{ left: pct(seconds) }} />
      </div>
      <div className="mt-1 flex justify-between text-xs tabular-nums text-zinc-500"><span>0s</span><span>15s</span><span>30s</span><span>45s</span><span>60s</span></div>
    </div>
  );
}

export default function ShortFormStudio({ draft, setDraft, episode, notify, hasKey, onSendToRecording, extraSections = null }) {
  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState('');
  const [bridgeOpen, setBridgeOpen] = useState(false);
  const [bridgeJson, setBridgeJson] = useState('');
  const [bridgeError, setBridgeError] = useState('');
  const [pullNote, setPullNote] = useState('');
  const bodyRef = useRef(null);
  const [cueTarget, setCueTarget] = useState(null);
  const ids = { topic: useId(), comment: useId(), cliff: useId(), json: useId() };

  const m = modeOf(draft.mode);
  const out = draft.out;
  const set = (changes) => setDraft((d) => ({ ...d, ...changes }));
  const setOut = (changes) => setDraft((d) => ({ ...d, out: { ...d.out, ...changes } }));

  const est = useMemo(() => estimateShort(out.body), [out.body]);
  const warnings = useMemo(() => checkShort(out, draft.mode), [out, draft.mode]);
  const cliffFit = useMemo(() => (draft.cliffhanger.trim() ? fitCliffhanger(draft.cliffhanger, { register: draft.register }) : null), [draft.cliffhanger, draft.register]);
  const hasOut = Boolean(out.body.trim());
  const episodeTitle = episode?.title && episode.title !== 'Untitled episode' ? episode.title : '';

  // Reset the cue target when the body box disappears (mode switch keeps it mounted, so this is only a safety net).
  useEffect(() => () => { bodyRef.current = null; }, []);

  const inputs = () => ({
    mode: draft.mode, register: draft.register, topic: draft.topic, comment: draft.comment, tone: draft.tone,
    soundStyle: SOUND_STYLES.find((s) => s.id === draft.soundStyle)?.label || '', cliffhanger: draft.cliffhanger, promote: draft.promote, episodeTitle,
  });

  const validate = () => {
    if (draft.mode === 'reply' && !draft.comment.trim()) { notify('warn', 'Paste a viewer comment first.'); return false; }
    if (draft.mode === 'teaser' && !draft.cliffhanger.trim()) { notify('warn', 'Pull a cliffhanger from the active episode or paste one first.'); return false; }
    return true;
  };

  const apply = (r, source) => setDraft((d) => ({ ...d, source, modelUsed: r.modelUsed || '', out: { hook: r.hook, body: r.body, caption: r.caption, hashtags: r.hashtags, pinned: r.pinned } }));

  const runLocal = () => {
    if (!validate()) return;
    const r = generateLocalShort({ ...inputs(), soundStyle: draft.soundStyle, seed: draft.seed });
    apply(r, 'local');
    set({ seed: draft.seed + 1 });
    notify(r.note ? 'warn' : 'ok', r.note || 'Template ready. 0 quota used. Edit anything in the Output Card.');
  };

  const runAi = async () => {
    if (!validate()) return;
    setBusy(true);
    setBusyText('Preparing...');
    try {
      const r = await generateShortForm(inputs(), { onStatus: (s) => setBusyText(s.message || 'Working...') });
      apply(r, 'ai');
      notify('ok', `Short-form script written by ${r.modelUsed.replace('models/', '')}.${r.fellBack ? ' A backup model answered.' : ''}`);
    } catch (e) {
      notify('error', e.kind === 'quota' ? `${e.message} Use the 0-quota Local Template or the Manual AI Bridge.` : e.message);
    } finally {
      setBusy(false);
      setBusyText('');
    }
  };

  const promptText = () => buildShortPrompt({ ...inputs(), loreText: buildLorePromptContext(), includeSystem: true });
  const copyPrompt = async () => {
    if (!validate()) return;
    try {
      await navigator.clipboard.writeText(promptText());
      notify('ok', 'Prompt copied. Paste it in a free web chat (Gemini or Claude), then paste the JSON below. 0 quota used.');
    } catch {
      notify('error', 'Could not copy automatically.');
    }
  };
  const applyBridge = () => {
    setBridgeError('');
    try {
      const r = normalizeShortJson(parseLooseJson(bridgeJson), { mode: draft.mode });
      if (!r.body) throw new Error('The JSON has no "body" text.');
      apply(r, 'bridge');
      setBridgeJson('');
      notify('ok', 'JSON applied to the Output Card. 0 API quota used.');
    } catch (e) {
      setBridgeError(e.message);
    }
  };

  const pull = (act) => {
    const r = pullCliffhanger(episode, act);
    if (!r) {
      setPullNote(`Act ${act} of the active episode has no script text yet.`);
      notify('warn', `Act ${act} of the active episode has no script text yet.`);
      return;
    }
    const fit = fitCliffhanger(r.text, { register: draft.register });
    set({ cliffAct: act, cliffhanger: fit.text });
    setPullNote(`Pulled the last high-tension stretch of Act ${act} from "${episodeTitle || 'the active episode'}" (${fit.words} spoken words). Act 5 is never used.`);
  };

  const insertCue = (tag, caretBack) => {
    const el = bodyRef.current;
    if (!el || !el.isConnected) { notify('warn', 'Click inside the Script Body first, then press a cue.'); return; }
    const { value, caret } = insertAtCaret(el, tag, caretBack);
    setOut({ body: value });
    requestAnimationFrame(() => { if (el.isConnected) { el.focus(); el.setSelectionRange(caret, caret); } });
  };

  const sendToRecording = () => {
    if (!hasOut) { notify('warn', 'Write or generate the script body first.'); return; }
    onSendToRecording(shortToEpisode(out));
  };

  const allText = [out.hook && `HOOK: ${out.hook}`, out.body, out.caption && `CAPTION: ${out.caption} ${out.hashtags}`.trim(), out.pinned && `PINNED COMMENT: ${out.pinned}`].filter(Boolean).join('\n\n');

  return (
    <div className={GRID_60_40}>
      <div className="min-w-0 space-y-3.5">
        <Panel title="Short-form mode" hint="Standalone: no 5-Act script needed.">
          <div role="radiogroup" aria-label="Short-form mode" className="grid gap-2.5 sm:grid-cols-2">
            {SHORT_MODES.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={draft.mode === x.id} onClick={() => set({ mode: x.id })} className={`vs-spring rounded-lg border p-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 ${draft.mode === x.id ? 'border-[#F0789E]/55 bg-[#1E1E26]' : 'border-white/[0.06] bg-[#09090B] hover:border-white/[0.14]'}`}>
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-zinc-100">{x.label}</span>
                  <Pill tone={draft.mode === x.id ? 'sakura' : 'idle'}>{x.range}</Pill>
                </span>
                <span className="mt-1 block text-[13px] leading-snug text-zinc-400">{x.blurb}</span>
              </button>
            ))}
          </div>
        </Panel>

        <Panel title={m.label} action={
          <div className={SEG} role="group" aria-label="Pronoun register">
            {SHORT_REGISTERS.map((r) => <button key={r} type="button" aria-pressed={draft.register === r} onClick={() => set({ register: r })} className={segmentCls(draft.register === r)}>{r}</button>)}
          </div>
        }>
          <div className="space-y-3">
            {draft.mode === 'pov' && (
              <div>
                <label htmlFor={ids.topic} className="text-sm font-medium text-zinc-200">Scenario idea <span className="font-normal text-zinc-500">(optional)</span></label>
                <input id={ids.topic} value={draft.topic} onChange={(e) => set({ topic: e.target.value })} placeholder="e.g. ketahuan melek jam 2 pagi" className={`${INPUT} mt-1`} />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {POV_SCENES.map((s) => <button key={s.id} type="button" onClick={() => set({ topic: s.label })} className="vs-spring rounded-full border border-white/[0.08] bg-[#18181D] px-2.5 py-0.5 text-[13px] text-zinc-300 hover:border-[#F0789E]/50 hover:text-[#FAFAFA] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">{s.label}</button>)}
                </div>
              </div>
            )}
            {draft.mode === 'reply' && (
              <>
                <div>
                  <label htmlFor={ids.comment} className="text-sm font-medium text-zinc-200">Viewer comment</label>
                  <textarea id={ids.comment} value={draft.comment} onChange={(e) => set({ comment: e.target.value })} rows={3} placeholder="Paste a funny or unique comment from YouTube or TikTok" className={`${INPUT} mt-1 resize-y`} />
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-sm font-medium text-zinc-200">Dio's tone</span>
                  <div className={SEG} role="group" aria-label="Reply tone">
                    {REPLY_TONES.map((t) => <button key={t.id} type="button" aria-pressed={draft.tone === t.id} onClick={() => set({ tone: t.id })} className={segmentCls(draft.tone === t.id)}>{t.label}</button>)}
                  </div>
                </div>
                <p className="text-[13px] text-zinc-500">The 0-quota template quotes the comment and answers by tone. The AI reads what the comment actually says.</p>
              </>
            )}
            {draft.mode === 'sound' && (
              <>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-sm font-medium text-zinc-200">Style</span>
                  <div className={SEG} role="group" aria-label="Sound trend style">
                    {SOUND_STYLES.map((s) => <button key={s.id} type="button" aria-pressed={draft.soundStyle === s.id} onClick={() => set({ soundStyle: draft.soundStyle === s.id ? '' : s.id })} className={segmentCls(draft.soundStyle === s.id)}>{s.label}</button>)}
                  </div>
                </div>
                <div>
                  <label htmlFor={ids.topic} className="text-sm font-medium text-zinc-200">Trend or audio notes <span className="font-normal text-zinc-500">(AI and Manual AI Bridge)</span></label>
                  <input id={ids.topic} value={draft.topic} onChange={(e) => set({ topic: e.target.value })} placeholder="e.g. audio cepat dengan beat drop di detik 3" className={`${INPUT} mt-1`} />
                </div>
              </>
            )}
            {draft.mode === 'teaser' && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <div className={SEG} role="group" aria-label="Pull from Act">
                    {[1, 4].map((a) => <button key={a} type="button" aria-pressed={draft.cliffAct === a} onClick={() => set({ cliffAct: a })} className={segmentCls(draft.cliffAct === a)}>Act {a}</button>)}
                  </div>
                  <button type="button" onClick={() => pull(draft.cliffAct)} disabled={!episode?.blocks?.length} className={BTN_AMBER}>Pull Cliffhanger from Active Episode</button>
                  <span className="truncate text-[13px] text-zinc-500">{episodeTitle ? `from "${episodeTitle}"` : 'No active episode script'}</span>
                </div>
                {pullNote && <p className="text-[13px] text-zinc-400" role="status">{pullNote}</p>}
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor={ids.cliff} className="text-sm font-medium text-zinc-200">Cliffhanger text</label>
                    <span className={`text-[13px] tabular-nums ${cliffFit && !cliffFit.inRange ? 'text-[#D4A359]' : 'text-zinc-500'}`}>{cliffFit ? `${cliffFit.words} words, target ${TEASER_WORDS[0]}-${TEASER_WORDS[1]}` : `target ${TEASER_WORDS[0]}-${TEASER_WORDS[1]} words`}</span>
                  </div>
                  <textarea id={ids.cliff} value={draft.cliffhanger} onChange={(e) => set({ cliffhanger: e.target.value })} rows={6} placeholder="Pull from Act 1 or Act 4, or paste any tense excerpt. Never paste the Act 5 resolution." className={`${INPUT} mt-1 resize-y`} />
                </div>
              </>
            )}
            {draft.mode !== 'teaser' && (
              <label htmlFor={`${ids.topic}-promote`} className="flex cursor-pointer items-center gap-2 text-sm text-zinc-300">
                <input id={`${ids.topic}-promote`} name="sf-promote" type="checkbox" checked={draft.promote} onChange={(e) => set({ promote: e.target.checked })} className="accent-[#F0789E]" />
                Promote a YouTube upload <span className="text-[13px] text-zinc-500">(caption + pinned comment point to @diovesper{episodeTitle ? `, "${episodeTitle}"` : ''})</span>
              </label>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-white/[0.06] pt-3.5">
            <button type="button" onClick={runAi} disabled={busy} className={BTN_AMBER}>{busy ? busyText || 'Writing...' : 'Generate with AI'}</button>
            <button type="button" onClick={runLocal} disabled={busy} className={BTN}>Local Template (0 Quota)</button>
            <button type="button" onClick={() => setBridgeOpen((v) => !v)} aria-expanded={bridgeOpen} className={BTN}>Manual AI Bridge (0 Quota)</button>
            {!hasKey && <span className="text-[13px] text-[#D4A359]">AI needs a Gemini key. Templates and the bridge work without one.</span>}
          </div>

          {bridgeOpen && (
            <div className="mt-3.5 space-y-2.5 rounded-lg border border-[#34D399]/30 bg-[#09090B] p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Pill tone="ok">0 API quota</Pill>
                <button type="button" onClick={copyPrompt} className={BTN_AMBER}>Copy AI Prompt</button>
                <span className="text-[13px] text-zinc-500">Run it in a free web chat, paste the JSON back.</span>
              </div>
              <label htmlFor={ids.json} className="sr-only">JSON returned by the AI</label>
              <textarea id={ids.json} name="sf-bridge-json" value={bridgeJson} onChange={(e) => { setBridgeJson(e.target.value); setBridgeError(''); }} rows={5} spellCheck={false} placeholder={'{ "hook": "...", "body": "...", "caption": "...", "hashtags": ["#..."], "pinnedComment": "..." }'} className={`${INPUT} resize-y font-mono text-[13px]`} />
              <div className="flex items-center gap-2">
                <button type="button" onClick={applyBridge} disabled={!bridgeJson.trim()} className={BTN_AMBER}>Apply JSON</button>
                {bridgeError && <p role="alert" className="text-[13px] text-[#FB7185]">{bridgeError}</p>}
              </div>
            </div>
          )}
        </Panel>

        <Panel
          title="Output Card"
          hint={out.body ? `${draft.source === 'ai' ? `AI${draft.modelUsed ? ` · ${draft.modelUsed.replace('models/', '')}` : ''}` : draft.source === 'bridge' ? 'Manual AI Bridge' : draft.source === 'local' ? 'Local template' : 'Edited'}. Everything below is editable.` : 'Generate a script or write one by hand.'}
          action={<CopyButton value={allText} label="Copy all" notify={notify} />}
        >
          <div className="space-y-4">
            <Section n={1} title="3-Second On-Screen Hook" hint="Bold overlay, 8 words or fewer" action={<span className={`text-[13px] tabular-nums ${out.hook.split(/\s+/).filter(Boolean).length > 8 ? 'text-[#D4A359]' : 'text-zinc-500'}`}>{out.hook.split(/\s+/).filter(Boolean).length} words</span>}>
              <input id={`${ids.topic}-hook`} name="sf-out-hook" value={out.hook} onChange={(e) => setOut({ hook: e.target.value })} aria-label="Hook text" placeholder="e.g. Jam 2 pagi, kamu masih melek?" className={`${INPUT} text-base font-semibold`} />
            </Section>

            <Section n={2} title="Short-Form Script Body" hint="[SFX: ...], [PAUSE Xs] and vocal tags are not spoken" action={<span className="text-[13px] tabular-nums text-zinc-500">{est.words} words · {est.seconds}s</span>}>
              <textarea
                id={`${ids.topic}-body`}
                name="sf-out-body"
                ref={bodyRef}
                value={out.body}
                onChange={(e) => setOut({ body: e.target.value })}
                onFocus={(e) => { bodyRef.current = e.currentTarget; setCueTarget({ label: 'the Script Body' }); }}
                rows={12}
                aria-label="Short-form script body"
                placeholder={'[SFX: notifikasi HP pelan] [LOW VOICE]\nKamu kok masih melek?\n[PAUSE 1s]'}
                className={`${INPUT} vs-script-text resize-y text-[15px] leading-7`}
              />
            </Section>

            <Section n={3} title="TikTok & IG Reels Caption + Hashtags" action={<CopyButton value={`${out.caption}\n${out.hashtags}`.trim()} label="Copy" notify={notify} />}>
              <textarea id={`${ids.topic}-caption`} name="sf-out-caption" value={out.caption} onChange={(e) => setOut({ caption: e.target.value })} rows={2} aria-label="Caption" placeholder="Natural casual Indonesian. No em-dashes." className={`${INPUT} resize-y`} />
              <input id={`${ids.topic}-hashtags`} name="sf-out-hashtags" value={out.hashtags} onChange={(e) => setOut({ hashtags: e.target.value })} aria-label="Hashtags" placeholder="#asmrindonesia #roleplayasmr #m4f" className={INPUT} />
            </Section>

            <Section n={4} title="Pinned Comment CTA" hint="Optional. Points to @diovesper YouTube when promoting an episode" action={<CopyButton value={out.pinned} label="Copy" notify={notify} />}>
              <textarea id={`${ids.topic}-pinned`} name="sf-out-pinned" value={out.pinned} onChange={(e) => setOut({ pinned: e.target.value })} rows={2} aria-label="Pinned comment" className={`${INPUT} resize-y`} />
            </Section>
          </div>

          {hasOut && (
            <ul className="mt-4 space-y-1 border-t border-white/[0.06] pt-3" aria-label="Short-form checks">
              {warnings.length === 0 ? (
                <li className="flex items-center gap-2 text-[13px] text-[#34D399]"><span className="h-2 w-2 rounded-full bg-[#34D399]" aria-hidden="true" />Clean: no stiff words, no em-dashes, canon safe.</li>
              ) : warnings.map((w) => <li key={w} className="flex items-start gap-2 text-[13px] text-[#D4A359]"><span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#D4A359]" aria-hidden="true" />{w}</li>)}
            </ul>
          )}
        </Panel>
        {typeof extraSections === 'function' ? extraSections({ out, est }) : extraSections}
      </div>

      <aside className={STICKY_COL} aria-label="9:16 preview and actions">
        <Panel title="9:16 vertical preview" hint="The hook shows for the first 3 seconds">
          <PhoneFrame hook={out.hook} caption={out.caption} hashtags={out.hashtags} />
        </Panel>
        <Panel title="Estimated spoken duration" hint={`${est.words} spoken words at ${140} WPM plus ${est.pause}s of pauses`}>
          <DurationMeter seconds={hasOut ? est.seconds : 0} mode={draft.mode} />
          <button type="button" onClick={sendToRecording} disabled={!hasOut} className={`${BTN_AMBER} mt-3.5 w-full`}>Send to Recording Studio</button>
          <p className="mt-1.5 text-[13px] text-zinc-500">Opens the teleprompter with this script. Hotkey M marks retakes there.</p>
        </Panel>
        <CueToolbar target={cueTarget} onInsert={insertCue} />
      </aside>
    </div>
  );
}

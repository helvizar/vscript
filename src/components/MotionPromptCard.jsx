import { useMemo, useState } from 'react';
import { polishMotionPrompt } from '../core/geminiService.js';
import { MOTION_MOODS, MOTION_TOOLS, buildMotionPrompt, moodOf, toolOf } from '../core/motionPrompt.js';
import { stripDirections } from '../core/videoMaker.js';
import { BTN, BTN_AMBER, CopyButton, INPUT, Panel, Pill, segmentCls } from './ui.jsx';

// TikTok & IG Studio > AI Video Motion Prompt. English prompts for external image-to-video tools.
// 1-click local preset (0 quota) + optional Gemini polish. Dio's visual canon is locked in code.
// Props: body (short-form script, optional scene hint), hasKey, notify

const SEG = 'inline-flex flex-wrap overflow-hidden rounded-lg border border-[#27272a]';

export default function MotionPromptCard({ body, hasKey, notify }) {
  const [mood, setMood] = useState('teasing');
  const [tool, setTool] = useState('kling');
  const [useScene, setUseScene] = useState(false);
  const [result, setResult] = useState(null); // { positive, negative, note, source }
  const [busy, setBusy] = useState(false);

  const scene = useMemo(() => (useScene ? stripDirections(body).replace(/\s+/g, ' ').trim().slice(0, 200) : ''), [useScene, body]);
  const local = () => ({ ...buildMotionPrompt({ mood, tool, scene }), source: 'local' });

  const build = () => {
    setResult(local());
    notify('ok', 'Motion prompt built. 0 quota used.');
  };

  const polish = async () => {
    const base = local();
    setBusy(true);
    try {
      const r = await polishMotionPrompt({ mood, tool, draft: base.positive, scene });
      setResult({ ...r, source: 'ai' });
      notify('ok', `Motion prompt polished by ${r.modelUsed.replace('models/', '')}.${r.fellBack ? ' A backup model answered.' : ''}`);
    } catch (e) {
      setResult(base);
      notify('error', `${e.message} The local preset is shown instead.`);
    } finally {
      setBusy(false);
    }
  };

  const changeTool = (id) => {
    setTool(id);
    if (result) setResult(null);
  };

  return (
    <Panel title="AI Video Motion Prompt" hint="For Kling, Runway, Veo or Grok image-to-video">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-sm font-medium text-zinc-200">Mood</span>
          <div className={SEG} role="group" aria-label="Motion mood">
            {MOTION_MOODS.map((m) => <button key={m.id} type="button" aria-pressed={mood === m.id} onClick={() => { setMood(m.id); setResult(null); }} className={segmentCls(mood === m.id)}>{m.label}</button>)}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-sm font-medium text-zinc-200">Tool</span>
          <div className={SEG} role="group" aria-label="Target tool">
            {MOTION_TOOLS.map((t) => <button key={t.id} type="button" aria-pressed={tool === t.id} onClick={() => changeTool(t.id)} className={segmentCls(tool === t.id)}>{t.label}</button>)}
          </div>
        </div>
        <label htmlFor="motion-use-scene" className="flex cursor-pointer items-center gap-2 text-sm text-zinc-300">
          <input id="motion-use-scene" name="motion-use-scene" type="checkbox" checked={useScene} onChange={(e) => { setUseScene(e.target.checked); setResult(null); }} className="accent-[#F5A6BA]" />
          Use the short-form script as a scene hint <span className="text-[13px] text-zinc-500">(stripped of cues)</span>
        </label>
        <p className="text-[13px] text-zinc-500">{moodOf(mood).feel}. Canon locked: single tiny black dot stud, minimalist silver rings, thin silver chain, no dangling or hoop earrings, no singing.</p>
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" onClick={build} className={BTN_AMBER}>Build Motion Prompt (0 Quota)</button>
          <button type="button" onClick={polish} disabled={busy || !hasKey} title={hasKey ? 'One Gemini request' : 'Add a Gemini key in Settings'} className={BTN}>{busy ? 'Polishing...' : 'Polish with Gemini'}</button>
        </div>
        {result && (
          <div className="space-y-2.5 rounded-lg border border-[#27272a] bg-[#09090b] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={result.source === 'ai' ? 'warn' : 'ok'}>{result.source === 'ai' ? 'Gemini polish' : 'Local preset'}</Pill>
              <span className="text-[13px] text-zinc-500">{toolOf(tool).label}</span>
              <span className="ml-auto"><CopyButton value={result.positive} label="Copy prompt" notify={notify} /></span>
            </div>
            <textarea id="motion-positive-prompt" name="motion-positive-prompt" value={result.positive} onChange={(e) => setResult({ ...result, positive: e.target.value })} rows={6} aria-label="Motion prompt" className={`${INPUT} resize-y text-[14px] leading-6`} />
            {result.negative && (
              <>
                <div className="flex items-center gap-2"><span className="text-sm font-medium text-zinc-200">Negative prompt</span><span className="ml-auto"><CopyButton value={result.negative} label="Copy negative" notify={notify} /></span></div>
                <textarea id="motion-negative-prompt" name="motion-negative-prompt" value={result.negative} onChange={(e) => setResult({ ...result, negative: e.target.value })} rows={2} aria-label="Negative prompt" className={`${INPUT} resize-y text-[14px]`} />
              </>
            )}
            <p className="text-[13px] text-zinc-500">{result.note}</p>
          </div>
        )}
      </div>
    </Panel>
  );
}

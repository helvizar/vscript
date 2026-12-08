import { AMBIENT_MODES, isAmbientSupported } from '../core/ambient.js';

// Recording Studio > WebAudio Ambient Mood Tester bar. Zero audio files: the beds are synthesized in the browser.
// State and the AmbientEngine live in TeleprompterModal. Props: mode, volume, autoMute, muted, playing, supported handled inside.
//   onMode(id), onVolume(0-1), onAutoMute(bool), onUnmute()

export default function AmbientTester({ mode, volume, autoMute, muted, playing, onMode, onVolume, onAutoMute, onUnmute }) {
  const supported = isAmbientSupported();
  const forced = autoMute && playing; // silenced by the safety toggle right now
  const silent = muted || forced;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-[#27272a] bg-[#0d0d10] px-4 py-2" role="group" aria-label="Ambient mood tester">
      <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Ambient tester</span>
      <div role="radiogroup" aria-label="Ambient bed" className="flex overflow-hidden rounded-lg border border-[#27272a]">
        {AMBIENT_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={mode === m.id}
            disabled={!supported}
            onClick={(e) => {
              e.currentTarget.blur();
              onMode(m.id);
            }}
            className={`px-3 py-1 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F0789E]/60 disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100 ${mode === m.id ? 'bg-[#1E1E26] text-[#FAFAFA] shadow-[inset_0_-2px_0_0_#F0789E]' : 'bg-[#121215] text-zinc-300 hover:bg-zinc-900'}`}
          >
            {m.label}
          </button>
        ))}
      </div>
      <label htmlFor="ambient-volume" className="flex items-center gap-2 text-xs text-zinc-400">
        Volume {Math.round(volume * 100)}%
        <input id="ambient-volume" name="ambient-volume" type="range" min="0" max="1" step="0.05" value={volume} onChange={(e) => onVolume(Number(e.target.value))} disabled={!supported || mode === 'off'} className="w-24 accent-[#F0789E]" />
      </label>
      <label htmlFor="ambient-automute" className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-[13px] transition-colors ${autoMute ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-[#D4A359]/40 text-[#D4A359]'}`}>
        <input id="ambient-automute" name="ambient-automute" type="checkbox" checked={autoMute} onChange={(e) => { e.currentTarget.blur(); onAutoMute(e.target.checked); }} className="accent-emerald-500" />
        Auto-Mute on Play
      </label>
      {mode !== 'off' && (
        <span role="status" aria-live="polite" className="flex items-center gap-2 text-[13px]">
          {silent ? (
            <>
              <span className="text-zinc-400">{forced ? 'Muted while playing so OBS / VB-Cable never hears it.' : 'Muted.'}</span>
              {!forced && <button type="button" onClick={(e) => { e.currentTarget.blur(); onUnmute(); }} className="rounded-md border border-[#27272a] px-2 py-0.5 text-zinc-200 hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60">Unmute</button>}
            </>
          ) : (
            <span className="text-emerald-400">Playing in this browser tab</span>
          )}
        </span>
      )}
      {!autoMute && playing && mode !== 'off' && <span className="text-[13px] text-[#D4A359]">Auto-Mute is off: the ambient bed can bleed into your recording.</span>}
      {!supported && <span className="text-[13px] text-[#D4A359]">WebAudio is not available in this browser.</span>}
    </div>
  );
}

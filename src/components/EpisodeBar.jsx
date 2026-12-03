import { EPISODE_STATUSES, EPISODE_STATUS_LABELS } from '../core/schema.js';
import { BTN, BTN_AMBER, CARD } from './ui.jsx';

// Episode context sub-bar. Rendered ONLY in Episode Studio, right under the top header.
// Props: episodes, episode, onSelect(id), onStatus(status), onNew, onImport, onDelete,
//        showRecording (true only on the 5-Act Script & Pacing tab), recordingDisabled, onRecording

const STATUS_TONE = {
  draft: 'bg-zinc-700 text-zinc-100',
  ready: 'bg-amber-500 text-zinc-950',
  published: 'bg-emerald-500 text-zinc-950',
};

export default function EpisodeBar({ episodes, episode, onSelect, onStatus, onNew, onImport, onDelete, showRecording, recordingDisabled, onRecording, onExport, onCopyNotion }) {
  return (
    <div className={`${CARD} flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2`} aria-label="Episode context">
      <label className="sr-only" htmlFor="episode-select">Active episode</label>
      <select
        id="episode-select"
        value={episode.id}
        onChange={(e) => onSelect(e.target.value)}
        className="vs-touch min-h-[2rem] min-w-0 max-w-[22rem] flex-1 rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-sm font-medium text-zinc-100 focus:border-amber-500/60 focus:outline-none sm:flex-none sm:basis-[20rem]"
      >
        {episodes.map((e) => (
          <option key={e.id} value={e.id}>
            {e.title || 'Untitled episode'}
          </option>
        ))}
      </select>

      <div role="radiogroup" aria-label="Production status" className="inline-flex overflow-hidden rounded-lg border border-[#27272a]">
        {EPISODE_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={episode.status === s}
            onClick={() => onStatus(s)}
            className={`px-2.5 py-1 text-[13px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-300 ${
              episode.status === s ? STATUS_TONE[s] : 'bg-[#09090b] text-zinc-500 hover:text-zinc-200'
            }`}
          >
            {EPISODE_STATUS_LABELS[s]}
          </button>
        ))}
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <button type="button" onClick={onNew} className={BTN}>+ New Episode</button>
        <button type="button" onClick={onImport} className={BTN}>Import SOP</button>
        <button type="button" onClick={onCopyNotion} title="Copies title, status, runtime, auto-chapters and the SFX / EQ sheet as Markdown" className={BTN}>Copy for Notion</button>
        <div role="group" aria-label="Export Episode" className="inline-flex items-center overflow-hidden rounded-lg border border-[#27272a]">
          <span className="bg-[#09090b] px-3 py-2 text-sm font-medium text-zinc-300">Export Episode</span>
          {['md', 'txt'].map((f) => (
            <button key={f} type="button" onClick={() => onExport?.(f)} title={`Download a clean .${f} bundle: script, Notion, SFX/EQ, description`} className="border-l border-[#27272a] bg-[#121215] px-3 py-2 text-sm font-semibold text-amber-300 transition-colors hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-500/60">
              .{f}
            </button>
          ))}
        </div>
        <button type="button" onClick={onDelete} className={`${BTN} hover:!border-rose-500/50 hover:!text-rose-300`}>Delete</button>
        {showRecording && (
          <button type="button" onClick={onRecording} disabled={recordingDisabled} className={BTN_AMBER}>Recording Studio</button>
        )}
      </div>
    </div>
  );
}

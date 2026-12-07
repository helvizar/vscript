import PipelineTracker from './PipelineTracker.jsx';
import { BTN, BTN_AMBER, CARD } from './ui.jsx';

// Episode context sub-bar. Rendered ONLY in Episode Studio, right under the top header.
// Props: episodes, episode, onSelect(id), onStep(n), onPublish(bool), onNew, onImport, onDelete, onDuplicate, onCopyNotion, onCopyVo, onExport,
//        showRecording (true only on the 5-Act Script & Pacing tab), recordingDisabled, onRecording

export default function EpisodeBar({ episodes, episode, onSelect, onStep, onPublish, onNew, onFromIdea, onQuickTeaser, onImport, onDelete, onDuplicate, onCoach, showRecording, recordingDisabled, onRecording, onExport, onCopyNotion, onCopyVo }) {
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

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <button type="button" onClick={onNew} className={`${BTN} active:scale-[0.97] transition-all duration-150`}>+ New Episode</button>
        {onFromIdea && <button type="button" onClick={onFromIdea} title="Pick a saved idea from the Idea Vault and turn it into a new Draft" className={`${BTN} active:scale-[0.97] transition-all duration-150`}>+ From Idea</button>}
        <button type="button" onClick={onCoach} title="Pre-Publish Health Check & AI Coach (0-quota offline audit + optional Gemini analysis)" className={`${BTN} active:scale-[0.97] transition-all duration-150 !border-amber-500/40 !text-amber-300 hover:!bg-amber-500/10`}>Coach</button>
        {onQuickTeaser && <button type="button" onClick={onQuickTeaser} title="Draft a quick TikTok / IG teaser or short-form script without leaving this tab" className={`${BTN} active:scale-[0.97] transition-all duration-150`}>Quick Teaser</button>}
        <button type="button" onClick={onImport} className={BTN}>Import SOP</button>
        <button type="button" onClick={onDuplicate} title="New Draft with the same Series / Universe preset, pronoun register and setup" className={BTN}>Duplicate</button>
        {showRecording && <button type="button" onClick={onCopyVo} title="Only the spoken lines of all 5 Acts: no [SFX], [PAUSE], vocal tags or (stage directions)" className={BTN}>Copy Clean VO Text</button>}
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

      <div className="w-full border-t border-[#27272a] pt-2">
        <PipelineTracker currentStep={episode.currentStep} published={episode.published} pipelineStep={episode.pipelineStep} onStep={onStep} onPublish={onPublish} />
      </div>
    </div>
  );
}

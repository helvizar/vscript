import { Suspense, lazy, useState } from 'react';
import { countWords, selectPacket } from '../core/schema.js';
import { withPackaging } from '../core/episodeHelpers.js';
import { buildAutoChapters, chapterWarnings, timestampText } from '../core/releaseText.js';
import PackagingSide from './PackagingSide.jsx';
import ReferenceDropzone from './ReferenceDropzone.jsx';
import ReleasePackageSection from './ReleasePackageSection.jsx';
import SwipeInsertDrawer from './SwipeInsertDrawer.jsx';
import { BTN, BTN_AMBER, CopyBox, CopyButton, GRID_65_35, INPUT, ModelBadge, Panel, STICKY_COL, segmentCls } from './ui.jsx';

const YouTubeFeedSimulator = lazy(() => import('./YouTubeFeedSimulator.jsx'));

// Episode Studio > Packaging & SEO, 65% / 35%.
//   Left   title, YouTube Feed CTR Simulator, character reference + 3 A/B packets, 3-layer thumbnail text, tags, Release Package Generator
//   Right  live thumbnail, packaging & canon checklist (sticky)

function TagsField({ tags, onCommit }) {
  const joined = tags.join(', ');
  const [draft, setDraft] = useState(null);
  const text = draft ?? joined;
  const commit = () => {
    if (draft === null) return;
    onCommit([...new Set(draft.split(',').map((t) => t.trim()).filter(Boolean))]);
    setDraft(null);
  };
  return <textarea id="ep-tags" name="ep-tags" value={text} onChange={(e) => setDraft(e.target.value)} onBlur={commit} rows={2} placeholder="asmr indonesia, roleplay, comfort story" className={`${INPUT} resize-y`} />;
}

function LayerField({ id, label, hint, value, onChange, warn }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-zinc-200">{label}</label>
        <span className={`text-[13px] tabular-nums ${warn ? 'text-[#F4A5BE]' : 'text-zinc-600'}`}>{value.length}</span>
      </div>
      <input id={id} name={id} value={value} onChange={(e) => onChange(e.target.value)} className={`${INPUT} mt-1`} />
      <p className={`mt-0.5 text-[13px] ${warn ? 'text-[#F4A5BE]' : 'text-zinc-500'}`}>{hint}</p>
    </div>
  );
}

/** Props: episode, patch, notify, seriesContext, busy, busyText, hasKey, refImage, onPickImage, onClearImage, packetInfo, onGeneratePackets, onGenerateSeo, onOpenLore */
export default function PackagingTab({ episode, patch, notify, seriesContext, busy, busyText, hasKey, refImage, onPickImage, onClearImage, packetInfo, onGeneratePackets, onGenerateSeo, onCopyNotion, onOpenLore, swipeItems = [] }) {
  const t = episode.thumbnail;
  const packets = episode.abPackets;
  const active = packets[episode.activePacketIndex];
  const hookLong = countWords(t.mainHook) > 6 || t.mainHook.length > 40;
  const titleCls = episode.title.length > 100 ? 'text-rose-400' : episode.title.length > 70 ? 'text-[#F4A5BE]' : 'text-zinc-600';
  const chapterText = episode.chapters.map((c) => `${c.time} ${c.title}`).join('\n');
  const setThumb = (key, value) => patch((e) => withPackaging(e, { thumbnail: { [key]: value } }));
  const autoChapters = buildAutoChapters(episode.blocks);
  const chapterWarn = chapterWarnings(episode.blocks);
  const info = packetInfo && packetInfo.episodeId === episode.id ? packetInfo : null;

  return (
    <div className={GRID_65_35}>
      <div className="min-w-0 space-y-3.5">
        <Panel title="Episode title" action={<span className="flex items-center gap-2.5"><span className={`text-[13px] tabular-nums ${titleCls}`}>{episode.title.length} / 100</span><button type="button" onClick={onCopyNotion} title="Title, status, series, pronouns, words, runtime, auto-chapters and SFX / EQ sheet as Markdown" className={BTN_AMBER}>Copy for Notion</button></span>}>
          <label htmlFor="ep-title" className="sr-only">Title</label>
          <input id="ep-title" name="ep-title" value={episode.title} onChange={(e) => patch((ep) => withPackaging(ep, { title: e.target.value }))} placeholder="Any format works. Bahasa Indonesia titles are recommended." className={INPUT} />
          <p className="mt-1 text-[13px] text-zinc-500">Under 56 chars stays uncut on Mobile; under 68 chars on Desktop.{active ? ' Edits are saved to the active A/B option.' : ''}</p>
        </Panel>

        <Suspense fallback={<div className="rounded-xl border border-white/[0.06] bg-[#111114] px-4 py-6 text-center text-sm text-zinc-400">Loading YouTube Feed CTR Simulator...</div>}>
          <YouTubeFeedSimulator episode={episode} refImage={refImage} />
        </Suspense>

        <SwipeInsertDrawer items={swipeItems} episode={episode} patch={patch} notify={notify} />

        <Panel
          title="Character reference & A/B packets"
          hint="The AI reads the image, merges it with your Character & Lore rules, and writes 3 thumbnail packages. Option 1 is a POV title, Options 2 and 3 are standard titles."
          action={onOpenLore && <button type="button" onClick={onOpenLore} className={`${BTN} active:scale-[0.97] transition-all duration-150`}>Lore &amp; Visual Prompt</button>}
        >
          <div className="space-y-3">
            <ReferenceDropzone image={refImage} onPick={onPickImage} onClear={onClearImage} />
            <div className="flex flex-wrap items-center gap-2.5">
              <button type="button" onClick={onGeneratePackets} disabled={busy === 'packets' || !refImage} className={BTN_AMBER}>
                {busy === 'packets' ? busyText || 'Analyzing image...' : 'Generate 3 A/B Packets'}
              </button>
              {!hasKey && <span className="text-[13px] text-[#D4A359]">Needs a Gemini API key.</span>}
              {info && <ModelBadge modelUsed={info.modelUsed} fellBack={info.fellBack} />}
            </div>
            {info?.visualTraits && (
              <dl className="grid gap-x-4 gap-y-1 rounded-lg border border-[#27272a] bg-[#09090b] p-2.5 text-sm sm:grid-cols-2">
                {[['Hair', info.visualTraits.hair], ['Eyes', info.visualTraits.eyes], ['Expression', info.visualTraits.expression], ['Outfit', info.visualTraits.outfit], ['Lighting', info.visualTraits.lightingMood]].map(([k, v]) => (
                  <div key={k} className="flex gap-2"><dt className="shrink-0 text-zinc-500">{k}:</dt><dd className="text-zinc-300">{v || 'n/a'}</dd></div>
                ))}
              </dl>
            )}
            {info?.warnings?.length > 0 && (
              <div className="rounded-lg border border-[#D4A359]/30 bg-[#D4A359]/10 p-2.5" role="status">
                <p className="text-sm font-medium text-[#D4A359]">Check before using</p>
                <ul className="mt-1 space-y-0.5 text-[13px] text-[#D4A359]/90">{info.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
              </div>
            )}
          </div>
        </Panel>

        <Panel
          title="Thumbnail text"
          hint="Three layers, shown live in the 16:9 preview."
          action={<button type="button" onClick={onGenerateSeo} disabled={busy === 'seo'} className={BTN_AMBER}>{busy === 'seo' ? busyText || 'Generating...' : 'AI Generate Thumbnail & SEO'}</button>}
        >
          {!hasKey && <p className="mb-2 text-[13px] text-[#D4A359]">No Gemini key: fills empty fields with basic text.</p>}
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <div role="group" aria-label="A/B option" className="flex overflow-hidden rounded-lg border border-[#27272a]">
              {[0, 1, 2].map((i) => (
                <button key={i} type="button" disabled={!packets[i]} aria-pressed={Boolean(packets[i]) && episode.activePacketIndex === i} onClick={() => patch((e) => selectPacket(e, i))} title={packets[i]?.optionName || 'Not generated yet'} className={segmentCls(Boolean(packets[i]) && episode.activePacketIndex === i)}>
                  Option {i + 1}
                </button>
              ))}
            </div>
            <p className="text-[13px] text-zinc-500">{active ? active.optionName : 'Generate or import A/B packets to switch options.'}</p>
          </div>
          <div className="grid gap-3.5 md:grid-cols-3">
            <LayerField id="thumb-top" label="Top tag" hint="Genre or POV, e.g. Romance Comedy / POV" value={t.topTag} onChange={(v) => setThumb('topTag', v)} />
            <LayerField id="thumb-hook" label="Main hook" hint={hookLong ? 'Long. 6 words or fewer reads best.' : 'The bold middle line'} value={t.mainHook} onChange={(v) => setThumb('mainHook', v)} warn={hookLong} />
            <LayerField id="thumb-bottom" label="Bottom tag" hint="Mood or ending, e.g. — [Slice of Life] —" value={t.bottomTag} onChange={(v) => setThumb('bottomTag', v)} />
          </div>
          {active && (
            <div className="mt-3.5 grid gap-3 md:grid-cols-2">
              <CopyBox label="Positive prompt" value={active.positivePrompt} notify={notify} mono hint="English, for the image generator." />
              <div className="space-y-3">
                <CopyBox label="Negative prompt" value={active.negativePrompt} notify={notify} mono />
                <CopyBox label="Font style" value={active.fontStyle} notify={notify} />
              </div>
            </div>
          )}
        </Panel>

        <Panel
          title="YouTube auto-chapters"
          hint="Start times from each Act's spoken words, WPM pacing and pauses. Synced into block 4 of the description below."
          action={<CopyButton value={timestampText(episode.blocks)} label="Copy Chapters" notify={notify} />}
        >
          {autoChapters.length === 0 ? (
            <p className="text-[13px] text-zinc-500">No script yet. Write or structure the 5 Acts to get chapters.</p>
          ) : (
            <>
              <ol className="divide-y divide-[#27272a] rounded-lg border border-[#27272a] bg-[#09090b]" aria-label="Auto-chapters">
                {autoChapters.map((c) => (
                  <li key={c.act} className="flex items-baseline gap-3 px-3 py-2 text-sm">
                    <span className="w-14 shrink-0 font-mono font-semibold tabular-nums text-[#D4A359]">{c.time}</span>
                    <span className="min-w-0 flex-1 text-zinc-200">{c.title}</span>
                    <span className="shrink-0 text-[13px] tabular-nums text-zinc-500">{c.words.toLocaleString()} words · {Math.floor(c.length / 60)}:{String(c.length % 60).padStart(2, '0')}</span>
                  </li>
                ))}
              </ol>
              {chapterWarn.map((w) => <p key={w} className="mt-2 text-[13px] text-[#D4A359]">{w}</p>)}
            </>
          )}
        </Panel>

        <ReleasePackageSection episode={episode} patch={patch} notify={notify} seriesContext={seriesContext} />

        <Panel title="Tags & chapters" action={<span className="flex gap-1.5"><CopyButton value={episode.seoTags} label="Copy tags" notify={notify} /><CopyButton value={chapterText} label="Copy chapters" notify={notify} /></span>}>
          <label htmlFor="ep-tags" className="text-sm font-medium text-zinc-200">Tags <span className="text-[13px] font-normal text-zinc-500">({episode.tags.length}, comma separated)</span></label>
          <div className="mt-1"><TagsField tags={episode.tags} onCommit={(tags) => patch((ep) => ({ ...ep, tags, seoTags: tags.join(', ') }))} /></div>
          {chapterText ? <pre className="mt-2.5 max-h-32 overflow-auto rounded-lg border border-[#27272a] bg-[#09090b] p-2.5 text-sm text-zinc-300">{chapterText}</pre> : <p className="mt-2.5 text-[13px] text-zinc-500">No chapters yet. Add script blocks in 5-Act Script &amp; Pacing.</p>}
        </Panel>
      </div>

      <aside className={STICKY_COL} aria-label="Thumbnail preview and checklist">
        <PackagingSide episode={episode} patch={patch} refImage={refImage} notify={notify} />
      </aside>
    </div>
  );
}

import { useMemo } from 'react';
import { countWords } from '../core/schema.js';
import { Dot, Panel } from './ui.jsx';

// Right column of Packaging & SEO: live 16:9 thumbnail, YouTube home feed mockup, Packaging & Canon checklist.

const TITLE_LIMIT = 70; // where YouTube's feed starts cutting titles next to the thumbnail

/** 16:9 canvas. Text sits on the left; the right side stays open for the character. */
export function ThumbnailPreview({ thumbnail }) {
  const { topTag, mainHook, bottomTag } = thumbnail;
  return (
    <div
      className="relative aspect-video w-full overflow-hidden rounded-lg border border-[#27272a] bg-[#09090b]"
      style={{ containerType: 'inline-size', backgroundImage: 'radial-gradient(ellipse at 78% 50%, rgba(245,158,11,0.14), transparent 62%)' }}
      role="img"
      aria-label={`Thumbnail preview: ${mainHook || 'no hook yet'}`}
    >
      <div className="absolute inset-y-0 left-0 flex flex-col items-start justify-between text-left" style={{ width: '56%', padding: '6cqw 0 6cqw 6cqw' }}>
        <span className={`rounded-full border font-medium ${topTag ? 'border-amber-500/40 bg-amber-500/10 text-amber-400' : 'border-[#27272a] text-zinc-600'}`} style={{ fontSize: '3cqw', padding: '0.8cqw 2.4cqw' }}>
          {topTag || 'Genre / POV'}
        </span>
        <p className={`font-extrabold tracking-tight ${mainHook ? 'text-zinc-50' : 'text-zinc-700'}`} style={{ fontSize: '8.5cqw', lineHeight: 1.06 }}>
          {mainHook || 'Your hook goes here'}
        </p>
        <span className={bottomTag ? 'text-zinc-400' : 'text-zinc-700'} style={{ fontSize: '2.8cqw' }}>{bottomTag || '— [Mood] [Ending] —'}</span>
      </div>
      <div className="absolute inset-y-0 right-0 flex items-center justify-center" style={{ width: '44%' }} aria-hidden="true">
        <span className="text-zinc-800" style={{ fontSize: '2.6cqw' }}>Character space</span>
      </div>
    </div>
  );
}

function FeedMockup({ episode }) {
  const title = episode.title.trim();
  const cut = title.length > TITLE_LIMIT;
  return (
    <Panel title="YouTube home feed" hint="How the title truncates beside the thumbnail">
      <div className="flex gap-3 rounded-lg bg-[#09090b] p-2.5">
        <div className="w-[46%] shrink-0"><ThumbnailPreview thumbnail={episode.thumbnail} /></div>
        <div className="min-w-0 flex-1 text-[13px]">
          <p className="line-clamp-3 font-medium leading-snug text-zinc-100">
            {title ? (cut ? `${title.slice(0, TITLE_LIMIT).trimEnd()}…` : title) : <span className="text-zinc-600">Your title appears here</span>}
          </p>
          <p className="mt-1 text-xs text-zinc-400">@diovesper</p>
          <p className="text-xs text-zinc-600">12K views · 2 hours ago</p>
        </div>
      </div>
      {cut && <p className="mt-2 text-xs text-amber-400">Cut off after {TITLE_LIMIT} characters: <span className="text-zinc-500 line-through">{title.slice(TITLE_LIMIT)}</span></p>}
    </Panel>
  );
}

const EAR_RE = /\b(earrings?|ear\s*studs?|ear\s*cuffs?|piercings?|pierced|anting\w*|tindik\w*)\b/i;

function Checklist({ episode }) {
  const items = useMemo(() => {
    const t = episode.thumbnail;
    const packet = episode.abPackets[episode.activePacketIndex];
    const len = episode.title.length;
    const hookWords = countWords(t.mainHook);
    const list = [
      len === 0 ? ['idle', 'Title length', 'Write a title'] : len <= TITLE_LIMIT ? ['ok', 'Title length', `${len} / ${TITLE_LIMIT} chars, shows fully`] : len <= 100 ? ['warn', 'Title length', `${len} chars, cut after ${TITLE_LIMIT}`] : ['bad', 'Title length', `${len} chars, over the 100 limit`],
      !t.mainHook ? ['idle', 'Thumbnail hook', 'Write the main hook'] : hookWords <= 6 && t.mainHook.length <= 40 ? ['ok', 'Thumbnail hook', `${hookWords} words, easy to read on a phone`] : ['warn', 'Thumbnail hook', `${hookWords} words, aim for 6 or fewer`],
      t.topTag && t.mainHook && t.bottomTag ? ['ok', '3 thumbnail layers', 'Top tag, hook and bottom tag are filled'] : ['warn', '3 thumbnail layers', 'One layer is empty'],
      episode.abPackets.length === 3 ? ['ok', 'A/B packets', '3 options ready'] : ['idle', 'A/B packets', `${episode.abPackets.length} of 3 generated`],
    ];
    if (!packet) list.push(['idle', 'No earrings / piercings', 'Generate packets to check the visual prompts']);
    else if (EAR_RE.test(packet.positivePrompt)) list.push(['bad', 'No earrings / piercings', 'Positive prompt mentions ear jewelry. Canon says plain ears.']);
    else if (!EAR_RE.test(packet.negativePrompt)) list.push(['warn', 'No earrings / piercings', 'Add "earrings, ear piercings" to the negative prompt']);
    else list.push(['ok', 'No earrings / piercings', 'Positive prompt clean, negative prompt blocks them']);
    return list;
  }, [episode]);
  const bad = items.filter(([tone]) => tone === 'bad' || tone === 'warn').length;

  return (
    <Panel title="Packaging & Canon checklist" action={<span className={`text-xs ${bad ? 'text-amber-400' : 'text-emerald-400'}`}>{bad ? `${bad} to fix` : 'All clear'}</span>}>
      <ul className="space-y-1.5">
        {items.map(([tone, label, detail]) => (
          <li key={label} className="flex items-start gap-2 text-[13px]">
            <span className="mt-1.5"><Dot tone={tone} /></span>
            <span className="min-w-0"><span className="text-zinc-200">{label}</span><span className="block text-xs text-zinc-500">{detail}</span></span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Props: episode */
export default function PackagingSide({ episode }) {
  return (
    <>
      <Panel title="Live 16:9 thumbnail" hint="Updates while you type. The right side is left open for the character.">
        <ThumbnailPreview thumbnail={episode.thumbnail} />
      </Panel>
      <FeedMockup episode={episode} />
      <Checklist episode={episode} />
    </>
  );
}

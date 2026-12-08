import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_THUMB_ART, THUMB_H, THUMB_W, downloadThumbnailPng, drawThumbnail, loadImage } from '../core/thumbnailCanvas.js';
import { countWords } from '../core/schema.js';
import { checkDioPrompts } from '../core/dioCanon.js';
import { BTN, BTN_AMBER, Dot, Panel } from './ui.jsx';

// Right column of Packaging & SEO: live 16:9 thumbnail, YouTube home feed mockup, Packaging & Canon checklist.

const TITLE_LIMIT = 70; // where YouTube's feed starts cutting titles next to the thumbnail

/**
 * Live 16:9 thumbnail, drawn on a canvas by the same function the PNG download uses (core/thumbnailCanvas.js).
 * Text sits on the left; the character artwork (when uploaded) fills the right side behind a dark fade.
 */
export function ThumbnailPreview({ thumbnail, image = null, art }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (c) drawThumbnail(c.getContext('2d'), c.width, c.height, { thumbnail, image, art });
  }, [thumbnail, image, art]);
  return (
    <canvas
      ref={ref}
      width={640}
      height={360}
      className="block aspect-video w-full rounded-lg border border-[#27272a] bg-[#09090b]"
      role="img"
      aria-label={`Thumbnail preview: ${thumbnail.mainHook || 'no hook yet'}`}
    />
  );
}

function FeedMockup({ episode, image }) {
  const title = episode.title.trim();
  const cut = title.length > TITLE_LIMIT;
  return (
    <Panel title="YouTube home feed" hint="How the title truncates beside the thumbnail">
      <div className="flex gap-3 rounded-lg bg-[#09090b] p-2.5">
        <div className="w-[46%] shrink-0"><ThumbnailPreview thumbnail={episode.thumbnail} image={image} art={episode.thumbArt} /></div>
        <div className="min-w-0 flex-1 text-sm">
          <p className="line-clamp-3 font-medium leading-snug text-zinc-100">
            {title ? (cut ? `${title.slice(0, TITLE_LIMIT).trimEnd()}…` : title) : <span className="text-zinc-600">Your title appears here</span>}
          </p>
          <p className="mt-1 text-[13px] text-zinc-400">@diovesper</p>
          <p className="text-[13px] text-zinc-600">12K views · 2 hours ago</p>
        </div>
      </div>
      {cut && <p className="mt-2 text-[13px] text-[#D4A359]">Cut off after {TITLE_LIMIT} characters: <span className="text-zinc-500 line-through">{title.slice(TITLE_LIMIT)}</span></p>}
    </Panel>
  );
}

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
    if (!packet) list.push(['idle', 'Ear stud, rings & bans', 'Generate packets to check the visual prompts']);
    else {
      const [tone, detail] = checkDioPrompts(packet.positivePrompt, packet.negativePrompt);
      list.push([tone, 'Ear stud, rings & bans', detail]);
    }
    return list;
  }, [episode]);
  const bad = items.filter(([tone]) => tone === 'bad' || tone === 'warn').length;

  return (
    <Panel title="Packaging & Canon checklist" action={<span className={`text-[13px] ${bad ? 'text-[#D4A359]' : 'text-emerald-400'}`}>{bad ? `${bad} to fix` : 'All clear'}</span>}>
      <ul className="space-y-1.5">
        {items.map(([tone, label, detail]) => (
          <li key={label} className="flex items-start gap-2 text-sm">
            <span className="mt-1.5"><Dot tone={tone} /></span>
            <span className="min-w-0"><span className="text-zinc-200">{label}</span><span className="block text-[13px] text-zinc-500">{detail}</span></span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Slider({ label, value, min, max, step, unit, onChange, disabled }) {
  const sliderId = `thumb-slider-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <label htmlFor={sliderId} className="block text-sm text-zinc-300">
      <span className="flex items-center justify-between"><span>{label}</span><span className="tabular-nums text-zinc-500">{value}{unit}</span></span>
      <input id={sliderId} name={sliderId} type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-[#F0789E] disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100" />
    </label>
  );
}

/** Props: episode, patch(fn), refImage ({ dataUrl } | null), notify */
export default function PackagingSide({ episode, patch, refImage, notify }) {
  const [loaded, setLoaded] = useState({ url: '', image: null, error: '' });
  const [busy, setBusy] = useState(false);
  const art = episode.thumbArt;
  const dataUrl = refImage?.dataUrl || '';
  const image = dataUrl && loaded.url === dataUrl ? loaded.image : null;
  const imgError = dataUrl && loaded.url === dataUrl ? loaded.error : '';

  // The character reference image from Step 1 is also the artwork of the thumbnail.
  useEffect(() => {
    if (!dataUrl) return undefined;
    let alive = true;
    loadImage(dataUrl)
      .then((img) => alive && setLoaded({ url: dataUrl, image: img, error: '' }))
      .catch((e) => alive && setLoaded({ url: dataUrl, image: null, error: e.message }));
    return () => { alive = false; };
  }, [dataUrl]);

  const setArt = (changes) => patch((e) => ({ ...e, thumbArt: { ...e.thumbArt, ...changes } }));
  const download = async () => {
    setBusy(true);
    try {
      await downloadThumbnailPng({ thumbnail: episode.thumbnail, image, art }, episode.title || 'thumbnail');
      notify('ok', `Thumbnail downloaded (${THUMB_W}x${THUMB_H} PNG).`);
    } catch (e) {
      notify('error', e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Panel title="Live 16:9 thumbnail" hint="Updates while you type. Frame Dio on the right, clear of the hook text.">
        <ThumbnailPreview thumbnail={episode.thumbnail} image={image} art={art} />
        {!refImage && <p className="mt-2 text-[13px] text-zinc-500">Upload the character reference image in Step 1 to place it here.</p>}
        {imgError && <p role="alert" className="mt-2 text-[13px] text-rose-300">{imgError}</p>}
        <div className="mt-3 space-y-2.5">
          <Slider label="Character zoom" value={art.zoom} min={0.5} max={2.5} step={0.05} unit="x" disabled={!image} onChange={(zoom) => setArt({ zoom })} />
          <Slider label="Horizontal position" value={art.x} min={-50} max={50} step={1} unit="%" disabled={!image} onChange={(x) => setArt({ x })} />
          <Slider label="Vertical position" value={art.y} min={-50} max={50} step={1} unit="%" disabled={!image} onChange={(y) => setArt({ y })} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={download} disabled={busy} className={BTN_AMBER}>{busy ? 'Rendering...' : 'Download Thumbnail (.png)'}</button>
          <button type="button" onClick={() => setArt(DEFAULT_THUMB_ART)} disabled={!image} className={BTN}>Reset framing</button>
        </div>
        <p className="mt-1.5 text-[13px] text-zinc-500">Exports exactly this composition at {THUMB_W}x{THUMB_H}, ready for YouTube.</p>
      </Panel>
      <FeedMockup episode={episode} image={image} />
      <Checklist episode={episode} />
    </>
  );
}

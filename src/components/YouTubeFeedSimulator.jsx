import { useEffect, useMemo, useRef, useState } from 'react';
import { TITLE_DESKTOP_LIMIT, TITLE_MOBILE_LIMIT } from '../core/episodeHelpers.js';
import { calcRuntime, formatDuration } from '../core/retentionEngine.js';
import { drawThumbnail, loadImage } from '../core/thumbnailCanvas.js';
import { Panel, segmentCls } from './ui.jsx';

// YouTube Feed CTR Simulator (lazy-loaded in Packaging & SEO).
// Simulates real YouTube Home (Desktop grid & Mobile feed) in Dark / Light mode
// with neutral comparator cards, dark wireframe fallback, and Title Truncation & Clarity Check.

const MOBILE_LIMIT = TITLE_MOBILE_LIMIT;
const DESKTOP_LIMIT = TITLE_DESKTOP_LIMIT;

const KEY_HOOK_RE =
  /(\[[^\]]+\]|\b(?:pov|asmr|m4f|pacar|hujan|tidur|insomnia|comfort|safe\s*place|tempat\s*pulang|menenangkan|nenangin|nangis|sakit|demam|cemburu|rahasia|peluk|malam|pulang|kangen|maaf|bos|ceo|musuh|rival|soft|whisper)\b)/gi;

const COMPARATOR_VIDEOS = [
  {
    id: 'comp-1',
    title: '3 AM Rain on Window — Deep Focus & Soft Ambience for Late Night',
    channel: 'Nocturne Audio',
    meta: '84K views · 5 days ago',
    duration: '14:22',
    badge: 'AMBIENCE',
    accent: 'from-slate-800 via-zinc-900 to-neutral-950',
    tag: 'Rain · Sleep',
  },
  {
    id: 'comp-2',
    title: 'Cerita Malam Sebelum Tidur: Kopi Terakhir di Stasiun Hujan',
    channel: 'Ruang Suara',
    meta: '29K views · 1 day ago',
    duration: '11:48',
    badge: 'STORY',
    accent: 'from-zinc-800 via-neutral-900 to-zinc-950',
    tag: 'Narasi · Tenang',
  },
  {
    id: 'comp-3',
    title: 'Lo-Fi Midnight Desk Session — Gentle Piano & Vinyl Crackle',
    channel: 'Quiet Hours',
    meta: '142K views · 2 weeks ago',
    duration: '18:05',
    badge: 'LO-FI',
    accent: 'from-neutral-800 via-zinc-900 to-black',
    tag: 'Study · Calm',
  },
];

function analyzeTitleClarity(rawTitle, limit) {
  const title = String(rawTitle || '').trim();
  const len = title.length;
  if (!title) {
    return {
      empty: true,
      len: 0,
      hiddenChars: 0,
      truncated: false,
      visible: '',
      cutTail: '',
      lostKeywords: [],
      status: 'idle',
      summary: `Tulis judul episode untuk mengecek titik potong Mobile (≤${MOBILE_LIMIT} kar) & Desktop (≤${DESKTOP_LIMIT} kar).`,
    };
  }
  const truncated = len > limit;
  const hiddenChars = Math.max(0, len - limit);
  const mobileHidden = Math.max(0, len - MOBILE_LIMIT);
  const desktopHidden = Math.max(0, len - DESKTOP_LIMIT);
  const visible = truncated ? title.slice(0, limit).trimEnd() : title;
  const cutTail = truncated ? title.slice(limit).trimStart() : '';
  const lostKeywords = cutTail ? [...new Set((cutTail.match(KEY_HOOK_RE) || []).map((k) => k.trim()))] : [];

  const scopeLabel =
    len > DESKTOP_LIMIT
      ? 'Truncates on desktop & mobile'
      : len > MOBILE_LIMIT
        ? 'Truncates on mobile'
        : 'Shows fully on mobile & desktop';

  if (len <= MOBILE_LIMIT) {
    return {
      empty: false,
      len,
      hiddenChars: 0,
      truncated: false,
      visible,
      cutTail: '',
      lostKeywords: [],
      status: 'ok',
      summary: `${len} kar — ${scopeLabel} (≤${MOBILE_LIMIT} Mobile / ≤${DESKTOP_LIMIT} Desktop).`,
    };
  }

  if (!truncated) {
    // 57..68 chars viewed on Desktop: fits desktop, still truncates on mobile
    return {
      empty: false,
      len,
      hiddenChars: 0,
      truncated: false,
      visible,
      cutTail: '',
      lostKeywords: [],
      status: 'warn',
      summary: `${scopeLabel} (${mobileHidden} kar tersembunyi setelah ${MOBILE_LIMIT} kar di Mobile; muat penuh di Desktop ≤${DESKTOP_LIMIT}).`,
    };
  }

  if (lostKeywords.length > 0) {
    return {
      empty: false,
      len,
      hiddenChars,
      truncated: true,
      visible,
      cutTail,
      lostKeywords,
      status: 'risk',
      summary: `${scopeLabel}: kata kunci (${lostKeywords.slice(0, 3).join(', ')}) terpotong "..." setelah ${limit} kar (${hiddenChars} kar tersembunyi${desktopHidden > 0 && limit === MOBILE_LIMIT ? `; ${desktopHidden} kar di Desktop` : ''}).`,
    };
  }
  return {
    empty: false,
    len,
    hiddenChars,
    truncated: true,
    visible,
    cutTail,
    lostKeywords: [],
    status: 'warn',
    summary: `${scopeLabel}: terpotong "..." setelah ${limit} kar (${hiddenChars} kar tersembunyi). Pastikan pemicu emosi ada di awal.`,
  };
}

function ActiveThumbCanvas({ thumbnail, image, art }) {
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
      className="block h-full w-full object-cover"
      role="img"
      aria-label={`Simulated thumbnail: ${thumbnail?.mainHook || 'active episode'}`}
    />
  );
}

function WireframeThumb({ title, hook, topTag }) {
  return (
    <div className="relative flex h-full w-full flex-col justify-between overflow-hidden bg-gradient-to-br from-[#141419] via-[#0E0E12] to-[#09090B] p-3">
      <div
        className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-[#F0789E]/12 blur-2xl"
        aria-hidden="true"
      />
      <div className="relative flex items-center justify-between gap-2">
        <span className="truncate rounded-full border border-white/[0.12] bg-white/[0.05] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-300">
          {topTag?.trim() || 'Wireframe · 16:9'}
        </span>
        <span className="shrink-0 text-[10px] font-medium text-zinc-500">No art yet</span>
      </div>
      <div className="relative my-auto py-1">
        <p className="line-clamp-2 text-sm font-bold leading-snug tracking-tight text-[#FAFAFA]">
          {hook?.trim() || title?.trim() || 'Judul / Hook Episode Aktif'}
        </p>
        {hook?.trim() && title?.trim() && (
          <p className="mt-1 line-clamp-1 text-[11px] text-zinc-400">{title.trim()}</p>
        )}
      </div>
      <div className="relative flex items-center gap-1.5 text-[10px] text-zinc-500">
        <span className="h-1.5 w-1.5 rounded-full bg-[#F0789E]" aria-hidden="true" />
        <span>Dio V. · Preview Ideasi</span>
      </div>
    </div>
  );
}

function FeedCard({
  isActive,
  light,
  mobile,
  title,
  channel,
  meta,
  duration,
  thumbNode,
  avatarText,
}) {
  const titleCls = light ? 'text-[#0F0F0F]' : 'text-[#F1F1F1]';
  const subCls = light ? 'text-[#606060]' : 'text-[#AAAAAA]';
  const avatarBg = isActive
    ? light
      ? 'bg-[#F0789E]/20 text-[#9F1239] ring-1 ring-[#E11D48]/40'
      : 'bg-[#F0789E]/20 text-[#F0789E] ring-1 ring-[#F0789E]/45'
    : light
      ? 'bg-zinc-200 text-zinc-700'
      : 'bg-zinc-800 text-zinc-300';
  const activeBadgeCls = light
    ? 'border-[#E11D48]/35 bg-[#F0789E]/15 text-[#9F1239]'
    : 'border-[#F0789E]/40 bg-[#F0789E]/15 text-[#F4A5BE]';

  return (
    <article
      className={`min-w-0 ${
        isActive
          ? light
            ? 'rounded-xl p-1.5 ring-2 ring-[#F0789E]/70 bg-[#F0789E]/[0.04]'
            : 'rounded-xl p-1.5 ring-2 ring-[#F0789E]/65 bg-[#F0789E]/[0.05]'
          : 'p-1.5'
      }`}
      aria-label={isActive ? 'Active episode preview card' : `Comparator video: ${title}`}
    >
      <div
        data-testid={isActive ? 'active-thumb-box' : undefined}
        className={`relative aspect-video w-full overflow-hidden ${mobile ? 'rounded-lg' : 'rounded-xl'} ${
          light ? 'bg-zinc-200' : 'bg-[#18181D]'
        }`}
      >
        {thumbNode}
        <span className="absolute bottom-1.5 right-1.5 rounded bg-black/85 px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums text-white">
          {duration}
        </span>
      </div>

      <div className="mt-2.5 flex items-start gap-2.5">
        <div
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${avatarBg}`}
          aria-hidden="true"
        >
          {avatarText}
        </div>
        <div className="min-w-0 flex-1">
          <h4 className={`line-clamp-2 text-[13.5px] font-semibold leading-snug ${titleCls}`}>
            {title}
          </h4>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className={`truncate text-xs ${subCls}`}>{channel}</span>
            {isActive && (
              <span
                data-testid="your-video-badge"
                className={`shrink-0 rounded-full border px-1.5 py-px text-[10px] font-semibold tracking-wide ${activeBadgeCls}`}
              >
                YOUR VIDEO
              </span>
            )}
          </div>
          <p className={`truncate text-xs ${subCls}`}>{meta}</p>
        </div>
      </div>
    </article>
  );
}

export default function YouTubeFeedSimulator({ episode, refImage = null }) {
  const [device, setDevice] = useState('desktop'); // desktop | mobile
  const [theme, setTheme] = useState('dark'); // dark | light
  const [loaded, setLoaded] = useState({ url: '', image: null });

  const dataUrl = refImage?.dataUrl || '';
  const image = dataUrl && loaded.url === dataUrl ? loaded.image : null;

  useEffect(() => {
    if (!dataUrl) return undefined;
    let alive = true;
    loadImage(dataUrl)
      .then((img) => {
        if (alive) setLoaded({ url: dataUrl, image: img });
      })
      .catch(() => {
        if (alive) setLoaded({ url: dataUrl, image: null });
      });
    return () => {
      alive = false;
    };
  }, [dataUrl]);

  const runtime = useMemo(() => calcRuntime(episode.blocks || []), [episode.blocks]);
  const durationLabel = runtime.totalSeconds > 0 ? formatDuration(runtime.totalSeconds) : '12:30';
  const activeLimit = device === 'mobile' ? MOBILE_LIMIT : DESKTOP_LIMIT;

  const clarity = useMemo(
    () => analyzeTitleClarity(episode.title, activeLimit),
    [episode.title, activeLimit]
  );
  const mobileClarity = useMemo(
    () => analyzeTitleClarity(episode.title, MOBILE_LIMIT),
    [episode.title]
  );

  const isLight = theme === 'light';
  const isMobile = device === 'mobile';
  const displayTitle = clarity.empty
    ? 'Judul episode aktif akan tampil di sini…'
    : clarity.truncated
      ? `${clarity.visible}…`
      : clarity.visible;

  const activeThumb = image ? (
    <ActiveThumbCanvas thumbnail={episode.thumbnail} image={image} art={episode.thumbArt} />
  ) : (
    <WireframeThumb
      title={episode.title}
      hook={episode.thumbnail?.mainHook}
      topTag={episode.thumbnail?.topTag}
    />
  );

  const feedCards = [
    <FeedCard
      key="active"
      isActive
      light={isLight}
      mobile={isMobile}
      title={displayTitle}
      channel="Dio V."
      meta="18K views · 3 hours ago"
      duration={durationLabel}
      thumbNode={activeThumb}
      avatarText="DV"
    />,
    ...COMPARATOR_VIDEOS.slice(0, isMobile ? 2 : 2).map((v) => (
      <FeedCard
        key={v.id}
        isActive={false}
        light={isLight}
        mobile={isMobile}
        title={v.title}
        channel={v.channel}
        meta={v.meta}
        duration={v.duration}
        avatarText={v.channel.slice(0, 2).toUpperCase()}
        thumbNode={
          <div className={`flex h-full w-full flex-col justify-between bg-gradient-to-br ${v.accent} p-3`}>
            <span className="w-fit rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-zinc-300">
              {v.badge}
            </span>
            <p className="text-xs font-medium text-zinc-400">{v.tag}</p>
          </div>
        }
      />
    )),
  ];

  const clarityToneCls =
    clarity.status === 'ok'
      ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]'
      : clarity.status === 'risk'
        ? 'border-[#FB7185]/40 bg-[#E11D48]/15 text-[#FB7185]'
        : clarity.status === 'warn'
          ? 'border-[#F0789E]/30 bg-[#F0789E]/10 text-[#F4A5BE]'
          : 'border-white/[0.10] bg-white/[0.04] text-zinc-400';

  return (
    <Panel
      title="YouTube Feed CTR Simulator"
      hint="Bandingkan klikabilitas thumbnail & judul di beranda YouTube asli (0 API quota)"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Feed viewport" className="inline-flex overflow-hidden rounded-lg border border-white/[0.08]">
            {[
              ['desktop', 'Desktop Home'],
              ['mobile', 'Mobile Feed'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={device === id}
                onClick={() => setDevice(id)}
                className={`${segmentCls(device === id)} !px-2.5 !py-1 !text-xs`}
              >
                {label}
              </button>
            ))}
          </div>
          <div role="group" aria-label="YouTube theme" className="inline-flex overflow-hidden rounded-lg border border-white/[0.08]">
            {[
              ['dark', 'YT Dark'],
              ['light', 'YT Light'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={theme === id}
                onClick={() => setTheme(id)}
                className={`${segmentCls(theme === id)} !px-2.5 !py-1 !text-xs`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      }
    >
      {/* Title Truncation & Clarity Check */}
      <div className="mb-3 rounded-lg border border-white/[0.06] bg-[#0D0D11] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#FAFAFA]">Title Truncation &amp; Clarity Check</span>
          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${clarityToneCls}`}>
            {clarity.len} / {activeLimit} kar ({isMobile ? 'Mobile' : 'Desktop'})
          </span>
        </div>
        <p className="mt-1 text-xs text-zinc-300">{clarity.summary}</p>
        {!clarity.empty && (clarity.truncated || mobileClarity.truncated) && (
          <div className="mt-1.5 rounded-md border border-white/[0.06] bg-[#141419] px-2.5 py-1.5 text-xs leading-relaxed">
            <span className="text-zinc-500">Titik potong Mobile (~{MOBILE_LIMIT} kar): </span>
            <span className="font-medium text-[#FAFAFA]">{mobileClarity.visible}</span>
            {mobileClarity.truncated && (
              <>
                <span className="mx-0.5 font-bold text-[#F0789E]">…</span>
                <span className="rounded bg-[#E11D48]/15 px-1 text-[#FB7185] line-through">
                  {mobileClarity.cutTail}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Simulated YouTube Feed Surface */}
      <div
        data-testid="yt-feed-surface"
        data-device={device}
        data-theme={theme}
        className={`rounded-xl border p-3 transition-colors ${
          isLight
            ? 'border-zinc-300 bg-[#FFFFFF] text-[#0F0F0F]'
            : 'border-white/[0.08] bg-[#0F0F0F] text-[#F1F1F1]'
        }`}
      >
        <div
          className={`mb-2.5 flex items-center justify-between border-b pb-2 text-[11px] font-medium ${
            isLight ? 'border-zinc-200 text-zinc-600' : 'border-white/[0.08] text-zinc-400'
          }`}
        >
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#FF0033]" aria-hidden="true" />
            <span>YouTube {isMobile ? 'Mobile Home Feed' : 'Desktop Home'}</span>
          </span>
          <span>{isLight ? 'Light Mode' : 'Dark Mode'}</span>
        </div>

        {isMobile ? (
          <div className="mx-auto max-w-[22.5rem] space-y-3">{feedCards}</div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{feedCards}</div>
        )}
      </div>
    </Panel>
  );
}

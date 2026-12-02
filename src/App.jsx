import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import IntegrationsModal from './components/IntegrationsModal.jsx';
import AnalyticsPanel from './components/AnalyticsPanel.jsx';
import TeleprompterModal from './components/TeleprompterModal.jsx'; // the Recording Studio
import FullScriptPastePanel from './components/FullScriptPastePanel.jsx';
import LoreSuggestions from './components/LoreSuggestions.jsx';
import LoreTab from './components/LoreTab.jsx';
import SeriesTab from './components/SeriesTab.jsx';
import ManualAiBridge from './components/ManualAiBridge.jsx';
import PhaseEditor from './components/PhaseEditor.jsx';
import EpisodeReviewPanel from './components/EpisodeReviewPanel.jsx';
import { ContextPanel, PanelSection, PanelToggle, SideNav, isStudioView, useMediaQuery } from './components/AppShell.jsx';
import { AuditFlagsSection, BenchmarkSections, LorePronounSection } from './components/ContextSections.jsx';
import ReleasePackageSection from './components/ReleasePackageSection.jsx';
import './App.css';
import {
  DEFAULT_ACT_TITLES,
  EXPANSION_CATEGORIES,
  PHASE_DEFINITIONS,
  SHORT_CUT_TARGET_SECONDS,
  VOCAL_REGISTERS,
  countWords,
  createEpisode,
  normalizeBlock,
  normalizeProductionSheet,
  pauseFromText,
  selectPacket,
  unifyActBlocks,
} from './core/schema.js';
import {
  applyCut,
  buildChapters,
  calcRuntime,
  formatDuration,
  formatImpact,
  isInCut,
  planCut,
  setBlockEnabled,
} from './core/retentionEngine.js';
import {
  analyzeReferenceImageAndGenerateThumbnailPackets,
  architectScript,
  generateDescriptionParts,
  generateExpansionModules,
  insertExpansions,
  MODEL_CHAIN,
  polishPhaseText,
  structureFullScript,
} from './core/geminiService.js';
import { buildPolishPrompt } from './core/phasePolish.js';
import { buildReviewRulesBlock, ACT_LABELS } from './core/reviewEngine.js';
import { buildLorePromptContext } from './core/loreStore.js';
import { addDiscoveredLore } from './core/loreStore.js';
import { applyPhasesToEpisode, applyProductionToEpisode, phasesSpokenWords, rawSpokenWords, structureFromCompactJson, withPhaseTitles } from './core/scriptStructurer.js';
import { buildSeriesContext } from './core/seriesContext.js';
import { applySopToEpisode, parseSopOutput } from './core/sopParser.js';
import { isAuthenticated } from './core/youtubeService.js';
import { deleteEpisode, loadContinuityPresets, loadEpisodes, loadLoreRules, loadSettings, parseApiKeys, saveEpisodes } from './core/storageAdapter.js';

// UI language: English. Creator content (scripts, titles, descriptions) is Bahasa Indonesia.
// Dark Audio Workstation: canvas #09090b, cards #121215, borders #27272a, amber + emerald accents.

const CARD = 'rounded-xl border border-[#27272a] bg-[#121215]';
const INPUT =
  'w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 ' +
  'focus:border-amber-500/60 focus:outline-none focus:ring-1 focus:ring-amber-500/40';
const BTN_GHOST =
  'vs-touch inline-flex min-h-[2.25rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-sm font-medium text-zinc-200 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';
const BTN_SMALL =
  'rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-xs font-medium text-zinc-300 transition-colors ' +
  'hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-50';
const BTN_AMBER =
  'rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400 ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-60';

const DOT_TONES = { ok: 'bg-emerald-400', warn: 'bg-amber-400', bad: 'bg-rose-400', idle: 'bg-zinc-600' };
const TOAST_TONES = {
  ok: 'border-emerald-500/40 text-emerald-300',
  warn: 'border-amber-500/40 text-amber-300',
  error: 'border-rose-500/40 text-rose-300',
};

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const Dot = ({ tone }) => <span className={`h-2 w-2 shrink-0 rounded-full ${DOT_TONES[tone]}`} aria-hidden="true" />;

const segmentCls = (active) =>
  `px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 disabled:cursor-not-allowed disabled:opacity-40 ${
    active ? 'bg-amber-500 text-zinc-950' : 'bg-[#09090b] text-zinc-300 hover:bg-zinc-900'
  }`;

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

const withBlocks = (episode, blocks) => ({ ...episode, blocks, chapters: buildChapters(blocks) });

// Title and thumbnail edits also go to the active A/B packet, so switching options never loses them.
function withPackaging(episode, { title, thumbnail }) {
  const next = { ...episode };
  if (title !== undefined) next.title = title;
  if (thumbnail) next.thumbnail = { ...episode.thumbnail, ...thumbnail };
  if (episode.abPackets.length) {
    next.abPackets = episode.abPackets.map((p, i) =>
      i === episode.activePacketIndex ? { ...p, ...(title !== undefined ? { youtubeTitle: title } : {}), ...(thumbnail || {}) } : p
    );
  }
  return next;
}

// cur/incoming objects of strings. onlyEmpty keeps what is already there.
const mergeObj = (cur, incoming, onlyEmpty) =>
  Object.fromEntries(Object.keys(cur).map((k) => [k, onlyEmpty ? cur[k] || incoming[k] || '' : incoming[k] || cur[k]]));

// Merges AI packaging into an episode. Offline results (no key or failed request) only fill empty fields,
// so basic placeholder text never overwrites what the user wrote. The description is only filled when empty:
// the standard description has its own generator.
function applySeo(episode, r) {
  const fill = r.offline;
  const pick = (cur, incoming) => (fill ? cur || incoming : incoming || cur);
  const tags = fill ? (episode.tags.length ? episode.tags : r.tags) : r.tags.length ? r.tags : episode.tags;

  let next = withPackaging(episode, {
    title: pick(episode.title, r.title),
    thumbnail: {
      topTag: pick(episode.thumbnail.topTag, r.thumbnail.topTag),
      mainHook: pick(episode.thumbnail.mainHook, r.thumbnail.mainHook),
      bottomTag: pick(episode.thumbnail.bottomTag, r.thumbnail.bottomTag),
    },
  });
  next = {
    ...next,
    description: episode.description || r.description,
    hashtags: pick(episode.hashtags, r.hashtags),
    tags,
    seoTags: tags.join(', '),
    notionProps: mergeObj(episode.notionProps, r.notionProps, fill),
    shortsCut: mergeObj(episode.shortsCut, r.shortsCut, fill),
    sfxKeywords: fill ? (episode.sfxKeywords.length ? episode.sfxKeywords : r.sfxKeywords) : r.sfxKeywords.length ? r.sfxKeywords : episode.sfxKeywords,
  };
  return next;
}

const actTitleOf = (blocks, act) => blocks.find((b) => b.act === act && b.actTitle)?.actTitle || DEFAULT_ACT_TITLES[act - 1];

// ----- @diovesper description standard -----

const SOCIAL_BLOCK = [
  '📱 CONNECT WITH ME:',
  'Channel: @diovesper',
  'TikTok: https://www.tiktok.com/@diovesper',
  'X / Twitter: https://x.com/diovesper',
].join('\n');

const DISCLAIMER =
  '⚠️ DISCLAIMER: Video ini adalah karya fiksi audio roleplay / ASMR untuk tujuan hiburan dan relaksasi. Seluruh karakter dan alur cerita dikemas secara artistik.';

// Timestamps come only from active blocks: Core, plus expansions that are switched ON.
function chapterLines(blocks) {
  const chapters = buildChapters(blocks);
  if (!chapters.length) return ['00:00 Pembukaan'];
  return chapters.map((c) => `${c.time} ${c.title.replace(/^Act (\d)$/, 'Babak $1')}`);
}

function buildDescription(parts, blocks) {
  return [
    `"${parts.openingQuote}"`,
    parts.synopsis,
    `🎧 Rekomendasi: ${parts.recommendation}`,
    ['📌 TIMESTAMPS / CHAPTERS:', ...chapterLines(blocks)].join('\n'),
    SOCIAL_BLOCK,
    `Content Type: ${parts.contentType}`,
    DISCLAIMER,
    parts.hashtags.join(' '),
  ].join('\n\n');
}

const TIMESTAMP_BLOCK = /(📌 TIMESTAMPS \/ CHAPTERS:\n)[\s\S]*?(\n\n📱 CONNECT WITH ME:)/;

// Rewrites only the timestamp block of an existing description. Returns null if the block is not there.
function refreshTimestamps(description, blocks) {
  if (!TIMESTAMP_BLOCK.test(description)) return null;
  return description.replace(TIMESTAMP_BLOCK, (_, head, tail) => head + chapterLines(blocks).join('\n') + tail);
}

// ---------------------------------------------------------------------------
// Small UI pieces
// ---------------------------------------------------------------------------

function useCopy(notify) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  const copy = useCallback(
    async (value) => {
      try {
        await navigator.clipboard.writeText(String(value));
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1500);
      } catch {
        notify('error', 'Could not copy. Select the text and copy it by hand.');
      }
    },
    [notify]
  );
  return [copied, copy];
}

function CopyButton({ value, label = 'Copy', notify }) {
  const [copied, copy] = useCopy(notify);
  const empty = !value || !String(value).trim();
  return (
    <button type="button" onClick={() => copy(value)} disabled={empty} className={BTN_SMALL}>
      {copied ? 'Copied' : label}
    </button>
  );
}

// A labelled box with its text and a 1-click Copy button.
function CopyBox({ label, value, notify, hint, mono = false }) {
  const empty = !value || !String(value).trim();
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-zinc-200">{label}</span>
        <CopyButton value={value} notify={notify} />
      </div>
      <pre
        className={`mt-1.5 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-[#27272a] bg-[#09090b] p-3 ${
          mono ? 'font-mono text-xs' : 'font-sans text-sm'
        } ${empty ? 'text-zinc-600' : 'text-zinc-300'}`}
      >
        {empty ? 'Empty' : value}
      </pre>
      {hint && <p className="mt-1 text-xs text-zinc-500">{hint}</p>}
    </div>
  );
}

// Which model wrote an AI result. `Offline` when no model answered; `Fallback` when another model stepped in.
function ModelBadge({ modelUsed, fellBack }) {
  const base = 'rounded border px-1.5 py-0.5 text-xs';
  if (!modelUsed) return <span className={`${base} border-zinc-700 text-zinc-400`}>Offline</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`${base} border-[#27272a] text-zinc-500`}>Model: {modelUsed.replace('models/', '')}</span>
      {fellBack && <span className={`${base} border-amber-500/30 text-amber-400`}>Fallback</span>}
    </span>
  );
}

function Switch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
        checked ? 'border-emerald-500 bg-emerald-500' : 'border-[#3f3f46] bg-[#27272a]'
      }`}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'}`} />
    </button>
  );
}

// Preset moods plus any custom mood. WPM and color are never asked for: they follow the mood.
function RegisterSelect({ block, onChange }) {
  const names = Object.keys(VOCAL_REGISTERS);
  const isCustom = !names.includes(block.register);
  const handle = (e) => {
    if (e.target.value !== '__custom') return onChange(e.target.value);
    const name = window.prompt('Name your custom mood. WPM and color are set automatically.');
    if (name && name.trim()) onChange(name.trim());
    return undefined;
  };
  return (
    <div className="flex items-center gap-2">
      <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: block.hex }} aria-hidden="true" />
      <select
        value={block.register}
        onChange={handle}
        aria-label="Vocal register"
        className="rounded-lg border border-[#27272a] bg-[#09090b] px-2 py-1.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:outline-none"
      >
        {names.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
        {isCustom && <option value={block.register}>{block.register} (custom)</option>}
        <option value="__custom">Custom mood...</option>
      </select>
      <span className="text-xs tabular-nums text-zinc-500">{block.wpm} WPM</span>
    </div>
  );
}

const TrashIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
  </svg>
);
const LockIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 018 0v3" />
  </svg>
);
const Chevron = ({ open }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-zinc-500 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true">
    <path d="M9 6l6 6-6 6" />
  </svg>
);

function DeleteButton({ block, onRemove }) {
  const handle = () => {
    if (!block.text.trim() || window.confirm('Delete this block?')) onRemove(block.id);
  };
  return (
    <button type="button" onClick={handle} aria-label="Delete block" className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-rose-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60">
      <TrashIcon />
    </button>
  );
}

const textRows = (text) => Math.min(12, Math.max(3, text.split('\n').length + 1));

// ---------------------------------------------------------------------------
// Core beat: the locked story spine
// ---------------------------------------------------------------------------

function CoreCard({ block, actions }) {
  return (
    <div className="vs-block rounded-lg border border-[#27272a] border-l-4 bg-[#121215] p-4 sm:p-5" style={{ borderLeftColor: block.hex }}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-400" title="Core beats are always in the cut">
          <LockIcon />
          Core beat
        </span>
        <input
          value={block.title}
          onChange={(e) => actions.updateBlock(block.id, { title: e.target.value })}
          placeholder="Beat title"
          aria-label="Beat title"
          className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-zinc-100 placeholder:text-zinc-600 hover:border-[#27272a] focus:border-amber-500/60 focus:outline-none"
        />
        {block.targetTime && <span className="text-xs text-zinc-600" title="Target time from the imported SOP">Target {block.targetTime}</span>}
        <span className="text-xs tabular-nums text-zinc-500">{formatDuration(block.seconds)}</span>
        <DeleteButton block={block} onRemove={actions.removeBlock} />
      </div>
      <div className="mt-3">
        <RegisterSelect block={block} onChange={(register) => actions.updateBlock(block.id, { register })} />
      </div>
      <textarea
        value={block.text}
        onChange={(e) => actions.updateBlock(block.id, { text: e.target.value })}
        rows={textRows(block.text)}
        placeholder="Script lines for this beat"
        aria-label="Script text"
        className={`${INPUT} mt-3 resize-y text-[15px] leading-7`}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Expansion module: collapsible, optional, switchable
// ---------------------------------------------------------------------------

function ExpansionCard({ block, open, onToggleOpen, actions }) {
  const on = block.isEnabled;
  return (
    <div className={`ml-5 rounded-lg border border-dashed p-3 transition-opacity ${on ? 'border-emerald-500/40 bg-emerald-500/[0.03]' : 'border-[#3f3f46] bg-[#121215] opacity-60'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
        >
          <Chevron open={open} />
          <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-400">Expansion</span>
          <span className="shrink-0 rounded-full border border-[#27272a] bg-[#09090b] px-2 py-0.5 text-xs text-zinc-400">{block.expansionCategory}</span>
          <span className="truncate text-sm text-zinc-200">{block.title || 'Untitled module'}</span>
        </button>
        <span className={`rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums ${on ? 'border-emerald-500/40 text-emerald-400' : 'border-[#3f3f46] text-zinc-500'}`} title="Runtime this module adds when included">
          {formatImpact(block.seconds)}
        </span>
        <div className="flex items-center gap-2">
          <span className="w-7 text-right text-xs font-medium text-zinc-400" aria-hidden="true">
            {on ? 'ON' : 'OFF'}
          </span>
          <Switch checked={on} onChange={(v) => actions.toggleBlock(block.id, v)} label={`Include "${block.title || 'module'}" in cut`} />
        </div>
      </div>

      {open && (
        <div className="mt-3 space-y-3 border-t border-[#27272a] pt-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              value={block.title}
              onChange={(e) => actions.updateBlock(block.id, { title: e.target.value })}
              placeholder="Module title"
              aria-label="Module title"
              className={INPUT}
            />
            <select
              value={block.expansionCategory}
              onChange={(e) => actions.updateBlock(block.id, { expansionCategory: e.target.value })}
              aria-label="Expansion category"
              className={INPUT}
            >
              {EXPANSION_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <RegisterSelect block={block} onChange={(register) => actions.updateBlock(block.id, { register })} />
            <DeleteButton block={block} onRemove={actions.removeBlock} />
          </div>
          <textarea
            value={block.text}
            onChange={(e) => actions.updateBlock(block.id, { text: e.target.value })}
            rows={textRows(block.text)}
            placeholder="Script lines for this module"
            aria-label="Script text"
            className={`${INPUT} resize-y text-[15px] leading-7`}
          />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cut meter: Core vs enabled expansions against the 10 minute line
// ---------------------------------------------------------------------------

function CutMeter({ runtime, onShortCut, onFullCut }) {
  const max = Math.max(runtime.longSeconds, 900);
  const pct = (s) => `${(s / max) * 100}%`;
  const status = {
    short: { text: 'Under 10 minutes', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-400' },
    target: { text: 'Good length, 10 to 15 minutes', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400' },
    long: { text: 'Over 15 minutes', cls: 'border-zinc-600 bg-zinc-800/50 text-zinc-300' },
  }[runtime.status];

  return (
    <div className={`${CARD} p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <span className="text-3xl font-semibold tabular-nums text-zinc-100">{formatDuration(runtime.totalSeconds)}</span>
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${status.cls}`}>{status.text}</span>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onShortCut} disabled={!runtime.expansionCount} className={BTN_GHOST}>
            Short cut (about 8 min)
          </button>
          <button type="button" onClick={onFullCut} disabled={!runtime.expansionCount} className={BTN_GHOST}>
            Full cut
          </button>
        </div>
      </div>
      <div className="relative mt-4 h-3 overflow-hidden rounded-full bg-[#27272a]" role="img" aria-label={`Core ${formatDuration(runtime.coreSeconds)}, expansions ${formatDuration(runtime.enabledExpansionSeconds)}`}>
        <div className="absolute inset-y-0 left-0 bg-amber-500" style={{ width: pct(runtime.coreSeconds) }} />
        <div className="absolute inset-y-0 bg-emerald-500" style={{ left: pct(runtime.coreSeconds), width: pct(runtime.enabledExpansionSeconds) }} />
        <div className="absolute inset-y-0 w-px bg-zinc-300" style={{ left: pct(600) }} />
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-zinc-500">
        <span>
          <span className="text-amber-400">Core {formatDuration(runtime.coreSeconds)}</span>, <span className="text-emerald-400">expansions on {formatDuration(runtime.enabledExpansionSeconds)}</span> ({runtime.enabledExpansionCount} of {runtime.expansionCount})
        </span>
        <span>
          Core only {formatDuration(runtime.shortSeconds)}, everything on {formatDuration(runtime.longSeconds)}, white line is 10:00
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Production Sheet: copy-ready Notion, Shorts and SFX data
// ---------------------------------------------------------------------------

const phaseTitle = (key) => PHASE_DEFINITIONS.find((d) => d.key === key)?.title || key;
const pixabayUrl = (kw) => `https://pixabay.com/sound-effects/search/${encodeURIComponent(kw.trim())}/`;

function ProductionSheet({ episode, patch, notify, compact = false }) {
  const [open, setOpen] = useState(compact); // in the narrow context panel it starts open, single column
  const grid2 = compact ? 'grid gap-3' : 'grid gap-3 sm:grid-cols-2';
  const sheet = episode.productionSheet || { phases: [], sfx: [] };

  // Every edit marks the row or phase as edited, so a later AI Auto Structure / Manual AI Bridge run keeps it.
  const setSheet = (fn) => patch((e) => ({ ...e, productionSheet: fn(normalizeProductionSheet(e.productionSheet)) }));
  const editMix = (key, field, value) =>
    setSheet((ps) => ({
      ...ps,
      phases: ps.phases.some((p) => p.key === key)
        ? ps.phases.map((p) => (p.key === key ? { ...p, [field]: value, edited: true } : p))
        : [...ps.phases, { key, eq: '', ambience: '', [field]: value, edited: true }],
    }));
  const editSfx = (id, changes) => setSheet((ps) => ({ ...ps, sfx: ps.sfx.map((r) => (r.id === id ? { ...r, ...changes, edited: true } : r)) }));
  const removeSfx = (id) => setSheet((ps) => ({ ...ps, sfx: ps.sfx.filter((r) => r.id !== id) }));
  const addSfx = () => setSheet((ps) => ({ ...ps, sfx: [...ps.sfx, { id: `sfx_${Date.now().toString(36)}`, phaseKey: 'immersion', cue: 'SFX:', keyword: '', lineNumber: 0, edited: true, manual: true }] }));
  const mixOf = (key) => sheet.phases.find((p) => p.key === key) || { eq: '', ambience: '' };
  const n = episode.notionProps;
  const s = episode.shortsCut;

  const notionRows = [
    ['Video', n.video],
    ['B-Roll Ideas', n.bRollIdeas],
    ['CTA', n.cta],
    ['Hook', n.hook],
    ['Main Points', n.mainPoints],
    ['Script Status', n.scriptStatus],
  ];
  const shortsRows = [
    ['Dialogue', s.dialogue],
    ['On-screen promo text', s.promoText],
    ['Timing', s.timing],
  ];
  const asText = (rows) => rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
  const sfx = episode.sfxKeywords.join(', ');
  const ready = [...notionRows, ...shortsRows].filter(([, v]) => v).length + (sfx ? 1 : 0) + sheet.phases.length + sheet.sfx.length;

  return (
    <div className={compact ? 'rounded-xl border border-[#27272a] bg-[#121215]' : CARD}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`flex w-full items-center gap-2 rounded-xl text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${compact ? 'px-3 py-3' : 'px-5 py-4'}`}
      >
        <Chevron open={open} />
        <span className={`font-semibold text-zinc-100 ${compact ? 'text-sm' : 'text-base'}`}>Production Sheet & SFX Keywords</span>
        <span className="ml-auto text-xs text-zinc-500">{ready ? `${ready} items ready to copy` : 'Empty'}</span>
      </button>

      {open && (
        <div className={`space-y-6 border-t border-[#27272a] ${compact ? 'px-3 py-3' : 'px-5 py-5'}`}>
          {ready === 0 && <p className="text-sm text-zinc-500">Nothing here yet. Use Import SOP, or paste your script into Full Script Input above and click AI Auto Structure.</p>}

          <section aria-label="Audio mix and EQ by phase" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-zinc-100">Audio Mix & EQ by Phase</h4>
              <CopyButton
                value={PHASE_DEFINITIONS.map((d) => `${d.title}\nEQ: ${mixOf(d.key).eq}\nAmbience: ${mixOf(d.key).ambience}`).join('\n\n')}
                label="Copy all"
                notify={notify}
              />
            </div>
            {sheet.phases.length === 0 && <p className="text-sm text-zinc-600">Filled automatically by AI Auto Structure or the Manual AI Bridge. You can edit every note.</p>}
            <div className={grid2}>
              {PHASE_DEFINITIONS.map((d) => {
                const m = mixOf(d.key);
                return (
                  <div key={d.key} className="space-y-1.5 rounded-lg border border-[#27272a] bg-[#09090b] p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-amber-400">{d.title}</p>
                    <label className="block text-xs text-zinc-500">
                      Mixing / EQ
                      <textarea value={m.eq} onChange={(e) => editMix(d.key, 'eq', e.target.value)} rows={3} className={`${INPUT} mt-1 resize-y`} />
                    </label>
                    <label className="block text-xs text-zinc-500">
                      Ambience
                      <textarea value={m.ambience} onChange={(e) => editMix(d.key, 'ambience', e.target.value)} rows={2} className={`${INPUT} mt-1 resize-y`} />
                    </label>
                  </div>
                );
              })}
            </div>
          </section>

          <section aria-label="SFX cues and Pixabay keywords" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-zinc-100">SFX Cues & English Pixabay Keywords</h4>
              <div className="flex gap-2">
                <button type="button" onClick={addSfx} className={BTN_SMALL}>
                  Add SFX row
                </button>
                <CopyButton value={sheet.sfx.map((r) => r.keyword).filter(Boolean).join('\n')} label="Copy all keywords" notify={notify} />
              </div>
            </div>
            {sheet.sfx.length === 0 ? (
              <p className="text-sm text-zinc-600">No [SFX: ...] cues yet.</p>
            ) : (
              <ul className="space-y-2">
                {sheet.sfx.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[#27272a] bg-[#09090b] p-2">
                    <span className="w-24 shrink-0 text-xs text-zinc-500">
                      {phaseTitle(r.phaseKey)}
                      {r.lineNumber ? ` · line ${r.lineNumber}` : ''}
                    </span>
                    <input value={r.cue} onChange={(e) => editSfx(r.id, { cue: e.target.value })} aria-label="SFX cue" className={`${INPUT} min-w-[8rem] flex-1`} />
                    <input value={r.keyword} onChange={(e) => editSfx(r.id, { keyword: e.target.value })} placeholder="english pixabay keyword" aria-label="Pixabay keyword" className={`${INPUT} min-w-[8rem] flex-1 font-mono`} />
                    <CopyButton value={r.keyword} label="Copy" notify={notify} />
                    {r.keyword.trim() && (
                      <a href={pixabayUrl(r.keyword)} target="_blank" rel="noopener noreferrer" className={BTN_SMALL}>
                        Pixabay
                      </a>
                    )}
                    <button type="button" onClick={() => removeSfx(r.id)} aria-label="Remove SFX row" className={`${BTN_SMALL} hover:!text-rose-300`}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Notion properties" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-zinc-100">Notion Properties</h4>
              <CopyButton value={asText(notionRows)} label="Copy all" notify={notify} />
            </div>
            <div className={grid2}>
              {notionRows.map(([label, value]) => (
                <CopyBox key={label} label={label} value={value} notify={notify} />
              ))}
            </div>
          </section>

          <section aria-label="TikTok and Shorts cut" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-zinc-100">TikTok / Shorts Cut</h4>
              <CopyButton value={asText(shortsRows)} label="Copy all" notify={notify} />
            </div>
            <div className={grid2}>
              <div className="sm:col-span-2">
                <CopyBox label="Dialogue" value={s.dialogue} notify={notify} hint="Aim for 30 to 60 seconds of speech." />
              </div>
              <CopyBox label="On-screen promo text" value={s.promoText} notify={notify} />
              <CopyBox label="Timing" value={s.timing} notify={notify} />
            </div>
          </section>

          <section aria-label="Pixabay SFX keywords" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-zinc-100">Pixabay SFX Keywords</h4>
              <CopyButton value={sfx} label="Copy keywords" notify={notify} />
            </div>
            {episode.sfxKeywords.length ? (
              <ul className="flex flex-wrap gap-1.5">
                {episode.sfxKeywords.map((k) => (
                  <li key={k} className="rounded-full border border-[#27272a] bg-[#09090b] px-2.5 py-0.5 text-xs text-zinc-300">
                    {k}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-zinc-600">Empty</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modal: Smart SOP Importer
// ---------------------------------------------------------------------------

const SOP_SECTIONS = [
  ['fileNaming', 'File name'],
  ['youtubeTitle', 'YouTube title'],
  ['abTest', 'A/B testing packages'],
  ['notion', 'Notion properties'],
  ['script', 'Roleplay script (FASE 1 to 5)'],
  ['shorts', 'TikTok / Shorts cut'],
  ['sfx', 'Pixabay SFX keywords'],
  ['metadata', 'YouTube metadata'],
];

function SopImportModal({ open, onClose, episode, onApply }) {
  const [text, setText] = useState('');
  const [replaceBlocks, setReplaceBlocks] = useState(true);
  const [loreRules, setLoreRules] = useState([]);

  useEffect(() => {
    if (!open) return;
    setText('');
    setReplaceBlocks(true);
    setLoreRules(loadLoreRules());
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const parsed = useMemo(() => (text.trim() ? parseSopOutput(text, { loreRules }) : null), [text, loreRules]);

  if (!open) return null;

  const p = parsed?.episode;
  const canApply = Boolean(parsed) && parsed.matchedSections > 0;
  const apply = () => {
    onApply(parsed, replaceBlocks);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="sop-title" className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#27272a] bg-[#121215] shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-[#27272a] px-6 py-4">
          <div>
            <h2 id="sop-title" className="text-lg font-semibold text-zinc-100">
              Import SOP
            </h2>
            <p className="mt-0.5 text-sm text-zinc-500">
              Paste the full "execute sesuai format" output from your Gemini Gem. It is applied to: {episode.title || 'Untitled episode'}.
            </p>
          </div>
          <button type="button" onClick={onClose} className={BTN_GHOST}>
            Close
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={9}
            placeholder="Paste the full SOP output here, including its section headings."
            aria-label="SOP output"
            className={`${INPUT} resize-y font-mono text-xs leading-relaxed`}
          />

          {parsed && (
            <>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Detected sections">
                {SOP_SECTIONS.map(([key, label]) => (
                  <li key={key} className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${parsed.found[key] ? 'border-emerald-500/30 text-emerald-400' : 'border-[#27272a] text-zinc-500'}`}>
                    <Dot tone={parsed.found[key] ? 'ok' : 'idle'} />
                    <span>{label}</span>
                  </li>
                ))}
              </ul>

              <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3 text-sm text-zinc-300">
                <p>
                  <span className="text-zinc-500">Title:</span> {p.title || 'not found'}
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  {p.blocks.length} script blocks, {p.abPackets.length} A/B packages, {p.chapters.length} timestamps, {p.sfxKeywords.length} SFX keywords, {p.tags.length} tags
                </p>
              </div>

              {parsed.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3" role="status">
                  <p className="text-sm font-medium text-amber-300">
                    {parsed.warnings.length} {parsed.warnings.length === 1 ? 'warning' : 'warnings'}
                  </p>
                  <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto text-xs text-amber-200/90">
                    {parsed.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {p.blocks.length > 0 && episode.blocks.length > 0 && (
                <label className="flex items-start gap-2 text-sm text-zinc-300">
                  <input type="checkbox" checked={replaceBlocks} onChange={(e) => setReplaceBlocks(e.target.checked)} className="mt-0.5 accent-amber-500" />
                  <span>Replace the current {episode.blocks.length} script blocks with the imported ones</span>
                </label>
              )}
            </>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-[#27272a] px-6 py-4">
          <p className="text-xs text-zinc-500">Empty sections never erase what the episode already has.</p>
          <button type="button" onClick={apply} disabled={!canApply} className={BTN_AMBER}>
            Parse & Apply to Episode
          </button>
        </footer>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab: Packaging and SEO
// ---------------------------------------------------------------------------

// 16:9 canvas. Text sits on the left; the right side stays open for the character.
function ThumbnailPreview({ thumbnail }) {
  const { topTag, mainHook, bottomTag } = thumbnail;
  return (
    <div
      className="relative aspect-video w-full overflow-hidden rounded-xl border border-[#27272a] bg-[#09090b]"
      style={{ containerType: 'inline-size', backgroundImage: 'radial-gradient(ellipse at 78% 50%, rgba(245,158,11,0.14), transparent 62%)' }}
      role="img"
      aria-label={`Thumbnail preview: ${mainHook || 'no hook yet'}`}
    >
      <div className="absolute inset-y-0 left-0 flex flex-col items-start justify-between text-left" style={{ width: '56%', padding: '6cqw 0 6cqw 6cqw' }}>
        <span
          className={`rounded-full border font-medium ${topTag ? 'border-amber-500/40 bg-amber-500/10 text-amber-400' : 'border-[#27272a] text-zinc-600'}`}
          style={{ fontSize: '3cqw', padding: '0.8cqw 2.4cqw' }}
        >
          {topTag || 'Genre / POV'}
        </span>
        <p className={`font-extrabold tracking-tight ${mainHook ? 'text-zinc-50' : 'text-zinc-700'}`} style={{ fontSize: '8.5cqw', lineHeight: 1.06 }}>
          {mainHook || 'Your hook goes here'}
        </p>
        <span className={bottomTag ? 'text-zinc-400' : 'text-zinc-700'} style={{ fontSize: '2.8cqw' }}>
          {bottomTag || '— [Mood] [Ending] —'}
        </span>
      </div>
      <div className="absolute inset-y-0 right-0 flex items-center justify-center" style={{ width: '44%' }} aria-hidden="true">
        <span className="text-zinc-800" style={{ fontSize: '2.6cqw' }}>
          Character space
        </span>
      </div>
    </div>
  );
}

function TagsField({ tags, onCommit }) {
  const joined = tags.join(', ');
  const [text, setText] = useState(joined);
  useEffect(() => setText(joined), [joined]);
  const commit = () => onCommit([...new Set(text.split(',').map((t) => t.trim()).filter(Boolean))]);
  return (
    <textarea id="ep-tags" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} rows={3} placeholder="asmr indonesia, roleplay, comfort story" className={`${INPUT} resize-y`} />
  );
}

function LayerField({ id, label, hint, value, onChange, warn }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-zinc-200">
          {label}
        </label>
        <span className={`text-xs tabular-nums ${warn ? 'text-amber-400' : 'text-zinc-600'}`}>{value.length}</span>
      </div>
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} className={`${INPUT} mt-1.5`} />
      <p className={`mt-1 text-xs ${warn ? 'text-amber-400' : 'text-zinc-500'}`}>{hint}</p>
    </div>
  );
}

function ReferenceDropzone({ image, onPick, onClear }) {
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const input = useRef(null);

  const read = (file) => {
    setError('');
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) {
      setError('Use a PNG, JPEG or WebP image.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('That image is over 10 MB. Use a smaller one.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      onPick({ name: file.name, dataUrl, base64: dataUrl.split(',')[1] || '', mimeType: file.type });
    };
    reader.onerror = () => setError('Could not read that file.');
    reader.readAsDataURL(file);
  };

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            input.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          read(e.dataTransfer.files?.[0]);
        }}
        aria-label="Character reference image. Drop a file or press Enter to choose one."
        className={`flex min-h-[9rem] cursor-pointer items-center justify-center gap-4 rounded-xl border border-dashed p-4 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${
          over ? 'border-amber-500/60 bg-amber-500/5' : 'border-[#27272a] bg-[#09090b] hover:border-zinc-600'
        }`}
      >
        {image ? (
          <>
            <img src={image.dataUrl} alt="Character reference preview" className="h-28 w-28 rounded-lg object-cover" />
            <div className="min-w-0 text-left">
              <p className="truncate text-sm text-zinc-200">{image.name}</p>
              <p className="text-xs text-zinc-500">Click or drop another image to replace it.</p>
            </div>
          </>
        ) : (
          <div>
            <p className="text-sm text-zinc-300">Drop a character reference image here, or click to choose</p>
            <p className="mt-1 text-xs text-zinc-500">PNG, JPEG or WebP, up to 10 MB</p>
          </div>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          read(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {image && (
        <button type="button" onClick={onClear} className="mt-2 text-xs text-zinc-500 hover:text-rose-400">
          Remove image
        </button>
      )}
      {error && (
        <p className="mt-2 text-xs text-rose-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function PackagingTab({ inlinePreview = false, episode, patch, notify, seriesContext, busy, busyText, hasKey, refImage, onPickImage, onClearImage, packetInfo, onGeneratePackets, onGenerateSeo, onGenerateDescription, onUpdateTimestamps }) {
  const t = episode.thumbnail;
  const packets = episode.abPackets;
  const active = packets[episode.activePacketIndex];
  const hookLong = countWords(t.mainHook) > 6 || t.mainHook.length > 40;
  const titleCls = episode.title.length > 100 ? 'text-rose-400' : episode.title.length > 70 ? 'text-amber-400' : 'text-zinc-600';
  const chapterText = episode.chapters.map((c) => `${c.time} ${c.title}`).join('\n');
  const setThumb = (key, value) => patch((e) => withPackaging(e, { thumbnail: { [key]: value } }));
  const info = packetInfo && packetInfo.episodeId === episode.id ? packetInfo : null;

  return (
    <div className="space-y-5">
      {/* Title */}
      <div className={`${CARD} p-5`}>
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor="ep-title" className="text-sm font-medium text-zinc-200">
            Title
          </label>
          <span className={`text-xs tabular-nums ${titleCls}`}>{episode.title.length} / 100</span>
        </div>
        <input
          id="ep-title"
          value={episode.title}
          onChange={(e) => patch((ep) => withPackaging(ep, { title: e.target.value }))}
          placeholder="Any format works. Bahasa Indonesia titles are recommended."
          className={`${INPUT} mt-1.5`}
        />
        <p className="mt-1 text-xs text-zinc-500">No tags are required. Under 70 characters shows fully in search.{active ? ' Edits are saved to the active A/B option.' : ''}</p>
      </div>

      {/* Reference image and A/B packets */}
      <div className={`${CARD} space-y-4 p-5`}>
        <div>
          <h3 className="text-base font-semibold text-zinc-100">Character reference and A/B packets</h3>
          <p className="text-sm text-zinc-500">The AI reads the image, merges it with your Character & Lore rules, and writes 3 thumbnail packages. Option 1 is a POV title, Options 2 and 3 are standard titles.</p>
        </div>
        <ReferenceDropzone image={refImage} onPick={onPickImage} onClear={onClearImage} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={onGeneratePackets} disabled={busy === 'packets' || !refImage} className={BTN_AMBER}>
            {busy === 'packets' ? busyText || 'Analyzing image...' : 'Generate 3 A/B Packets (with Reference & Lore)'}
          </button>
          {!hasKey && <span className="text-xs text-amber-400">Needs a Gemini API key.</span>}
          {info && <ModelBadge modelUsed={info.modelUsed} fellBack={info.fellBack} />}
        </div>

        {info?.visualTraits && (
          <div className="rounded-lg border border-[#27272a] bg-[#09090b] p-3">
            <p className="text-sm font-medium text-zinc-200">Traits read from the image</p>
            <dl className="mt-2 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
              {[
                ['Hair', info.visualTraits.hair],
                ['Eyes', info.visualTraits.eyes],
                ['Expression', info.visualTraits.expression],
                ['Outfit', info.visualTraits.outfit],
                ['Lighting mood', info.visualTraits.lightingMood],
              ].map(([k, v]) => (
                <div key={k} className="flex gap-2">
                  <dt className="shrink-0 text-zinc-500">{k}:</dt>
                  <dd className="text-zinc-300">{v || 'n/a'}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {info?.warnings?.length > 0 && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3" role="status">
            <p className="text-sm font-medium text-amber-300">Check before using</p>
            <ul className="mt-1.5 space-y-1 text-xs text-amber-200/90">
              {info.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Thumbnail text, preview, active packet prompts */}
      <div className={`${CARD} p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-zinc-100">Thumbnail text</h3>
            <p className="text-sm text-zinc-500">Three layers, shown live in the 16:9 card.</p>
          </div>
          <div className="text-right">
            <button type="button" onClick={onGenerateSeo} disabled={busy === 'seo'} className={BTN_AMBER}>
              {busy === 'seo' ? busyText || 'Generating...' : 'AI Generate Thumbnail & SEO'}
            </button>
            {!hasKey && <p className="mt-1 text-xs text-amber-400">No Gemini key: fills empty fields with basic text.</p>}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div role="group" aria-label="A/B option" className="flex overflow-hidden rounded-lg border border-[#27272a]">
            {[0, 1, 2].map((i) => (
              <button
                key={i}
                type="button"
                disabled={!packets[i]}
                aria-pressed={Boolean(packets[i]) && episode.activePacketIndex === i}
                onClick={() => patch((e) => selectPacket(e, i))}
                title={packets[i]?.optionName || 'Not generated yet'}
                className={segmentCls(Boolean(packets[i]) && episode.activePacketIndex === i)}
              >
                Option {i + 1}
              </button>
            ))}
          </div>
          <p className="text-xs text-zinc-500">{active ? active.optionName : 'Generate or import A/B packets to switch between options.'}</p>
        </div>

        <div className="mt-4 grid gap-5 lg:grid-cols-2">
          <div className="space-y-4">
            <LayerField id="thumb-top" label="Top tag" hint="Genre or POV label, for example Romance Comedy / POV." value={t.topTag} onChange={(v) => setThumb('topTag', v)} />
            <LayerField id="thumb-hook" label="Main hook" hint={hookLong ? 'Long. About 6 words or fewer reads best on a phone.' : 'The bold line in the middle, for example Kamu Aneh Banget Sih?!'} value={t.mainHook} onChange={(v) => setThumb('mainHook', v)} warn={hookLong} />
            <LayerField id="thumb-bottom" label="Bottom tag" hint="Mood or ending, for example — [Slice of Life] [Sweet Ending] —." value={t.bottomTag} onChange={(v) => setThumb('bottomTag', v)} />
          </div>
          <div className="space-y-4">
            {inlinePreview && (
              <div>
                <ThumbnailPreview thumbnail={t} />
                <p className="mt-1.5 text-xs text-zinc-500">Live preview, 16:9. The right side is left open for the character.</p>
              </div>
            )}
            {active ? (
              <div className="space-y-3">
                <CopyBox label="Positive Prompt" value={active.positivePrompt} notify={notify} mono hint="English, for the image generator." />
                <CopyBox label="Negative Prompt" value={active.negativePrompt} notify={notify} mono />
                <CopyBox label="Font Style" value={active.fontStyle} notify={notify} />
              </div>
            ) : (
              <p className="text-sm text-zinc-600">Prompts and font style for the active option appear here.</p>
            )}
          </div>
        </div>
      </div>

      {/* Description and tags */}
      <div className={`${CARD} space-y-4 p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-zinc-100">Description</h3>
            <p className="text-sm text-zinc-500">Standard @diovesper format. Timestamps come only from the blocks in your current cut.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onUpdateTimestamps} disabled={!episode.description} className={BTN_GHOST}>
              Update timestamps
            </button>
            <CopyButton value={episode.description} label="Copy description" notify={notify} />
            <button type="button" onClick={onGenerateDescription} disabled={busy === 'desc'} className={BTN_AMBER}>
              {busy === 'desc' ? busyText || 'Writing...' : 'Generate @diovesper Description'}
            </button>
          </div>
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="ep-desc" className="text-sm font-medium text-zinc-200">
              Description text
            </label>
            <span className="text-xs tabular-nums text-zinc-600">
              {countWords(episode.description)} words, {(episode.description.match(/#[\p{L}\p{N}_]+/gu) || []).length} hashtags
            </span>
          </div>
          <textarea id="ep-desc" value={episode.description} onChange={(e) => patch((ep) => ({ ...ep, description: e.target.value }))} rows={14} placeholder="Click Generate @diovesper Description, or write your own." className={`${INPUT} mt-1.5 resize-y text-[15px] leading-7`} />
        </div>
        <div>
          <label htmlFor="ep-tags" className="text-sm font-medium text-zinc-200">
            Tags
          </label>
          <div className="mt-1.5">
            <TagsField tags={episode.tags} onCommit={(tags) => patch((ep) => ({ ...ep, tags, seoTags: tags.join(', ') }))} />
          </div>
          <p className="mt-1 text-xs text-zinc-500">Separate with commas. {episode.tags.length} tags.</p>
        </div>
        <CopyBox label="SEO tags for YouTube Studio" value={episode.seoTags} notify={notify} hint="Comma-separated. Paste into the Tags field in YouTube Studio." />
      </div>

      {/* YouTube Description & Community Post (7-block description, premiere post, comment replies) */}
      <ReleasePackageSection episode={episode} patch={patch} notify={notify} seriesContext={seriesContext} />

      {/* Chapters */}
      <div className={`${CARD} p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-zinc-100">Chapters</h3>
            <p className="text-sm text-zinc-500">Built from your current cut. They update when you turn expansions on or off.</p>
          </div>
          <CopyButton value={chapterText} label="Copy chapters" notify={notify} />
        </div>
        {chapterText ? (
          <pre className="mt-3 overflow-x-auto rounded-lg border border-[#27272a] bg-[#09090b] p-3 text-sm text-zinc-300">{chapterText}</pre>
        ) : (
          <p className="mt-3 text-sm text-zinc-500">No chapters yet. Add script blocks in the 5-Act Script tab.</p>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab: 5-Act Script and Pacing
// ---------------------------------------------------------------------------

function ScriptTab({ episode, actions, busy, busyText, onSuggest, onOpenStudio, polishingAct, onPolish, onCopyPolishPrompt, onMergeLegacy, undoPolish, onUndoPolish }) {
  const runtime = calcRuntime(episode.blocks);
  const hasBlocks = episode.blocks.length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold text-zinc-100">5-Act Script & Pacing</h2>
        {undoPolish && (
          <button type="button" onClick={onUndoPolish} className={BTN_GHOST}>
            Undo polish (Act {undoPolish.act})
          </button>
        )}
        {hasBlocks && runtime.isUnderTen && (
          <button type="button" onClick={onSuggest} disabled={busy === 'exp'} className={BTN_GHOST}>
            {busy === 'exp' ? busyText || 'Writing expansions...' : `AI Suggest Expansion (${formatDuration(runtime.missingSeconds)} short of 10:00)`}
          </button>
        )}
        <button type="button" onClick={onOpenStudio} disabled={!hasBlocks} className={BTN_GHOST}>
          Recording Studio
        </button>
      </div>

      <CutMeter runtime={runtime} onShortCut={() => actions.applyPreset('short')} onFullCut={() => actions.applyPreset('full')} />

      <PhaseEditor
        blocks={episode.blocks}
        actions={actions}
        polishingAct={polishingAct}
        anyBusy={Boolean(busy) || Boolean(polishingAct)}
        onPolish={onPolish}
        onCopyPrompt={onCopyPolishPrompt}
        onMergeLegacy={onMergeLegacy}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

function initEpisodes() {
  const list = loadEpisodes();
  return list.length ? list : [createEpisode({})];
}

export default function App() {
  const [episodes, setEpisodes] = useState(initEpisodes);
  const [activeId, setActiveId] = useState(() => episodes[0].id);
  const [settings, setSettings] = useState(loadSettings);
  const [view, setView] = useState('script'); // analytics | lore | series (Channel Hub), script | packaging | review (Episode Studio)
  const [ctxDesktop, setCtxDesktop] = useState(true); // right context panel, desktop
  const [ctxDrawer, setCtxDrawer] = useState(false); // right context panel, slide-over below 1280px
  const drawer = useMediaQuery('(max-width: 1279.98px)');
  const [polishingAct, setPolishingAct] = useState(null); // { act, text }
  const [undoPolish, setUndoPolish] = useState(null); // { episodeId, blockId, act, text }
  const [integrationsOpen, setIntegrationsOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [sopOpen, setSopOpen] = useState(false);
  const [busy, setBusy] = useState(null); // 'seo' | 'exp' | 'packets' | 'desc' | null
  const [busyText, setBusyText] = useState('');
  const [openIds, setOpenIds] = useState(() => new Set());
  const [refImage, setRefImage] = useState(null); // not saved: images are too large for localStorage
  const [packetInfo, setPacketInfo] = useState(null);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  // Full Script Input panel + lore discovery
  const [scriptText, setScriptText] = useState('');
  const [structuring, setStructuring] = useState(false);
  const [candidates, setCandidates] = useState([]);
  const [report, setReport] = useState(null);
  const [panelOpen, setPanelOpen] = useState(false); // Full Script Input starts collapsed, stays put across tab switches
  const [bridgeOpen, setBridgeOpen] = useState(false); // Manual AI Bridge (0 Quota), shown under the Full Script Input panel
  const [quotaHint, setQuotaHint] = useState(false);

  // The tab title is always "VScript". Nothing else in the app sets document.title.
  useEffect(() => {
    document.title = 'VScript';
  }, []);

  const episode = episodes.find((e) => e.id === activeId) || episodes[0];

  const notify = useCallback((kind, message) => {
    clearTimeout(toastTimer.current);
    setToast({ kind, message });
    toastTimer.current = setTimeout(() => setToast(null), 7000);
  }, []);

  // Progress text while the AI retries or switches model.
  // Every status object from geminiService carries a ready-to-show `message` (pacer wait, 503 retry, key or model switch).
  const onStatus = useCallback((s) => {
    setBusyText(s.message || 'Working...');
  }, []);

  // The reference image belongs to the episode being edited, so it is cleared when you switch.
  useEffect(() => {
    setRefImage(null);
  }, [activeId]);

  // Save 400 ms after the last change.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        saveEpisodes(episodes);
      } catch (e) {
        notify('error', e.message);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [episodes, notify]);

  // Patch by id so slow AI answers still land on the episode they were started for.
  const patchEpisode = useCallback((id, fn) => {
    setEpisodes((list) => list.map((e) => (e.id === id ? { ...fn(e), updatedAt: new Date().toISOString() } : e)));
  }, []);
  const patch = useCallback((fn) => patchEpisode(episode.id, fn), [patchEpisode, episode.id]);

  // ----- block actions -----
  const actions = {
    updateBlock: (id, changes) =>
      patch((e) => withBlocks(e, e.blocks.map((b) => (b.id === id ? normalizeBlock({ ...b, ...changes }) : b)))),
    toggleBlock: (id, on) => patch((e) => withBlocks(e, setBlockEnabled(e.blocks, id, on))),
    removeBlock: (id) => patch((e) => withBlocks(e, e.blocks.filter((b) => b.id !== id))),
    setActTitle: (act, title) =>
      patch((e) => withBlocks(e, e.blocks.map((b) => (b.act === act ? { ...b, actTitle: title } : b)))),
    addBlock: (act, kind) => {
      const block = normalizeBlock({ act, actTitle: actTitleOf(episode.blocks, act), kind, expansionCategory: 'Extended Banter' });
      patch((e) => withBlocks(e, insertExpansions(e.blocks, [block]))); // inserts after the last block of that act
      if (kind === 'expansion') setOpenIds((s) => new Set(s).add(block.id));
    },
    applyPreset: (mode) =>
      patch((e) => {
        const ids = mode === 'short' ? planCut(e.blocks, SHORT_CUT_TARGET_SECONDS).enabledIds : e.blocks.filter((b) => b.kind === 'expansion').map((b) => b.id);
        return withBlocks(e, applyCut(e.blocks, ids));
      }),
  };

  const toggleOpen = (id) =>
    setOpenIds((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // ----- SOP import -----
  const applySop = (parsed, replaceBlocks) => {
    patch((e) => {
      const next = applySopToEpisode(e, parsed, { replaceBlocks });
      return next.blocks.length ? withBlocks(next, next.blocks) : next; // chapters follow the imported blocks
    });
    setOpenIds(new Set());
    const p = parsed.episode;
    const n = parsed.warnings.length;
    notify(n ? 'warn' : 'ok', `SOP applied: ${p.blocks.length} blocks, ${p.abPackets.length} A/B packages.${n ? ` ${n} ${n === 1 ? 'warning' : 'warnings'}, review them in the import dialog next time.` : ''}`);
  };

  // ----- AI actions -----
  const generateThumbnailAndSeo = async () => {
    if (!episode.blocks.length) {
      notify('warn', 'Add or paste a script first. The AI writes the packaging from your script.');
      setView('script');
      return;
    }
    const id = episode.id;
    setBusy('seo');
    try {
      const script = episode.blocks.filter(isInCut).map((b) => b.text).join('\n\n');
      const r = await architectScript(script, { onStatus });
      patchEpisode(id, (e) => applySeo(e, r));
      if (r.offline) notify('warn', `Basic text used for empty fields only: ${r.error ? `Gemini failed (${r.error})` : 'no Gemini key saved'}.`);
      else notify('ok', 'Title, thumbnail text, tags, Notion notes, Shorts cut and SFX keywords updated.');
    } catch (e) {
      notify('error', e.message);
    } finally {
      setBusy(null);
      setBusyText('');
    }
  };

  const generatePackets = async () => {
    if (!refImage) {
      notify('warn', 'Upload a character reference image first.');
      return;
    }
    const id = episode.id;
    setBusy('packets');
    try {
      const script = episode.blocks.filter(isInCut).map((b) => b.text).join('\n\n');
      const r = await analyzeReferenceImageAndGenerateThumbnailPackets(
        { base64: refImage.base64, mimeType: refImage.mimeType, title: episode.title, scriptText: script, loreRules: loadLoreRules() },
        { onStatus }
      );
      setPacketInfo({ episodeId: id, visualTraits: r.visualTraits, warnings: r.warnings, modelUsed: r.modelUsed, fellBack: r.fellBack });
      if (!r.packets.length) {
        notify('error', r.error || 'No packages were returned. Try again.');
        return;
      }
      patchEpisode(id, (e) => selectPacket({ ...e, abPackets: r.packets }, 0));
      notify(r.warnings.length ? 'warn' : 'ok', `3 A/B packets ready. Option 1 is active.${r.warnings.length ? ' Check the warnings below the button.' : ''}`);
    } catch (e) {
      notify('error', e.message);
    } finally {
      setBusy(null);
      setBusyText('');
    }
  };

  const generateDescription = async () => {
    if (!episode.blocks.length) {
      notify('warn', 'Add or paste a script first. The description is built from your script and cut.');
      setView('script');
      return;
    }
    const id = episode.id;
    setBusy('desc');
    try {
      const r = await generateDescriptionParts(
        {
          title: episode.title,
          hook: episode.notionProps.hook,
          mainPoints: episode.notionProps.mainPoints,
          snippet: episode.shortsCut.dialogue,
          script: episode.blocks.filter(isInCut).map((b) => b.text).join('\n\n'),
          sfxKeywords: episode.sfxKeywords,
          topTag: episode.thumbnail.topTag,
          bottomTag: episode.thumbnail.bottomTag,
          tags: episode.tags,
          loreRules: loadLoreRules(),
        },
        { onStatus }
      );
      patchEpisode(id, (e) => ({
        ...e,
        description: buildDescription(r, e.blocks),
        hashtags: r.hashtags.join(' '),
        tags: r.seoTags,
        seoTags: r.seoTags.join(', '),
      }));
      const fewChapters = buildChapters(episode.blocks).length < 3 ? ' Fewer than 3 chapters: YouTube will not show them.' : '';
      if (r.offline) notify('warn', `Basic description written from your episode data: ${r.error ? `Gemini failed (${r.error})` : 'no Gemini key saved'}.${fewChapters}`);
      else notify('ok', `Description written.${r.fellBack ? ' A fallback model answered.' : ''}${fewChapters}`);
    } catch (e) {
      notify('error', e.message);
    } finally {
      setBusy(null);
      setBusyText('');
    }
  };

  const updateTimestamps = () => {
    const next = refreshTimestamps(episode.description, episode.blocks);
    if (next === null) {
      notify('warn', 'No "TIMESTAMPS / CHAPTERS" block found in the description. Generate the standard description first.');
      return;
    }
    patch((e) => ({ ...e, description: next }));
    notify('ok', 'Timestamps updated from the current cut.');
  };

  const suggestExpansions = async () => {
    const id = episode.id;
    setBusy('exp');
    try {
      const r = await generateExpansionModules(episode.blocks, { onStatus, seriesContext: currentSeriesContext() });
      if (!r.modules.length) {
        notify('warn', r.reason || 'No modules were returned. Try again.');
        return;
      }
      // Offline modules are placeholders, so they start switched OFF and stay out of the cut.
      const mods = r.modules.map((m) => normalizeBlock({ ...m, isEnabled: !r.offline }));
      patchEpisode(id, (e) => withBlocks(e, insertExpansions(e.blocks, mods)));
      setOpenIds((s) => new Set([...s, ...mods.map((m) => m.id)]));
      const added = mods.reduce((sum, m) => sum + m.seconds, 0);
      notify(r.offline ? 'warn' : 'ok', r.offline ? `Added ${mods.length} draft modules, switched OFF. ${r.error ? `Gemini failed (${r.error}). ` : ''}Write your own lines in each card.` : `Added ${mods.length} expansion modules (${formatImpact(added)}).`);
    } catch (e) {
      notify('error', e.message);
    } finally {
      setBusy(null);
      setBusyText('');
    }
  };

  // ----- full script panel, AI Auto Structure, Manual AI Bridge -----
  // Lore discovery has no call of its own: the single structure call (or the pasted bridge JSON) returns the candidates.

  // Pasting only stores the text. No API call happens until AI Auto Structure or the Manual AI Bridge runs.
  const handlePasteText = useCallback(
    (text) => {
      setScriptText(text);
      setReport(null);
      notify('ok', `Script ditempel: ${rawSpokenWords(text).toLocaleString()} kata.`);
    },
    [notify]
  );

  const clearScript = () => {
    setScriptText('');
    setReport(null);
  };

  // Recap of earlier episodes in the same Series (empty string when this episode has no Series).
  const currentSeriesContext = () =>
    [buildSeriesContext(episode, episodes, loadContinuityPresets()), buildReviewRulesBlock(episodes, episode.id)].filter(Boolean).join('\n\n');

  // ----- Polish Phase: one request, one phase -----
  const coreOfAct = (act) => episode.blocks.find((b) => b.act === act && b.kind === 'core');
  const polishInput = (act, mode, includeSystem = false) => ({
    act,
    text: coreOfAct(act)?.text || '',
    mode,
    pronounRegister: episode.pronounRegister,
    loreText: buildLorePromptContext(),
    seriesContext: currentSeriesContext(),
    includeSystem,
  });
  const setBlockText = (id, blockId, text) =>
    patchEpisode(id, (e) => withBlocks(e, e.blocks.map((b) => (b.id === blockId ? normalizeBlock({ ...b, text, pauseSeconds: pauseFromText(text) }) : b))));

  const polishPhase = async (act, mode) => {
    const core = coreOfAct(act);
    if (!core || !core.text.trim()) return;
    const id = episode.id;
    setPolishingAct({ act, text: 'Preparing...' });
    try {
      const r = await polishPhaseText(
        { act, text: core.text, mode, pronounRegister: episode.pronounRegister, seriesContext: currentSeriesContext() },
        { onStatus: (s) => setPolishingAct({ act, text: s.message || 'Working...' }) }
      );
      setUndoPolish({ episodeId: id, blockId: core.id, act, text: core.text });
      setBlockText(id, core.id, r.text);
      notify('ok', `${ACT_LABELS[act - 1]} ${mode === 'expand' ? 'expanded' : 'polished'}. Other phases untouched.${r.fellBack ? ' A backup model answered.' : ''}`);
    } catch (e) {
      notify('error', e.kind === 'quota' ? `${e.message} Use Copy Prompt (0 Quota) for this phase.` : e.message);
    } finally {
      setPolishingAct(null);
    }
  };

  const copyPolishPrompt = async (act, mode) => {
    try {
      await navigator.clipboard.writeText(buildPolishPrompt(polishInput(act, mode, true)));
      notify('ok', `Prompt for ${ACT_LABELS[act - 1]} copied. Paste it in a free web chat, then paste the new text into the card. 0 quota used.`);
    } catch {
      notify('error', 'Could not copy automatically.');
    }
  };

  const undoLastPolish = () => {
    if (!undoPolish) return;
    setBlockText(undoPolish.episodeId, undoPolish.blockId, undoPolish.text);
    setUndoPolish(null);
  };

  const mergeLegacy = () => {
    patch((e) => withBlocks(e, unifyActBlocks(e.blocks, e.phases)));
    notify('ok', 'Merged into one card per phase. Text and pauses kept.');
  };

  // Shared by the direct Gemini call and the Manual AI Bridge: same result shape, same episode update.
  const applyStructured = (r, raw) => {
    patchEpisode(episode.id, (e) => {
      const next = applyPhasesToEpisode(e, r.phases, raw);
      return applyProductionToEpisode(withBlocks(next, next.blocks), r.production);
    });
    setOpenIds(new Set());
    if (r.lore.length) {
      setCandidates((prev) => {
        const known = new Set(prev.map((c) => c.text.toLowerCase()));
        return [...prev, ...r.lore.filter((c) => !known.has(c.text.toLowerCase()))];
      });
    }
    const phases = withPhaseTitles(r.phases);
    setReport({
      issues: r.issues,
      coverage: 1,
      shortened: false,
      offline: r.offline,
      manual: r.manual,
      error: r.error,
      warnings: r.warnings,
      words: phasesSpokenWords(r.phases),
      lineCount: r.phases.reduce((n, p) => n + p.lines.length, 0),
      phaseCounts: phases.map((p) => ({ key: p.key, title: p.title, lines: p.lines.length })),
    });
    setView('script');
  };

  const runAutoStructure = async ({ onStatusChange } = {}) => {
    const raw = scriptText.trim();
    if (!raw) return;
    if (episode.blocks.length && !window.confirm('AI Auto Structure mengganti script 5 phase episode ini. Lanjut?')) return;
    setStructuring(true);
    setQuotaHint(false);
    setBusyText('Menyusun 5 phase…');
    const status = (s) => {
      onStatus(s);
      onStatusChange?.(s.message);
    };
    try {
      const r = await structureFullScript(raw, { onStatus: status, seriesContext: currentSeriesContext(), pronounRegister: episode.pronounRegister });
      applyStructured(r, raw);
      if (r.error && /quota|429|503|busy|cooling|server/i.test(r.error)) setQuotaHint(true);
      const blocking = r.issues.filter((i) => i.severity === 'error').length;
      notify(
        r.offline || blocking ? 'warn' : 'ok',
        r.offline
          ? `Dibagi lokal ke 5 phase: ${r.error ? `Gemini gagal (${r.error})` : 'tidak ada Gemini key'}.`
          : `Script tersusun di 5 phase.${r.lore.length ? ` ${r.lore.length} lore baru.` : ''}${blocking ? ` ${blocking} canon error, cek laporan.` : ''}${r.fellBack ? ' Model cadangan dipakai.' : ''}`
      );
    } catch (e) {
      notify('error', e.message);
    } finally {
      setStructuring(false);
      setBusyText('');
    }
  };

  // Manual AI Bridge: JSON text from a free web chat -> the same pipeline. Throws readable errors for the bridge panel.
  const applyBridgeJson = async (jsonText) => {
    const raw = scriptText.trim();
    if (!raw) throw new Error('Paste your script in Full Script Input first.');
    if (episode.blocks.length && !window.confirm('Manual AI Bridge mengganti script 5 phase episode ini. Lanjut?')) return 'Cancelled. Nothing was changed.';
    const r = structureFromCompactJson(raw, jsonText, { pronounRegister: episode.pronounRegister });
    applyStructured(r, raw);
    const rows = r.production.sfx.length;
    return `Applied: ${r.phases.reduce((n, p) => n + p.lines.length, 0)} lines in 5 Acts, ${rows} SFX ${rows === 1 ? 'row' : 'rows'}, ${r.lore.length} lore ${r.lore.length === 1 ? 'suggestion' : 'suggestions'}, ${r.issues.length} audit ${r.issues.length === 1 ? 'flag' : 'flags'}. 0 API quota used.`;
  };

  const saveCandidate = (c, { text, category }) => {
    try {
      addDiscoveredLore({ text, category, source: c.source });
      setCandidates((list) => list.filter((x) => x.id !== c.id));
      notify('ok', 'Masuk ke Lore Dio. Dipakai di prompt Gemini berikutnya.');
    } catch (e) {
      notify('error', e.message);
    }
  };
  const dismissCandidate = (id) => setCandidates((list) => list.filter((x) => x.id !== id));

  // Series tab: link an episode to a series and edit its recap.
  const updateEpisodeFields = useCallback((id, changes) => patchEpisode(id, (e) => ({ ...e, ...changes })), [patchEpisode]);

  // ----- episode list -----
  const newEpisode = () => {
    const ep = createEpisode({});
    setEpisodes((list) => [ep, ...list]);
    setActiveId(ep.id);
    setView('script');
  };

  const removeEpisode = () => {
    if (!window.confirm(`Delete "${episode.title || 'Untitled episode'}"? This cannot be undone.`)) return;
    try {
      deleteEpisode(episode.id);
    } catch (e) {
      notify('error', e.message);
    }
    const rest = episodes.filter((e) => e.id !== episode.id);
    const next = rest.length ? rest : [createEpisode({})];
    setEpisodes(next);
    setActiveId(next[0].id);
  };

  // ----- header status -----
  const keyCount = parseApiKeys(settings.geminiApiKey).length;
  const gemini = !keyCount
    ? { tone: 'idle', label: 'AI not set up' }
    : { tone: 'ok', label: `${MODEL_CHAIN[0].replace('models/', '')}${keyCount > 1 ? ` · ${keyCount} keys` : ''}` };
  const yt = isAuthenticated()
    ? { tone: 'ok', label: 'YouTube connected' }
    : episode.youtube.syncedAt
      ? { tone: 'ok', label: `Synced ${new Date(episode.youtube.syncedAt).toLocaleDateString()}` }
      : settings.googleClientId
        ? { tone: 'warn', label: 'Ready to sync' }
        : { tone: 'idle', label: 'YouTube not set up' };

  const studio = isStudioView(view);
  const hasPanel = studio; // Channel Hub views are full width: no right panel
  const ctxOpen = drawer ? ctxDrawer : ctxDesktop;
  const setCtxOpen = drawer ? setCtxDrawer : setCtxDesktop;
  const rulesBlock = buildReviewRulesBlock(episodes, episode.id);
  const PANEL_TITLES = { script: 'Production & Canon', packaging: 'Live Thumbnail', review: 'Review Benchmarks' };

  const openReviewFor = (id) => {
    setActiveId(id);
    setView('review');
  };

  const panelBody = () => {
    if (view === 'script') {
      return (
        <>
          <ProductionSheet episode={episode} patch={patch} notify={notify} compact />
          <LorePronounSection pronounRegister={episode.pronounRegister} onPronounChange={(v) => patch((e) => ({ ...e, pronounRegister: v }))} />
          <AuditFlagsSection episode={episode} extraIssues={report?.issues || []} />
        </>
      );
    }
    if (view === 'packaging') {
      return (
        <PanelSection title="16:9 Preview">
          <ThumbnailPreview thumbnail={episode.thumbnail} />
          <p className="mt-2 text-xs text-zinc-500">Updates live while you edit the title and hook.</p>
          {episode.title && <p className="mt-2 line-clamp-2 text-sm font-medium text-zinc-200">{episode.title}</p>}
        </PanelSection>
      );
    }
    return <BenchmarkSections episode={episode} onMetricChange={(key, value) => patch((e) => ({ ...e, metrics: { ...e.metrics, [key]: value } }))} />;
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100" style={{ '--vs-header': '3.5rem' }}>
      <header className="sticky top-0 z-30 h-14 border-b border-[#27272a] bg-[#09090b]/90 backdrop-blur">
        <div className="mx-auto flex h-full max-w-[1760px] items-center gap-3 px-4">
          <h1 className="mr-1 text-lg font-semibold tracking-tight text-amber-400">VScript</h1>

          {studio ? (
            <div className="flex min-w-0 items-center gap-2" aria-label="Episode controls">
              <select
                value={episode.id}
                onChange={(e) => setActiveId(e.target.value)}
                aria-label="Episode"
                className="vs-touch min-h-[2.25rem] min-w-0 max-w-[16rem] rounded-lg border border-[#27272a] bg-[#121215] px-3 py-1.5 text-sm text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              >
                {episodes.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title || 'Untitled episode'}
                  </option>
                ))}
              </select>
              <button type="button" onClick={newEpisode} className={BTN_GHOST}>New episode</button>
              <button type="button" onClick={() => setSopOpen(true)} className={`${BTN_GHOST} hidden sm:inline-flex`}>Import SOP</button>
              <button type="button" onClick={removeEpisode} className={`${BTN_GHOST} hidden hover:!border-rose-500/50 hover:!text-rose-300 sm:inline-flex`}>Delete</button>
            </div>
          ) : (
            <span className="hidden rounded-full border border-[#27272a] bg-[#121215] px-3 py-1 text-xs text-zinc-400 sm:inline">Channel Hub · all episodes</span>
          )}

          <div className="ml-auto flex items-center gap-2">
            {hasPanel && <PanelToggle open={ctxOpen} onClick={() => setCtxOpen(!ctxOpen)} label={drawer ? 'Panel' : ctxOpen ? 'Hide panel' : 'Show panel'} />}
            <button
              type="button"
              onClick={() => setIntegrationsOpen(true)}
              aria-label={`API and YouTube settings. AI: ${gemini.label}. YouTube: ${yt.label}`}
              className="vs-touch flex min-h-[2.25rem] items-center gap-3 rounded-lg border border-[#27272a] bg-[#121215] px-3 py-1.5 text-left transition-colors hover:border-zinc-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60"
            >
              <span className="flex items-center gap-1.5 text-xs text-zinc-300">
                <Dot tone={gemini.tone} />
                <span className="max-w-[10rem] truncate">{gemini.label}</span>
              </span>
              <span className="hidden h-4 w-px bg-[#27272a] sm:block" aria-hidden="true" />
              <span className="hidden items-center gap-1.5 text-xs text-zinc-300 sm:flex">
                <Dot tone={yt.tone} />
                <span className="max-w-[9rem] truncate">{yt.label}</span>
              </span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-zinc-500" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1760px] flex-col gap-4 px-4 md:flex-row md:gap-6">
        <SideNav view={view} onSelect={setView} episodeTitle={episode.title || 'Untitled episode'} />

        <main className="min-w-0 flex-1 py-6 sm:py-8">
          <div role="tabpanel" className="mx-auto max-w-4xl space-y-5">
            {view === 'packaging' && (
              <PackagingTab
                inlinePreview={drawer}
                episode={episode}
                patch={patch}
                notify={notify}
                seriesContext={currentSeriesContext()}
                busy={busy}
                busyText={busyText}
                hasKey={Boolean(settings.geminiApiKey)}
                refImage={refImage}
                onPickImage={setRefImage}
                onClearImage={() => setRefImage(null)}
                packetInfo={packetInfo}
                onGeneratePackets={generatePackets}
                onGenerateSeo={generateThumbnailAndSeo}
                onGenerateDescription={generateDescription}
                onUpdateTimestamps={updateTimestamps}
              />
            )}
            {view === 'script' && (
              <div className="space-y-6">
                <FullScriptPastePanel
                  text={scriptText}
                  onTextChange={setScriptText}
                  onPasteText={handlePasteText}
                  onAutoStructure={runAutoStructure}
                  onClear={clearScript}
                  busy={structuring}
                  busyText={busyText}
                  loreCount={candidates.length}
                  onReviewLore={() => document.getElementById('lore-suggestions')?.scrollIntoView({ block: 'nearest' })}
                  report={report}
                  onCloseReport={() => setReport(null)}
                  expanded={panelOpen}
                  onExpandedChange={setPanelOpen}
                  bridgeOpen={bridgeOpen}
                  onToggleBridge={() => setBridgeOpen((v) => !v)}
                  quotaHint={quotaHint}
                />
                {bridgeOpen && <ManualAiBridge scriptText={scriptText} seriesContext={currentSeriesContext()} onApply={applyBridgeJson} onClose={() => setBridgeOpen(false)} />}
                <LoreSuggestions candidates={candidates} onSave={saveCandidate} onDismiss={dismissCandidate} onDismissAll={() => setCandidates([])} />
                <ScriptTab
                  episode={episode}
                  actions={actions}
                  busy={busy}
                  busyText={busyText}
                  onSuggest={suggestExpansions}
                  onOpenStudio={() => setStudioOpen(true)}
                  polishingAct={polishingAct}
                  onPolish={polishPhase}
                  onCopyPolishPrompt={copyPolishPrompt}
                  onMergeLegacy={mergeLegacy}
                  undoPolish={undoPolish && undoPolish.episodeId === episode.id ? undoPolish : null}
                  onUndoPolish={undoLastPolish}
                />
              </div>
            )}
            {view === 'review' && (
              <EpisodeReviewPanel
                key={episode.id}
                episode={episode}
                patch={patch}
                notify={notify}
                seriesContext={currentSeriesContext()}
                rulesBlock={rulesBlock}
                hasKey={keyCount > 0}
                onOpenAnalytics={() => setView('analytics')}
              />
            )}
            {view === 'analytics' && (
              <AnalyticsPanel episodes={episodes} onEpisodeChange={(ep) => patchEpisode(ep.id, () => ep)} onOpenSettings={() => setIntegrationsOpen(true)} onOpenReview={openReviewFor} />
            )}
            {view === 'lore' && <LoreTab notify={notify} refreshKey={integrationsOpen} />}
            {view === 'series' && <SeriesTab refreshKey={integrationsOpen} episodes={episodes} onEpisodeChange={updateEpisodeFields} />}
          </div>
        </main>

        {hasPanel && (
          <ContextPanel title={PANEL_TITLES[view]} open={ctxOpen} onOpenChange={setCtxOpen} drawer={drawer}>
            {panelBody()}
          </ContextPanel>
        )}
      </div>

      <IntegrationsModal open={integrationsOpen} onClose={() => setIntegrationsOpen(false)} onSaved={setSettings} />
      <SopImportModal open={sopOpen} onClose={() => setSopOpen(false)} episode={episode} onApply={applySop} />
      <TeleprompterModal open={studioOpen} onClose={() => setStudioOpen(false)} episode={episode} />

      {toast && (
        <div role="status" aria-live="polite" className={`fixed bottom-4 right-4 z-[60] max-w-sm rounded-lg border bg-[#121215] px-4 py-3 text-sm shadow-xl ${TOAST_TONES[toast.kind]}`}>
          {toast.message}
        </div>
      )}
    </div>
  );
}

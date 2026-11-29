// VScript V3 (Batch 3B) - Stage 3: Staged Release Packaging Suite.
// Step 2A  Title & file name (checkpoint gate)  ->  Step 2B  16:9 thumbnail simulator & anime prompts (gated)
// Steps 3-5  Notion properties, YouTube description, lowercase community post & in-character reply assistant.
// Props: { episode, onUpdateEpisode, lintResult }. onUpdateEpisode(nextEpisode) persists via the parent (upsertEpisode).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_DISCLAIMER,
  buildStandardFileName,
  makeId,
  normalizeReleasePackage,
  normalizeReleaseThumbnail,
  normalizeStep5Community,
} from '../core/schema.js';
import { loadLoreRules } from '../core/storageAdapter.js';
import {
  exportDaVinciMarkersCsv,
  exportDaVinciMarkersSrt,
  exportProductionSopMarkdown,
  extractPixabaySfxKeywords,
} from '../core/sopParser.js';
import {
  generateFullReleaseAssets,
  generateInCharacterReply,
  generateThumbnailsAndPrompts,
  generateTitlesAndFileName,
  recognizeSupporter,
} from '../core/geminiService.js';
import { auditEpisodeV3 } from '../core/aiCoachEngine.js';

// ---------------------------------------------------------------------------
// Theme + small helpers
// ---------------------------------------------------------------------------

const C = {
  bg: '#09090b',
  surface: '#121216',
  surface2: '#18181d',
  border: '#26262e',
  borderSoft: '#1d1d24',
  text: '#ece9e4',
  muted: '#8b8b96',
  amber: '#f59e0b',
  pink: '#f28da8',
  hot: '#ff4d94',
  green: '#34d399',
  red: '#f87171',
};

const CSS = `
.rp-root *{box-sizing:border-box}
.rp-root button:focus-visible,.rp-root input:focus-visible,.rp-root textarea:focus-visible,.rp-root select:focus-visible{outline:2px solid ${C.amber};outline-offset:2px}
.rp-btn:not(:disabled):hover{filter:brightness(1.14)}
.rp-btn:disabled{opacity:.45;cursor:not-allowed}
.rp-root ::selection{background:${C.amber}55}
@media (prefers-reduced-motion:reduce){.rp-root *{transition:none!important}}
`;

const QUOTE_RE = /["'\u2018\u2019\u201C\u201D]/;
const SPOILER_RE =
  /\b(akhirnya|ternyata|endingnya|ending|berakhir|happy ending|sad ending|tamat|spoiler|bocoran|kebongkar|putus|balikan|jadian|menikah|nikah|meninggal|mati|selingkuh)\b/i;
const KAMU_RE = /\bkamu\b/i;
const CROWD_RE = /\b(guys|kalian|bro|gaes|cuy)\b/i;
const FILE_NAME_RE = /^\d{8}_DIO_[A-Za-z0-9]+_v\d+$/;

const THUMB_CHECKS = [
  { label: 'dusty pink hair', re: /dusty[\s-]*pink/i },
  { label: 'dark roots', re: /dark\b[^,.;]{0,25}\broots?\b/i },
  { label: 'ice-blue eyes', re: /ice[\s-]*blue/i },
  { label: 'silver chain necklace', re: /silver[\s-]+chain/i },
  { label: '2D anime-manhwa style', re: /2d[\s-]*anime[\s-]*manhwa/i },
  { label: 'bright / warm lighting', re: /\bbright\b|\bwarm\b[^.,;]{0,15}\blight/i },
  { label: '"no earrings"', re: /\bno\s+earrings?\b/i },
  {
    label: '"no piercings"',
    re: /\bno\s+(?:ear\s+)?piercings?\b|\bno\s+earrings?\s*(?:,|\/|&|and|or)\s*(?:ear\s+)?piercings?\b/i,
  },
];

const NOTION_FIELDS = [
  { key: 'video', label: 'Video', rows: 1 },
  { key: 'bRollIdeas', label: 'B-Roll Ideas', rows: 4 },
  { key: 'cta', label: 'CTA', rows: 2 },
  { key: 'hook', label: 'Hook', rows: 2 },
  { key: 'mainPoints', label: 'Main Points', rows: 4 },
  { key: 'scriptStatus', label: 'Script Status', rows: 1 },
];

const SUPPORTER_PRESETS = [
  { label: 'Selena (@selinabhumi)', fill: 'Selena' },
  { label: 'Eryn (@erynnaè)', fill: 'Eryn' },
];

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function formatDuration(seconds) {
  const t = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function downloadFile(name, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function composeDescription(d) {
  const parts = [];
  if (d.openingQuote) parts.push(`"${d.openingQuote}"`);
  for (const key of ['synopsis', 'headphoneNote', 'timestamps', 'socialLinks']) if (d[key]) parts.push(d[key]);
  const typeBlock = [d.contentType ? `Jenis konten: ${d.contentType}` : '', d.disclaimer || ''].filter(Boolean).join('\n');
  if (typeBlock) parts.push(typeBlock);
  if (d.hashtags) parts.push(d.hashtags);
  return parts.join('\n\n');
}

function renderHook(text, words) {
  const ws = (words || [])
    .map((w) => String(w).trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (!ws.length || !text) return text;
  const re = new RegExp(`(${ws.map(escapeRe).join('|')})`, 'gi');
  return text.split(re).map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} style={{ color: C.hot, textShadow: `0 0 18px ${C.hot}99, 0 2px 0 #000` }}>
        {part}
      </span>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

// ---------------------------------------------------------------------------
// UI primitives
// ---------------------------------------------------------------------------

const BTN = {
  primary: { background: C.amber, color: '#1a1205', border: `1px solid ${C.amber}` },
  pink: { background: `${C.pink}1f`, color: C.pink, border: `1px solid ${C.pink}66` },
  ghost: { background: C.surface2, color: C.text, border: `1px solid ${C.border}` },
  success: { background: `${C.green}1f`, color: C.green, border: `1px solid ${C.green}66` },
  danger: { background: `${C.red}14`, color: C.red, border: `1px solid ${C.red}55` },
};

function Btn({ variant = 'ghost', small, onClick, disabled, children, title, style }) {
  return (
    <button
      type="button"
      className="rp-btn"
      title={title}
      disabled={disabled}
      onClick={onClick}
      style={{
        ...BTN[variant],
        borderRadius: 8,
        padding: small ? '5px 10px' : '9px 15px',
        fontSize: small ? 12 : 13,
        fontWeight: 600,
        cursor: 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      {children}
    </button>
  );
}

/** Copy button with its own "Copied!" badge. `getText` may be a string or a function. */
function CopyBtn({ getText, label = 'Copy', variant = 'ghost', small, disabled, onCopied }) {
  const [state, setState] = useState('idle'); // idle | copied | empty | failed
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const run = async () => {
    const text = String(typeof getText === 'function' ? getText() : getText ?? '');
    let next = 'empty';
    if (text.trim()) next = (await copyText(text)) ? 'copied' : 'failed';
    setState(next);
    if (next === 'copied') onCopied?.();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 1700);
  };

  const text = { idle: label, copied: 'Copied!', empty: 'Nothing to copy', failed: 'Copy failed' }[state];
  return (
    <Btn
      small={small}
      variant={state === 'copied' ? 'success' : state === 'idle' ? variant : 'danger'}
      disabled={disabled}
      onClick={run}
    >
      {text}
    </Btn>
  );
}

const TONES = {
  ok: { c: C.green, bg: `${C.green}14` },
  warn: { c: C.amber, bg: `${C.amber}14` },
  bad: { c: C.red, bg: `${C.red}14` },
  info: { c: C.muted, bg: '#ffffff0a' },
  pink: { c: C.pink, bg: `${C.pink}14` },
};

function Chip({ tone = 'info', children }) {
  const t = TONES[tone];
  return (
    <span
      style={{
        color: t.c,
        background: t.bg,
        border: `1px solid ${t.c}40`,
        borderRadius: 999,
        padding: '2px 9px',
        fontSize: 11.5,
        fontWeight: 600,
        lineHeight: 1.5,
        display: 'inline-block',
      }}
    >
      {children}
    </span>
  );
}

const inputStyle = {
  width: '100%',
  background: C.bg,
  color: C.text,
  border: `1px solid ${C.border}`,
  borderRadius: 8,
  padding: '8px 10px',
  fontSize: 13.5,
  lineHeight: 1.5,
  fontFamily: 'inherit',
  resize: 'vertical',
};

/** Text field that edits a local draft and commits on blur. onCommit may return false to revert. */
function Field({ label, value, onCommit, multiline, rows = 3, placeholder, readOnly, hint, action, mono }) {
  const [draft, setDraft] = useState(value ?? '');
  useEffect(() => setDraft(value ?? ''), [value]);

  const commit = () => {
    if (readOnly || draft === (value ?? '')) return;
    if (onCommit(draft) === false) setDraft(value ?? '');
  };
  const common = {
    value: draft,
    placeholder,
    readOnly,
    onChange: (e) => setDraft(e.target.value),
    onBlur: commit,
    style: { ...inputStyle, ...(mono ? { fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12.5 } : null), ...(readOnly ? { opacity: 0.7 } : null) },
  };
  return (
    <label style={{ display: 'block' }}>
      {(label || action) && (
        <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 5, minHeight: 26 }}>
          <span style={{ fontSize: 12.5, color: C.muted, fontWeight: 600 }}>{label}</span>
          {action}
        </span>
      )}
      {multiline ? <textarea rows={rows} {...common} /> : <input type="text" {...common} />}
      {hint && <span style={{ display: 'block', marginTop: 4, fontSize: 11.5, color: C.muted }}>{hint}</span>}
    </label>
  );
}

function Card({ eyebrow, title, subtitle, right, children, accent = C.amber, style }) {
  return (
    <section
      style={{
        background: C.surface,
        border: `1px solid ${C.border}`,
        borderLeft: `3px solid ${accent}`,
        borderRadius: 12,
        padding: 18,
        ...style,
      }}
    >
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div style={{ minWidth: 0 }}>
          {eyebrow && <div style={{ fontSize: 12, color: accent, fontWeight: 700, marginBottom: 2 }}>{eyebrow}</div>}
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: C.text }}>{title}</h2>
          {subtitle && <p style={{ margin: '4px 0 0', fontSize: 12.5, color: C.muted, maxWidth: 640 }}>{subtitle}</p>}
        </div>
        {right && <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>{right}</div>}
      </header>
      {children}
    </section>
  );
}

function LockIcon({ size = 18, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// 16:9 thumbnail preview
// ---------------------------------------------------------------------------

function ThumbPreview({ thumb, duration }) {
  const hasText = thumb.topLayer || thumb.middleHook || thumb.bottomLayer;
  return (
    <div
      style={{
        position: 'relative',
        aspectRatio: '16 / 9',
        width: '100%',
        borderRadius: 10,
        overflow: 'hidden',
        border: `1px solid ${C.border}`,
        containerType: 'inline-size',
        background: [
          `radial-gradient(120% 90% at 88% 105%, ${C.amber}55 0%, transparent 55%)`,
          `radial-gradient(90% 80% at 0% 0%, ${C.pink}38 0%, transparent 60%)`,
          'repeating-linear-gradient(115deg, #ffffff06 0 2px, transparent 2px 9px)',
          'linear-gradient(160deg, #15121c 0%, #09090b 70%)',
        ].join(', '),
      }}
    >
      <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse at center, transparent 45%, #000000b0 100%)' }} />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          padding: '5cqw 5.5cqw',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '2cqw',
        }}
      >
        <span
          style={{
            background: '#000000a8',
            color: C.pink,
            border: `1px solid ${C.pink}77`,
            borderRadius: 999,
            padding: '0.6cqw 2.4cqw',
            fontSize: 'clamp(8px, 3cqw, 15px)',
            fontWeight: 700,
            letterSpacing: '0.04em',
            maxWidth: '85%',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            opacity: thumb.topLayer ? 1 : 0.4,
          }}
        >
          {thumb.topLayer || 'Top layer'}
        </span>

        <div
          style={{
            fontFamily: "'Arial Black', Impact, 'Helvetica Neue', sans-serif",
            fontStyle: 'italic',
            fontWeight: 900,
            textTransform: 'uppercase',
            color: '#fff',
            fontSize: 'clamp(15px, 8.6cqw, 52px)',
            lineHeight: 1.02,
            letterSpacing: '-0.01em',
            transform: 'skewX(-8deg)',
            transformOrigin: 'left center',
            textShadow: '0 3px 0 #000, 0 0 22px #000c',
            maxWidth: '78%',
            opacity: thumb.middleHook ? 1 : 0.35,
          }}
        >
          {thumb.middleHook ? renderHook(thumb.middleHook, thumb.hotPinkWords) : 'Middle hook goes here'}
        </div>

        <span
          style={{
            background: C.amber,
            color: '#1a1205',
            borderRadius: 4,
            padding: '0.7cqw 2.4cqw',
            fontSize: 'clamp(8px, 3cqw, 15px)',
            fontWeight: 800,
            maxWidth: '70%',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            opacity: thumb.bottomLayer ? 1 : 0.4,
          }}
        >
          {thumb.bottomLayer || 'Bottom layer'}
        </span>
      </div>

      {!hasText && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: C.muted, fontSize: 12 }}>No text layers yet</div>
      )}

      <span
        style={{
          position: 'absolute',
          right: '1.8cqw',
          bottom: '1.8cqw',
          background: '#000000e6',
          color: '#fff',
          borderRadius: 4,
          padding: '0.4cqw 1.4cqw',
          fontSize: 'clamp(9px, 3.2cqw, 14px)',
          fontWeight: 700,
          fontFamily: 'Roboto, Arial, sans-serif',
          letterSpacing: '0.02em',
        }}
      >
        {duration}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main panel
// ---------------------------------------------------------------------------

export default function ReleasePackagingPanel({ episode, onUpdateEpisode, lintResult }) {
  const episodeRef = useRef(episode);
  episodeRef.current = episode;

  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [titleWarnings, setTitleWarnings] = useState([]);
  const [toast, setToast] = useState('');
  const toastTimer = useRef(null);

  const [commentText, setCommentText] = useState('');
  const [viewerName, setViewerName] = useState('');

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const flash = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2200);
  }, []);

  const lint = useMemo(() => {
    if (lintResult) return lintResult;
    try {
      return auditEpisodeV3(episode, loadLoreRules());
    } catch {
      return null;
    }
  }, [lintResult, episode]);

  const sfxKeywords = useMemo(() => {
    try {
      return episode ? extractPixabaySfxKeywords(episode) : [];
    } catch {
      return [];
    }
  }, [episode]);

  const commit = useCallback(
    (patch, extra = {}) => {
      const ep = episodeRef.current;
      if (!ep || typeof onUpdateEpisode !== 'function') return;
      const base = normalizeReleasePackage(ep.releasePackage);
      onUpdateEpisode({ ...ep, ...extra, releasePackage: normalizeReleasePackage({ ...base, ...patch }) });
    },
    [onUpdateEpisode]
  );

  if (!episode) {
    return (
      <div className="rp-root" style={{ background: C.bg, color: C.muted, padding: 32, borderRadius: 12, border: `1px solid ${C.border}` }}>
        <style>{CSS}</style>
        Select or create an episode to open the Release Packaging suite.
      </div>
    );
  }

  const rp = normalizeReleasePackage(episode.releasePackage);
  const { step2A, step2B, step3Notion, step4Description: d4, step5Community: c5 } = rp;
  const titles = step2A.titles;
  const selectedTitle = titles[step2A.selectedTitleIndex] || '';
  const locked = step2A.isTitleLocked === true;
  const duration = lint?.estimatedSeconds ? formatDuration(lint.estimatedSeconds) : '--:--';
  const releaseIssues = (lint?.issues || []).filter((i) => ['title', 'thumbnail', 'community'].includes(i.category));
  const baseName = step2A.fileName || buildStandardFileName(selectedTitle || episode.title);
  const hasThumbs = step2B.thumbnails.length > 0;
  const hasAssets =
    Object.values(step3Notion).some(Boolean) || d4.openingQuote || d4.synopsis || d4.hashtags || c5.premierePost;
  const supporter = recognizeSupporter(viewerName);

  // ----- actions -----

  const guarded = async (key, fn) => {
    setBusy(key);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e?.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy('');
    }
  };

  const runExport = (kind) => {
    try {
      const ep = episodeRef.current;
      if (kind === 'md') downloadFile(`${baseName}.md`, exportProductionSopMarkdown(ep), 'text/markdown;charset=utf-8');
      if (kind === 'csv') downloadFile(`${baseName}_markers.csv`, exportDaVinciMarkersCsv(ep), 'text/csv;charset=utf-8');
      if (kind === 'srt') downloadFile(`${baseName}_markers.srt`, exportDaVinciMarkersSrt(ep), 'text/plain;charset=utf-8');
      flash('Export downloaded');
    } catch (e) {
      setError(`Export failed: ${e?.message || 'unknown error'}`);
    }
  };

  const runTitles = () => {
    if (titles.length && !window.confirm('Replace the current titles and file name with new AI suggestions?')) return;
    return guarded('titles', async () => {
      const r = await generateTitlesAndFileName({ episode: episodeRef.current });
      setTitleWarnings(r.warnings || []);
      commit({ step2A: r.step2A });
      flash('3 titles generated');
    });
  };

  const setTitleAt = (i, value) => {
    const v = value.trim();
    if (!v) return false;
    const next = [...titles];
    next[i] = v;
    commit({ step2A: { ...step2A, titles: next } });
    return true;
  };

  const lockTitle = () => {
    if (!selectedTitle) return;
    commit(
      { step2A: { ...step2A, isTitleLocked: true, fileName: step2A.fileName || buildStandardFileName(selectedTitle) } },
      { title: selectedTitle }
    );
    flash('Title locked');
  };

  const unlockTitle = () => commit({ step2A: { ...step2A, isTitleLocked: false } });

  const runThumbs = () => {
    if (hasThumbs && !window.confirm('Replace the current thumbnail concepts with new ones?')) return;
    return guarded('thumbs', async () => {
      const r = await generateThumbnailsAndPrompts({ episode: episodeRef.current });
      commit({ step2B: r.step2B });
      flash('3 thumbnail concepts generated');
    });
  };

  const updateThumb = (i, patch) => {
    const thumbs = [...step2B.thumbnails];
    thumbs[i] = normalizeReleaseThumbnail({ ...thumbs[i], ...patch }, i);
    commit({ step2B: { thumbnails: thumbs } });
  };

  const runAssets = () => {
    if (hasAssets && !window.confirm('Replace the current Steps 3-5 assets (saved replies are kept)?')) return;
    return guarded('assets', async () => {
      const r = await generateFullReleaseAssets({ episode: episodeRef.current });
      commit({ step3Notion: r.step3Notion, step4Description: r.step4Description, step5Community: r.step5Community });
      flash('Steps 3-5 assets generated');
    });
  };

  const patchD4 = (patch) => commit({ step4Description: { ...d4, ...patch } });
  const patchNotion = (patch) => commit({ step3Notion: { ...step3Notion, ...patch } });

  const runReply = () =>
    guarded('reply', async () => {
      const text = commentText.trim();
      if (!text) throw new Error('Paste a viewer comment first.');
      const r = await generateInCharacterReply({ episode: episodeRef.current, commentText: text, viewerName: viewerName.trim() });
      const label = `${r.viewerName || 'Viewer'}: ${text.replace(/\s+/g, ' ').slice(0, 40)}${text.length > 40 ? '...' : ''}`;
      const current = normalizeReleasePackage(episodeRef.current.releasePackage).step5Community;
      commit({
        step5Community: normalizeStep5Community({
          ...current,
          savedReplies: [{ id: makeId('reply'), label, text: r.reply }, ...current.savedReplies],
        }),
      });
      setCommentText('');
      flash(r.recognizedSupporter ? `Reply saved (${r.recognizedSupporter} recognized)` : 'Reply saved');
    });

  const editReply = (id, text) => {
    if (!text.trim()) return false;
    commit({ step5Community: { ...c5, savedReplies: c5.savedReplies.map((r) => (r.id === id ? { ...r, text: text.trim() } : r)) } });
    return true;
  };
  const deleteReply = (id) => commit({ step5Community: { ...c5, savedReplies: c5.savedReplies.filter((r) => r.id !== id) } });

  // ----- derived checks -----

  const communityChecks = (text) => {
    if (!text) return [];
    const out = [];
    out.push(text === text.toLowerCase() ? { tone: 'ok', t: 'Lowercase' } : { tone: 'bad', t: 'Contains capital letters' });
    out.push(KAMU_RE.test(text) ? { tone: 'ok', t: 'Personal "kamu"' } : { tone: 'warn', t: 'Missing "kamu"' });
    if (CROWD_RE.test(text)) out.push({ tone: 'bad', t: 'Crowd slang found' });
    return out;
  };

  const titleChecks = (t) => {
    const out = [];
    if (QUOTE_RE.test(t)) out.push({ tone: 'bad', t: 'Contains quotation marks' });
    if (SPOILER_RE.test(t)) out.push({ tone: 'warn', t: 'May hint at the ending' });
    if (t.length > 70) out.push({ tone: 'warn', t: `${t.length} chars (max 70)` });
    return out;
  };

  const lockBlocked = !selectedTitle || QUOTE_RE.test(selectedTitle);

  const guardrail = (prompt) => {
    if (!prompt.trim()) return { tone: 'info', text: 'No prompt yet', missing: [] };
    const missing = THUMB_CHECKS.filter((c) => !c.re.test(prompt)).map((c) => c.label);
    const stripped = prompt.replace(/\bno\s+(?:ear\s+)?(?:earrings?|piercings?)\b/gi, '').replace(/\b(?:earrings?|piercings?)\s*(?:,|\/|&|and|or)\s*(?:ear\s+)?(?:earrings?|piercings?)\b/gi, '');
    if (/earring|piercing/i.test(stripped)) return { tone: 'bad', text: 'Prompt mentions earrings or piercings', missing };
    if (missing.length) return { tone: 'warn', text: `Missing: ${missing.join(', ')}`, missing };
    return { tone: 'ok', text: 'Lore guardrail OK: all canon cues present', missing };
  };

  // ----- render -----

  return (
    <div className="rp-root" style={{ background: C.bg, color: C.text, display: 'flex', flexDirection: 'column', gap: 16, padding: 2 }}>
      <style>{CSS}</style>

      {/* Production export action bar */}
      <div
        style={{
          background: C.surface,
          border: `1px solid ${C.border}`,
          borderRadius: 12,
          padding: '12px 16px',
          display: 'flex',
          gap: 10,
          alignItems: 'center',
          flexWrap: 'wrap',
          position: 'sticky',
          top: 0,
          zIndex: 5,
        }}
      >
        <div style={{ marginRight: 'auto', minWidth: 0 }}>
          <div style={{ fontSize: 12, color: C.amber, fontWeight: 700 }}>Stage 3: Release Packaging</div>
          <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 360 }}>
            {episode.title || selectedTitle || 'Untitled episode'}
          </div>
        </div>
        <CopyBtn variant="pink" label={`Copy Pixabay SFX Keywords${sfxKeywords.length ? ` (${sfxKeywords.length})` : ''}`} getText={() => sfxKeywords.join(', ')} />
        <Btn variant="primary" onClick={() => runExport('md')}>Export Production Markdown (.md)</Btn>
        <Btn variant="ghost" onClick={() => runExport('csv')}>Export DaVinci Markers (.csv)</Btn>
        <Btn variant="ghost" small onClick={() => runExport('srt')} title="Same markers as an SRT file">.srt</Btn>
      </div>

      {error && (
        <div role="alert" style={{ background: `${C.red}14`, border: `1px solid ${C.red}55`, color: C.red, borderRadius: 10, padding: '10px 14px', fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss error" style={{ background: 'none', border: 'none', color: C.red, cursor: 'pointer', fontSize: 16 }}>
            ×
          </button>
        </div>
      )}

      {releaseIssues.length > 0 && (
        <details style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '8px 14px', fontSize: 12.5 }}>
          <summary style={{ cursor: 'pointer', color: C.amber, fontWeight: 600 }}>
            AI Coach: {releaseIssues.length} release {releaseIssues.length === 1 ? 'issue' : 'issues'} to review
          </summary>
          <ul style={{ margin: '8px 0 2px', paddingLeft: 18, color: C.muted, lineHeight: 1.7 }}>
            {releaseIssues.map((i, idx) => (
              <li key={`${i.id}-${idx}`} style={{ color: i.severity === 'error' ? C.red : C.muted }}>
                {i.message}
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* ---------------- Step 2A ---------------- */}
      <Card
        eyebrow="Step 2A"
        title="Title & File Name"
        subtitle="Pick the final title, then lock it. The lock is the checkpoint that unlocks the thumbnail generator."
        right={
          <>
            {locked && <Chip tone="ok">Title Locked</Chip>}
            <Btn variant="primary" disabled={busy === 'titles' || locked} onClick={runTitles} title={locked ? 'Unlock the title to regenerate' : undefined}>
              {busy === 'titles' ? 'Generating...' : 'Generate Titles & File Name'}
            </Btn>
          </>
        }
      >
        <div style={{ marginBottom: 14 }}>
          <Field
            label="File name"
            value={step2A.fileName}
            placeholder="YYYYMMDD_DIO_JudulSingkat_v1"
            mono
            readOnly={locked}
            onCommit={(v) => commit({ step2A: { ...step2A, fileName: v.trim() } })}
            action={
              <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {step2A.fileName && (FILE_NAME_RE.test(step2A.fileName) ? <Chip tone="ok">Standard format</Chip> : <Chip tone="warn">Not YYYYMMDD_DIO_Title_v1</Chip>)}
                <Btn
                  small
                  disabled={locked || !selectedTitle}
                  onClick={() => commit({ step2A: { ...step2A, fileName: buildStandardFileName(selectedTitle) } })}
                >
                  Rebuild from selected title
                </Btn>
                <CopyBtn small label="Copy" getText={step2A.fileName} />
              </span>
            }
          />
        </div>

        {titleWarnings.length > 0 && (
          <div style={{ marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {titleWarnings.map((w, i) => (
              <Chip key={i} tone="warn">{w}</Chip>
            ))}
          </div>
        )}

        {titles.length === 0 ? (
          <div style={{ border: `1px dashed ${C.border}`, borderRadius: 10, padding: 22, textAlign: 'center', color: C.muted, fontSize: 13 }}>
            No titles yet. Generate three A/B/C options from your script.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
            {titles.map((t, i) => {
              const selected = i === step2A.selectedTitleIndex;
              const checks = titleChecks(t);
              return (
                <div
                  key={i}
                  style={{
                    background: selected ? `${C.amber}0d` : C.surface2,
                    border: `1px solid ${selected ? C.amber : C.border}`,
                    borderRadius: 10,
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={locked}
                    onClick={() => commit({ step2A: { ...step2A, selectedTitleIndex: i } })}
                    style={{ background: 'none', border: 'none', padding: 0, color: selected ? C.amber : C.muted, cursor: locked ? 'default' : 'pointer', display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}
                  >
                    <span
                      style={{ width: 22, height: 22, borderRadius: 6, display: 'grid', placeItems: 'center', background: selected ? C.amber : C.border, color: selected ? '#1a1205' : C.text, fontSize: 12 }}
                    >
                      {'ABC'[i] || i + 1}
                    </span>
                    {selected ? 'Selected title' : 'Select this title'}
                  </button>
                  <Field value={t} multiline rows={3} readOnly={locked} onCommit={(v) => setTitleAt(i, v)} />
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    {checks.length === 0 && <Chip tone="ok">No lint warnings</Chip>}
                    {checks.map((c, k) => (
                      <Chip key={k} tone={c.tone}>{c.t}</Chip>
                    ))}
                    <span style={{ marginLeft: 'auto' }}>
                      <CopyBtn small getText={t} />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div style={{ marginTop: 16, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          {!locked ? (
            <>
              <Btn variant="primary" disabled={lockBlocked} onClick={lockTitle} style={{ padding: '11px 20px', fontSize: 14 }}>
                <LockIcon size={16} /> Lock Title & Unlock Thumbnail Generator
              </Btn>
              {QUOTE_RE.test(selectedTitle) && <Chip tone="bad">Remove the quotation marks from the selected title to lock it</Chip>}
              {!selectedTitle && <Chip tone="info">Generate or select a title first</Chip>}
            </>
          ) : (
            <>
              <Chip tone="ok">Title Locked</Chip>
              <span style={{ fontSize: 13, color: C.text, fontWeight: 600 }}>{selectedTitle}</span>
              <Btn variant="ghost" onClick={unlockTitle}>Unlock Title to Revise</Btn>
            </>
          )}
        </div>
      </Card>

      {/* ---------------- Step 2B ---------------- */}
      <Card
        eyebrow="Step 2B"
        title="16:9 Thumbnail Simulator & Anime Prompts"
        accent={C.pink}
        subtitle="Three concepts (A, B, C) built around the locked title. Previews are simulated, so the final art may differ."
        right={
          locked && (
            <Btn variant="pink" disabled={busy === 'thumbs'} onClick={runThumbs}>
              {busy === 'thumbs' ? 'Generating...' : hasThumbs ? 'Regenerate 3 Thumbnail Concepts' : 'Generate 3 Thumbnail Concepts'}
            </Btn>
          )
        }
      >
        {!locked ? (
          <div
            style={{
              border: `1px dashed ${C.pink}66`,
              background: `${C.pink}0a`,
              borderRadius: 12,
              padding: '28px 20px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <span style={{ color: C.pink }}><LockIcon size={30} /></span>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Thumbnail Generator Locked</div>
            <p style={{ margin: 0, maxWidth: 520, fontSize: 13.5, color: C.muted, lineHeight: 1.6 }}>
              Lock your final title in Step 2A first so thumbnail hooks, facial expressions, and visual prompts stay 100% aligned with the chosen title.
            </p>
          </div>
        ) : !hasThumbs ? (
          <div style={{ border: `1px dashed ${C.border}`, borderRadius: 10, padding: 22, textAlign: 'center', color: C.muted, fontSize: 13 }}>
            Title locked: {selectedTitle}
            <br />
            Generate three thumbnail concepts to see the 16:9 previews.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
            {step2B.thumbnails.map((t, i) => {
              const g = guardrail(t.animeVisualPrompt);
              return (
                <div key={t.variant} style={{ background: C.surface2, border: `1px solid ${C.border}`, borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, color: C.pink, fontSize: 13.5 }}>Variant {t.variant}</span>
                    <Chip tone="info">16:9</Chip>
                  </div>
                  <ThumbPreview thumb={t} duration={duration} />
                  <Field label="Top layer (eyebrow)" value={t.topLayer} onCommit={(v) => updateThumb(i, { topLayer: v })} />
                  <Field label="Middle hook" value={t.middleHook} onCommit={(v) => updateThumb(i, { middleHook: v })} />
                  <Field
                    label="Hot-pink words"
                    value={t.hotPinkWords.join(', ')}
                    hint="Comma-separated. These words are highlighted in the middle hook."
                    onCommit={(v) => updateThumb(i, { hotPinkWords: v })}
                  />
                  <Field label="Bottom layer (tag)" value={t.bottomLayer} onCommit={(v) => updateThumb(i, { bottomLayer: v })} />
                  <Field
                    label="Anime visual prompt (English)"
                    value={t.animeVisualPrompt}
                    multiline
                    rows={5}
                    onCommit={(v) => updateThumb(i, { animeVisualPrompt: v })}
                    action={<CopyBtn small variant="pink" label="Copy Anime Prompt" getText={t.animeVisualPrompt} />}
                  />
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <Chip tone={g.tone}>{g.text}</Chip>
                    {[t.topLayer, t.middleHook, t.bottomLayer].some((x) => QUOTE_RE.test(x)) && <Chip tone="bad">Text layers contain quotation marks</Chip>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* ---------------- Steps 3-5 ---------------- */}
      <Card
        eyebrow="Steps 3 to 5"
        title="Integrated Release Suite"
        accent={C.amber}
        subtitle="Notion properties, the 7-block YouTube description, and the lowercase community post, generated from your script in one pass."
        right={
          <Btn variant="primary" disabled={busy === 'assets'} onClick={runAssets}>
            {busy === 'assets' ? 'Generating...' : 'Generate Steps 3–5 Assets'}
          </Btn>
        }
      >
        {/* Step 3 */}
        <SubHead title="Step 3: Notion Properties" note="6 columns" right={<CopyBtn variant="pink" label="Copy All Notion" getText={() => NOTION_FIELDS.map((f) => `${f.label}: ${step3Notion[f.key]}`).join('\n')} />} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12, marginBottom: 24 }}>
          {NOTION_FIELDS.map((f) => (
            <Field
              key={f.key}
              label={f.label}
              value={step3Notion[f.key]}
              multiline={f.rows > 1}
              rows={f.rows}
              onCommit={(v) => patchNotion({ [f.key]: v })}
              action={<CopyBtn small getText={step3Notion[f.key]} />}
            />
          ))}
        </div>

        {/* Step 4 */}
        <SubHead title="Step 4: YouTube Description" note="7 blocks" right={<CopyBtn variant="primary" label="Copy Full YouTube Description" getText={() => composeDescription(d4)} />} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 24 }}>
          <Field label="1. Opening quote" value={d4.openingQuote} multiline rows={2} hint="Wrapped in quotation marks automatically when copied." onCommit={(v) => patchD4({ openingQuote: v })} />
          <Field label="2. Synopsis" value={d4.synopsis} multiline rows={4} onCommit={(v) => patchD4({ synopsis: v })} />
          <Field label="3. Headphone note" value={d4.headphoneNote} onCommit={(v) => patchD4({ headphoneNote: v })} />
          <Field label="4. Timestamps" value={d4.timestamps} multiline rows={5} mono onCommit={(v) => patchD4({ timestamps: v })} />
          <Field label="5. Social links" value={d4.socialLinks} multiline rows={3} mono onCommit={(v) => patchD4({ socialLinks: v })} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
            <Field label="6a. Content type" value={d4.contentType} onCommit={(v) => patchD4({ contentType: v })} />
            <Field
              label="6b. Disclaimer"
              value={d4.disclaimer}
              multiline
              rows={3}
              onCommit={(v) => patchD4({ disclaimer: v })}
              action={
                <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  {/100%\s*human\s*voice\s*acting/i.test(d4.disclaimer) ? <Chip tone="ok">100% human voice acting</Chip> : <Chip tone="bad">Missing "100% human voice acting"</Chip>}
                  <Btn small onClick={() => patchD4({ disclaimer: DEFAULT_DISCLAIMER })}>Restore default</Btn>
                </span>
              }
            />
          </div>
          <Field label="7. Hashtags" value={d4.hashtags} placeholder="#roleplayasmr #boyfriendpov" onCommit={(v) => patchD4({ hashtags: v })} />
        </div>

        {/* Step 5 */}
        <SubHead title="Step 5: Community Post & Reply Assistant" note="lowercase, personal kamu" />
        <Field
          label="Premiere community post"
          value={c5.premierePost}
          multiline
          rows={4}
          onCommit={(v) => commit({ step5Community: { ...c5, premierePost: v } })}
          action={<CopyBtn small variant="pink" label="Copy Community Post" getText={c5.premierePost} />}
        />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0 20px' }}>
          {communityChecks(c5.premierePost).length === 0 && <Chip tone="info">Nothing to check yet</Chip>}
          {communityChecks(c5.premierePost).map((c, i) => (
            <Chip key={i} tone={c.tone}>{c.t}</Chip>
          ))}
        </div>

        <div style={{ background: C.surface2, border: `1px solid ${C.border}`, borderRadius: 12, padding: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10, color: C.pink }}>In-Character Comment Reply Generator</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label style={{ display: 'block' }}>
              <span style={{ fontSize: 12.5, color: C.muted, fontWeight: 600, display: 'block', marginBottom: 5 }}>Viewer comment</span>
              <textarea rows={3} value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder="Paste the YouTube comment here" style={inputStyle} />
            </label>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={{ flex: '1 1 220px' }}>
                <span style={{ fontSize: 12.5, color: C.muted, fontWeight: 600, display: 'block', marginBottom: 5 }}>Viewer name (optional)</span>
                <input type="text" value={viewerName} onChange={(e) => setViewerName(e.target.value)} placeholder="Name or @handle" style={inputStyle} />
              </label>
              <Btn variant="primary" disabled={busy === 'reply' || !commentText.trim()} onClick={runReply}>
                {busy === 'reply' ? 'Writing...' : 'Generate Reply'}
              </Btn>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: C.muted }}>Regular supporters:</span>
              {SUPPORTER_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setViewerName(p.fill)}
                  style={{ background: `${C.pink}14`, color: C.pink, border: `1px solid ${C.pink}55`, borderRadius: 999, padding: '3px 11px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                >
                  {p.label}
                </button>
              ))}
              {supporter && <Chip tone="ok">{supporter.name} recognized as a live stream regular</Chip>}
            </div>
          </div>

          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 12.5, color: C.muted, fontWeight: 600, marginBottom: 8 }}>Saved replies ({c5.savedReplies.length})</div>
            {c5.savedReplies.length === 0 ? (
              <div style={{ fontSize: 12.5, color: C.muted, border: `1px dashed ${C.border}`, borderRadius: 8, padding: 14, textAlign: 'center' }}>Generated replies are saved here automatically.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {c5.savedReplies.map((r) => (
                  <div key={r.id} style={{ background: C.bg, border: `1px solid ${C.borderSoft}`, borderRadius: 10, padding: 10 }}>
                    <Field
                      label={r.label || 'Reply'}
                      value={r.text}
                      multiline
                      rows={2}
                      onCommit={(v) => editReply(r.id, v)}
                      action={
                        <span style={{ display: 'flex', gap: 6 }}>
                          <CopyBtn small getText={r.text} />
                          <Btn small variant="danger" onClick={() => deleteReply(r.id)}>Delete</Btn>
                        </span>
                      }
                    />
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                      {communityChecks(r.text).map((c, i) => (
                        <Chip key={i} tone={c.tone}>{c.t}</Chip>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Card>

      {toast && (
        <div
          role="status"
          style={{ position: 'fixed', right: 20, bottom: 20, background: C.surface, color: C.green, border: `1px solid ${C.green}66`, borderRadius: 10, padding: '9px 16px', fontSize: 13, fontWeight: 600, zIndex: 50, boxShadow: '0 8px 30px #000a' }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}

function SubHead({ title, note, right }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', borderBottom: `1px solid ${C.border}`, paddingBottom: 8, marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{title}</h3>
        {note && <span style={{ fontSize: 12, color: C.muted }}>{note}</span>}
      </div>
      {right}
    </div>
  );
}

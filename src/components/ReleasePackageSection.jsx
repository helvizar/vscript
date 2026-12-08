import { useCallback, useMemo, useRef, useState } from 'react';
import { DEFAULT_DISCLAIMER } from '../core/schema.js';
import { isInCut } from '../core/retentionEngine.js';
import { buildLorePromptContext } from '../core/loreStore.js';
import { generateCommentReply, generateReleaseText } from '../core/geminiService.js';
import {
  DISCLAIMER_TEXT,
  SOCIAL_LINKS,
  buildReleasePrompt,
  buildReplyPrompt,
  communityWarnings,
  composeDescription,
  lowercaseCommunity,
  normalizeReleaseJson,
  parseLooseJson,
  timestampText,
} from '../core/releaseText.js';

// YouTube Description & Community Post, inside Packaging & SEO.
//   7-block description in a fixed order: 1 Opening Quote, 2 Story Hook, 3 Headphone Note, 4 Chapter Timestamps,
//   5 @diovesper Social Links, 6 Disclaimer, 7 Hashtags. Timestamps are synced live to the 5-Act durations.
//   Community Premiere Post and Comment Reply Generator: 100% lowercase, one listener ("kamu").
// All AI calls go through geminiService (5 RPM pacer, key rotation, strict model chain).
// Every AI button has a Copy Prompt twin for zero-quota use in a free web chat.
//
// Props: episode, patch(fn), notify(kind, message), seriesContext ('' when the episode has no Series)

const CARD = 'rounded-xl border border-[#27272a] bg-[#121215]';
const INPUT =
  'w-full rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-[#F0789E]/55 focus:outline-none focus:ring-1 focus:ring-[#F0789E]/40';
const BTN =
  'vs-touch inline-flex min-h-[2.25rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#27272a] bg-[#09090b] px-3 py-1.5 text-sm font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100';
const BTN_SMALL =
  'rounded-lg border border-[#27272a] bg-[#09090b] px-2.5 py-1 text-[13px] font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100';
const BTN_AMBER =
  'rounded-lg bg-[#FAFAFA] px-4 py-2 text-sm font-semibold text-[#09090B] transition-colors hover:bg-[#E4E4E7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60 disabled:cursor-not-allowed disabled:border-white/[0.06] disabled:bg-[#16161B] disabled:text-[#52525B] disabled:shadow-none disabled:opacity-100';

// What the AI reads: spoken words only, no [cue] groups and no leftover HTML.
const spokenScript = (blocks) =>
  blocks
    .filter(isInCut)
    .map((b) => String(b.text || '').replace(/<[^>]+>/g, ' ').replace(/\[[^\]]*\]/g, ' ').replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');

function CopyBtn({ value, label = 'Copy', onFail }) {
  const [done, setDone] = useState(false);
  const timer = useRef(null);
  const empty = !value || !String(value).trim();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(String(value));
      setDone(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setDone(false), 1500);
    } catch {
      onFail?.();
    }
  };
  return (
    <button type="button" onClick={copy} disabled={empty} className={BTN_SMALL}>
      {done ? 'Copied' : label}
    </button>
  );
}

function BlockHeader({ n, title, hint, right }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <h4 className="text-sm font-semibold text-zinc-100">
          <span className="mr-1.5 tabular-nums text-[#D4A359]">{n}.</span>
          {title}
        </h4>
        {hint && <p className="text-[13px] text-zinc-500">{hint}</p>}
      </div>
      {right}
    </div>
  );
}

function Warnings({ text }) {
  const list = communityWarnings(text);
  if (!list.length) return null;
  return (
    <ul className="mt-1.5 space-y-0.5" aria-label="Warnings">
      {list.map((w) => (
        <li key={w} className="text-[13px] text-[#D4A359]">
          {w}
        </li>
      ))}
    </ul>
  );
}

export default function ReleasePackageSection({ episode, patch, notify, seriesContext = '' }) {
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('');
  const [regularsOn, setRegularsOn] = useState(true);
  const [regulars, setRegulars] = useState('Selena, Eryn');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [comment, setComment] = useState('');
  const [viewer, setViewer] = useState('');
  const [reply, setReply] = useState('');

  const d = episode.releasePackage.step4Description;
  const premiere = episode.releasePackage.step5Community.premierePost;
  const script = useMemo(() => spokenScript(episode.blocks), [episode.blocks]);
  const hasScript = script.length > 0;
  const regularList = regularsOn ? regulars.split(',').map((n) => n.trim()).filter(Boolean) : [];

  const onStatus = useCallback((s) => setStatus(s.message || ''), []);
  const copyFailed = useCallback(() => notify('error', 'Could not copy. Select the text and copy it by hand.'), [notify]);

  const setDesc = (changes) =>
    patch((e) => ({ ...e, releasePackage: { ...e.releasePackage, step4Description: { ...e.releasePackage.step4Description, ...changes } } }));
  const setPremiere = (text) =>
    patch((e) => ({ ...e, releasePackage: { ...e.releasePackage, step5Community: { ...e.releasePackage.step5Community, premierePost: text } } }));

  // Parts as they will be written into the description. Timestamps always come from the editor, never from stored text.
  const parts = {
    openingQuote: d.openingQuote,
    synopsis: d.synopsis,
    headphoneNote: d.headphoneNote,
    timestamps: timestampText(episode.blocks),
    socialLinks: d.socialLinks || SOCIAL_LINKS,
    disclaimer: d.disclaimer && d.disclaimer !== DEFAULT_DISCLAIMER ? d.disclaimer : DISCLAIMER_TEXT,
    hashtags: d.hashtags,
  };
  const finalText = composeDescription(parts, episode.blocks);

  const applyRelease = (r, via) => {
    setDesc({ openingQuote: r.openingQuote, synopsis: r.synopsis, hashtags: r.hashtags });
    setPremiere(r.premierePost);
    notify(r.quoteFallback ? 'warn' : 'ok', `Release text ${via}.${r.quoteFallback ? ' Some quote lines were not verbatim, so lines from the script were used. Check block 1.' : ''}`);
  };

  const generate = async () => {
    if (!hasScript) return notify('warn', 'Add or paste a script first. The release text is written from your script.');
    setBusy('release');
    try {
      const r = await generateReleaseText({ title: episode.title, script, regulars: regularList, seriesContext }, { onStatus });
      applyRelease(r, `written by ${r.modelUsed.replace('models/', '')}`);
    } catch (e) {
      notify('error', e.kind === 'quota' ? `${e.message} Use Copy Prompt to run it in a free web chat.` : e.message);
    } finally {
      setBusy('');
      setStatus('');
    }
  };

  const releasePrompt = () => buildReleasePrompt({ title: episode.title, script, regulars: regularList, seriesContext, loreText: buildLorePromptContext(), includeSystem: true });

  const applyPasted = () => {
    try {
      applyRelease(normalizeReleaseJson(parseLooseJson(pasteText), script), 'applied from pasted JSON');
      setPasteText('');
      setPasteOpen(false);
    } catch (e) {
      notify('error', e.message);
    }
  };

  const makeReply = async () => {
    if (!comment.trim()) return notify('warn', 'Paste the comment you want to answer first.');
    setBusy('reply');
    try {
      const r = await generateCommentReply({ comment: comment.trim(), viewerName: viewer.trim(), title: episode.title }, { onStatus });
      setReply(r.reply);
    } catch (e) {
      notify('error', e.kind === 'quota' ? `${e.message} Use Copy Prompt to run it in a free web chat.` : e.message);
    } finally {
      setBusy('');
      setStatus('');
    }
  };
  const replyPrompt = () => buildReplyPrompt({ comment: comment.trim(), viewerName: viewer.trim(), title: episode.title, loreText: buildLorePromptContext(), includeSystem: true });

  return (
    <section aria-label="YouTube description and community post" className={`${CARD} space-y-4 p-4`}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-zinc-100">YouTube Description & Community Post</h3>
          <p className="text-[13px] text-zinc-500">7-block description in a fixed order, plus the premiere post and comment replies.</p>
        </div>
        <CopyBtn value={hasScript ? releasePrompt() : ''} label="Copy Prompt (0 quota)" onFail={copyFailed} />
        <button type="button" onClick={generate} disabled={busy !== '' || !hasScript} className={BTN_AMBER}>
          {busy === 'release' ? 'Writing…' : 'Generate release text'}
        </button>
      </div>

      {status && (
        <p role="status" aria-live="polite" className="text-[13px] text-sky-300">
          {status}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label htmlFor="rel-regulars-on" className="flex items-center gap-2 text-sm text-zinc-300">
          <input id="rel-regulars-on" name="rel-regulars-on" type="checkbox" checked={regularsOn} onChange={(e) => setRegularsOn(e.target.checked)} className="h-4 w-4 accent-[#F0789E]" />
          Warm check-in for regular viewers
        </label>
        <input id="rel-regulars-names" name="rel-regulars-names" value={regulars} onChange={(e) => setRegulars(e.target.value)} disabled={!regularsOn} aria-label="Regular viewer names, comma separated" placeholder="Selena, Eryn" className={`${INPUT} max-w-xs`} />
        <button type="button" onClick={() => setPasteOpen((v) => !v)} aria-expanded={pasteOpen} className={BTN_SMALL}>
          Paste AI result
        </button>
      </div>

      {pasteOpen && (
        <div className="space-y-2 rounded-lg border border-[#27272a] bg-[#09090b] p-3">
          <p className="text-[13px] text-zinc-400">Run the copied prompt in a free web chat, then paste the JSON it returns here.</p>
          <textarea id="rel-paste-json" name="rel-paste-json" value={pasteText} onChange={(e) => setPasteText(e.target.value)} rows={5} spellCheck={false} placeholder='{ "openingQuote": [...], "synopsis": "...", "hashtags": [...], "premierePost": "..." }' className={`${INPUT} font-mono text-[13px]`} aria-label="Pasted JSON" />
          <button type="button" onClick={applyPasted} disabled={!pasteText.trim()} className={BTN}>
            Apply JSON
          </button>
        </div>
      )}

      {/* The 7 blocks, in order */}
      <div className="space-y-4">
        <div className="space-y-1.5">
          <BlockHeader n={1} title="Opening Quote" hint="2-3 verbatim teaser lines from the script." />
          <textarea id="rel-opening-quote" name="rel-opening-quote" value={d.openingQuote} onChange={(e) => setDesc({ openingQuote: e.target.value })} rows={3} className={INPUT} aria-label="Opening quote" />
        </div>
        <div className="space-y-1.5">
          <BlockHeader n={2} title="Story Hook / Synopsis" hint="2-3 casual Bahasa Indonesia sentences. No spoilers." />
          <textarea id="rel-synopsis" name="rel-synopsis" value={d.synopsis} onChange={(e) => setDesc({ synopsis: e.target.value })} rows={3} className={INPUT} aria-label="Story hook" />
        </div>
        <div className="space-y-1.5">
          <BlockHeader n={3} title="Headphone / Earphone Note" />
          <input id="rel-headphone-note" name="rel-headphone-note" value={d.headphoneNote} onChange={(e) => setDesc({ headphoneNote: e.target.value })} className={INPUT} aria-label="Headphone note" />
        </div>
        <div className="space-y-1.5">
          <BlockHeader n={4} title="Chapter Timestamps" hint="Auto-Chapters (MM:SS), synced live to the current 5-Act durations in the editor." />
          <pre className="whitespace-pre-wrap rounded-lg border border-[#27272a] bg-[#09090b] p-3 text-sm text-zinc-300">{parts.timestamps}</pre>
        </div>
        <div className="space-y-1.5">
          <BlockHeader n={5} title="@diovesper Social Links" hint="YouTube, TikTok, Instagram, X." />
          <textarea id="rel-social-links" name="rel-social-links" value={d.socialLinks || SOCIAL_LINKS} onChange={(e) => setDesc({ socialLinks: e.target.value })} rows={4} className={`${INPUT} font-mono text-[13px]`} aria-label="Social links" />
        </div>
        <div className="space-y-1.5">
          <BlockHeader n={6} title="Disclaimer" hint="Fictional M4F audio roleplay, 100% human voice acting." />
          <textarea id="rel-disclaimer" name="rel-disclaimer" value={parts.disclaimer} onChange={(e) => setDesc({ disclaimer: e.target.value })} rows={2} className={INPUT} aria-label="Disclaimer" />
        </div>
        <div className="space-y-1.5">
          <BlockHeader n={7} title="Hashtags" hint="3-5 Indonesian ASMR / roleplay hashtags." />
          <input id="rel-hashtags" name="rel-hashtags" value={d.hashtags} onChange={(e) => setDesc({ hashtags: e.target.value })} placeholder="#asmrindonesia #roleplayasmr #m4f" className={INPUT} aria-label="Hashtags" />
        </div>
      </div>

      <div className="space-y-1.5 rounded-lg border border-[#27272a] bg-[#09090b] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-zinc-100">Final description</h4>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                patch((e) => ({ ...e, description: finalText, hashtags: parts.hashtags || e.hashtags }));
                notify('ok', 'Description saved to this episode.');
              }}
              disabled={!finalText.trim()}
              className={BTN_SMALL}
            >
              Use as episode description
            </button>
            <CopyBtn value={finalText} label="Copy description" onFail={copyFailed} />
          </div>
        </div>
        <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words text-sm text-zinc-300">{finalText}</pre>
      </div>

      {/* Community premiere post */}
      <div className="space-y-1.5 border-t border-[#27272a] pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-zinc-100">Community Premiere Post</h4>
            <p className="text-[13px] text-zinc-500">100% lowercase. Warm, caring, subtly teasing. One listener: kamu.</p>
          </div>
          <CopyBtn value={premiere} label="Copy post" onFail={copyFailed} />
        </div>
        <textarea id="rel-premiere-post" name="rel-premiere-post" value={premiere} onChange={(e) => setPremiere(e.target.value)} onBlur={(e) => setPremiere(lowercaseCommunity(e.target.value))} rows={4} className={INPUT} aria-label="Community premiere post" />
        <Warnings text={premiere} />
      </div>

      {/* Comment reply */}
      <div className="space-y-2 border-t border-[#27272a] pt-5">
        <h4 className="text-sm font-semibold text-zinc-100">Comment Reply Generator</h4>
        <textarea id="rel-comment-source" name="rel-comment-source" value={comment} onChange={(e) => setComment(e.target.value)} rows={3} placeholder="Paste the comment you want to answer" className={INPUT} aria-label="Comment to reply to" />
        <div className="flex flex-wrap items-center gap-2">
          <input id="rel-viewer-name" name="rel-viewer-name" value={viewer} onChange={(e) => setViewer(e.target.value)} placeholder="Viewer name (optional, e.g. Selena)" aria-label="Viewer name" className={`${INPUT} max-w-xs`} />
          <CopyBtn value={comment.trim() ? replyPrompt() : ''} label="Copy Prompt (0 quota)" onFail={copyFailed} />
          <button type="button" onClick={makeReply} disabled={busy !== '' || !comment.trim()} className={BTN}>
            {busy === 'reply' ? 'Writing…' : 'Generate reply'}
          </button>
        </div>
        <textarea id="rel-comment-reply" name="rel-comment-reply" value={reply} onChange={(e) => setReply(e.target.value)} onBlur={(e) => setReply(lowercaseCommunity(e.target.value))} rows={3} placeholder="The reply appears here. You can edit it." className={INPUT} aria-label="Generated reply" />
        <div className="flex items-start justify-between gap-2">
          <Warnings text={reply} />
          <CopyBtn value={reply} label="Copy reply" onFail={copyFailed} />
        </div>
      </div>
    </section>
  );
}

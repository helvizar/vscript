import { Suspense, lazy, useState } from 'react';
import { TITLE_MOBILE_LIMIT, withPackaging } from '../core/episodeHelpers.js';
import { generateReleaseKit, loadEpisodeReleaseKit } from '../core/releaseKit.js';
import { buildAutoChapters, chapterWarnings, timestampText } from '../core/releaseText.js';
import { countWords, selectPacket } from '../core/schema.js';
import PackagingSide from './PackagingSide.jsx';
import ReferenceDropzone from './ReferenceDropzone.jsx';
import ReleasePackageSection from './ReleasePackageSection.jsx';
import SwipeInsertDrawer from './SwipeInsertDrawer.jsx';
import { BTN, BTN_AMBER, BTN_SMALL, CopyBox, CopyButton, GRID_65_35, INPUT, ModelBadge, Panel, STICKY_COL, segmentCls } from './ui.jsx';

const YouTubeFeedSimulator = lazy(() => import('./YouTubeFeedSimulator.jsx'));

// Episode Studio > Packaging & SEO, 65% / 35%.
//   Left   title, YouTube Feed CTR Simulator, Persistent 1-Click Auto-Package Release Kit, Swipe drawer,
//          character reference + 3 A/B packets, 3-layer thumbnail text, auto-chapters, Release Package, tags
//   Right  live thumbnail, packaging & canon checklist (sticky)

async function copyClipboardSafe(text) {
  try {
    await navigator.clipboard.writeText(String(text || ''));
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = String(text || '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = Boolean(document.execCommand?.('copy'));
    ta.remove();
    return ok;
  }
}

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

function ReleaseKitCard({ episode, releaseKit, onRunKit, kitBusy, kitStatus, patch, notify }) {
  const handleUseTitle = (title) => {
    patch((ep) => withPackaging(ep, { title }));
    notify('saved', `Judul episode diperbarui ke “${title}” (${title.length} kar · Mobile-safe).`);
  };

  const handleApplyDescriptionAndTags = () => {
    if (!releaseKit) return;
    patch((ep) => ({
      ...ep,
      description: releaseKit.description,
      tags: releaseKit.tags,
      seoTags: releaseKit.tagsText,
      hashtags: releaseKit.hashtags || ep.hashtags,
      releasePackage: {
        ...ep.releasePackage,
        step4Description: {
          ...ep.releasePackage.step4Description,
          openingQuote: releaseKit.openingQuote || ep.releasePackage.step4Description.openingQuote,
          synopsis: releaseKit.synopsis || ep.releasePackage.step4Description.synopsis,
          hashtags: releaseKit.hashtags || ep.releasePackage.step4Description.hashtags,
        },
      },
    }));
    notify('saved', `Deskripsi YouTube + Chapters & ${releaseKit.tags.length} SEO tags berhasil diterapkan ke episode.`);
  };

  const handleCopyDescChapters = async () => {
    if (!releaseKit) return;
    const ok = await copyClipboardSafe(releaseKit.description);
    if (ok) notify('saved', 'Deskripsi YouTube + Chapter Timestamps tersimpan di clipboard.');
    else notify('error', 'Gagal mengakses clipboard browser.');
  };

  const handleCopyPinned = async () => {
    if (!releaseKit?.pinnedComment) return;
    const ok = await copyClipboardSafe(releaseKit.pinnedComment);
    if (ok) notify('saved', 'Pinned Comment Dio tersimpan di clipboard.');
    else notify('error', 'Gagal mengakses clipboard browser.');
  };

  const handleCopyTags = async () => {
    if (!releaseKit?.tagsText) return;
    const ok = await copyClipboardSafe(releaseKit.tagsText);
    if (ok) notify('saved', `${releaseKit.tags.length} SEO tags tersimpan di clipboard.`);
    else notify('error', 'Gagal mengakses clipboard browser.');
  };

  return (
    <Panel
      title="Auto-Package Release Kit"
      hint="1 klik menyusun 3 judul CTR aman Mobile (≤56 kar), Deskripsi + Chapter Timestamps 5-Act, Pinned Comment Dio, dan SEO Tags — otomatis tersimpan per episode."
      action={
        <button
          type="button"
          data-testid="auto-package-release-kit-btn"
          onClick={onRunKit}
          disabled={kitBusy}
          className={BTN_AMBER}
        >
          {kitBusy ? kitStatus || 'Menyusun Release Kit...' : 'Auto-Package Release Kit'}
        </button>
      }
    >
      {releaseKit ? (
        <div data-testid="release-kit-results" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#0D0D11] px-3 py-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
              {releaseKit.modelUsed ? (
                <ModelBadge modelUsed={releaseKit.modelUsed} fellBack={releaseKit.fellBack} />
              ) : (
                <span className="rounded border border-[#34D399]/30 bg-[#34D399]/10 px-2 py-0.5 text-xs font-medium text-[#34D399]">
                  0-Quota Local Kit
                </span>
              )}
              <span className="text-zinc-400">
                Tersimpan otomatis untuk episode ini (aman pindah tab &amp; refresh)
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="apply-kit-desc-tags-btn"
                onClick={handleApplyDescriptionAndTags}
                className={BTN_SMALL}
              >
                Apply Description &amp; Tags
              </button>
              <button
                type="button"
                data-testid="copy-kit-description-btn"
                onClick={handleCopyDescChapters}
                className={`${BTN_SMALL} !border-[#34D399]/35 !text-[#34D399] hover:!bg-[#34D399]/10`}
              >
                Copy Description + Chapters
              </button>
            </div>
          </div>

          {/* 1. 3 Mobile-Safe CTR Titles (<= 56 chars) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-[#FAFAFA]">1. 3 Opsi Judul CTR Aman Mobile (≤ {TITLE_MOBILE_LIMIT} kar)</h4>
              <span className="text-xs text-zinc-400">Klik Use Title untuk langsung uji di CTR Simulator</span>
            </div>
            <ul className="space-y-2" aria-label="Mobile-safe CTR title options">
              {releaseKit.titles.map((opt, idx) => {
                const isCurrent = episode.title.trim() === opt.title.trim();
                const safe = opt.title.length <= TITLE_MOBILE_LIMIT;
                return (
                  <li
                    key={`${idx}-${opt.title}`}
                    data-testid="release-kit-title-option"
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5 ${
                      isCurrent
                        ? 'border-[#F0789E]/50 bg-[#F0789E]/[0.06]'
                        : 'border-white/[0.06] bg-[#09090B]'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-zinc-400">
                          Opsi {idx + 1} · {opt.angle}
                        </span>
                        <span className="font-mono text-[11px] font-semibold tabular-nums text-zinc-300">
                          {opt.title.length} / {TITLE_MOBILE_LIMIT} kar
                        </span>
                        {safe && (
                          <span className="rounded-full border border-[#34D399]/35 bg-[#34D399]/10 px-2 py-0.5 text-[11px] font-semibold text-[#34D399]">
                            Mobile-safe
                          </span>
                        )}
                      </div>
                      <p data-testid="release-kit-title-text" className="text-sm font-semibold text-[#FAFAFA]">
                        {opt.title}
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid="release-kit-use-title-btn"
                      onClick={() => handleUseTitle(opt.title)}
                      className={
                        isCurrent
                          ? 'rounded-md border border-[#34D399]/40 bg-[#34D399]/15 px-3 py-1.5 text-xs font-semibold text-[#34D399] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0789E]/60'
                          : BTN_SMALL
                      }
                    >
                      {isCurrent ? 'Active ✓' : 'Use Title'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* 2. YouTube Description + Automatic 5-Act Chapter Timestamps */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-[#FAFAFA]">
                2. Deskripsi YouTube + Chapter Timestamps ({releaseKit.chapters.length} Chapters)
              </h4>
              <button type="button" onClick={handleCopyDescChapters} className={BTN_SMALL}>
                Copy Description + Chapters
              </button>
            </div>
            <pre
              data-testid="release-kit-description"
              className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-white/[0.06] bg-[#09090B] p-3 font-sans text-sm leading-relaxed text-zinc-300"
            >
              {releaseKit.description}
            </pre>
          </div>

          {/* 3. In-Character Dio Pinned Comment & 4. SEO Tags */}
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5 rounded-lg border border-white/[0.06] bg-[#09090B] p-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[#FAFAFA]">3. Pinned Comment (Dio)</h4>
                <button type="button" onClick={handleCopyPinned} className={BTN_SMALL}>
                  Copy
                </button>
              </div>
              <p data-testid="release-kit-pinned-comment" className="text-sm leading-relaxed text-zinc-300">
                {releaseKit.pinnedComment}
              </p>
            </div>

            <div className="space-y-1.5 rounded-lg border border-white/[0.06] bg-[#09090B] p-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[#FAFAFA]">
                  4. SEO Tags ({releaseKit.tags.length})
                </h4>
                <button type="button" onClick={handleCopyTags} className={BTN_SMALL}>
                  Copy Tags
                </button>
              </div>
              <p data-testid="release-kit-tags" className="text-[13px] leading-relaxed text-zinc-300">
                {releaseKit.tagsText}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-white/[0.06] bg-[#0D0D11] px-3.5 py-3 text-sm text-zinc-400">
          Klik <strong className="text-[#FAFAFA]">Auto-Package Release Kit</strong> untuk menyusun 3 judul Mobile-safe (≤{TITLE_MOBILE_LIMIT} kar), deskripsi lengkap ber-timestamp Act 1–5, pinned comment in-character Dio, dan SEO tags sekaligus. Tetap bekerja instan dengan generator lokal 0 kuota jika tanpa API key.
        </div>
      )}
    </Panel>
  );
}

/** Props: episode, patch, notify, seriesContext, busy, busyText, hasKey, refImage, onPickImage, onClearImage, packetInfo, onGeneratePackets, onGenerateSeo, onOpenLore */
export default function PackagingTab({ episode, patch, notify, seriesContext, busy, busyText, hasKey, refImage, onPickImage, onClearImage, packetInfo, onGeneratePackets, onGenerateSeo, onCopyNotion, onOpenLore, swipeItems = [] }) {
  const [kitState, setKitState] = useState(() => loadEpisodeReleaseKit(episode));
  const [kitBusy, setKitBusy] = useState(false);
  const [kitStatus, setKitStatus] = useState('');

  const releaseKit = kitState?.episodeId === episode.id ? kitState : loadEpisodeReleaseKit(episode);

  const handleRunReleaseKit = async () => {
    setKitBusy(true);
    setKitStatus('Menyiapkan Release Kit...');
    try {
      const kit = await generateReleaseKit(episode, {
        seriesContext,
        onStatus: (s) => setKitStatus(s.message || 'Menyusun Release Kit...'),
      });
      setKitState(kit);
      if (kit.offline) {
        notify(
          'saved',
          'Release Kit siap (0 kuota lokal): 3 judul ≤56 kar, chapters 5-Act, pinned comment & SEO tags tersimpan.'
        );
      } else {
        const modelShort = String(kit.modelUsed || '').replace(/^models\//, '');
        notify(
          'saved',
          `Release Kit siap via ${modelShort}: 3 judul Mobile-safe, chapters, pinned comment & tags tersimpan.`
        );
      }
    } catch (e) {
      notify('error', e.message);
    } finally {
      setKitBusy(false);
      setKitStatus('');
    }
  };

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

        <ReleaseKitCard
          episode={episode}
          releaseKit={releaseKit}
          onRunKit={handleRunReleaseKit}
          kitBusy={kitBusy}
          kitStatus={kitStatus}
          patch={patch}
          notify={notify}
        />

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
        <PackagingSide episode={episode} patch={patch} refImage={refImage} notify={notify} releaseKit={releaseKit} />
      </aside>
    </div>
  );
}

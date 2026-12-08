// VScript v1.14.0 - Persistent 1-Click Auto-Package Release Kit.
// Generates & persists 4 ready-to-upload YouTube assets per episode:
//   1. 3 Mobile-safe CTR Title options (<= 56 chars)
//   2. YouTube Description + live 5-Act Chapter Timestamps + canon-safe Dio V. credits
//   3. In-character Dio Pinned Comment (1-2 warm comment-bait sentences)
//   4. Comma-separated SEO Tags
// Stored in an independent localStorage key (`vscript_release_kits_v1`) so schema.js & storageAdapter.js remain untouched.

import { TITLE_MOBILE_LIMIT } from './episodeHelpers.js';
import { getConfiguredApiKeys, runGeminiJson } from './geminiService.js';
import { buildLorePromptContext } from './loreStore.js';
import { sanitizeTitleCandidate } from './phaseParser.js';
import { buildActTimestamps } from './releaseText.js';
import { isInCut } from './retentionEngine.js';
import { DEFAULT_ACT_TITLES, splitList } from './schema.js';

export const LS_RELEASE_KITS = 'vscript_release_kits_v1';
const MAX_STORED_KITS = 60;

const DEFAULT_TAGS = [
  'asmr indonesia',
  'audio roleplay indonesia',
  'boyfriend pov indonesia',
  'comfort audio indonesia',
  'roleplay m4f indonesia',
  'cerita pengantar tidur',
  'suara cowok lembut',
  'temani tidur asmr',
  'pov pacar perhatian',
  'audio drama indonesia',
  'storytelling indonesia',
  'safe place audio',
];

const CROWD_WORDS_RE = /\b(guys|gaes|gais|kalian|teman-teman|temen-temen|semuanya|netizen)\b/gi;

// Sanitizes creator copy so legacy brand/surname words ("Vesper" / "VesperScript") never leak into UI.
function cleanCanonBrandText(raw) {
  return String(raw || '')
    .replace(/\bVesperScript\b/gi, 'VScript')
    .replace(/\bDio\s+Vesper\b/gi, 'Dio V.')
    .replace(/\bVesper\b/gi, 'Dio V.')
    .replace(/Dio\s+V\.\s+V\./g, 'Dio V.')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function extractSpokenLines(blocks = []) {
  const active = (Array.isArray(blocks) ? blocks : []).filter(isInCut);
  const lines = [];
  for (const b of active) {
    const cleaned = String(b.text || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\([^)]*\)/g, ' ');
    for (const rawLine of cleaned.split('\n')) {
      const s = cleanCanonBrandText(rawLine);
      if (s && s.split(/\s+/).length >= 3) lines.push({ act: b.act || 1, text: s });
    }
  }
  return lines;
}

/** Enforces Mobile-safe YouTube CTR title length (<= 56 chars) cleanly on word boundaries. */
export function enforceMobileSafeTitle(rawTitle, fallback = 'POV: Malam Tenang Saat Dio Menemanimu Pulang') {
  let clean = cleanCanonBrandText(sanitizeTitleCandidate(rawTitle, 90) || rawTitle || '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) clean = fallback;
  if (clean.length <= TITLE_MOBILE_LIMIT) return clean;

  // Trim at word boundary <= 56 chars and strip trailing weak prepositions/punctuation
  const slice = clean.slice(0, TITLE_MOBILE_LIMIT + 1);
  const lastSpace = slice.lastIndexOf(' ');
  let cut = (lastSpace > 24 ? slice.slice(0, lastSpace) : clean.slice(0, TITLE_MOBILE_LIMIT)).trim();
  cut = cut.replace(/[,:;–—\-/]+$/g, '').trim();
  cut = cut.replace(/\s+\b(dan|yang|di|ke|dari|untuk|sama|tapi|kalau|saat|karena|atau)$/i, '').trim();
  if (cut.length > TITLE_MOBILE_LIMIT) cut = cut.slice(0, TITLE_MOBILE_LIMIT).trim();
  return cut || fallback.slice(0, TITLE_MOBILE_LIMIT);
}

function inferMoodKeywords(spokenText, title = '') {
  const hay = `${title} ${spokenText}`.toLowerCase();
  return {
    rain: /hujan|gerimis|payung|basah|petir|dingin/.test(hay),
    sleep: /tidur|malam|insomnia|lelah|capek|istirahat|mimpi|kasur/.test(hay),
    sick: /sakit|demam|obat|pusing|hangat|bubur/.test(hay),
    jealous: /cemburu|kesel|ngambek|marah|siapa dia/.test(hay),
    ride: /motor|helm|jaket|pulang|jemput|jalanan/.test(hay),
  };
}

function buildFallbackTitles(episode, spokenLines) {
  const mood = inferMoodKeywords(
    spokenLines.map((l) => l.text).join(' '),
    episode?.title || ''
  );
  const baseTitle = sanitizeTitleCandidate(episode?.title || '', 72);
  const hasRealTitle = baseTitle && !/^untitled episode/i.test(baseTitle);

  const firstHook = spokenLines[0]?.text || '';
  const shortQuote = firstHook
    ? firstHook.split(/[.!?]/)[0].trim().slice(0, 34).trim()
    : '';

  const opt1Raw = hasRealTitle
    ? /^pov\s*:/i.test(baseTitle)
      ? baseTitle
      : `POV: ${baseTitle}`
    : mood.rain
      ? 'POV: Kehujanan Malam-Malam & Dio Menjemputmu Pulang'
      : mood.sick
        ? 'POV: Lagi Demam & Dio Nggak Mau Ninggalin Kamu'
        : mood.jealous
          ? 'POV: Dio Pura-Pura Tenang Padahal Cemburu Berat'
          : 'POV: Pulang Capek & Dio Sudah Menunggumu di Rumah';

  const opt2Raw = mood.sleep
    ? 'Suara Lembut Penenang Tidur Saat Pikiranmu Penuh'
    : mood.ride
      ? 'Dijemput Tengah Malam: Obrolan Pelan di Atas Motor'
      : shortQuote && shortQuote.length >= 14
        ? `"${shortQuote}..." — Obrolan Jujur Tengah Malam`
        : 'Saat Kamu Lelah Pura-Pura Kuat Seharian Penuh';

  const opt3Raw = mood.rain
    ? 'Teman Tidur Saat Hujan Deras — Bisikan Hangat & Tenang'
    : mood.sick
      ? 'Dirawat Sampai Tertidur — Audio Roleplay Penenang Hati'
      : 'Tempat Pulang Paling Tenang Sebelum Kamu Memejamkan Mata';

  const angles = ['POV Situasional', 'Emosi & Rasa Penasaran', 'Comfort & Suasana Malam'];
  const rawList = [opt1Raw, opt2Raw, opt3Raw];
  const seen = new Set();
  const fallbacks = [
    'POV: Malam Tenang Saat Dio Menemanimu Istirahat',
    'Jangan Dipendam Sendiri — Obrolan Hangat Tengah Malam',
    'Suara Lembut Pengantar Tidur Saat Kamu Lelah Seharian',
  ];

  return rawList.map((candidate, idx) => {
    let t = enforceMobileSafeTitle(candidate, fallbacks[idx]);
    if (seen.has(t.toLowerCase())) {
      t = enforceMobileSafeTitle(fallbacks[idx], fallbacks[idx]);
    }
    seen.add(t.toLowerCase());
    return {
      angle: angles[idx],
      title: t,
      length: t.length,
      mobileSafe: t.length <= TITLE_MOBILE_LIMIT,
    };
  });
}

export function buildKitChapters(blocks = []) {
  const rows = buildActTimestamps(blocks);
  if (rows.length > 0) {
    return rows.map((r) => ({
      act: r.act,
      time: r.time,
      title: cleanCanonBrandText(r.title || DEFAULT_ACT_TITLES[(r.act || 1) - 1] || `Act ${r.act}`),
      seconds: r.length || 0,
      words: r.words || 0,
    }));
  }
  return DEFAULT_ACT_TITLES.map((title, idx) => ({
    act: idx + 1,
    time: idx === 0 ? '00:00' : `0${idx * 2}:00`,
    title,
    seconds: 120,
    words: 0,
  }));
}

function composeKitDescription({ openingQuote, synopsis, chapters, hashtags }) {
  const chapterLines = chapters.map((c) => `${c.time} ${c.title}`).join('\n');
  const quoteClean = cleanCanonBrandText(openingQuote).replace(/^["“”]+|["“”]+$/g, '').trim();
  const synClean =
    cleanCanonBrandText(synopsis) ||
    'Malam ini nggak perlu buru-buru cerita kalau kamu masih capek. Duduk sebentar, tarik napas pelan, dan biarkan suasana hangat ini menemani kamu sampai tenang.';
  const tagLine =
    cleanCanonBrandText(hashtags) ||
    '#ASMRIndonesia #AudioRoleplay #BoyfriendPOV #ComfortStory #RoleplayIndonesia';

  const sections = [
    quoteClean ? `"${quoteClean}"` : '',
    synClean,
    '🎧 Gunakan earphone atau headphone dengan volume nyaman agar detail bisikan, jeda napas, dan atmosfer ruangannya terasa lebih dekat.',
    `📌 CHAPTER TIMESTAMPS:\n${chapterLines}`,
    '🎙️ KREDIT & CATATAN:\nVoice & Roleplay: Dio V.\nKarya fiksi audio roleplay M4F — 100% akting suara manusia (human voice acting), bukan suara AI.',
    tagLine,
  ];
  return sections.filter(Boolean).join('\n\n');
}

function sanitizePinnedComment(raw, mood) {
  let text = cleanCanonBrandText(raw)
    .replace(CROWD_WORDS_RE, 'kamu')
    .replace(/^["“”]+|["“”]+$/g, '')
    .trim();
  if (!text) {
    text = mood.rain
      ? 'hujannya lumayan deras malam ini... kamu udah di tempat yang hangat belum, atau masih banyak yang dipikirin hari ini?'
      : 'hari ini kelihatannya panjang banget buat kamu. sebelum tidur, bagian mana yang paling pengen kamu ceritain ke aku malam ini?';
  }
  return text;
}

function sanitizeTags(rawTags, mood) {
  const extra = [];
  if (mood.rain) extra.push('asmr hujan malam', 'pov kehujanan');
  if (mood.sleep) extra.push('asmr pengantar tidur', 'nemenin tidur');
  if (mood.sick) extra.push('pov dirawat pacar');
  if (mood.ride) extra.push('pov dijemput motor');
  const parsed = splitList(rawTags, 18)
    .map((t) => cleanCanonBrandText(t).replace(/^#+/, '').toLowerCase())
    .filter((t) => t.length >= 2 && !/\bvesper/i.test(t));
  return [...new Set([...parsed, ...extra, ...DEFAULT_TAGS])].slice(0, 16);
}

/** Deterministic 0-quota local Release Kit builder (never fails, zero network needed). */
export function buildReleaseKitLocal(episode, meta = {}) {
  const blocks = episode?.blocks || [];
  const spokenLines = extractSpokenLines(blocks);
  const mood = inferMoodKeywords(
    spokenLines.map((l) => l.text).join(' '),
    episode?.title || ''
  );
  const titles = buildFallbackTitles(episode, spokenLines);
  const chapters = buildKitChapters(blocks);
  const openingQuote = spokenLines[0]?.text?.slice(0, 130) || '';
  const synopsis =
    cleanCanonBrandText(episode?.releasePackage?.step4Description?.synopsis) ||
    (mood.rain
      ? 'Di tengah suara hujan malam yang turun pelan, Dio menjemput dan memastikan kamu nggak kedinginan sendirian. Duduk sebentar, lepas lelahmu hari ini, dan nikmati obrolan hangat tanpa penghakiman.'
      : mood.sleep
        ? 'Saat malam mulai sunyi dan pikiranmu masih belum mau berhenti, Dio tetap terjaga buat menemani kamu pelan-pelan sampai rileks dan siap memejamkan mata.'
        : 'Hari yang panjang nggak harus selalu kamu tanggung sendirian. Lewat obrolan dekat dan tempo suara yang menenangkan, episode ini jadi ruang aman buat kamu istirahat malam ini.');
  const hashtags = '#ASMRIndonesia #AudioRoleplay #BoyfriendPOV #ComfortStory #RoleplayIndonesia';
  const description = composeKitDescription({ openingQuote, synopsis, chapters, hashtags });
  const pinnedComment = sanitizePinnedComment('', mood);
  const tags = sanitizeTags(episode?.tags || [], mood);

  return {
    episodeId: episode?.id || '',
    titles,
    synopsis,
    openingQuote,
    chapters,
    chaptersText: chapters.map((c) => `${c.time} ${c.title}`).join('\n'),
    description,
    pinnedComment,
    tags,
    tagsText: tags.join(', '),
    hashtags,
    offline: true,
    modelUsed: null,
    fellBack: false,
    fallbackReason: meta.fallbackReason || '',
    generatedAt: meta.generatedAt || new Date().toISOString(),
  };
}

/** Normalizes cloud AI JSON output and guarantees 3 titles <= 56 chars + live 5-Act chapters + canon-safe Dio V. text. */
export function normalizeReleaseKit(aiJson, episode, meta = {}) {
  const base = buildReleaseKitLocal(episode, meta);
  const j = aiJson && typeof aiJson === 'object' ? aiJson : {};
  const angles = ['POV Situasional', 'Emosi & Rasa Penasaran', 'Comfort & Suasana Malam'];

  const rawTitles = Array.isArray(j.titles) ? j.titles : [];
  const seen = new Set();
  const titles = [0, 1, 2].map((idx) => {
    const item = rawTitles[idx];
    const rawStr = typeof item === 'string' ? item : item?.title || '';
    const angle = cleanCanonBrandText((typeof item === 'object' && item?.angle) || angles[idx]) || angles[idx];
    let candidate = rawStr.trim()
      ? enforceMobileSafeTitle(rawStr, base.titles[idx].title)
      : base.titles[idx].title;
    if (seen.has(candidate.toLowerCase())) {
      candidate = base.titles[idx].title;
    }
    seen.add(candidate.toLowerCase());
    return {
      angle,
      title: candidate,
      length: candidate.length,
      mobileSafe: candidate.length <= TITLE_MOBILE_LIMIT,
    };
  });

  const openingQuote = cleanCanonBrandText(j.openingQuote || base.openingQuote).slice(0, 150);
  const synopsis = cleanCanonBrandText(j.synopsis || base.synopsis);
  const hashtagsArr = Array.isArray(j.hashtags)
    ? j.hashtags
    : String(j.hashtags || base.hashtags).split(/[\s,]+/);
  const hashtags =
    hashtagsArr
      .map((h) => cleanCanonBrandText(h).replace(/\s+/g, ''))
      .filter((h) => h.replace(/^#+/, '').length >= 2 && !/vesper/i.test(h))
      .slice(0, 6)
      .map((h) => (h.startsWith('#') ? h : `#${h}`))
      .join(' ') || base.hashtags;

  const chapters = buildKitChapters(episode?.blocks || []);
  const description = composeKitDescription({ openingQuote, synopsis, chapters, hashtags });
  const mood = inferMoodKeywords(`${episode?.title || ''} ${synopsis}`);
  const pinnedComment = sanitizePinnedComment(j.pinnedComment, mood);
  const tags = sanitizeTags(j.tags?.length ? j.tags : base.tags, mood);

  return {
    episodeId: episode?.id || '',
    titles,
    synopsis,
    openingQuote,
    chapters,
    chaptersText: chapters.map((c) => `${c.time} ${c.title}`).join('\n'),
    description,
    pinnedComment,
    tags,
    tagsText: tags.join(', '),
    hashtags,
    offline: Boolean(meta.offline),
    modelUsed: meta.modelUsed || null,
    fellBack: Boolean(meta.fellBack),
    fallbackReason: meta.fallbackReason || '',
    generatedAt: meta.generatedAt || new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Separate localStorage persistence (`vscript_release_kits_v1`)
// ---------------------------------------------------------------------------

function readKitsStore() {
  try {
    const raw = localStorage.getItem(LS_RELEASE_KITS);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeKitsStore(map) {
  try {
    const entries = Object.entries(map || {}).sort((a, b) =>
      String(b[1]?.generatedAt || '').localeCompare(String(a[1]?.generatedAt || ''))
    );
    const trimmed = Object.fromEntries(entries.slice(0, MAX_STORED_KITS));
    localStorage.setItem(LS_RELEASE_KITS, JSON.stringify(trimmed));
  } catch {
    // Storage full or blocked: in-memory state still works in the active tab.
  }
}

export function loadEpisodeReleaseKit(episode) {
  const episodeId = typeof episode === 'string' ? episode : episode?.id;
  if (!episodeId) return null;
  const store = readKitsStore();
  const saved = store[episodeId];
  if (!saved || typeof saved !== 'object' || !Array.isArray(saved.titles) || !saved.titles.length) {
    return null;
  }
  const epObj = typeof episode === 'object' && episode ? episode : { id: episodeId, blocks: [] };
  // Keep saved titles/pinnedComment/tags/synopsis intact across tab switches & reloads
  const chapters = epObj.blocks?.length ? buildKitChapters(epObj.blocks) : saved.chapters || [];
  const titles = saved.titles.slice(0, 3).map((t, i) => {
    const clean = enforceMobileSafeTitle(t?.title || t);
    return {
      angle: cleanCanonBrandText(t?.angle || `Option ${i + 1}`),
      title: clean,
      length: clean.length,
      mobileSafe: clean.length <= TITLE_MOBILE_LIMIT,
    };
  });
  const description =
    epObj.blocks?.length && saved.synopsis
      ? composeKitDescription({
          openingQuote: saved.openingQuote || '',
          synopsis: saved.synopsis,
          chapters,
          hashtags: saved.hashtags || '#ASMRIndonesia #AudioRoleplay #BoyfriendPOV #ComfortStory',
        })
      : String(saved.description || '');
  const tags = Array.isArray(saved.tags) ? saved.tags : splitList(saved.tagsText || '', 16);

  return {
    ...saved,
    episodeId,
    titles,
    chapters,
    chaptersText: chapters.map((c) => `${c.time} ${c.title}`).join('\n'),
    description,
    pinnedComment: cleanCanonBrandText(saved.pinnedComment || ''),
    tags,
    tagsText: tags.join(', '),
  };
}

export function saveEpisodeReleaseKit(episodeId, kit) {
  if (!episodeId || !kit) return kit;
  const store = readKitsStore();
  store[episodeId] = { ...kit, episodeId };
  writeKitsStore(store);
  return store[episodeId];
}

// ---------------------------------------------------------------------------
// Cloud Cascade + Zero Dead-End Local Fallback Generator
// ---------------------------------------------------------------------------

export function buildReleaseKitPrompt(episode, { seriesContext = '', loreText = '' } = {}) {
  const spoken = extractSpokenLines(episode?.blocks || [])
    .map((l) => `[Act ${l.act}] ${l.text}`)
    .join('\n')
    .slice(0, 12000);
  const chapters = buildKitChapters(episode?.blocks || [])
    .map((c) => `${c.time} ${c.title}`)
    .join('\n');

  return `Create a complete YouTube Release Kit for this Indonesian M4F voice-acted ASMR / comfort roleplay episode performed by Dio V.

Return ONLY valid JSON in this exact shape:
{
  "titles": [
    { "angle": "POV Situasional", "title": string },
    { "angle": "Emosi & Rasa Penasaran", "title": string },
    { "angle": "Comfort & Suasana Malam", "title": string }
  ],
  "openingQuote": string,
  "synopsis": string,
  "pinnedComment": string,
  "tags": string[],
  "hashtags": string[]
}

Strict rules:
- All 3 "title" strings MUST be natural Bahasa Indonesia and STRICTLY <= 56 characters (Mobile-safe CTR, uncut on YouTube mobile feed).
- Option 1 starts with "POV:"; Options 2 and 3 take distinct emotional/atmosphere angles without "POV:".
- Never output the words "Vesper" or "VesperScript" anywhere; refer to the character strictly as "Dio" or "Dio V.".
- "openingQuote": 1 short compelling line spoken by Dio from the script (no brackets, no quotes).
- "synopsis": 2-3 warm, atmospheric Bahasa Indonesia sentences introducing the mood without spoiling Act 5.
- "pinnedComment": 1-2 warm, subtly teasing in-character sentences from Dio inviting ONE listener ("kamu", NEVER "kalian"/"guys"/"semua") to reply in the comments.
- "tags": 12-16 high-intent YouTube SEO tags (comma-free individual strings, mostly Bahasa Indonesia + ASMR terms).
- "hashtags": 4-5 relevant hashtags starting with #.

CHARACTER CANON (never contradict):
${loreText || '(default Dio V. canon)'}
${seriesContext ? `\nSERIES CONTEXT:\n${seriesContext}\n` : ''}
CURRENT WORKING TITLE: ${cleanCanonBrandText(episode?.title || '') || '(untitled)'}
5-ACT CHAPTERS:
${chapters}

SPOKEN SCRIPT:
${spoken || '(no script lines yet — infer from title & comfort roleplay canon)'}`;
}

export async function generateReleaseKit(episode, options = {}) {
  const ep = episode || { id: '', blocks: [] };
  const keys = getConfiguredApiKeys(options.apiKey);

  if (!keys.length) {
    const localKit = buildReleaseKitLocal(ep, {
      fallbackReason: 'Mode lokal 0 kuota (belum ada Gemini API key).',
    });
    if (ep.id) saveEpisodeReleaseKit(ep.id, localKit);
    return localKit;
  }

  try {
    const prompt = buildReleaseKitPrompt(ep, {
      seriesContext: options.seriesContext || '',
      loreText: buildLorePromptContext(),
    });
    const g = await runGeminiJson({
      prompt,
      temperature: 0.65,
      apiKey: options.apiKey,
      model: options.model,
      onStatus: options.onStatus,
    });
    const kit = normalizeReleaseKit(g.json, ep, {
      offline: false,
      modelUsed: g.modelUsed,
      fellBack: g.fellBack,
    });
    if (ep.id) saveEpisodeReleaseKit(ep.id, kit);
    return kit;
  } catch (err) {
    const localKit = buildReleaseKitLocal(ep, {
      fallbackReason: err?.message || 'Cloud sibuk — memakai generator lokal deterministik (0 kuota).',
    });
    if (ep.id) saveEpisodeReleaseKit(ep.id, localKit);
    return localKit;
  }
}

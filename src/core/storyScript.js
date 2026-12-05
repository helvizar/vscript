// VScript v1.8.0 - 2-Character Bedtime Story helpers (Live Studio).
//   generateLocalStory()   0-quota outline + starter script from a premise, trope and character names
//   buildStoryPrompt()     prompt for the Gemini call and for Copy Prompt (0 Quota) in a free web chat
//   normalizeStoryJson()   AI or pasted JSON -> { title, outline, script } (cleaned, speaker lines only)
//   storyStats()           words (tags excluded), estimated minutes, per-speaker line counts
//   storyToEpisode()       minimal episode for the Recording Studio (TeleprompterModal)
// Dio canon is enforced in the prompt and by the same text safety net as short-form scripts:
// no singing or humming, no ear jewelry talk, no stiff "tidak", no em dashes, no banned poetic words.

import { countSpokenWords, normalizeBlock } from './schema.js';
import { cleanShortText } from './shortForm.js';
import { parseLooseJson } from './releaseText.js';
import { STORY_WPM } from './liveStudio.js';
import { cleanSpeakerName, collectSpeakers, isSpeakerName, parseSpeakerLine } from './speakers.js';

const PRONOUNS = {
  'aku - kamu': { me: 'aku', you: 'kamu' },
  'gue - lu': { me: 'gue', you: 'lu' },
  'saya - kamu': { me: 'saya', you: 'kamu' },
};
const pron = (register) => PRONOUNS[register] || PRONOUNS['aku - kamu'];

// Where the story happens and how it feels, per trope. {me} / {you} are filled from the pronoun register.
const FLAVOR = {
  Comfort: {
    place: 'sebuah kamar yang lampunya sudah diredupkan, hujan tipis di luar jendela',
    spark: 'hari yang panjang dan {you} capek banget',
    turn: 'ada hal kecil yang bikin {you} akhirnya bisa tarik napas dalam',
  },
  'Boyfriend POV': {
    place: 'sofa ruang tengah, selimut dibagi dua, TV dibiarkan mati',
    spark: '{you} pulang telat dan {me} nungguin dari tadi',
    turn: 'ada satu pengakuan kecil yang selama ini {me} simpan',
  },
  'Slice of Life': {
    place: 'warung kopi kecil di pinggir jalan, jam sudah lewat tengah malam',
    spark: 'dua orang yang kebetulan ngobrol karena hujan belum reda',
    turn: 'obrolan ringan itu pelan-pelan jadi sesuatu yang hangat',
  },
  'Militer / Action': {
    place: 'pos jaga yang sepi sebelum subuh, radio berdesis pelan',
    spark: 'misi hari itu baru selesai dan semua orang akhirnya bisa duduk',
    turn: 'ada satu hal yang tadi ga sempat {me} bilang waktu situasi lagi tegang',
  },
  'Yandere / Possessive': {
    place: 'apartemen yang pintunya sudah dikunci dua kali, lampu meja menyala kuning',
    spark: '{you} bilang mau keluar sebentar, dan {me} ga rela',
    turn: '{me} akhirnya mengaku kenapa {me} ga mau {you} jauh-jauh',
  },
};

const clean = (t) => cleanShortText(t);
const fill = (t, p) => t.replaceAll('{me}', p.me).replaceAll('{you}', p.you);
const L = (name, text) => `[${name}]: ${text}`;

function outlineText({ title, names, premise, trope, minutes, p }) {
  const pct = [0.1, 0.2, 0.25, 0.25, 0.12, 0.08];
  const labels = ['Pembuka suasana', 'Pertemuan dua karakter', 'Masalah / inti cerita', 'Saling menenangkan', 'Titik tenang', 'Penutup dan selamat tidur'];
  const notes = [
    'Dio membuka pelan, kasih tahu tempat dan suasana. Ambience tipis.',
    `${names[0]} dan ${names[1]} saling menyapa. Tunjukkan beda suara dan karakter mereka.`,
    `Inti cerita: ${premise || 'satu masalah kecil yang terasa besar malam ini'}.`,
    'Dialog pelan, banyak jeda. Cukup satu pengakuan, jangan terburu-buru.',
    'Semua melambat. Kalimat pendek, napas panjang.',
    `Ucapan selamat tidur dari ${names[0]}. Tutup dengan tenang, tanpa nyanyi atau humming.`,
  ];
  let t = 0;
  const rows = labels.map((label, i) => {
    const start = t;
    t += Math.max(1, Math.round(minutes * pct[i]));
    return `${i + 1}. ${label} (menit ${start}-${Math.min(minutes, t)}): ${notes[i]}`;
  });
  return [`OUTLINE: ${title}`, `Trope: ${trope} · Register: ${p.me} - ${p.you} · Target ${minutes} menit (~${(minutes * STORY_WPM).toLocaleString('id-ID')} kata di ${STORY_WPM} WPM)`, `Karakter: ${names.join(', ')}`, '', ...rows].join('\n');
}

/**
 * 0-quota starter. Returns { title, outline, script }. The script is a short starter (about 250 words):
 * expand each beat with the outline, or press the AI button for a full-length draft.
 */
export function generateLocalStory({ characters = ['DIO', 'JULIAN'], premise = '', trope = 'Comfort', register = 'aku - kamu', minutes = 20 } = {}) {
  const names = characters.map(cleanSpeakerName).filter(isSpeakerName);
  while (names.length < 2) names.push(names.length ? 'JULIAN' : 'DIO');
  const [A, B, C] = names;
  const p = pron(register);
  const f = FLAVOR[trope] || FLAVOR.Comfort;
  const idea = premise.trim().replace(/\s+/g, ' ');
  const title = idea ? `Bedtime Story: ${idea.length > 48 ? `${idea.slice(0, 48).trimEnd()}...` : idea}` : `Bedtime Story: ${trope}`;

  const lines = [
    '[SFX: hujan tipis di jendela]',
    L(A, `[SOFT] Malam ini ceritanya mulai di ${fill(f.place, p)}.`),
    L(A, `Intinya, ${fill(f.spark, p)}. [PAUSE 1.5s] Pelan-pelan aja ya, ${p.me} ceritain dari awal.`),
    '',
    L(B, '[WARM] Eh, belum tidur juga? Duduk sini, jangan berdiri terus.'),
    L(A, `[LOW VOICE] Ga bisa tidur. Kepala ${p.me} masih rame. [PAUSE 2s]`),
    L(B, `Soal apa? Cerita aja. Ga ada yang buru-buru malam ini.`),
    '',
    L(A, idea ? `[SOFT] Sebenarnya ${idea}. [PAUSE 1.5s] Kedengarannya sepele, tapi ${p.me} kepikiran terus.` : `[SOFT] Sebenarnya cuma satu hal kecil. [PAUSE 1.5s] Tapi ${p.me} kepikiran terus.`),
    L(B, '[WARM] Ga sepele kok. Kalau kepikiran terus, berarti itu penting buat kamu. [PAUSE 2s]'),
    ...(C ? ['', L(C, '[SOFT] Maaf nyela, aku cuma mau bilang. Kalian berdua ga sendirian malam ini.')] : []),
    '',
    L(A, `Terus ${fill(f.turn, p)}. [PAUSE 2s] Dan itu cukup.`),
    L(B, '[WHISPER] Nah, gitu. Tarik napas dulu. Satu. [PAUSE 3s] Dua. [PAUSE 3s]'),
    L(A, `[WHISPER] Makasih ya. ${p.me[0].toUpperCase()}${p.me.slice(1)} ngerasa lebih ringan sekarang. [PAUSE 2s]`),
    '',
    L(B, '[LOW VOICE] Udah, tidur. Besok kita lanjut lagi. [PAUSE 3s]'),
    L(A, `[WHISPER] Selamat tidur. [PAUSE 2s] ${p.me[0].toUpperCase()}${p.me.slice(1)} di sini sampai kamu tidur. [SFX: hujan makin pelan]`),
  ];

  return { title, outline: clean(outlineText({ title, names: [A, B], premise: idea, trope, minutes, p })), script: lines.map((l) => (l.startsWith('[SFX') || !l ? l : clean(l))).join('\n') };
}

/** Prompt for Gemini (and Copy Prompt). Returns ONE JSON object: { title, outline, script }. */
export function buildStoryPrompt({ characters = ['DIO', 'JULIAN'], premise = '', trope = 'Comfort', register = 'aku - kamu', minutes = 20, loreText = '', includeSystem = false } = {}) {
  const names = characters.map(cleanSpeakerName).filter(isSpeakerName);
  const p = pron(register);
  const target = Math.round(minutes * STORY_WPM);
  return `${includeSystem ? 'You are the story writer for Dio Vesper (@diovesper), a voice-acted Indonesian M4F ASMR roleplay channel. Reply with ONLY valid JSON.\n\n' : ''}Write ONE bedtime story for a live stream: a calm ${minutes}-minute reading with ${names.length} characters.

CHARACTERS (speaker tags, exactly as written): ${names.map((n) => `[${n}]`).join(', ')}
TROPE: ${trope}
PREMISE: ${premise.trim() || '(none given, invent a small, warm premise that fits the trope)'}
LENGTH: about ${target.toLocaleString('en-US')} spoken words (${minutes} minutes at ${STORY_WPM} WPM). Do not go under 70% of that.

Return JSON exactly in this shape:
{
  "title": string,    // short working title
  "outline": string,  // 6-beat outline in Indonesian with minute ranges, one beat per line
  "script": string    // the full story, one line per turn, lines separated by \\n
}

SCRIPT FORMAT (strict):
- Every spoken line starts with the speaker tag and a colon: [${names[0]}]: dialogue. Use only these tags: ${names.map((n) => `[${n}]`).join(' ')}.
- Direction cues go inside the line and are never spoken: vocal registers [WARM] [SOFT] [WHISPER] [DEEP] [LOW VOICE], pauses like [PAUSE 2s], and [SFX: description] on their own line.
- Blank line between scenes. Slow bedtime pacing, short sentences, plenty of [PAUSE] marks.

STYLE RULES (strict):
- Natural casual Indonesian. Pronouns: ${p.me} - ${p.you}.
- Never write the stiff word "tidak" (use "ga" or "ngga"). No poetic or old-fashioned words (kalut, topang, sendu, rengkuh, nestapa, sembilu, pilu, aksara, larat).
- ZERO em-dashes or en-dashes anywhere. Use commas and periods.
- Dio NEVER sings, hums or mentions singing. Never mention ear jewelry or earrings. No tears-related triggers that contradict canon.
- End calm: the last lines are a soft goodnight.

CANON (never contradict):
${loreText || '(none)'}`;
}

/** Cleans the script text: keeps cues and tags, fixes stiff / banned words and dashes, trims blank-line runs. */
export function cleanStoryScript(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => (line.trim() ? (line.trim().startsWith('[SFX') && !parseSpeakerLine(line) ? line.trim() : clean(line)) : ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** AI or pasted JSON -> { title, outline, script }. Accepts script as text or as [{ speaker, text }]. */
export function normalizeStoryJson(input) {
  const j = parseLooseJson(input);
  let script = j.script;
  if (Array.isArray(script)) {
    script = script
      .map((x) => (typeof x === 'string' ? x : x && x.text ? `[${cleanSpeakerName(x.speaker || x.character || '')}]: ${x.text}` : ''))
      .filter(Boolean)
      .join('\n');
  }
  const outline = Array.isArray(j.outline) ? j.outline.join('\n') : j.outline;
  return { title: clean(j.title).replace(/\s+/g, ' ').slice(0, 120), outline: clean(outline), script: cleanStoryScript(script) };
}

/** { words (tags and cues excluded), minutes at STORY_WPM, speakers: [{ name, lines }], untagged } */
export function storyStats(script) {
  const words = countSpokenWords(script);
  const speakers = collectSpeakers(script);
  const untagged = String(script || '')
    .split('\n')
    .filter((l) => l.trim() && !parseSpeakerLine(l) && !/^\s*\[[^\]]*\]\s*$/.test(l)).length;
  return { words, minutes: words / STORY_WPM, speakers, untagged };
}

/** Minimal episode for TeleprompterModal: one core block holding the whole story. */
export function storyToEpisode(session) {
  const title = `Bedtime Story: ${session.title}`;
  return {
    id: `live-story-${session.id}`,
    title,
    blocks: [normalizeBlock({ id: 'story_1', act: 1, actTitle: 'Bedtime Story', title: 'Bedtime Story', text: session.story.script || '', register: 'SOFT', kind: 'core' })],
    phases: [],
  };
}

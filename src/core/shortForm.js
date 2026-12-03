// VScript v1.6.0 - TikTok & IG Studio engine. Pure: no storage, no network.
//   4 modes: pov (Mini POV & Banter Receh), reply (Skit Balas Komentar), sound (Hook Pendamping Sound Trend),
//            teaser (Teaser Cliffhanger YouTube)
//   generateLocalShort()   0-quota templates
//   buildShortPrompt()     one prompt for Gemini or the Manual AI Bridge
//   normalizeShortJson()   AI/pasted JSON -> clean output card
//   pullCliffhanger()      high-tension excerpt from Act 1 or Act 4 of an episode
//   estimateShort()        spoken words + seconds for the 9:16 duration meter
// Output rules: casual Indonesian (aku-kamu or gue-lu), no stiff "tidak", no banned poetic words, no em-dashes.

import { countSpokenWords, pauseFromText, normalizeBlock } from './schema.js';
import { cleanHashtags, parseLooseJson } from './releaseText.js';
import { flagSegments } from './scriptStructurer.js';
import { safetyNet } from './scriptDoctor.js';
import { isInCut } from './retentionEngine.js';
import { isTitleLine, parsePhaseHeader } from './phaseParser.js';

export const SHORT_MODES = Object.freeze([
  { id: 'pov', label: 'Mini POV & Banter Receh', range: '15-30s', min: 15, max: 30, blurb: 'Playful, comment-baiting 2 AM, jealousy, food and overprotective scenes.' },
  { id: 'reply', label: 'Skit Balas Komentar', range: '15-30s', min: 15, max: 30, blurb: 'Paste a viewer comment, get an in-character Dio reply skit.' },
  { id: 'sound', label: 'Hook Pendamping Sound Trend', range: '15-20s', min: 15, max: 20, blurb: 'Punchy opener and fast punchline for trending audio or a 2D waiting loop.' },
  { id: 'teaser', label: 'Teaser Cliffhanger YouTube', range: '45-60s', min: 45, max: 60, blurb: 'A 115-130 word cliffhanger that never spoils the Act 5 resolution.' },
]);

export const SHORT_WPM = 140; // casual short-form pace; [PAUSE] time is added on top
export const TEASER_WORDS = Object.freeze([115, 130]);
export const SHORT_REGISTERS = Object.freeze(['aku - kamu', 'gue - lu']);
export const REPLY_TONES = Object.freeze([
  { id: 'teasing', label: 'Teasing' },
  { id: 'sweet', label: 'Sweet' },
  { id: 'flustered', label: 'Flustered' },
]);
export const POV_SCENES = Object.freeze([
  { id: 'awake', label: 'Jam 2 pagi masih melek', match: /2\s*am|jam\s*(2|dua)|begadang|melek|insomnia/i },
  { id: 'jealous', label: 'Cemburu halus', match: /cemburu|jealous|posesif/i },
  { id: 'food', label: 'Debat makanan', match: /makan|food|bubur|bakso|nasi|mie|kopi|debat/i },
  { id: 'protect', label: 'Overprotective', match: /overprotective|hujan|motor|pulang|jaket|khawatir/i },
]);
export const SOUND_STYLES = Object.freeze([
  { id: 'checkin', label: 'Check-in manis' },
  { id: 'loop', label: 'Loop animasi 2D' },
  { id: 'punch', label: 'Punchline receh' },
]);

export const modeOf = (id) => SHORT_MODES.find((m) => m.id === id) || SHORT_MODES[0];
const pron = (register) => (/gue|lu|lo/i.test(register) ? { me: 'gue', you: 'lu' } : { me: 'aku', you: 'kamu' });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------------------
// Measuring
// ---------------------------------------------------------------------------

/** { words, pause, seconds }. Cues, vocal tags and (stage directions) are not spoken, so they add no words. */
export function estimateShort(text) {
  const words = countSpokenWords(text);
  const pause = pauseFromText(text);
  return { words, pause, seconds: Math.round((words / SHORT_WPM) * 60 + pause) };
}

/** 'short' | 'ok' | 'long' against the mode's target window (empty text counts as 'short'). */
export function durationStatus(seconds, mode) {
  const m = modeOf(mode);
  return seconds < m.min ? 'short' : seconds > m.max ? 'long' : 'ok';
}

// ---------------------------------------------------------------------------
// Cleaning and checks
// ---------------------------------------------------------------------------

/** No em or en dashes, no stiff "tidak", no banned poetic words. Cues stay untouched. */
export function cleanShortText(text, { formal = false } = {}) {
  const dashed = String(text || '').replace(/\s*[\u2014\u2013]\s*/g, ', ');
  return safetyNet(dashed, { formal }).text.replace(/[ \t]+\n/g, '\n').trim();
}

export function cleanShort(out, { mode = 'pov' } = {}) {
  const o = out && typeof out === 'object' ? out : {};
  const hook = cleanShortText(o.hook).replace(/\s+/g, ' ');
  return {
    hook: hook.split(' ').length > 12 ? hook.split(' ').slice(0, 12).join(' ') : hook,
    body: cleanShortText(o.body),
    caption: cleanShortText(o.caption),
    hashtags: cleanHashtags(o.hashtags),
    pinned: cleanShortText(o.pinned ?? o.pinnedComment),
    mode,
  };
}

const SING_RE = /\b(?:me|ber)?nyanyi\w*|\b(?:sing|sings|singing)\b|\bdendang\w*|\bmenyenandung\w*/i;
const EAR_RE = /\b(dangling|hoops?|anting|earrings?)\b/i;

/** Plain-English warnings for the Output Card. [] when clean. */
export function checkShort(out, mode) {
  const w = [];
  const all = [out.hook, out.body, out.caption, out.pinned].join('\n');
  const flags = flagSegments(all).filter((s) => s.kind);
  if (flags.some((f) => f.kind === 'stiff')) w.push('Stiff "tidak" found. Use "ga" or "ngga".');
  if (flags.some((f) => f.kind === 'banned')) w.push('Banned poetic word found. Use an everyday word.');
  if (/[\u2014\u2013]/.test(all)) w.push('Em-dash found. Use a comma or a period.');
  if (SING_RE.test(all)) w.push('Canon: Dio never sings. Remove the singing line.');
  if (EAR_RE.test(all)) w.push('Canon: Dio wears one tiny black dot stud only. Remove ear jewelry talk.');
  if (out.hook && out.hook.split(/\s+/).length > 8) w.push('Hook is long. 8 words or fewer reads best in 3 seconds.');
  const est = estimateShort(out.body);
  if (mode === 'teaser' && out.body && (est.words < TEASER_WORDS[0] || est.words > TEASER_WORDS[1])) w.push(`Teaser has ${est.words} spoken words. Target is ${TEASER_WORDS[0]}-${TEASER_WORDS[1]}.`);
  return w;
}

// ---------------------------------------------------------------------------
// Cliffhanger pull + fit (Mode D)
// ---------------------------------------------------------------------------

const NOTE_RE = /\(\s*(?:catatan\s*editing|editing\s*note|efek\s*eq)[^)]*\)/gi;

function cleanLines(text) {
  return String(text || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(NOTE_RE, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l, i) => l && !parsePhaseHeader(l) && !(i === 0 && isTitleLine(l)));
}

const sentencesOf = (line) => line.match(/[^.!?…]+(?:[.!?…]+["')”’]*|$)\s*/g)?.map((s) => s.trim()).filter(Boolean) || [line];

/**
 * Fits a script excerpt into 115-130 spoken words by keeping the LAST (most tense) stretch and adding a short
 * closing hook. Returns { text, words, inRange, trimmed }.
 */
export function fitCliffhanger(text, { register = 'aku - kamu', min = TEASER_WORDS[0], max = TEASER_WORDS[1] } = {}) {
  const { you } = pron(register);
  const closing = `[PAUSE 2s]\n[LOW VOICE]\nDan setelah itu... [PAUSE 1.5s] ${you} harus dengar sendiri di YouTube @diovesper.`;
  const closeWords = countSpokenWords(closing);
  // Idempotent: a closing hook added by an earlier fit is dropped first (with the cue-only lines in front of it).
  const lines = cleanLines(text).filter((l) => !/^dan setelah itu\.\.\./i.test(l));
  while (lines.length && /^(\s*\[[^\]]*\]\s*)+$/.test(lines[lines.length - 1])) lines.pop();
  const units = lines.flatMap((l) => (countSpokenWords(l) > 40 ? sentencesOf(l) : [l]));
  const picked = [];
  let words = 0;
  for (let i = units.length - 1; i >= 0; i--) {
    const w = countSpokenWords(units[i]);
    if (words + w + closeWords > max) {
      if (words + closeWords >= min) break;
      continue; // a unit that is too long is skipped, a shorter earlier one may still fit
    }
    picked.unshift(units[i]);
    words += w;
    if (words + closeWords >= min && i > 0 && words + closeWords + countSpokenWords(units[i - 1]) > max) break;
  }
  const body = `${picked.join('\n')}\n${closing}`.trim();
  const total = countSpokenWords(body);
  return { text: body, words: total, inRange: total >= min && total <= max, trimmed: units.length > picked.length };
}

/** High-tension excerpt of Act 1 or Act 4: { text, act, words } or null when that Act has no text. */
export function pullCliffhanger(episode, act = 4) {
  const blocks = (episode?.blocks || []).filter((b) => isInCut(b) && b.act === act);
  const raw = blocks.map((b) => b.text).join('\n').trim();
  if (!raw) return null;
  return { text: raw, act, words: countSpokenWords(raw) };
}

// ---------------------------------------------------------------------------
// Local templates (0 quota)
// ---------------------------------------------------------------------------

const clip = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n).trimEnd()}...` : t;
};

function povScene(id, p) {
  const { me, you } = p;
  const Me = cap(me);
  const You = cap(you);
  const scenes = {
    awake: {
      hook: `Jam 2 pagi, ${you} masih melek?`,
      body: `[SFX: notifikasi HP pelan] [LOW VOICE]\n${You} kok masih melek? Ini udah jam dua pagi.\n[PAUSE 1s]\n[WARM]\nJangan bohong, ${me} tau kok. Pasti scroll HP dari tadi, kan?\n[PAUSE 1.5s]\n[SOFT]\nSini. Taruh HP-nya dulu. ${Me} temenin sampai ${you} ngantuk, tapi besok ${you} harus tidur lebih awal. Janji?\n[PAUSE 2s]\n[WHISPER]\nYa udah, ${me} ga ke mana-mana. Tidur gih.`,
      caption: 'Ada yang jam segini masih melek juga? Ngaku di komentar. 🌙',
      hashtags: ['asmrindonesia', 'roleplayasmr', 'm4f', 'povindonesia', 'fyp'],
    },
    jealous: {
      hook: `Tadi yang anterin ${you} siapa?`,
      body: `[SFX: suara motor mati] [DEEP]\nTadi yang nganterin ${you} pulang itu siapa?\n[PAUSE 1s]\n[WARM]\nGa, ga, ${me} ga cemburu. Cuma nanya.\n[PAUSE 1.5s]\n[LOW VOICE]\nCuma nanya kenapa dia senyum-senyum ke ${you} lama banget.\n[PAUSE 2s]\n[SOFT]\nUdah, lupain. Besok ${me} yang anter ${you}. Pakai motor ${me}, helm-nya udah ${me} siapin.`,
      caption: 'Cemburunya Dio itu halus banget, tapi kerasa. Tim siapa nih? 🏍️',
      hashtags: ['asmrindonesia', 'roleplayasmr', 'm4f', 'cemburu', 'fyp'],
    },
    food: {
      hook: 'Bubur diaduk atau ga diaduk?',
      body: `[SFX: sendok beradu mangkuk] [WARM]\nOke, ${me} mau tanya serius. Bubur ayam itu diaduk atau ga diaduk?\n[PAUSE 1s]\n[DEEP]\nJawab yang jujur. Ini nentuin kita bisa lanjut atau ga.\n[PAUSE 1.5s]\n[SOFT]\nHah? ${You} tim diaduk? Serius?\n[PAUSE 1s]\n[WARM]\nYa udah, ${me} terima. Tapi sendoknya ${me} yang pegang, ya.`,
      caption: 'Debat abadi. Kamu tim diaduk atau ga diaduk? Jawab jujur. 🍚',
      hashtags: ['asmrindonesia', 'roleplayasmr', 'm4f', 'buburayam', 'fyp'],
    },
    protect: {
      hook: `Hujan gini, ${you} mau ke mana?`,
      body: `[SFX: hujan deras di jendela] [DEEP]\nMau ke mana? Hujannya deres gitu.\n[PAUSE 1s]\n[WARM]\n${Me} ga bilang ${you} ga boleh pergi. ${Me} cuma bilang, jaket dulu.\n[PAUSE 1.5s]\n[LOW VOICE]\nSini, ${me} pakein. Jangan ngeyel.\n[PAUSE 2s]\n[SOFT]\nKabarin ${me} kalau udah sampai. Kalau ga, ${me} nyusul pakai motor.`,
      caption: 'Kalau ada yang ngingetin bawa jaket tiap hujan, simpan orangnya. ☔',
      hashtags: ['asmrindonesia', 'roleplayasmr', 'm4f', 'overprotective', 'fyp'],
    },
  };
  return scenes[id] || scenes.awake;
}

function replyScene(tone, comment, p) {
  const { me, you } = p;
  const Me = cap(me);
  const You = cap(you);
  const c = clip(comment, 140) || 'komentar kamu';
  const tones = {
    teasing: `[SFX: notifikasi komentar] [WARM]\nAda yang komen nih. Katanya: "${c}"\n[PAUSE 1.5s]\n[LOW VOICE]\nHmm. ${You} yang ngetik ini, kan? ${Me} hafal gaya ketik ${you}.\n[PAUSE 1s]\n[WARM]\nLucu sih. Tapi jangan kira ${me} ga bakal bales.\n[PAUSE 2s]\n[SOFT]\nSiap-siap ya, ${me} bales langsung di sini.`,
    sweet: `[SFX: notifikasi komentar] [SOFT]\n${Me} baca komentar ${you} tadi: "${c}"\n[PAUSE 1.5s]\n[WARM]\nMakasih ya. Beneran, ${me} senyum-senyum sendiri bacanya.\n[PAUSE 2s]\n[WHISPER]\nKalau ${you} lagi capek hari ini, dengerin ${me} bentar. Cukup bentar aja.`,
    flustered: `[SFX: notifikasi komentar] [WARM]\nEh, ada komentar. "${c}"\n[PAUSE 1s]\n[SOFT]\n...Ini ${you} serius? Ngomong gitu di tempat umum?\n[PAUSE 1.5s]\n[LOW VOICE]\n${Me} ga salah tingkah. Telinga ${me} aja yang panas.\n[PAUSE 2s]\n[WARM]\nUdah, udah. Komentar berikutnya, tolong yang lebih sopan.`,
  };
  const hookWords = c.replace(/\.\.\.$/, '').split(" ").slice(0, 5).join(" ");
  return {
    hook: comment.trim() ? `Dio bales: "${hookWords}"` : 'Dio bales komentar kamu',
    body: tones[tone] || tones.teasing,
    caption: 'Balasan buat komentar kamu. Mau dibales juga? Tulis di kolom komentar. 💬',
    hashtags: ['asmrindonesia', 'roleplayasmr', 'm4f', 'balaskomentar', 'fyp'],
  };
}

function soundScene(style, p) {
  const { me, you } = p;
  const Me = cap(me);
  const You = cap(you);
  const styles = {
    checkin: { hook: `Udah makan belum, ${you}?`, body: `[WHISPER]\nHei, ${you}.\n[PAUSE 1s]\n[WARM]\nUdah makan belum? Jangan jawab "udah" kalau belum.\n[PAUSE 1.5s]\n[DEEP]\n${Me} serius. ${Me} ga suka kalau ${you} telat makan cuma gara-gara sibuk.\n[PAUSE 1s]\n[SOFT]\nSini. ${Me} temenin ${you} makan, pelan-pelan aja. Habis itu baru boleh sibuk lagi.` },
    loop: { hook: `${You} lihatin ${me} terus...`, body: `[SFX: napas pelan] [LOW VOICE]\nHmm? ${You} lihatin ${me} dari tadi.\n[PAUSE 1s]\n[WARM]\nKetahuan ya. ${Me} juga lihat ${you} kok.\n[PAUSE 1.5s]\n[DEEP]\nTerus kenapa? Mau ngomong sesuatu?\n[PAUSE 1s]\n[WARM]\nAtau ${you} cuma mau liatin ${me} terus sampai pagi?\n[PAUSE 1s]\n[SOFT]\nGa apa-apa. ${Me} tunggu. ${Me} ga ke mana-mana.` },
    punch: { hook: `Bedanya ${you} sama alarm ${me}`, body: `[SFX: tawa kecil] [WARM]\n${You} tau ga bedanya ${you} sama alarm ${me}?\n[PAUSE 1.5s]\n[DEEP]\nAlarm ${me} bisa ${me} matiin.\n[PAUSE 2s]\n[LOW VOICE]\n${You}... ga bisa.\n[PAUSE 1s]\n[SOFT]\nJadi ya udah, ${me} biarin ${you} tetap di pikiran ${me} sampai pagi.` },
  };
  const s = styles[style] || styles.checkin;
  return { ...s, caption: 'Pasang di sound yang lagi rame. Cocok buat yang butuh dipeluk lewat suara. 🎧', hashtags: ['asmrindonesia', 'roleplayasmr', 'm4f', 'soundtrend', 'fyp'] };
}

const TEASER_HOOKS = (you) => [`Ini bagian yang bikin deg-degan`, `Jangan skip, ini belum selesai`, `Sebelum ${you} tidur, dengerin ini`];

/**
 * input: { mode, register, topic, comment, tone, soundStyle, cliffhanger, promote, episodeTitle, seed }
 * Returns { hook, body, caption, hashtags, pinned, mode, source: 'local', note }.
 */
export function generateLocalShort(input = {}) {
  const { mode = 'pov', register = 'aku - kamu', topic = '', comment = '', tone = 'teasing', soundStyle = '', cliffhanger = '', promote = false, episodeTitle = '', seed = 0 } = input;
  const p = pron(register);
  let part;
  let note = '';
  if (mode === 'reply') part = replyScene(tone, comment, p);
  else if (mode === 'sound') part = soundScene(soundStyle || SOUND_STYLES[seed % SOUND_STYLES.length].id, p);
  else if (mode === 'teaser') {
    const fit = fitCliffhanger(cliffhanger, { register });
    if (!cliffhanger.trim()) note = 'No cliffhanger text yet. Pull one from the active episode or paste it above.';
    else if (!fit.inRange) note = `Only ${fit.words} spoken words available. Target is ${TEASER_WORDS[0]}-${TEASER_WORDS[1]}.`;
    const hooks = TEASER_HOOKS(p.you);
    part = {
      hook: hooks[seed % hooks.length],
      body: cliffhanger.trim() ? fit.text : '',
      caption: 'Potongan dari episode terbaru di YouTube @diovesper. Dengerin versi lengkapnya pakai headphone ya. 🎧',
      hashtags: ['asmrindonesia', 'roleplayasmr', 'm4f', 'asmrcerita', 'fyp'],
    };
  } else {
    const hit = POV_SCENES.find((s) => s.match.test(topic));
    part = povScene(hit ? hit.id : POV_SCENES[seed % POV_SCENES.length].id, p);
  }
  const yt = `Versi lengkapnya${episodeTitle ? ` ("${clip(episodeTitle, 60)}")` : ''} udah tayang di YouTube @diovesper. Pakai headphone biar lebih kena.`;
  const promoting = promote || mode === 'teaser';
  const pinned = promoting ? yt : `Kamu tim yang mana? Jawab di sini, nanti ${p.me} bales yang paling lucu.`;
  const caption = promote && mode !== 'teaser' ? `${part.caption} Versi lengkap ada di YouTube @diovesper.` : part.caption;
  return { ...cleanShort({ ...part, caption, pinned }, { mode }), source: 'local', note };
}

// ---------------------------------------------------------------------------
// AI prompt (Gemini or Manual AI Bridge) + JSON
// ---------------------------------------------------------------------------

const MODE_RULES = {
  pov: 'MODE: Mini POV & Banter Receh, 15-30 seconds (45-65 spoken words). A playful, relatable, comment-baiting scene aimed at ONE listener (catching them awake at 2 AM, subtle jealousy, food debate, sudden overprotective banter). End on a line that makes viewers comment.',
  reply: 'MODE: Skit Balas Komentar, 15-30 seconds (40-65 spoken words). Dio reads the viewer comment aloud (short quote) and answers in character. The reply must react to what the comment actually says.',
  sound: 'MODE: Hook Pendamping Sound Trend, 15-20 seconds (30-45 spoken words). A punchy opener plus a fast punchline that can be layered over trending TikTok audio or a 2D Dio animation waiting loop. The last line should loop back to the first.',
  teaser: `MODE: Teaser Cliffhanger YouTube, 45-60 seconds. Cut and polish the CLIFFHANGER TEXT into ${TEASER_WORDS[0]}-${TEASER_WORDS[1]} spoken words of high tension. Keep the original lines as much as possible. NEVER reveal or hint at the Act 5 resolution. Finish on an unresolved moment and send viewers to the full episode on YouTube @diovesper.`,
};

export function buildShortPrompt({ mode = 'pov', register = 'aku - kamu', topic = '', comment = '', tone = 'teasing', soundStyle = '', cliffhanger = '', promote = false, episodeTitle = '', loreText = '', includeSystem = false }) {
  const m = modeOf(mode);
  const p = pron(register);
  const input = [
    mode === 'pov' && topic.trim() && `SCENARIO IDEA: ${topic.trim()}`,
    mode === 'reply' && `VIEWER COMMENT:\n${comment.trim() || '(none pasted, invent a funny generic viewer comment)'}\nREPLY TONE: ${tone}`,
    mode === 'sound' && `${soundStyle ? `STYLE: ${soundStyle}\n` : ''}${topic.trim() ? `TREND / AUDIO NOTES: ${topic.trim()}` : ''}`.trim(),
    mode === 'teaser' && `CLIFFHANGER TEXT (from the episode${episodeTitle ? ` "${episodeTitle}"` : ''}):\n${String(cliffhanger || '').slice(0, 6000) || '(none pasted)'}`,
  ].filter(Boolean).join('\n\n');
  const cta = promote || mode === 'teaser';
  return `${includeSystem ? 'You are the short-form writer for Dio Vesper (@diovesper), a voice-acted Indonesian M4F ASMR roleplay channel. Reply with ONLY valid JSON.\n\n' : ''}Write ONE TikTok / Instagram Reels script.\n\n${MODE_RULES[m.id]}\n${input ? `\n${input}\n` : ''}
Return JSON exactly in this shape:
{
  "hook": string,          // 3-second on-screen text, 8 words or fewer, bold and curiosity-driven
  "body": string,          // the spoken script with cues on their own lines
  "caption": string,       // TikTok / Reels caption, natural casual Indonesian, 1-2 short sentences, at most 1-2 emoji
  "hashtags": [string],    // 3-5 hashtags, e.g. "#asmrindonesia"
  "pinnedComment": string  // ${cta ? 'call to action pointing viewers to the full episode on YouTube @diovesper' : 'a short comment-bait question for viewers'}
}

STYLE RULES (strict):
- Natural casual Indonesian. Pronouns: ${p.me} - ${p.you}. Dio talks to ONE listener.
- Never write the stiff word "tidak" (use "ga" or "ngga"). No poetic or old-fashioned words (kalut, topang, sendu, rengkuh, nestapa, sembilu, pilu, aksara, larat).
- ZERO em-dashes or en-dashes anywhere. Use commas and periods.
- Direction cues go in square brackets on their own line, never spoken: vocal registers [DEEP] [WARM] [WHISPER] [SOFT] [LOW VOICE], pauses like [PAUSE 1.5s], and [SFX: english or indonesian description].
- Dio NEVER sings, hums or mentions singing. Never mention ear jewelry.
- Caption and pinned comment: no em-dashes, no crowd words (guys, semua, kalian).

CANON (never contradict):
${loreText || '(none)'}`;
}

/** AI or pasted JSON (object or text) -> output card fields. Throws a readable Error for text that is not JSON. */
export function normalizeShortJson(input, { mode = 'pov' } = {}) {
  const j = parseLooseJson(input);
  return cleanShort({ hook: j.hook, body: j.body, caption: j.caption, hashtags: j.hashtags, pinned: j.pinnedComment ?? j.pinned }, { mode });
}

// ---------------------------------------------------------------------------
// Send to Recording Studio
// ---------------------------------------------------------------------------

/** Minimal episode for TeleprompterModal: one core block holding the short script. */
export function shortToEpisode(out) {
  const title = `TikTok & IG: ${out.hook || 'Short-form script'}`;
  return {
    id: 'short-form',
    title,
    blocks: [normalizeBlock({ id: 'short_1', act: 1, actTitle: 'Short-form', title: out.hook || 'Short-form', text: out.body || '', register: 'NORMAL', kind: 'core' })],
    phases: [],
  };
}

export const emptyShortDraft = () => ({
  mode: 'pov',
  register: 'aku - kamu',
  topic: '',
  comment: '',
  tone: 'teasing',
  soundStyle: '',
  cliffhanger: '',
  cliffAct: 4,
  promote: false,
  seed: 0,
  out: { hook: '', body: '', caption: '', hashtags: '', pinned: '' },
  source: '',
  modelUsed: '',
});

export function normalizeShortDraft(d) {
  const x = d && typeof d === 'object' ? d : {};
  const base = emptyShortDraft();
  const o = x.out && typeof x.out === 'object' ? x.out : {};
  const s = (v, f = '') => (typeof v === 'string' ? v : f);
  return {
    mode: SHORT_MODES.some((m) => m.id === x.mode) ? x.mode : base.mode,
    register: SHORT_REGISTERS.includes(x.register) ? x.register : base.register,
    topic: s(x.topic),
    comment: s(x.comment),
    tone: REPLY_TONES.some((t) => t.id === x.tone) ? x.tone : base.tone,
    soundStyle: s(x.soundStyle),
    cliffhanger: s(x.cliffhanger),
    cliffAct: x.cliffAct === 1 ? 1 : 4,
    promote: x.promote === true,
    seed: Number.isFinite(Number(x.seed)) ? Math.max(0, Math.floor(Number(x.seed))) : 0,
    out: { hook: s(o.hook), body: s(o.body), caption: s(o.caption), hashtags: s(o.hashtags), pinned: s(o.pinned) },
    source: s(x.source),
    modelUsed: s(x.modelUsed),
  };
}

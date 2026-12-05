// VScript v1.9.0 - True WPM Calibrator. 100% client-side: reads only the DURATION of a local audio file through an HTML5
// <audio> element. Nothing is uploaded, no API quota is used.

export const WPM_AUDIO_EXTENSIONS = Object.freeze(['mp3', 'wav', 'm4a', 'ogg']);
export const WPM_ACCEPT = '.mp3,.wav,.m4a,.ogg,audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/ogg';
export const MIN_WPM = 40;
export const MAX_WPM = 260;

export const isSupportedAudio = (file) => {
  const ext = String(file?.name || '').split('.').pop().toLowerCase();
  return WPM_AUDIO_EXTENSIONS.includes(ext);
};

/** Words per minute over the whole recording, pauses and breaths included: words / (seconds / 60). 0 when it cannot be computed. */
export const truePace = (words, seconds) => (words > 0 && seconds > 0 ? Math.round(words / (seconds / 60)) : 0);

/**
 * The runtime estimate everywhere in VScript is "words / WPM + scripted [PAUSE] seconds". To make the estimate land exactly on the
 * real audio length, the pace that is applied is the speaking pace WITHOUT the scripted pauses. With no [PAUSE] tags it equals truePace().
 */
export function applicablePace(words, seconds, pauseSeconds = 0) {
  const speaking = seconds - Math.max(0, pauseSeconds);
  return speaking > 0 ? truePace(words, speaking) : 0;
}

export const clampWpm = (n) => Math.min(MAX_WPM, Math.max(MIN_WPM, Math.round(Number(n)) || 0));

/** "11:20", or "1:02:05" from one hour. */
export function fmtDuration(sec) {
  const s = Math.round(Math.max(0, Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/** Plain-English sanity note for a pace, or '' when it looks normal for slow ASMR narration (about 70-190 WPM). */
export function paceWarning(wpm) {
  if (!wpm) return '';
  if (wpm < 70) return 'This is very slow. Check that the audio is the full voice-over of this script, not a longer file.';
  if (wpm > 190) return 'This is very fast. Check that the audio matches this script and is not a shorter clip.';
  return '';
}

/** Duration in seconds of a local audio File. Rejects with a readable Error. The object URL is always released. */
export function readAudioDuration(file, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    let done = false;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      fn(value);
    };
    const timer = setTimeout(() => finish(reject, new Error('Reading the audio took too long. Try a .mp3 or .wav export.')), timeoutMs);
    audio.onerror = () => finish(reject, new Error('This browser cannot read that audio file. Export it as .mp3 or .wav and try again.'));
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) return finish(resolve, audio.duration);
      // Some files report Infinity until the browser seeks to the end.
      audio.ontimeupdate = () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) finish(resolve, audio.duration);
      };
      audio.currentTime = 1e101;
      return undefined;
    };
    audio.src = url;
  });
}

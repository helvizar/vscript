// VScript - Series Continuity Injection (pure, no network, no storage).
// Builds the Bahasa Indonesia context block that AI Auto Structure, Manual AI Bridge and
// AI Suggest Expansion add to their prompts, so a sequel keeps plot and relationship continuity.
//
// An episode belongs to a Series when episode.continuityPresetId matches a continuity preset.
// episode.seriesRecap holds that episode's recap / relationship status note.
// "Prior episodes" = episodes of the same Series created before this one (oldest first, last 3 used).

const MAX_PRIOR = 3;
const MAX_RECAP_CHARS = 700;

/** The preset block (moved here from SeriesTab so every prompt builder shares one format). */
export function buildContinuityContext(p) {
  const lines = [`Kontinuitas seri: ${p.seriesName || '(tanpa nama)'}`];
  if (p.universeSetting) lines.push(`Latar semesta: ${p.universeSetting}`);
  if (p.pillar) lines.push(`Pilar konten: ${p.pillar}`);
  lines.push(`Kata ganti: ${p.pronounRegister}`);
  if (p.previousEvents?.length) {
    lines.push('Kejadian di bagian sebelumnya (wajib dianggap canon):');
    p.previousEvents.forEach((e) => lines.push(`- ${e}`));
  }
  if (p.activeNotes) lines.push(`Catatan aktif: ${p.activeNotes}`);
  return lines.join('\n');
}

/** Episodes of the same series that come before `episode`, oldest first. */
export function priorSeriesEpisodes(episode, episodes) {
  if (!episode?.continuityPresetId) return [];
  const same = (episodes || [])
    .filter((e) => e.continuityPresetId === episode.continuityPresetId)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const idx = same.findIndex((e) => e.id === episode.id);
  return idx === -1 ? same.filter((e) => e.id !== episode.id) : same.slice(0, idx);
}

/**
 * Context text for prompts, or '' when the episode has no Series (or the Series has nothing to say).
 * Never includes the current episode's own recap.
 */
export function buildSeriesContext(episode, episodes, presets) {
  if (!episode?.continuityPresetId) return '';
  const preset = (presets || []).find((p) => p.id === episode.continuityPresetId);
  const priors = priorSeriesEpisodes(episode, episodes).filter((e) => e.seriesRecap);
  if (!preset && !priors.length) return '';

  const parts = [];
  if (preset) parts.push(buildContinuityContext(preset));
  if (priors.length) {
    const shown = priors.slice(-MAX_PRIOR);
    parts.push('Rekap episode sebelumnya (urut dari yang lama, wajib dianggap canon):');
    shown.forEach((e, i) => {
      const n = priors.length - shown.length + i + 1;
      parts.push(`Episode ${n}${e.title ? ` "${e.title}"` : ''}: ${e.seriesRecap.slice(0, MAX_RECAP_CHARS)}`);
    });
  }
  return parts.join('\n');
}

/** Prompt block. Empty string when there is no context, so callers can append it unconditionally. */
export const seriesPromptBlock = (context) =>
  context && context.trim()
    ? `\nSERIES CONTINUITY (this episode is a sequel. Keep plot, promises and relationship status consistent with it. Do not contradict it, do not retell it):\n${context.trim()}\n`
    : '';

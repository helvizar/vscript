// VScript v1.6.0 - Export Episode (.md / .txt) and Copy for Notion. Pure text building plus one small download helper.
// Bundle: title, status, clean voiceover script, Notion properties, SFX / EQ sheet, 7-block YouTube description.

import { EPISODE_STATUS_LABELS, PHASE_DEFINITIONS, pipelineLabel, normalizeProductionSheet, phasesFromBlocks } from './schema.js';
import { composeDescription, timestampText } from './releaseText.js';
import { isTitleLine, parsePhaseHeader } from './phaseParser.js';
import { calcRuntime, formatDuration, isInCut } from './retentionEngine.js';
import { stripSpeakerTags } from './speakers.js';

const fmtPause = (n) => String(Math.round(n * 10) / 10).replace(/\.0$/, '');
const clean = (s) => String(s || '').replace(/<\/?[a-z][^<>]*>/gi, '').trim();

/** Clean voiceover: spoken lines plus [PAUSE Xs]. No headers, no editing notes, no SFX (those live in the sheet). */
function voiceover(episode) {
  const phases = phasesFromBlocks(episode.blocks, episode.phases);
  return phases.map((p, i) => {
    const rows = p.lines
      .filter((l) => l.kind !== 'expansion' || l.isEnabled !== false)
      .map((l) => {
        const d = clean(l.dialog);
        const pause = l.pauseSeconds > 0 ? ` [PAUSE ${fmtPause(l.pauseSeconds)}s]` : '';
        return d ? `${d}${pause}` : pause.trim();
      })
      .filter(Boolean);
    return { act: i + 1, title: PHASE_DEFINITIONS[i].title, key: p.key, rows };
  });
}

/**
 * v1.7.0 Copy Clean VO Text: only the spoken Indonesian lines of the 5 Acts, for CapCut / DaVinci auto-caption.
 * Removes [SFX: ...], [PAUSE Xs], [DEEP] [WARM] [WHISPER] [SOFT] [LOW VOICE] and every other [bracket] cue,
 * (parenthetical stage directions), "(Catatan Editing: ...)" notes, HTML, the script title and FASE / ACT headers.
 * One line per spoken line, a blank line between Acts.
 */
export function buildCleanVoText(episode) {
  const acts = [];
  for (let act = 1; act <= 5; act++) {
    const text = (episode.blocks || []).filter((b) => isInCut(b) && b.act === act).map((b) => b.text).join('\n');
    const lines = stripSpeakerTags(String(text))
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?[a-z][^<>]*>/gi, '')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\([^)]*\)/g, ' ')
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter((l) => l && !parsePhaseHeader(l) && !isTitleLine(l) && /[\p{L}\p{N}]/u.test(l));
    if (lines.length) acts.push(lines.join('\n'));
  }
  return acts.join('\n\n');
}

/** EQ / mix rows and SFX checklist of the Production Sheet as plain Markdown bullets. */
function sheetText(episode) {
  const sheet = normalizeProductionSheet(episode.productionSheet);
  const mix = PHASE_DEFINITIONS.map((d, i) => {
    const m = sheet.phases.find((x) => x.key === d.key);
    return m && (m.eq || m.ambience) ? `- Act ${i + 1} · EQ / mix: ${m.eq || '-'} · Ambience: ${m.ambience || '-'}` : '';
  }).filter(Boolean);
  const ready = sheet.sfx.filter((r) => r.downloaded).length;
  const sfx = sheet.sfx.map((r) => {
    const act = PHASE_DEFINITIONS.findIndex((d) => d.key === r.phaseKey) + 1;
    return `- [${r.downloaded ? 'x' : ' '}] Act ${act} · ${r.cue.replace(/^SFX:\s*/i, '')}${r.keyword ? ` -> ${r.keyword}` : ''}`;
  });
  return [mix.length ? mix.join('\n') : '', sfx.length ? `SFX ready: ${ready}/${sheet.sfx.length}\n${sfx.join('\n')}` : '(no SFX rows)'].filter(Boolean).join('\n\n');
}

/**
 * v1.6.0 Copy for Notion: one Markdown block with Episode Title, Production Status, Series / Universe Preset,
 * Pronoun Register, Total Words, Estimated Runtime, Auto-Chapters and the SFX / EQ Production Sheet.
 * presets = continuity presets from storage (used to turn continuityPresetId into a name).
 */
export function buildNotionMarkdown(episode, presets = []) {
  const cut = (episode.blocks || []).filter(isInCut);
  const words = cut.reduce((n, b) => n + (b.words || 0), 0);
  const runtime = calcRuntime(episode.blocks || []).totalSeconds;
  const preset = presets.find((p) => p.id === episode.continuityPresetId);
  const props = [
    ['Production Status', pipelineLabel(episode.pipelineStep ?? 0)],
    ['Series / Universe Preset', preset ? [preset.seriesName, preset.universeSetting].filter(Boolean).join(' / ') || 'Unnamed preset' : 'None'],
    ['Pronoun Register', episode.pronounRegister],
    ['Total Words', words.toLocaleString('en-US')],
    ['Estimated Runtime', formatDuration(runtime)],
  ];
  return [
    `# ${episode.title || 'Untitled episode'}`,
    props.map(([k, v]) => `- **${k}:** ${v}`).join('\n'),
    `## Auto-Chapters\n${timestampText(episode.blocks)}`,
    `## SFX & EQ Production Sheet\n${sheetText(episode)}`,
  ].join('\n\n') + '\n';
}

/** format: 'md' | 'txt'. */
export function buildEpisodeExport(episode, format = 'md') {
  const md = format === 'md';
  const h = (level, text) => (md ? `${'#'.repeat(level)} ${text}` : `${level === 1 ? text.toUpperCase() : text}\n${(level === 1 ? '=' : '-').repeat(Math.min(60, text.length))}`);
  const bullet = (t) => `- ${t}`;
  const out = [];
  const title = episode.title || 'Untitled episode';

  out.push(h(1, title));
  out.push(
    [
      `Status: ${EPISODE_STATUS_LABELS[episode.status] || episode.status}`,
      `Pronouns: ${episode.pronounRegister}`,
      `Exported: ${new Date().toLocaleString()}`,
    ]
      .map(bullet)
      .join('\n')
  );

  out.push(h(2, 'Voiceover script'));
  for (const p of voiceover(episode)) {
    const hd = episode.phaseHeaders?.[p.key];
    const sub = hd ? [hd.label, hd.time].filter(Boolean).join(' · ') : '';
    out.push(`${md ? '### ' : ''}Act ${p.act}: ${p.title}${sub ? ` (${sub})` : ''}\n\n${p.rows.length ? p.rows.join('\n') : '(empty)'}`);
  }

  const n = episode.notionProps;
  const notion = [['Video', n.video], ['B-Roll Ideas', n.bRollIdeas], ['CTA', n.cta], ['Hook', n.hook], ['Main Points', n.mainPoints], ['Script Status', n.scriptStatus]]
    .filter(([, v]) => v)
    .map(([k, v]) => bullet(`${k}: ${v}`));
  out.push(h(2, 'Notion properties'));
  out.push(notion.length ? notion.join('\n') : '(none)');

  out.push(h(2, 'SFX & EQ sheet'));
  out.push(sheetText(episode));

  out.push(h(2, 'YouTube description'));
  out.push(composeDescription(episode.releasePackage.step4Description, episode.blocks) || '(empty)');

  return `${out.join('\n\n')}\n`;
}

export const exportFileName = (episode, format) =>
  `${(episode.title || 'untitled-episode').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'episode'}.${format}`;

/** Browser download. Not used by tests. */
export function downloadText(filename, text, mime = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

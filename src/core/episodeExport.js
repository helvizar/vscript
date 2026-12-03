// VScript v1.5.0 - Export Episode (.md / .txt). Pure text building plus one small download helper.
// Bundle: title, status, clean voiceover script, Notion properties, SFX / EQ sheet, 7-block YouTube description.

import { EPISODE_STATUS_LABELS, PHASE_DEFINITIONS, normalizeProductionSheet, phasesFromBlocks } from './schema.js';
import { composeDescription } from './releaseText.js';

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

  const sheet = normalizeProductionSheet(episode.productionSheet);
  const mix = PHASE_DEFINITIONS.map((d, i) => {
    const m = sheet.phases.find((x) => x.key === d.key);
    return m && (m.eq || m.ambience) ? bullet(`Act ${i + 1} · EQ / mix: ${m.eq || '-'} · Ambience: ${m.ambience || '-'}`) : '';
  }).filter(Boolean);
  const ready = sheet.sfx.filter((r) => r.downloaded).length;
  const sfx = sheet.sfx.map((r) => {
    const act = PHASE_DEFINITIONS.findIndex((d) => d.key === r.phaseKey) + 1;
    return `- [${r.downloaded ? 'x' : ' '}] Act ${act} · ${r.cue.replace(/^SFX:\s*/i, '')}${r.keyword ? ` -> ${r.keyword}` : ''}`;
  });
  out.push(h(2, 'SFX & EQ sheet'));
  out.push([mix.length ? mix.join('\n') : '', sfx.length ? `SFX ready: ${ready}/${sheet.sfx.length}\n${sfx.join('\n')}` : '(no SFX rows)'].filter(Boolean).join('\n\n'));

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

// VScript - Channel analytics helpers. Pure: no network, no storage. All math runs on the synced video list.

const THEMES = [
  ['POV', /\bpov\b/i],
  ['Comfort / Safe place', /comfort|safe place|tempat pulang|menenangkan|nenangin/i],
  ['Sleep / Tidur', /sleep|tidur|insomnia|bobo/i],
  ['Sick care / Sakit', /sakit|demam|flu|sick|care|rawat/i],
  ['Rain / Hujan', /hujan|rain|badai|storm/i],
  ['Boss / CEO', /\bbos\b|boss|ceo|kantor|office/i],
  ['School / SMA', /\bsma\b|sekolah|school|kelas|senior/i],
  ['Motor / Vespa', /motor|vespa|riding|helm/i],
  ['Kos / Slice of life', /\bkos\b|kost|slice of life|tetangga/i],
  ['Romance / Pacar', /pacar|girlfriend|romance|romantis|sayang|cinta|love/i],
  ['Enemies to lovers', /enemies|musuh|rival/i],
];

const LENGTHS = [
  ['Under 10 min', 0, 600],
  ['10 to 15 min', 600, 900],
  ['Over 15 min', 900, Infinity],
];

const avg = (list) => (list.length ? list.reduce((s, n) => s + n, 0) / list.length : null);
const hookOf = (v) => (v.retention?.audienceWatchRatio30s == null ? null : v.retention.audienceWatchRatio30s * 100);

function group(videos, label, test) {
  const hit = videos.filter(test);
  if (!hit.length) return null;
  return { label, count: hit.length, avgViews: Math.round(avg(hit.map((v) => v.views || 0))), avgHook: avg(hit.map(hookOf).filter((n) => n !== null)) };
}

/** Top 3 by views and top 3 by 30s retention. */
export function topPerformers(videos) {
  const byViews = [...videos].sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 3);
  const byHook = videos.filter((v) => hookOf(v) !== null).sort((a, b) => hookOf(b) - hookOf(a)).slice(0, 3);
  return { byViews, byHook };
}

/** Theme and length performance across uploads, best average views first. */
export function channelInsights(videos) {
  const themes = THEMES.map(([label, re]) => group(videos, label, (v) => re.test(v.title || ''))).filter(Boolean).sort((a, b) => b.avgViews - a.avgViews);
  const lengths = LENGTHS.map(([label, lo, hi]) => group(videos, label, (v) => (v.durationSec || 0) >= lo && (v.durationSec || 0) < hi)).filter(Boolean).sort((a, b) => b.avgViews - a.avgViews);
  const overall = avg(videos.map((v) => v.views || 0)) || 0;
  const lines = [];
  const bestTheme = themes.find((t) => t.count >= 1);
  if (bestTheme && overall) {
    const lift = Math.round((bestTheme.avgViews / overall - 1) * 100);
    lines.push(`"${bestTheme.label}" uploads average ${bestTheme.avgViews.toLocaleString()} views (${lift >= 0 ? '+' : ''}${lift}% vs the channel average).`);
  }
  const hookTheme = [...themes].filter((t) => t.avgHook !== null).sort((a, b) => b.avgHook - a.avgHook)[0];
  if (hookTheme) lines.push(`"${hookTheme.label}" holds listeners best at 30s (${hookTheme.avgHook.toFixed(0)}% still watching).`);
  if (lengths.length) lines.push(`Best length bucket: ${lengths[0].label} (${lengths[0].avgViews.toLocaleString()} avg views).`);
  return { themes: themes.slice(0, 5), lengths, lines };
}

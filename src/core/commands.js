// VScript v1.9.0 - Ctrl+K Command Palette: command registry, fuzzy-ish search and the shortcut cheat-sheet. Pure data and helpers.
// Commands are { id, group, label, hint?, keywords?, run }. The App supplies the run() handlers.

export const DASHBOARD_NAV = Object.freeze([
  ['analytics', 'Analytics', 'youtube stats retention views'],
  ['schedule', 'Schedule', 'calendar release plan upload'],
  ['swipe', 'Hook & Title Bank', 'swipe file hooks titles thumbnail formulas'],
  ['lore', 'Lore', 'character canon dio'],
  ['series', 'Series', 'continuity universe preset'],
  ['ideas', 'Idea Vault', 'comments ideas'],
]);

export const STUDIO_NAV = Object.freeze([
  ['script', '5-Act Script', 'pacing acts phases wpm'],
  ['packaging', 'Packaging & SEO', 'title thumbnail description tags chapters'],
  ['review', 'Episode Review', 'retention review rules'],
  ['short', 'TikTok & IG Studio', 'shorts reels tiktok'],
]);

export const SHORTCUTS = Object.freeze([
  { keys: ['Ctrl', 'K'], alt: 'Cmd + K', label: 'Command Palette (anywhere)' },
  { keys: ['M'], label: 'Mark Retake (Recording Studio)' },
  { keys: ['Space'], label: 'Play / Pause Teleprompter' },
  { keys: ['←', '→'], label: 'Previous / next block (Recording Studio)' },
  { keys: ['Esc'], label: 'Close modal' },
  { keys: ['↑', '↓'], label: 'Move in the palette' },
  { keys: ['Enter'], label: 'Run the highlighted command' },
]);

/**
 * api: { goMode(mode), goDashboard(tab), goStudio(tab), newEpisode(), openRecording(), autoStructure(), copyCleanVo(), copyNotion(), exportBackup(), openSettings(), startFocus() }
 * Returns the full command list in display order.
 */
export function buildCommands(api) {
  return [
    { id: 'mode-dashboard', group: 'Go to', label: 'Dashboard', keywords: 'mode home channel', run: () => api.goMode('dashboard') },
    { id: 'mode-studio', group: 'Go to', label: 'Episode Studio', keywords: 'mode script write episode', run: () => api.goMode('studio') },
    { id: 'mode-live', group: 'Go to', label: 'Live Studio', keywords: 'mode live stream rundown q&a supporters', run: () => api.goMode('live') },
    ...DASHBOARD_NAV.map(([id, label, kw]) => ({ id: `dash-${id}`, group: 'Dashboard', label, hint: 'Dashboard tab', keywords: kw, run: () => api.goDashboard(id) })),
    ...STUDIO_NAV.map(([id, label, kw]) => ({ id: `studio-${id}`, group: 'Episode Studio', label, hint: 'Episode Studio tab', keywords: kw, run: () => api.goStudio(id) })),
    { id: 'act-new', group: 'Actions', label: '+ New Episode', keywords: 'create draft add', run: api.newEpisode },
    { id: 'act-idea-picker', group: 'Actions', label: 'Pick from Idea Vault', hint: 'turn saved idea into Draft', keywords: 'idea vault comment pick draft', run: api.openIdeaPicker },
    { id: 'act-teaser', group: 'Actions', label: 'Quick Short-Form Teaser', hint: 'script-only TikTok & IG modal', keywords: 'short form tiktok reels teaser cliffhanger', run: api.openTeaser },
    { id: 'act-coach', group: 'Actions', label: 'Run Episode Coach', hint: '0-quota health check + AI', keywords: 'health audit retention pacing seo chapters', run: api.openCoach },
    { id: 'act-lore', group: 'Actions', label: 'Quick Lore & Visual Prompt', hint: 'Dio canon + copyable prompt', keywords: 'lore canon visual prompt dio accessories', run: api.openLore },
    { id: 'act-record', group: 'Actions', label: 'Open Recording Studio', hint: 'needs a script', keywords: 'teleprompter record voice', run: api.openRecording },
    { id: 'act-structure', group: 'Actions', label: 'Run AI Auto Structure', hint: 'uses Gemini quota', keywords: 'doctor split acts fase paste script', run: api.autoStructure },
    { id: 'act-vo', group: 'Actions', label: 'Copy Clean VO Text', hint: 'needs a script', keywords: 'capcut davinci caption subtitle', run: api.copyCleanVo },
    { id: 'act-notion', group: 'Actions', label: 'Copy for Notion', keywords: 'markdown export', run: api.copyNotion },
    { id: 'act-backup', group: 'Actions', label: 'Export Workspace Backup', hint: 'downloads a .json', keywords: 'save download json restore', run: api.exportBackup },
    { id: 'act-focus', group: 'Actions', label: 'Start Focus Sprint (25m)', keywords: 'pomodoro timer', run: api.startFocus },
    { id: 'act-settings', group: 'Actions', label: 'Open Settings (API keys and backup)', keywords: 'gemini youtube oauth integrations', run: api.openSettings },
  ];
}

const norm = (s) => String(s || '').toLowerCase();

/** Every query word must appear in label / group / keywords. Label matches rank first, prefix matches before the rest. */
export function searchCommands(list, query) {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  const scored = [];
  list.forEach((c, i) => {
    const label = norm(c.label);
    const rest = `${norm(c.group)} ${norm(c.hint)} ${norm(c.keywords)}`;
    let score = 0;
    for (const w of words) {
      if (label.startsWith(w)) score += 4;
      else if (label.split(/[\s&+/-]+/).some((p) => p.startsWith(w))) score += 3;
      else if (label.includes(w)) score += 2;
      else if (rest.includes(w)) score += 1;
      else return;
    }
    scored.push({ c, score, i });
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.c);
}

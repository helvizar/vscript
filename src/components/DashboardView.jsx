import AnalyticsPanel from './AnalyticsPanel.jsx';
import IdeaVaultTab from './IdeaVaultTab.jsx';
import LoreTab from './LoreTab.jsx';
import ScheduleTab from './ScheduleTab.jsx';
import SeriesTab from './SeriesTab.jsx';
import SwipeFileTab from './SwipeFileTab.jsx';
import SubTabs, { DASHBOARD_TABS } from './SubTabs.jsx';

// Dashboard (global). Channel-wide only: it never shows the episode selector, Connect Video or any per-episode control.
// Props: tab, onTab(id), episodes, onEpisodeChange(ep), onEpisodeFields(id, changes), notify, refreshKey, onOpenSettings,
//        lore { candidates, onSave, onDismiss, onDismissAll }, vault { ideas, onAdd, onDelete, onUpdate, onTurn },
//        swipe (Hook & Title Bank) { items, onAdd, onDelete, has(video), onSaveVideo(video) }, schedule { sessions, plans, onPlans, prefs, onPrefs, onSessionUpdate }

export default function DashboardView({ tab, onTab, episodes, onEpisodeChange, onEpisodeFields, notify, refreshKey, onOpenSettings, lore, vault, swipe, schedule }) {
  return (
    <div className="space-y-4">
      <SubTabs tabs={DASHBOARD_TABS.map((t) => (t.id === 'ideas' ? { ...t, count: vault.ideas.length } : t.id === 'swipe' ? { ...t, count: swipe.items.length } : t))} value={tab} onChange={onTab} label="Dashboard sections" />
      <div role="tabpanel" aria-label={tab}>
        {tab === 'analytics' && <AnalyticsPanel episodes={episodes} onEpisodeChange={onEpisodeChange} onOpenSettings={onOpenSettings} swipe={swipe} />}
        {tab === 'lore' && (
          <LoreTab notify={notify} refreshKey={refreshKey} candidates={lore.candidates} onSaveCandidate={lore.onSave} onDismissCandidate={lore.onDismiss} onDismissAll={lore.onDismissAll} />
        )}
        {tab === 'ideas' && <IdeaVaultTab ideas={vault.ideas} episodes={episodes} onAdd={vault.onAdd} onDelete={vault.onDelete} onUpdate={vault.onUpdate} onTurn={vault.onTurn} />}
        {tab === 'swipe' && <SwipeFileTab items={swipe.items} onAdd={swipe.onAdd} onDelete={swipe.onDelete} notify={notify} />}
        {tab === 'schedule' && <ScheduleTab episodes={episodes} sessions={schedule.sessions} plans={schedule.plans} onPlans={schedule.onPlans} prefs={schedule.prefs} onPrefs={schedule.onPrefs} onEpisodeFields={onEpisodeFields} onSessionUpdate={schedule.onSessionUpdate} notify={notify} />}
        {tab === 'series' && <SeriesTab refreshKey={refreshKey} episodes={episodes} onEpisodeChange={onEpisodeFields} notify={notify} />}
      </div>
    </div>
  );
}

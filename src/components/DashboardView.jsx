import AnalyticsPanel from './AnalyticsPanel.jsx';
import LoreTab from './LoreTab.jsx';
import SeriesTab from './SeriesTab.jsx';
import SubTabs, { DASHBOARD_TABS } from './SubTabs.jsx';

// Dashboard (global). Channel-wide only: it never shows the episode selector, Connect Video or any per-episode control.
// Props: tab, onTab(id), episodes, onEpisodeChange(ep), onEpisodeFields(id, changes), notify, refreshKey, onOpenSettings,
//        lore { candidates, onSave, onDismiss, onDismissAll }

export default function DashboardView({ tab, onTab, episodes, onEpisodeChange, onEpisodeFields, notify, refreshKey, onOpenSettings, lore }) {
  return (
    <div className="space-y-4">
      <SubTabs tabs={DASHBOARD_TABS} value={tab} onChange={onTab} label="Dashboard sections" />
      <div role="tabpanel" aria-label={tab}>
        {tab === 'analytics' && <AnalyticsPanel episodes={episodes} onEpisodeChange={onEpisodeChange} onOpenSettings={onOpenSettings} />}
        {tab === 'lore' && (
          <LoreTab notify={notify} refreshKey={refreshKey} candidates={lore.candidates} onSaveCandidate={lore.onSave} onDismissCandidate={lore.onDismiss} onDismissAll={lore.onDismissAll} />
        )}
        {tab === 'series' && <SeriesTab refreshKey={refreshKey} episodes={episodes} onEpisodeChange={onEpisodeFields} notify={notify} />}
      </div>
    </div>
  );
}

import { Suspense, lazy } from 'react';
import SubTabs, { DASHBOARD_TABS } from './SubTabs.jsx';

const AnalyticsPanel = lazy(() => import('./AnalyticsPanel.jsx'));
const IdeaVaultTab = lazy(() => import('./IdeaVaultTab.jsx'));
const LoreTab = lazy(() => import('./LoreTab.jsx'));
const ScheduleTab = lazy(() => import('./ScheduleTab.jsx'));
const SeriesTab = lazy(() => import('./SeriesTab.jsx'));
const SwipeFileTab = lazy(() => import('./SwipeFileTab.jsx'));

const TAB_FALLBACK = (
  <div role="status" aria-live="polite" className="rounded-xl border border-[#27272a] bg-[#121215] px-4 py-8 text-center text-sm text-zinc-400">
    Loading section...
  </div>
);

// Dashboard (global). Channel-wide only: it never shows the episode selector, Connect Video or any per-episode control.
// Props: tab, onTab(id), episodes, onEpisodeChange(ep), onEpisodeFields(id, changes), notify, refreshKey, onOpenSettings,
//        lore { candidates, onSave, onDismiss, onDismissAll }, vault { ideas, onAdd, onDelete, onUpdate, onTurn },
//        swipe (Hook & Title Bank) { items, onAdd, onDelete, has(video), onSaveVideo(video) }, schedule { sessions, plans, onPlans, prefs, onPrefs, onSessionUpdate }

export default function DashboardView({ tab, onTab, episodes, onEpisodeChange, onEpisodeFields, notify, refreshKey, onOpenSettings, lore, vault, swipe, schedule }) {
  return (
    <div className="space-y-4">
      <SubTabs tabs={DASHBOARD_TABS.map((t) => (t.id === 'ideas' ? { ...t, count: vault.ideas.length } : t.id === 'swipe' ? { ...t, count: swipe.items.length } : t))} value={tab} onChange={onTab} label="Dashboard sections" />
      <div role="tabpanel" aria-label={tab}>
        <Suspense fallback={TAB_FALLBACK}>
          {tab === 'analytics' && <AnalyticsPanel episodes={episodes} onEpisodeChange={onEpisodeChange} onOpenSettings={onOpenSettings} swipe={swipe} />}
          {tab === 'lore' && (
            <LoreTab notify={notify} refreshKey={refreshKey} candidates={lore.candidates} onSaveCandidate={lore.onSave} onDismissCandidate={lore.onDismiss} onDismissAll={lore.onDismissAll} />
          )}
          {tab === 'ideas' && <IdeaVaultTab ideas={vault.ideas} episodes={episodes} onAdd={vault.onAdd} onDelete={vault.onDelete} onUpdate={vault.onUpdate} onTurn={vault.onTurn} />}
          {tab === 'swipe' && <SwipeFileTab items={swipe.items} onAdd={swipe.onAdd} onDelete={swipe.onDelete} notify={notify} />}
          {tab === 'schedule' && <ScheduleTab episodes={episodes} sessions={schedule.sessions} plans={schedule.plans} onPlans={schedule.onPlans} prefs={schedule.prefs} onPrefs={schedule.onPrefs} onEpisodeFields={onEpisodeFields} onSessionUpdate={schedule.onSessionUpdate} onPickIdea={vault.onOpenPicker} notify={notify} />}
          {tab === 'series' && <SeriesTab refreshKey={refreshKey} episodes={episodes} onEpisodeChange={onEpisodeFields} notify={notify} />}
        </Suspense>
      </div>
    </div>
  );
}

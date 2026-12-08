import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DashboardView from './components/DashboardView.jsx';
import EpisodeBar from './components/EpisodeBar.jsx';
import QuickCreateEpisodeModal from './components/QuickCreateEpisodeModal.jsx';
import SubTabs, { STUDIO_TABS } from './components/SubTabs.jsx';
import ToastViewport from './components/ToastViewport.jsx';
import TopBar from './components/TopBar.jsx';
import './App.css';
import { SHORT_CUT_TARGET_SECONDS, STORAGE_KEYS, pipelineFields, createEpisode, normalizeBlock, normalizePhaseHeaders, normalizePolish, normalizeProductionSheet, pauseFromText, selectPacket } from './core/schema.js';
import { mergeLegacyBlocks } from './core/legacyMerge.js';
import { downloadWorkspaceBackup } from './core/backupDownload.js';
import { buildCommands } from './core/commands.js';
import { buildCleanVoText, buildEpisodeExport, buildNotionMarkdown, downloadText, exportFileName } from './core/episodeExport.js';
import { actTitleOf, applySeo, duplicateEpisode, withBlocks, withPackaging } from './core/episodeHelpers.js';
import { addIdea, buildIdeaSeedBlock, hasIdea, ideaEpisodeTitle, ideaSeedOf, manualIdea } from './core/ideaVault.js';
import { applyCut, autoFixRetention, formatImpact, isInCut, planCut, setBlockEnabled } from './core/retentionEngine.js';
import { analyzeReferenceImageAndGenerateThumbnailPackets, architectOffline, architectScript, generateExpansionModules, getActiveHealthyModelLabel, getConfiguredApiKeys, insertExpansions, polishPhaseText, sanitizeGeminiStorage, structureFullScript } from './core/geminiService.js';
import { buildPolishPrompt } from './core/phasePolish.js';
import { buildReviewRulesBlock, ACT_LABELS } from './core/reviewEngine.js';
import { buildPinnedRulesBlock, makePinned } from './core/pinnedRules.js';
import { buildLorePromptContext, addDiscoveredLore } from './core/loreStore.js';
import { sanitizeTitleCandidate } from './core/phaseParser.js';
import { applyPhasesToEpisode, applyProductionToEpisode, buildCompactPrompt, buildProductionSheet, draftAutonomousPackaging, mergeProductionSheet, numberScript, phasesSpokenWords, rawSpokenWords, structureFromCompactJson, structureLocally, withPhaseTitles } from './core/scriptStructurer.js';
import { buildSeriesContext } from './core/seriesContext.js';
import { createLiveSession, duplicateLiveSession } from './core/liveStudio.js';
import { addSwipe, hasVideoSwipe, swipeFromVideo } from './core/swipeFile.js';
import { nextUntitledEpisodeTitle, shortLabel } from './core/uiFeedback.js';
import { APP_VERSION } from './core/version.js';
import { isAuthenticated } from './core/youtubeService.js';
import { deleteEpisode, loadCalendarPlans, loadContinuityPresets, loadEpisodes, loadIdeaVault, loadLiveSessions, loadLoreRules, loadPinnedRules, loadQaDeck, loadSchedulePrefs, loadShortDraft, loadSupporters, loadSwipeFile, saveCalendarPlans, saveEpisodes, saveIdeaVault, saveLiveSessions, savePinnedRules, saveQaDeck, saveSchedulePrefs, saveShortDraft, saveSupporters, saveSwipeFile } from './core/storageAdapter.js';

const CommandPaletteModal = lazy(() => import('./components/CommandPaletteModal.jsx'));
const EpisodeCoachModal = lazy(() => import('./components/EpisodeCoachModal.jsx'));
const EpisodeReviewPanel = lazy(() => import('./components/EpisodeReviewPanel.jsx'));
const IntegrationsModal = lazy(() => import('./components/IntegrationsModal.jsx'));
const LiveStudioTab = lazy(() => import('./components/LiveStudioTab.jsx'));
const LoreManagerModal = lazy(() => import('./components/LoreManagerModal.jsx'));
const PackagingTab = lazy(() => import('./components/PackagingTab.jsx'));
const QuickIdeaPickerModal = lazy(() => import('./components/QuickIdeaPickerModal.jsx'));
const QuickTeaserModal = lazy(() => import('./components/QuickTeaserModal.jsx'));
const ScriptStudioView = lazy(() => import('./components/ScriptStudioView.jsx'));
const SopImportModal = lazy(() => import('./components/SopImportModal.jsx'));
const TeleprompterModal = lazy(() => import('./components/TeleprompterModal.jsx')); // the Recording Studio
const TikTokStudioTab = lazy(() => import('./components/TikTokStudioTab.jsx'));

const VIEW_FALLBACK = (
  <div role="status" aria-live="polite" className="rounded-xl border border-white/[0.06] bg-[#111114] px-4 py-8 text-center text-sm text-zinc-400">
    Loading workspace...
  </div>
);

function initLiveSessions() {
  const list = loadLiveSessions();
  return list.length ? list : [createLiveSession({})];
}

function initEpisodes() {
  const list = loadEpisodes();
  return list.length ? list : [createEpisode({})];
}

function useDebouncedStore(value, syncedRef, saveFn, notify) {
  useEffect(() => {
    if (syncedRef.current === value) return undefined;
    const timer = setTimeout(() => {
      try {
        saveFn(value);
        syncedRef.current = value;
      } catch (e) {
        notify('error', e.message);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [value, syncedRef, saveFn, notify]);
}

export default function App() {
  const [episodes, setEpisodes] = useState(initEpisodes);
  const [activeId, setActiveId] = useState(() => episodes[0].id);
  const [flashEpKey, setFlashEpKey] = useState('');
  const [settings, setSettings] = useState(sanitizeGeminiStorage);
  const [mode, setMode] = useState('dashboard'); // dashboard | studio | live
  const [dashTab, setDashTab] = useState('analytics'); // analytics | lore | series | ideas | swipe | schedule
  const [studioTab, setStudioTab] = useState('script'); // script | packaging | review | short
  const [ideaVault, setIdeaVault] = useState(loadIdeaVault);
  const [shortDraft, setShortDraft] = useState(loadShortDraft);
  const [shortRecording, setShortRecording] = useState(null);
  const [liveSessions, setLiveSessions] = useState(initLiveSessions);
  const [activeLiveId, setActiveLiveId] = useState(() => liveSessions[0].id);
  const [liveRecording, setLiveRecording] = useState(null);
  const [swipeFile, setSwipeFile] = useState(loadSwipeFile);
  const [calendarPlans, setCalendarPlans] = useState(loadCalendarPlans);
  const [qaDeck, setQaDeck] = useState(loadQaDeck);
  const [supporters, setSupporters] = useState(loadSupporters);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const [schedulePrefs, setSchedulePrefs] = useState(loadSchedulePrefs);
  const [pinned, setPinned] = useState(loadPinnedRules);
  const [polishingAct, setPolishingAct] = useState(null);
  const [undoPolish, setUndoPolish] = useState(null);
  const [integrationsOpen, setIntegrationsOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [sopOpen, setSopOpen] = useState(false);
  const [coachOpen, setCoachOpen] = useState(false);
  const [loreOpen, setLoreOpen] = useState(false);
  const [ideaPickerOpen, setIdeaPickerOpen] = useState(false);
  const [teaserOpen, setTeaserOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const [busyText, setBusyText] = useState('');
  const [, setOpenIds] = useState(() => new Set());
  const [refImageState, setRefImageState] = useState(null);
  const [packetInfo, setPacketInfo] = useState(null);

  // Expressive stacked Toast state (up to 3 concurrent notifications, individual timers)
  const [toasts, setToasts] = useState([]);
  const toastTimersRef = useRef(new Map());
  const toastSeqRef = useRef(0);
  const flashTimerRef = useRef(null);
  const actFlashTimerRef = useRef(null);

  // Full Script Input panel + lore discovery + v1.13.0 autonomous fallback & retention doctor
  const [scriptText, setScriptText] = useState('');
  const [structuring, setStructuring] = useState(false);
  const [candidates, setCandidates] = useState([]);
  const [report, setReport] = useState(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [bridgeOpen, setBridgeOpen] = useState(false);
  const [quotaHint, setQuotaHint] = useState(false);
  const [fallbackInfo, setFallbackInfo] = useState(null);
  const [undoRetention, setUndoRetention] = useState(null);
  const [flashActs, setFlashActs] = useState(null);

  useEffect(() => {
    document.title = 'VScript';
    const timers = toastTimersRef.current;
    return () => {
      clearTimeout(flashTimerRef.current);
      clearTimeout(actFlashTimerRef.current);
      timers.forEach((id) => clearTimeout(id));
      timers.clear();
    };
  }, []);

  const triggerEpisodeFlash = useCallback((tag) => {
    clearTimeout(flashTimerRef.current);
    setFlashEpKey(`${tag}:${Date.now()}`);
    flashTimerRef.current = setTimeout(() => setFlashEpKey(''), 700);
  }, []);

  const dismissToast = useCallback((id) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (kind, message) => {
      const id = `t_${++toastSeqRef.current}_${Date.now()}`;
      const duration = kind === 'error' || kind === 'warn' ? 5000 : 3500;
      setToasts((list) => [...list.slice(-2), { id, kind, message }]);
      const timer = setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((list) => list.filter((t) => t.id !== id));
      }, duration);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  const episode = episodes.find((e) => e.id === activeId) || episodes[0];
  const refImage = refImageState?.episodeId === episode.id ? refImageState.data : null;
  const setRefImage = useCallback(
    (data) => setRefImageState(data ? { episodeId: episode.id, data } : null),
    [episode.id]
  );

  const onStatus = useCallback((s) => setBusyText(s.message || 'Working...'), []);

  const syncedEpisodesRef = useRef(episodes);
  const syncedIdeaVaultRef = useRef(ideaVault);
  const syncedShortDraftRef = useRef(shortDraft);
  const syncedLiveSessionsRef = useRef(liveSessions);
  const syncedSwipeFileRef = useRef(swipeFile);
  const syncedSchedulePrefsRef = useRef(schedulePrefs);
  const syncedCalendarPlansRef = useRef(calendarPlans);
  const syncedQaDeckRef = useRef(qaDeck);
  const syncedSupportersRef = useRef(supporters);

  useDebouncedStore(episodes, syncedEpisodesRef, saveEpisodes, notify);
  useDebouncedStore(ideaVault, syncedIdeaVaultRef, saveIdeaVault, notify);
  useDebouncedStore(shortDraft, syncedShortDraftRef, saveShortDraft, notify);
  useDebouncedStore(liveSessions, syncedLiveSessionsRef, saveLiveSessions, notify);
  useDebouncedStore(swipeFile, syncedSwipeFileRef, saveSwipeFile, notify);
  useDebouncedStore(schedulePrefs, syncedSchedulePrefsRef, saveSchedulePrefs, notify);
  useDebouncedStore(calendarPlans, syncedCalendarPlansRef, saveCalendarPlans, notify);
  useDebouncedStore(qaDeck, syncedQaDeckRef, saveQaDeck, notify);
  useDebouncedStore(supporters, syncedSupportersRef, saveSupporters, notify);

  useEffect(() => {
    const hydrateAll = () => {
      const nextEps = initEpisodes();
      syncedEpisodesRef.current = nextEps;
      setEpisodes(nextEps);
      setActiveId((cur) => (nextEps.some((x) => x.id === cur) ? cur : nextEps[0].id));

      const nextIdeas = loadIdeaVault();
      syncedIdeaVaultRef.current = nextIdeas;
      setIdeaVault(nextIdeas);

      const nextShort = loadShortDraft();
      syncedShortDraftRef.current = nextShort;
      setShortDraft(nextShort);

      const nextLive = initLiveSessions();
      syncedLiveSessionsRef.current = nextLive;
      setLiveSessions(nextLive);
      setActiveLiveId((cur) => (nextLive.some((x) => x.id === cur) ? cur : nextLive[0].id));

      const nextSwipe = loadSwipeFile();
      syncedSwipeFileRef.current = nextSwipe;
      setSwipeFile(nextSwipe);

      const nextPlans = loadCalendarPlans();
      syncedCalendarPlansRef.current = nextPlans;
      setCalendarPlans(nextPlans);

      const nextQa = loadQaDeck();
      syncedQaDeckRef.current = nextQa;
      setQaDeck(nextQa);

      const nextSup = loadSupporters();
      syncedSupportersRef.current = nextSup;
      setSupporters(nextSup);

      const nextPrefs = loadSchedulePrefs();
      syncedSchedulePrefsRef.current = nextPrefs;
      setSchedulePrefs(nextPrefs);

      setPinned(loadPinnedRules());
      setSettings(sanitizeGeminiStorage());
    };

    const onStorage = (e) => {
      if (e.storageArea && e.storageArea !== window.localStorage) return;
      if (e.key === null) {
        hydrateAll();
        notify('warn', 'Workspace reloaded because localStorage was cleared in another tab.');
        return;
      }
      if (!e.key.startsWith('vscript_')) return;

      let synced = true;
      switch (e.key) {
        case STORAGE_KEYS.episodes: {
          const next = initEpisodes();
          syncedEpisodesRef.current = next;
          setEpisodes(next);
          setActiveId((cur) => (next.some((x) => x.id === cur) ? cur : next[0].id));
          break;
        }
        case STORAGE_KEYS.ideaVault: {
          const next = loadIdeaVault();
          syncedIdeaVaultRef.current = next;
          setIdeaVault(next);
          break;
        }
        case STORAGE_KEYS.shortDraft: {
          const next = loadShortDraft();
          syncedShortDraftRef.current = next;
          setShortDraft(next);
          break;
        }
        case STORAGE_KEYS.liveSessions: {
          const next = initLiveSessions();
          syncedLiveSessionsRef.current = next;
          setLiveSessions(next);
          setActiveLiveId((cur) => (next.some((x) => x.id === cur) ? cur : next[0].id));
          break;
        }
        case STORAGE_KEYS.swipeFile: {
          const next = loadSwipeFile();
          syncedSwipeFileRef.current = next;
          setSwipeFile(next);
          break;
        }
        case STORAGE_KEYS.schedulePrefs: {
          const next = loadSchedulePrefs();
          syncedSchedulePrefsRef.current = next;
          setSchedulePrefs(next);
          break;
        }
        case STORAGE_KEYS.calendarPlans: {
          const next = loadCalendarPlans();
          syncedCalendarPlansRef.current = next;
          setCalendarPlans(next);
          break;
        }
        case STORAGE_KEYS.qaDeck: {
          const next = loadQaDeck();
          syncedQaDeckRef.current = next;
          setQaDeck(next);
          break;
        }
        case STORAGE_KEYS.supporters: {
          const next = loadSupporters();
          syncedSupportersRef.current = next;
          setSupporters(next);
          break;
        }
        case STORAGE_KEYS.pinnedRules:
          setPinned(loadPinnedRules());
          break;
        case STORAGE_KEYS.settings:
          setSettings(sanitizeGeminiStorage());
          break;
        default:
          synced = false;
      }
      if (synced) notify('warn', 'Synced newer changes from another VScript tab.');
    };

    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [notify]);

  // Ctrl+K / Cmd+K opens (or closes) the command palette from anywhere.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const patchEpisode = useCallback((id, fn) => {
    setEpisodes((list) => list.map((e) => (e.id === id ? { ...fn(e), updatedAt: new Date().toISOString() } : e)));
  }, []);
  const patch = useCallback((fn) => patchEpisode(episode.id, fn), [patchEpisode, episode.id]);

  const goDashboard = (tab) => {
    setMode('dashboard');
    if (tab) setDashTab(tab);
  };

  // ----- block actions (5-Act phase cards) -----
  const actions = {
    updateBlock: (id, changes) => patch((e) => withBlocks(e, e.blocks.map((b) => (b.id === id ? normalizeBlock({ ...b, ...changes }) : b)))),
    toggleBlock: (id, on) => patch((e) => withBlocks(e, setBlockEnabled(e.blocks, id, on))),
    removeBlock: (id) => patch((e) => withBlocks(e, e.blocks.filter((b) => b.id !== id))),
    addBlock: (act, kind) => {
      const block = normalizeBlock({ act, actTitle: actTitleOf(episode.blocks, act), kind, expansionCategory: 'Extended Banter' });
      patch((e) => withBlocks(e, insertExpansions(e.blocks, [block])));
    },
    applyPreset: (m) =>
      patch((e) => {
        const ids = m === 'short' ? planCut(e.blocks, SHORT_CUT_TARGET_SECONDS).enabledIds : e.blocks.filter((b) => b.kind === 'expansion').map((b) => b.id);
        return withBlocks(e, applyCut(e.blocks, ids));
      }),
  };

  // ----- SOP import -----
  const applySop = async (parsed, replaceBlocks) => {
    const { applySopToEpisode } = await import('./core/sopParser.js');
    patch((e) => {
      const next = applySopToEpisode(e, parsed, { replaceBlocks });
      return next.blocks.length ? withBlocks(next, next.blocks) : next;
    });
    setOpenIds(new Set());
    const p = parsed.episode;
    const n = parsed.warnings.length;
    notify(n ? 'warn' : 'saved', `SOP applied: ${p.blocks.length} blocks, ${p.abPackets.length} A/B packages.${n ? ` ${n} ${n === 1 ? 'warning' : 'warnings'}.` : ''}`);
  };

  const generateThumbnailAndSeo = async () => {
    if (!episode.blocks.length) {
      notify('warn', 'Add or paste a script first. The AI writes the packaging from your script.');
      setStudioTab('script');
      return;
    }
    const id = episode.id;
    setBusy('seo');
    try {
      const script = episode.blocks.filter(isInCut).map((b) => b.text).join('\n\n');
      const r = await architectScript(script, { onStatus });
      patchEpisode(id, (e) => applySeo(e, r));
      if (r.offline) notify('warn', `Basic text used for empty fields only: ${r.error ? `Gemini failed (${r.error})` : 'no Gemini key saved'}.`);
      else notify('saved', 'Title, thumbnail text, tags, Notion notes, Shorts cut and SFX keywords updated.');
    } catch (e) {
      notify('error', e.message);
    } finally {
      setBusy(null);
      setBusyText('');
    }
  };

  const generatePackets = async () => {
    if (!refImage) {
      notify('warn', 'Upload a character reference image first.');
      return;
    }
    const id = episode.id;
    setBusy('packets');
    try {
      const script = episode.blocks.filter(isInCut).map((b) => b.text).join('\n\n');
      const r = await analyzeReferenceImageAndGenerateThumbnailPackets(
        { base64: refImage.base64, mimeType: refImage.mimeType, title: episode.title, scriptText: script, loreRules: loadLoreRules() },
        { onStatus }
      );
      setPacketInfo({ episodeId: id, visualTraits: r.visualTraits, warnings: r.warnings, modelUsed: r.modelUsed, fellBack: r.fellBack });
      if (!r.packets.length) {
        notify('error', r.error || 'No packages were returned. Try again.');
        return;
      }
      patchEpisode(id, (e) => selectPacket({ ...e, abPackets: r.packets }, 0));
      notify(r.warnings.length ? 'warn' : 'saved', `3 A/B packets ready. Option 1 is active.${r.warnings.length ? ' Check the warnings below the button.' : ''}`);
    } catch (e) {
      notify('error', e.message);
    } finally {
      setBusy(null);
      setBusyText('');
    }
  };

  const suggestExpansions = async () => {
    const id = episode.id;
    setBusy('exp');
    try {
      const r = await generateExpansionModules(episode.blocks, { onStatus, seriesContext: currentSeriesContext() });
      if (!r.modules.length) {
        notify('warn', r.reason || 'No modules were returned. Try again.');
        return;
      }
      const mods = r.modules.map((m) => normalizeBlock({ ...m, isEnabled: !r.offline }));
      patchEpisode(id, (e) => withBlocks(e, insertExpansions(e.blocks, mods)));
      setOpenIds((s) => new Set([...s, ...mods.map((m) => m.id)]));
      const added = mods.reduce((sum, m) => sum + m.seconds, 0);
      notify(r.offline ? 'warn' : 'created', r.offline ? `Added ${mods.length} draft modules, switched OFF. ${r.error ? `Gemini failed (${r.error}). ` : ''}Write your own lines in each card.` : `Added ${mods.length} expansion scenes (${formatImpact(added)}).`);
    } catch (e) {
      notify('error', e.message);
    } finally {
      setBusy(null);
      setBusyText('');
    }
  };

  const handlePasteText = useCallback(
    (text) => {
      setScriptText(text);
      setReport(null);
      setFallbackInfo(null);
      setQuotaHint(false);
      notify('saved', `Script ditempel: ${rawSpokenWords(text).toLocaleString()} kata.`);
    },
    [notify]
  );

  const clearScript = () => {
    setScriptText('');
    setReport(null);
    setFallbackInfo(null);
    setQuotaHint(false);
    notify('info', 'Full Script Input cleared.');
  };

  const currentSeriesContext = () =>
    [
      buildSeriesContext(episode, episodes, loadContinuityPresets()),
      buildPinnedRulesBlock(pinned, episode.id),
      buildIdeaSeedBlock(episode),
      buildReviewRulesBlock(episodes, episode.id, 9, pinned?.rules || []),
    ]
      .filter(Boolean)
      .join('\n\n');

  const coreOfAct = (act) => episode.blocks.find((b) => b.act === act && b.kind === 'core');
  const polishInput = (act, mode, includeSystem = false) => ({
    act,
    text: coreOfAct(act)?.text || '',
    mode,
    pronounRegister: episode.pronounRegister,
    loreText: buildLorePromptContext(),
    seriesContext: currentSeriesContext(),
    includeSystem,
  });
  const setBlockText = (id, blockId, text) =>
    patchEpisode(id, (e) => withBlocks(e, e.blocks.map((b) => (b.id === blockId ? normalizeBlock({ ...b, text, pauseSeconds: pauseFromText(text) }) : b))));

  const polishPhase = async (act, mode) => {
    const core = coreOfAct(act);
    if (!core || !core.text.trim()) return;
    const id = episode.id;
    setPolishingAct({ act, text: 'Preparing...' });
    try {
      const r = await polishPhaseText(
        { act, text: core.text, mode, pronounRegister: episode.pronounRegister, seriesContext: currentSeriesContext() },
        { onStatus: (s) => setPolishingAct({ act, text: s.message || 'Working...' }) }
      );
      setUndoPolish({ episodeId: id, blockId: core.id, act, text: core.text });
      setBlockText(id, core.id, r.text);
      notify('saved', `${ACT_LABELS[act - 1]} ${mode === 'expand' ? 'expanded' : 'polished'}. Other phases untouched.${r.fellBack ? ' A backup model answered.' : ''}`);
    } catch (e) {
      notify('error', e.kind === 'quota' ? `${e.message} Use Copy Prompt (0 Quota) for this phase.` : e.message);
    } finally {
      setPolishingAct(null);
    }
  };

  const copyPolishPrompt = async (act, mode) => {
    try {
      await navigator.clipboard.writeText(buildPolishPrompt(polishInput(act, mode, true)));
      notify('copied', `Prompt for ${ACT_LABELS[act - 1]} copied (0 quota).`);
    } catch {
      notify('error', 'Could not copy automatically.');
    }
  };

  const undoLastPolish = () => {
    if (!undoPolish) return;
    setBlockText(undoPolish.episodeId, undoPolish.blockId, undoPolish.text);
    setUndoPolish(null);
    notify('info', `Restored Act ${undoPolish.act} prior to polish.`);
  };

  const mergeLegacy = () => {
    const r = mergeLegacyBlocks(episode.blocks, episode.phases);
    patch((e) => {
      let next = withBlocks(e, r.blocks);
      next = { ...next, phaseHeaders: normalizePhaseHeaders({ ...next.phaseHeaders, ...r.headers }), structuredAt: new Date().toISOString() };
      const cleanMergedTitle = sanitizeTitleCandidate(r.title);
      if (cleanMergedTitle && (!e.title.trim() || e.title.trim() === 'Untitled episode')) next = { ...next, title: cleanMergedTitle };
      const sheet = normalizeProductionSheet(next.productionSheet);
      for (const [key, list] of Object.entries(r.notes)) {
        const eq = list.join(' · ');
        sheet.phases = sheet.phases.some((p) => p.key === key)
          ? sheet.phases.map((p) => (p.key === key ? { ...p, eq, edited: true } : p))
          : [...sheet.phases, { key, eq, ambience: '', edited: true }];
      }
      return { ...next, productionSheet: sheet };
    });
    notify('saved', `Merged ${r.before} blocks into ${r.after} Act cards. Every spoken line kept.`);
  };

  const exportEpisode = (format) => {
    downloadText(exportFileName(episode, format), buildEpisodeExport(episode, format), format === 'md' ? 'text/markdown' : 'text/plain');
    notify('saved', `Exported “${exportFileName(episode, format)}”.`);
  };

  const copyText = async (text, okMessage) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = Boolean(document.execCommand?.('copy'));
      ta.remove();
      if (!ok) return notify('error', 'Could not copy automatically.');
    }
    notify('copied', okMessage);
  };

  const copyForNotion = () => copyText(buildNotionMarkdown(episode, loadContinuityPresets()), `Copied “${shortLabel(episode.title, 34)}” for Notion.`);

  const copyCleanVo = () => {
    const text = buildCleanVoText(episode);
    if (!text) return notify('warn', 'No spoken script yet. Write or structure the 5 Acts first.');
    return copyText(text, `Clean VO text copied for “${shortLabel(episode.title, 34)}”.`);
  };

  const duplicateActive = () => {
    const ep = duplicateEpisode(episode);
    setEpisodes((list) => [ep, ...list]);
    setActiveId(ep.id);
    setStudioTab('script');
    triggerEpisodeFlash(`dup:${ep.id}`);
    notify('created', `Episode “${ep.title}” created (duplicated).`);
  };

  // ----- Comment-to-Idea Vault -----
  const saveIdea = (input) => {
    const r = addIdea(ideaVault, input);
    if (!r.idea) return;
    if (!r.added) return notify('warn', 'This comment is already in the Idea Vault.');
    setIdeaVault(r.list);
    notify('created', `Idea “${shortLabel(r.idea.text, 36)}” saved to Idea Vault.`);
  };
  const deleteIdea = (id) => {
    const target = ideaVault.find((i) => i.id === id);
    setIdeaVault((l) => l.filter((i) => i.id !== id));
    notify('deleted', `Idea “${shortLabel(target?.text || 'Idea', 36)}” deleted from Idea Vault.`);
  };
  const updateIdea = (id, changes) => setIdeaVault((l) => l.map((i) => (i.id === id ? { ...i, ...changes } : i)));
  const addManualIdea = (fields) => {
    const r = addIdea(ideaVault, manualIdea(fields));
    if (!r.added) return r.idea ? false : true;
    setIdeaVault(r.list);
    notify('created', `Idea “${shortLabel(r.idea.text, 36)}” added to Idea Vault.`);
    return true;
  };
  const turnIdeaIntoEpisode = (idea) => {
    const ep = createEpisode({
      title: ideaEpisodeTitle(idea),
      status: 'draft',
      ideaSeed: ideaSeedOf(idea),
      ...(idea.register ? { pronounRegister: idea.register } : {}),
      notionProps: {
        hook: idea.text.slice(0, 160),
        mainPoints: [`${idea.source === 'manual' ? 'Ide' : `Ide penonton${idea.author ? ` (${idea.author})` : ''}`}: ${idea.text}`, idea.category && `Trope / kategori: ${idea.category}`, idea.register && `Register: ${idea.register}`, idea.note && `Catatan: ${idea.note}`].filter(Boolean).join('\n'),
      },
    });
    setEpisodes((list) => [ep, ...list]);
    setActiveId(ep.id);
    setIdeaVault((l) => l.map((i) => (i.id === idea.id ? { ...i, usedEpisodeId: ep.id } : i)));
    setStudioTab('script');
    setMode('studio');
    triggerEpisodeFlash(`idea:${ep.id}`);
    notify('created', `Episode “${ep.title}” created from Idea Vault.`);
  };

  // ----- Live Studio sessions -----
  const updateLiveSession = useCallback((id, changes) => setLiveSessions((l) => l.map((s) => (s.id === id ? { ...s, ...changes, updatedAt: new Date().toISOString() } : s))), []);
  const newLiveSession = () => {
    const s = createLiveSession({});
    setLiveSessions((l) => [s, ...l]);
    setActiveLiveId(s.id);
    notify('created', `Live session “${s.title}” created.`);
  };
  const duplicateLive = () => {
    const cur = liveSessions.find((x) => x.id === activeLiveId) || liveSessions[0];
    const s = duplicateLiveSession(cur);
    setLiveSessions((l) => [s, ...l]);
    setActiveLiveId(s.id);
    notify('created', `Live session “${s.title}” duplicated.`);
  };
  const deleteLive = () => {
    const cur = liveSessions.find((x) => x.id === activeLiveId) || liveSessions[0];
    if (!window.confirm(`Delete "${cur.title}"? This cannot be undone.`)) return;
    const rest = liveSessions.filter((x) => x.id !== cur.id);
    const next = rest.length ? rest : [createLiveSession({})];
    setLiveSessions(next);
    setActiveLiveId(next[0].id);
    notify('deleted', `Live session “${cur.title}” deleted.`);
  };

  // ----- Hook & Title Bank -----
  const addSwipeEntry = (fields) => {
    const r = addSwipe(swipeFile, fields);
    if (!r.item) return 'empty';
    if (!r.added) return 'duplicate';
    setSwipeFile(r.list);
    notify('created', `Added “${shortLabel(r.item.title || r.item.hook || r.item.thumbHook, 34)}” to Hook & Title Bank.`);
    return true;
  };
  const deleteSwipe = (id) => {
    const target = swipeFile.find((x) => x.id === id);
    setSwipeFile((l) => l.filter((x) => x.id !== id));
    notify('deleted', `Removed “${shortLabel(target?.title || target?.hook || 'Entry', 34)}” from Hook & Title Bank.`);
  };
  const saveVideoToSwipe = (video) => {
    const r = addSwipe(swipeFile, swipeFromVideo(video, episodes));
    if (!r.added) return notify('warn', 'This video is already in the Hook Bank.');
    setSwipeFile(r.list);
    notify('created', `Saved “${shortLabel(video.title, 34)}” to Hook Bank (${r.item.trope}).`);
  };

  const reloadWorkspace = () => {
    const list = loadEpisodes();
    const next = list.length ? list : [createEpisode({})];
    syncedEpisodesRef.current = next;
    setEpisodes(next);
    setActiveId(next[0].id);

    const nextIdeas = loadIdeaVault();
    syncedIdeaVaultRef.current = nextIdeas;
    setIdeaVault(nextIdeas);

    const nextShort = loadShortDraft();
    syncedShortDraftRef.current = nextShort;
    setShortDraft(nextShort);

    const live = initLiveSessions();
    syncedLiveSessionsRef.current = live;
    setLiveSessions(live);
    setActiveLiveId(live[0].id);

    const nextSwipe = loadSwipeFile();
    syncedSwipeFileRef.current = nextSwipe;
    setSwipeFile(nextSwipe);

    const nextPlans = loadCalendarPlans();
    syncedCalendarPlansRef.current = nextPlans;
    setCalendarPlans(nextPlans);

    const nextQa = loadQaDeck();
    syncedQaDeckRef.current = nextQa;
    setQaDeck(nextQa);

    const nextSup = loadSupporters();
    syncedSupportersRef.current = nextSup;
    setSupporters(nextSup);

    const nextPrefs = loadSchedulePrefs();
    syncedSchedulePrefsRef.current = nextPrefs;
    setSchedulePrefs(nextPrefs);

    setPinned(loadPinnedRules());
    setSettings(sanitizeGeminiStorage());
    notify('saved', 'Workspace backup restored cleanly.');
  };

  const isDefaultEpisodeTitle = (rawTitle) => {
    const trimmed = String(rawTitle || '').trim();
    return !trimmed || /^untitled episode(?:\s+\d+)?$/i.test(trimmed);
  };

  const applyStructured = (r, raw, { autoDraftPackaging = true } = {}) => {
    const now = new Date().toISOString();
    const fallbackDraft = r.packagingDraft || draftAutonomousPackaging({ phases: r.phases, scriptTitle: r.title });
    const draftTitle = sanitizeTitleCandidate(r.title, 56) || sanitizeTitleCandidate(fallbackDraft?.title, 56) || '';
    const draftHook = String(fallbackDraft?.mainHook || r.thumbnail?.mainHook || '').trim();
    const autoFilledTitle = autoDraftPackaging && isDefaultEpisodeTitle(episode.title) && draftTitle ? draftTitle : '';
    const autoFilledHook = autoDraftPackaging && !String(episode.thumbnail?.mainHook || '').trim() && draftHook ? draftHook : '';

    patchEpisode(episode.id, (e) => {
      const next = applyPhasesToEpisode(e, r.phases, raw);
      let ep = applyProductionToEpisode(withBlocks(next, next.blocks), r.production);
      ep = { ...ep, phaseHeaders: normalizePhaseHeaders(r.headers), structuredAt: now };

      if (autoDraftPackaging) {
        const wantTitle = isDefaultEpisodeTitle(e.title) && Boolean(draftTitle);
        const wantHook = !String(e.thumbnail?.mainHook || '').trim() && Boolean(draftHook);
        if (wantTitle || wantHook) {
          ep = withPackaging(ep, {
            ...(wantTitle ? { title: draftTitle } : {}),
            ...(wantHook
              ? { thumbnail: { mainHook: draftHook, topTag: ep.thumbnail?.topTag || 'Roleplay / POV' } }
              : {}),
          });
        }
      } else {
        const cleanStructuredTitle = sanitizeTitleCandidate(r.title, 56);
        if (cleanStructuredTitle && isDefaultEpisodeTitle(e.title)) {
          ep = withPackaging(ep, { title: cleanStructuredTitle });
        }
      }

      if (r.polish && r.rawPhases) {
        const rawSheet = buildProductionSheet(r.rawPhases, {}, r.notes || {});
        ep = {
          ...ep,
          polish: normalizePolish({
            applied: r.polish.applied,
            polishedAt: now,
            modelUsed: r.polish.modelUsed || r.modelUsed || '',
            log: [...r.polish.log, ...r.polish.warnings],
            stats: r.polish.stats,
            snapshot: { phases: r.rawPhases, productionSheet: { ...rawSheet, source: 'local' }, sfxKeywords: rawSheet.keywords },
          }),
        };
      } else {
        ep = { ...ep, polish: normalizePolish({}) };
      }
      return ep;
    });

    setOpenIds(new Set());
    setUndoRetention((cur) => (cur?.episodeId === episode.id ? null : cur));
    if (autoFilledTitle) triggerEpisodeFlash(`autopkg:${episode.id}`);

    if (r.lore.length) {
      setCandidates((prev) => {
        const known = new Set(prev.map((c) => c.text.toLowerCase()));
        return [...prev, ...r.lore.filter((c) => !known.has(c.text.toLowerCase()))];
      });
    }
    const phases = withPhaseTitles(r.phases);
    setReport({
      issues: r.issues,
      coverage: 1,
      shortened: false,
      locked: r.locked,
      polish: r.polish || null,
      offline: r.offline,
      smartLocal: Boolean(r.smartLocal),
      manual: r.manual,
      modelUsed: r.modelUsed || r.polish?.modelUsed || null,
      error: r.error,
      warnings: r.warnings,
      words: phasesSpokenWords(r.phases),
      lineCount: r.phases.reduce((n, p) => n + p.lines.length, 0),
      phaseCounts: phases.map((p) => ({ key: p.key, title: p.title, lines: p.lines.length })),
    });
    setMode('studio');
    setStudioTab('script');
    return { autoFilledTitle, autoFilledHook };
  };

  const runAutoStructure = async ({ onStatusChange } = {}) => {
    const raw = scriptText.trim();
    if (!raw) return;
    if (episode.blocks.length && !window.confirm('AI Auto Structure mengganti script 5 phase episode ini. Lanjut?')) return;
    setStructuring(true);
    setQuotaHint(false);
    setFallbackInfo(null);
    setBusyText('Menganalisis naskah...');
    const status = (s) => {
      onStatus(s);
      onStatusChange?.(s.message);
    };
    try {
      const r = await structureFullScript(raw, {
        onStatus: status,
        seriesContext: currentSeriesContext(),
        pronounRegister: episode.pronounRegister,
      });

      if (r.cloudFailed) {
        setFallbackInfo({
          active: true,
          reason: r.error || 'Semua model cloud sedang sibuk (503) atau belum ada Gemini API key.',
        });
        setQuotaHint(true);
        setBridgeOpen(false);
        notify(
          'warn',
          r.noApiKey
            ? 'Gemini API key belum disetel — gunakan Smart Local Structurer (0 Kuota) atau AI Bridge.'
            : 'Semua model cloud sedang sibuk (503/kuota) — pilih jalur instan tanpa buntu di bawah.'
        );
        return;
      }

      const pkg = applyStructured(r, raw, { autoDraftPackaging: true });
      setFallbackInfo(null);
      setQuotaHint(false);
      setPanelOpen(false);
      setBridgeOpen(false);

      const blocking = r.issues.filter((i) => i.severity === 'error').length;
      const winningModel = (r.modelUsed || r.polish?.modelUsed || '').replace(/^models\//, '');
      const modelNote = winningModel
        ? `via ${winningModel}${r.fellBack ? ' (model cadangan)' : ''}`
        : '1:1 lokal';
      const polishNote = r.polish?.applied ? ` · ${r.polish.polishedCount}/5 Act dipoles` : '';
      const pkgParts = [];
      if (pkg.autoFilledTitle) pkgParts.push(`Judul “${shortLabel(pkg.autoFilledTitle, 28)}”`);
      if (pkg.autoFilledHook) pkgParts.push(`Hook “${pkg.autoFilledHook}”`);
      const pkgNote = pkgParts.length ? ` · ${pkgParts.join(' & ')} diisi otomatis` : '';
      const canonNote = blocking ? ` · ${blocking} canon error` : '';

      notify(
        blocking ? 'warn' : 'saved',
        `Selesai ${modelNote}: 5-Act tersusun bersih${polishNote}${pkgNote}${canonNote}.`
      );
    } catch (e) {
      setFallbackInfo({ active: true, reason: e.message });
      notify('error', e.message);
    } finally {
      setStructuring(false);
      setBusyText('');
    }
  };

  const runSmartLocalStructurer = () => {
    const raw = scriptText.trim();
    if (!raw) return;
    if (episode.blocks.length && !fallbackInfo?.active && !window.confirm('Smart Local Structurer mengganti script 5 phase episode ini. Lanjut?')) return;
    try {
      const r = architectOffline(raw, { pronounRegister: episode.pronounRegister });
      const pkg = applyStructured(r, raw, { autoDraftPackaging: true });
      setFallbackInfo(null);
      setQuotaHint(false);
      setPanelOpen(false);
      setBridgeOpen(false);
      const pkgNote = pkg.autoFilledTitle ? ` · Judul “${shortLabel(pkg.autoFilledTitle, 28)}” siap` : '';
      notify('saved', `Smart Local Structurer selesai (0 kuota): 5-Act & ${r.production.sfx.length} SFX tersusun${pkgNote}.`);
    } catch (e) {
      notify('error', e.message);
    }
  };

  const copyPromptAndOpenBridge = async () => {
    const raw = scriptText.trim();
    setFallbackInfo(null);
    setQuotaHint(false);
    setBridgeOpen(true);
    if (!raw) return;
    try {
      const prompt = buildCompactPrompt({
        numbered: numberScript(raw),
        loreContext: buildLorePromptContext(),
        seriesContext: currentSeriesContext(),
        includeSystem: true,
      });
      await copyText(prompt, 'Prompt disalin ke clipboard (0 kuota) — tempel JSON hasil chat di AI Bridge.');
    } catch (e) {
      notify('error', e.message);
    }
  };

  const runQuickSplit = () => {
    const raw = scriptText.trim();
    if (!raw) return;
    if (episode.blocks.length && !window.confirm('Quick Split mengganti script 5 phase episode ini. Lanjut?')) return;
    try {
      const r = structureLocally(raw, { pronounRegister: episode.pronounRegister });
      applyStructured(r, raw, { autoDraftPackaging: false });
      setFallbackInfo(null);
      setQuotaHint(false);
      notify('saved', `${r.locked ? 'FASE = Act terkunci 1:1. ' : ''}Quick Split selesai (0 quota).`);
    } catch (e) {
      notify('error', e.message);
    }
  };

  const handleAutoFixRetention = () => {
    const res = autoFixRetention(episode);
    if (!res.changed) {
      notify('info', 'Retensi 5-Act sudah seimbang — tidak ada blok monoton untuk diperbaiki.');
      return;
    }
    setUndoRetention({ episodeId: episode.id, blocks: episode.blocks });
    patch((e) =>
      withBlocks(
        e,
        res.blocks.map((b) => normalizeBlock({ ...b, pauseSeconds: pauseFromText(b.text) }))
      )
    );
    clearTimeout(actFlashTimerRef.current);
    setFlashActs({ seq: Date.now(), acts: res.actsFixed });
    actFlashTimerRef.current = setTimeout(() => setFlashActs(null), 780);
    notify('saved', res.summary);
  };

  const handleUndoRetention = () => {
    if (!undoRetention || undoRetention.episodeId !== episode.id) return;
    const restored = undoRetention.blocks;
    setUndoRetention(null);
    patch((e) => withBlocks(e, restored));
    notify('info', 'Auto-Fix Retention dibatalkan — dialog dikembalikan seperti semula.');
  };

  const revertPolish = () => {
    const snap = episode.polish.snapshot;
    if (!snap) return;
    patch((e) => {
      const next = applyPhasesToEpisode(e, snap.phases, e.rawScript);
      let ep = withBlocks(next, next.blocks);
      ep = { ...ep, productionSheet: mergeProductionSheet(e.productionSheet, snap.productionSheet), structuredAt: new Date().toISOString() };
      return { ...ep, polish: { ...e.polish, applied: false, revertedAt: new Date().toISOString() } };
    });
    notify('info', 'Reverted to the raw 5-phase split.');
  };

  const applyBridgeJson = async (jsonText) => {
    const raw = scriptText.trim();
    if (!raw) throw new Error('Paste your script in Full Script Input first.');
    if (episode.blocks.length && !window.confirm('Manual AI Bridge mengganti script 5 phase episode ini. Lanjut?')) return 'Cancelled. Nothing was changed.';
    const r = structureFromCompactJson(raw, jsonText, { pronounRegister: episode.pronounRegister });
    const pkg = applyStructured(r, raw, { autoDraftPackaging: true });
    setFallbackInfo(null);
    setQuotaHint(false);
    setBridgeOpen(false);
    setPanelOpen(false);
    const lineCount = r.phases.reduce((n, p) => n + p.lines.length, 0);
    const rows = r.production.sfx.length;
    const pkgNote = pkg.autoFilledTitle ? ` Auto-titled “${shortLabel(pkg.autoFilledTitle, 28)}”.` : '';
    const summary = `Applied: ${lineCount} lines in 5 Acts, ${rows} SFX ${rows === 1 ? 'row' : 'rows'}, ${r.lore.length} lore ${r.lore.length === 1 ? 'suggestion' : 'suggestions'}, ${r.issues.length} audit ${r.issues.length === 1 ? 'flag' : 'flags'}.${pkgNote} 0 API quota used.`;
    notify('saved', summary);
    return summary;
  };

  const saveCandidate = (c, { text, category }) => {
    try {
      addDiscoveredLore({ text, category, source: c.source });
      setCandidates((list) => list.filter((x) => x.id !== c.id));
      notify('created', `Lore “${shortLabel(text, 36)}” disimpan ke database.`);
    } catch (e) {
      notify('error', e.message);
    }
  };
  const dismissCandidate = (id) => {
    const target = candidates.find((x) => x.id === id);
    setCandidates((list) => list.filter((x) => x.id !== id));
    if (target) notify('info', `Saran lore “${shortLabel(target.text, 32)}” diabaikan.`);
  };

  const pinRules = () => {
    const p = makePinned(episode);
    if (!p) return;
    try {
      setPinned(savePinnedRules(p));
      notify('saved', 'Director rules pinned for your next episode.');
    } catch (e) {
      notify('error', e.message);
    }
  };
  const unpinRules = () => {
    savePinnedRules(null);
    setPinned(null);
    notify('info', 'Pinned director rules cleared.');
  };

  const updateEpisodeFields = useCallback((id, changes) => patchEpisode(id, (e) => ({ ...e, ...changes })), [patchEpisode]);

  // ----- episode list (Quick Create, Inline Rename, Delete with named expressive feedback) -----
  const openQuickCreate = useCallback(() => setQuickCreateOpen(true), []);

  const createNewEpisodeWithTitle = useCallback(
    (rawTitle) => {
      const finalTitle = String(rawTitle || '').trim() || nextUntitledEpisodeTitle(episodes);
      const ep = createEpisode({ title: finalTitle });
      setEpisodes((list) => [ep, ...list]);
      setActiveId(ep.id);
      setMode('studio');
      setStudioTab('script');
      triggerEpisodeFlash(`new:${ep.id}`);
      notify('created', `Episode “${ep.title}” dibuat.`);
    },
    [episodes, notify, triggerEpisodeFlash]
  );

  const renameActiveEpisode = useCallback(
    (nextTitle) => {
      const trimmed = String(nextTitle || '').trim();
      if (!trimmed || trimmed === (episode.title || '').trim()) return;
      patch((ep) => withPackaging(ep, { title: trimmed }));
      triggerEpisodeFlash(`rename:${episode.id}`);
      notify('renamed', `Episode diubah menjadi “${trimmed}”.`);
    },
    [episode.id, episode.title, notify, patch, triggerEpisodeFlash]
  );

  const removeEpisode = ({ skipConfirm = false } = {}) => {
    const deletedTitle = episode.title || 'Untitled episode';
    if (!skipConfirm && !window.confirm(`Delete "${deletedTitle}"? This cannot be undone.`)) return;
    try {
      deleteEpisode(episode.id);
    } catch (e) {
      notify('error', e.message);
    }
    const rest = episodes.filter((e) => e.id !== episode.id);
    const next = rest.length ? rest : [createEpisode({ title: nextUntitledEpisodeTitle([]) })];
    setEpisodes(next);
    setActiveId(next[0].id);
    notify('deleted', `Episode “${deletedTitle}” dihapus.`);
  };

  // ----- pipeline -----
  const setPipelineStep = (n) => patch((e) => ({ ...e, ...pipelineFields(n, false) }));
  const setPublished = (on) => patch((e) => ({ ...e, ...(on ? pipelineFields(5, true) : pipelineFields(5, false)) }));

  // ----- Ctrl+K command palette -----
  const goStudioTab = (tab) => {
    setMode('studio');
    setStudioTab(tab);
  };
  const openSettings = useCallback(() => setIntegrationsOpen(true), []);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const openCoach = useCallback(() => setCoachOpen(true), []);
  const openLore = useCallback(() => setLoreOpen(true), []);
  const openIdeaPicker = useCallback(() => setIdeaPickerOpen(true), []);
  const openTeaser = useCallback(() => setTeaserOpen(true), []);

  const handleCoachAction = (action) => {
    if (!action?.type) return;
    switch (action.type) {
      case 'applyCut':
        patch((e) => withBlocks(e, applyCut(e.blocks, action.enabledIds || [])));
        notify('saved', 'Recommended expansion cut applied.');
        break;
      case 'generateExpansions':
        setMode('studio');
        setStudioTab('script');
        suggestExpansions();
        break;
      case 'disableBlock':
        patch((e) => withBlocks(e, setBlockEnabled(e.blocks, action.blockId, false)));
        notify('saved', 'Expansion block disabled.');
        break;
      case 'focusBlock':
        setMode('studio');
        setStudioTab('script');
        setCoachOpen(false);
        notify('warn', 'Review the flagged core block in 5-Act Script.');
        break;
      case 'generateThumbnail':
        setMode('studio');
        setStudioTab('packaging');
        setCoachOpen(false);
        break;
      case 'rebuildChapters':
        patch((e) => withBlocks(e, e.blocks));
        notify('saved', 'YouTube chapters rebuilt from the current 5 Acts.');
        break;
      default:
        break;
    }
  };

  const handleCoachMetrics = (changes) => patch((e) => ({ ...e, metrics: { ...e.metrics, ...changes } }));

  const commands = paletteOpen
    ? buildCommands({
        goMode: setMode,
        goDashboard: (tab) => goDashboard(tab),
        goStudio: goStudioTab,
        newEpisode: openQuickCreate,
        openIdeaPicker,
        openTeaser,
        openCoach,
        openLore,
        openRecording: () => {
          goStudioTab('script');
          if (!episode.blocks.length) return notify('warn', 'Write or structure the 5 Acts first, then open the Recording Studio.');
          setStudioOpen(true);
          return undefined;
        },
        autoStructure: () => {
          goStudioTab('script');
          if (!scriptText.trim()) {
            setPanelOpen(true);
            return notify('warn', 'Paste your script in Full Script Input first, then run AI Auto Structure.');
          }
          return runAutoStructure();
        },
        copyCleanVo,
        copyNotion: copyForNotion,
        exportBackup: () => {
          try {
            downloadWorkspaceBackup();
            notify('saved', 'Workspace backup downloaded. Your API key is never included.');
          } catch (e) {
            notify('error', e.message);
          }
        },
        openSettings,
        startFocus: () => setFocusSignal((n) => n + 1),
      })
    : [];

  // ----- header status pills -----
  const keyCount = getConfiguredApiKeys(settings.geminiApiKey).length;
  const activeModel = keyCount ? getActiveHealthyModelLabel(settings) : null;
  const activeModelShort = activeModel?.short || '';
  const activeModelCascaded = Boolean(activeModel?.cascaded);
  const gemini = useMemo(() => {
    if (!keyCount) return { tone: 'idle', label: 'AI not set up' };
    const keySuffix = keyCount > 1 ? ` · ${keyCount} keys` : '';
    return {
      tone: 'ok',
      label: `${activeModelShort}${keySuffix}`,
      tooltip: activeModelCascaded
        ? `Smart Cascade aktif (model utama sedang cooldown 4m) · memakai ${activeModelShort}${keySuffix}`
        : `Gemini aktif: ${activeModelShort}${keySuffix}`,
    };
  }, [keyCount, activeModelShort, activeModelCascaded]);
  const ytConnected = isAuthenticated();
  const ytSyncedAt = episode.youtube.syncedAt;
  const ytClientId = settings.googleClientId;
  const yt = useMemo(
    () =>
      ytConnected
        ? { tone: 'ok', label: 'YouTube connected' }
        : ytSyncedAt
          ? { tone: 'ok', label: `Synced ${new Date(ytSyncedAt).toLocaleDateString()}` }
          : ytClientId
            ? { tone: 'warn', label: 'Ready to sync' }
            : { tone: 'idle', label: 'YouTube not set up' },
    [ytConnected, ytSyncedAt, ytClientId]
  );

  const onScriptTab = studioTab === 'script';
  const rulesBlock = useMemo(() => buildReviewRulesBlock(episodes, episode.id), [episodes, episode.id]);
  const activePinned = pinned && pinned.episodeId !== episode.id ? pinned : null;

  return (
    <div className="flex min-h-screen min-w-0 flex-col overflow-x-clip bg-[#09090B] text-[#FAFAFA]">
      <TopBar mode={mode} onMode={setMode} gemini={gemini} yt={yt} onSettings={openSettings} onPalette={openPalette} episodes={episodes} liveSessions={liveSessions} notify={notify} focusSignal={focusSignal} />

      <main className="mx-auto w-full max-w-[1760px] min-w-0 flex-1 space-y-2.5 px-3 py-2.5 sm:px-4">
        {mode === 'dashboard' ? (
          <DashboardView
            tab={dashTab}
            onTab={setDashTab}
            episodes={episodes}
            onEpisodeChange={(ep) => patchEpisode(ep.id, () => ep)}
            onEpisodeFields={updateEpisodeFields}
            notify={notify}
            refreshKey={integrationsOpen}
            onOpenSettings={openSettings}
            lore={{ candidates, onSave: saveCandidate, onDismiss: dismissCandidate, onDismissAll: () => setCandidates([]) }}
            vault={{ ideas: ideaVault, onAdd: addManualIdea, onDelete: deleteIdea, onUpdate: updateIdea, onTurn: turnIdeaIntoEpisode, onOpenPicker: openIdeaPicker }}
            swipe={{ items: swipeFile, onAdd: addSwipeEntry, onDelete: deleteSwipe, has: (v) => hasVideoSwipe(swipeFile, v), onSaveVideo: saveVideoToSwipe }}
            schedule={{ sessions: liveSessions, plans: calendarPlans, onPlans: setCalendarPlans, prefs: schedulePrefs, onPrefs: setSchedulePrefs, onSessionUpdate: updateLiveSession }}
          />
        ) : mode === 'live' ? (
          <Suspense fallback={VIEW_FALLBACK}>
            <LiveStudioTab
              sessions={liveSessions}
              activeId={activeLiveId}
              onSelect={setActiveLiveId}
              onNew={newLiveSession}
              onDuplicate={duplicateLive}
              onDelete={deleteLive}
              onUpdate={updateLiveSession}
              notify={notify}
              hasKey={keyCount > 0}
              onSendToRecording={setLiveRecording}
              qa={{ questions: qaDeck, onChange: setQaDeck }}
              supporters={{ sheet: supporters, onChange: setSupporters }}
            />
          </Suspense>
        ) : (
          <>
            <EpisodeBar
              episodes={episodes}
              episode={episode}
              flashKey={flashEpKey}
              onSelect={setActiveId}
              onRename={renameActiveEpisode}
              onStep={setPipelineStep}
              onPublish={setPublished}
              onNew={openQuickCreate}
              onFromIdea={openIdeaPicker}
              onQuickTeaser={openTeaser}
              onCoach={openCoach}
              onImport={() => setSopOpen(true)}
              onDelete={removeEpisode}
              showRecording={onScriptTab}
              recordingDisabled={!episode.blocks.length}
              onRecording={() => setStudioOpen(true)}
              onExport={exportEpisode}
              onCopyNotion={copyForNotion}
              onCopyVo={copyCleanVo}
              onDuplicate={duplicateActive}
            />
            <SubTabs tabs={STUDIO_TABS} value={studioTab} onChange={setStudioTab} label="Episode Studio sections" />

            <div role="tabpanel" aria-label={studioTab}>
              <Suspense fallback={VIEW_FALLBACK}>
                {studioTab === 'script' && (
                  <ScriptStudioView
                    episode={episode}
                    episodes={episodes}
                    patch={patch}
                    notify={notify}
                    actions={actions}
                    pinned={activePinned}
                    onUnpin={unpinRules}
                    auditIssues={report?.issues || []}
                    onPronounChange={(v) => patch((e) => ({ ...e, pronounRegister: v }))}
                    onOpenLore={openLore}
                    refImage={refImage}
                    onOpenPackaging={() => setStudioTab('packaging')}
                    paste={{
                      text: scriptText,
                      onTextChange: setScriptText,
                      onPasteText: handlePasteText,
                      onAutoStructure: runAutoStructure,
                      onQuickSplit: runQuickSplit,
                      onSmartLocalStructure: runSmartLocalStructurer,
                      onCopyPromptAndOpenBridge: copyPromptAndOpenBridge,
                      onDismissFallback: () => {
                        setFallbackInfo(null);
                        setQuotaHint(false);
                      },
                      onClear: clearScript,
                      busy: structuring,
                      busyText,
                      loreCount: candidates.length,
                      onReviewLore: () => goDashboard('lore'),
                      report,
                      onCloseReport: () => setReport(null),
                      expanded: panelOpen,
                      onExpandedChange: setPanelOpen,
                      bridgeOpen,
                      onToggleBridge: () => setBridgeOpen((v) => !v),
                      quotaHint,
                      fallback: fallbackInfo,
                    }}
                    bridge={{ open: bridgeOpen, seriesContext: currentSeriesContext(), onApply: applyBridgeJson, onClose: () => setBridgeOpen(false) }}
                    ai={{
                      busy,
                      busyText,
                      polishingAct,
                      undo: undoPolish && undoPolish.episodeId === episode.id ? undoPolish : null,
                      onUndo: undoLastPolish,
                      onSuggest: suggestExpansions,
                      onPolish: polishPhase,
                      onCopyPrompt: copyPolishPrompt,
                      onMergeLegacy: mergeLegacy,
                      onRevertPolish: revertPolish,
                      flashActs,
                      onAutoFixRetention: handleAutoFixRetention,
                      canUndoRetention: Boolean(undoRetention && undoRetention.episodeId === episode.id),
                      onUndoRetention: handleUndoRetention,
                    }}
                  />
                )}
                {studioTab === 'packaging' && (
                  <PackagingTab
                    episode={episode}
                    patch={patch}
                    notify={notify}
                    seriesContext={currentSeriesContext()}
                    busy={busy}
                    busyText={busyText}
                    hasKey={keyCount > 0}
                    refImage={refImage}
                    onPickImage={setRefImage}
                    onClearImage={() => setRefImage(null)}
                    packetInfo={packetInfo}
                    onGeneratePackets={generatePackets}
                    onGenerateSeo={generateThumbnailAndSeo}
                    onCopyNotion={copyForNotion}
                    onOpenLore={openLore}
                    swipeItems={swipeFile}
                  />
                )}
                {studioTab === 'review' && (
                  <EpisodeReviewPanel
                    key={episode.id}
                    episode={episode}
                    episodes={episodes}
                    patch={patch}
                    notify={notify}
                    seriesContext={currentSeriesContext()}
                    rulesBlock={rulesBlock}
                    hasKey={keyCount > 0}
                    pinned={pinned}
                    onPin={pinRules}
                    onUnpin={unpinRules}
                    onOpenAnalytics={() => goDashboard('analytics')}
                    vault={{ ideas: ideaVault, has: (idea) => hasIdea(ideaVault, idea), onSave: saveIdea }}
                  />
                )}
                {studioTab === 'short' && (
                  <TikTokStudioTab draft={shortDraft} setDraft={setShortDraft} episode={episode} notify={notify} hasKey={keyCount > 0} onSendToRecording={setShortRecording} />
                )}
              </Suspense>
            </div>
          </>
        )}
      </main>

      <footer className="mx-auto mt-auto w-full max-w-[1760px] border-t border-white/[0.06] px-3 pb-6 pt-3 text-[13px] text-zinc-400 sm:px-4">
        VScript v{APP_VERSION} · Audio Workstation
      </footer>

      {quickCreateOpen && (
        <Suspense fallback={null}>
          <QuickCreateEpisodeModal
            open
            onClose={() => setQuickCreateOpen(false)}
            episodes={episodes}
            onCreate={createNewEpisodeWithTitle}
          />
        </Suspense>
      )}
      {paletteOpen && (
        <Suspense fallback={null}>
          <CommandPaletteModal open onClose={() => setPaletteOpen(false)} commands={commands} />
        </Suspense>
      )}
      {integrationsOpen && (
        <Suspense fallback={null}>
          <IntegrationsModal open onClose={() => setIntegrationsOpen(false)} onSaved={setSettings} onRestored={reloadWorkspace} />
        </Suspense>
      )}
      {coachOpen && (
        <Suspense fallback={null}>
          <EpisodeCoachModal
            open
            onClose={() => setCoachOpen(false)}
            episode={episode}
            hasKey={keyCount > 0}
            busy={busy}
            busyText={busyText}
            onAction={handleCoachAction}
            onMetricChange={handleCoachMetrics}
            notify={notify}
          />
        </Suspense>
      )}
      {loreOpen && (
        <Suspense fallback={null}>
          <LoreManagerModal open onClose={() => setLoreOpen(false)} notify={notify} />
        </Suspense>
      )}
      {ideaPickerOpen && (
        <Suspense fallback={null}>
          <QuickIdeaPickerModal
            open
            onClose={() => setIdeaPickerOpen(false)}
            ideas={ideaVault}
            episodes={episodes}
            onDelete={deleteIdea}
            onUpdate={updateIdea}
            onTurn={turnIdeaIntoEpisode}
          />
        </Suspense>
      )}
      {teaserOpen && (
        <Suspense fallback={null}>
          <QuickTeaserModal
            open
            onClose={() => setTeaserOpen(false)}
            draft={shortDraft}
            setDraft={setShortDraft}
            episode={episode}
            notify={notify}
            hasKey={keyCount > 0}
            onSendToRecording={setShortRecording}
          />
        </Suspense>
      )}
      {sopOpen && (
        <Suspense fallback={null}>
          <SopImportModal open onClose={() => setSopOpen(false)} episode={episode} onApply={applySop} />
        </Suspense>
      )}
      {studioOpen && (
        <Suspense fallback={null}>
          <TeleprompterModal open onClose={() => setStudioOpen(false)} episode={episode} onMergeLegacy={mergeLegacy} notify={notify} />
        </Suspense>
      )}
      {Boolean(shortRecording) && (
        <Suspense fallback={null}>
          <TeleprompterModal open onClose={() => setShortRecording(null)} episode={shortRecording} notify={notify} />
        </Suspense>
      )}
      {Boolean(liveRecording) && (
        <Suspense fallback={null}>
          <TeleprompterModal open onClose={() => setLiveRecording(null)} episode={liveRecording} notify={notify} />
        </Suspense>
      )}

      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

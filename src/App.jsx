import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DashboardView from './components/DashboardView.jsx';
import EpisodeBar from './components/EpisodeBar.jsx';
import SubTabs, { STUDIO_TABS } from './components/SubTabs.jsx';
import TopBar from './components/TopBar.jsx';
import './App.css';
import { SHORT_CUT_TARGET_SECONDS, STORAGE_KEYS, pipelineFields, createEpisode, normalizeBlock, normalizePhaseHeaders, normalizePolish, normalizeProductionSheet, pauseFromText, selectPacket } from './core/schema.js';
import { mergeLegacyBlocks } from './core/legacyMerge.js';
import { downloadWorkspaceBackup } from './core/backupDownload.js';
import { buildCommands } from './core/commands.js';
import { buildCleanVoText, buildEpisodeExport, buildNotionMarkdown, downloadText, exportFileName } from './core/episodeExport.js';
import { duplicateEpisode } from './core/episodeHelpers.js';
import { addIdea, buildIdeaSeedBlock, hasIdea, ideaEpisodeTitle, ideaSeedOf, manualIdea } from './core/ideaVault.js';
import { applyCut, formatImpact, isInCut, planCut, setBlockEnabled } from './core/retentionEngine.js';
import { analyzeReferenceImageAndGenerateThumbnailPackets, architectScript, generateExpansionModules, insertExpansions, MODEL_CHAIN, polishPhaseText, structureFullScript } from './core/geminiService.js';
import { buildPolishPrompt } from './core/phasePolish.js';
import { buildReviewRulesBlock, ACT_LABELS } from './core/reviewEngine.js';
import { buildPinnedRulesBlock, makePinned } from './core/pinnedRules.js';
import { buildLorePromptContext, addDiscoveredLore } from './core/loreStore.js';
import { actTitleOf, applySeo, withBlocks } from './core/episodeHelpers.js';
import { applyPhasesToEpisode, applyProductionToEpisode, buildProductionSheet, mergeProductionSheet, phasesSpokenWords, rawSpokenWords, structureFromCompactJson, structureLocally, withPhaseTitles } from './core/scriptStructurer.js';
import { buildSeriesContext } from './core/seriesContext.js';
import { createLiveSession, duplicateLiveSession } from './core/liveStudio.js';
import { addSwipe, hasVideoSwipe, swipeFromVideo } from './core/swipeFile.js';
import { APP_VERSION } from './core/version.js';
import { isAuthenticated } from './core/youtubeService.js';
import { deleteEpisode, loadCalendarPlans, loadContinuityPresets, loadEpisodes, loadIdeaVault, loadLiveSessions, loadLoreRules, loadPinnedRules, loadQaDeck, loadSchedulePrefs, loadSettings, loadShortDraft, loadSupporters, loadSwipeFile, parseApiKeys, saveCalendarPlans, saveEpisodes, saveIdeaVault, saveLiveSessions, savePinnedRules, saveQaDeck, saveSchedulePrefs, saveShortDraft, saveSupporters, saveSwipeFile } from './core/storageAdapter.js';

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
  <div role="status" aria-live="polite" className="rounded-xl border border-[#27272a] bg-[#121215] px-4 py-8 text-center text-sm text-zinc-400">
    Loading workspace...
  </div>
);

// VScript v1.9.0. UI language: English. Creator content (scripts, titles, descriptions) is Bahasa Indonesia.
// Layout: top bar (Dashboard | Episode Studio | Live Studio). Dashboard is global; Episode Studio is per episode; Live Studio is per live session.
// This file owns state and AI calls. Every screen lives in src/components.

const TOAST_TONES = {
  ok: 'border-emerald-500/40 text-emerald-300',
  warn: 'border-amber-500/40 text-amber-300',
  error: 'border-rose-500/40 text-rose-300',
};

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
  const [settings, setSettings] = useState(loadSettings);
  const [mode, setMode] = useState('dashboard'); // dashboard | studio | live
  const [dashTab, setDashTab] = useState('analytics'); // analytics | lore | series | ideas | swipe | schedule
  const [studioTab, setStudioTab] = useState('script'); // script | packaging | review | short
  const [ideaVault, setIdeaVault] = useState(loadIdeaVault); // Comment-to-Idea Vault (v1.6.0)
  const [shortDraft, setShortDraft] = useState(loadShortDraft); // TikTok & IG Studio draft (v1.6.0)
  const [shortRecording, setShortRecording] = useState(null); // short-form script sent to the Recording Studio
  const [liveSessions, setLiveSessions] = useState(initLiveSessions); // v1.8.0 Live Studio sessions
  const [activeLiveId, setActiveLiveId] = useState(() => liveSessions[0].id);
  const [liveRecording, setLiveRecording] = useState(null); // bedtime story sent to the Recording Studio
  const [swipeFile, setSwipeFile] = useState(loadSwipeFile); // Hook & Title Bank (was the v1.8.0 Swipe File)
  const [calendarPlans, setCalendarPlans] = useState(loadCalendarPlans); // v1.9.0 standalone calendar plans
  const [qaDeck, setQaDeck] = useState(loadQaDeck); // v1.9.0 Live Studio Google Forms Q&A deck
  const [supporters, setSupporters] = useState(loadSupporters); // v1.9.0 Regular Supporters & Inside Jokes sheet
  const [paletteOpen, setPaletteOpen] = useState(false); // v1.9.0 Ctrl+K command palette
  const [focusSignal, setFocusSignal] = useState(0); // v1.9.0 palette -> start a focus sprint
  const [schedulePrefs, setSchedulePrefs] = useState(loadSchedulePrefs); // v1.8.0 Release Schedule pace
  const [pinned, setPinned] = useState(loadPinnedRules); // global pinned next-episode director rules
  const [polishingAct, setPolishingAct] = useState(null); // { act, text }
  const [undoPolish, setUndoPolish] = useState(null); // { episodeId, blockId, act, text }
  const [integrationsOpen, setIntegrationsOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false); // Recording Studio
  const [sopOpen, setSopOpen] = useState(false);
  const [coachOpen, setCoachOpen] = useState(false); // Episode Coach & Pre-Publish Health modal
  const [loreOpen, setLoreOpen] = useState(false); // Quick Lore & Visual Canon modal
  const [ideaPickerOpen, setIdeaPickerOpen] = useState(false); // Quick Idea Vault Picker modal
  const [teaserOpen, setTeaserOpen] = useState(false); // Quick Short-Form Teaser modal
  const [busy, setBusy] = useState(null); // 'seo' | 'exp' | 'packets' | null
  const [busyText, setBusyText] = useState('');
  const [, setOpenIds] = useState(() => new Set());
  const [refImageState, setRefImageState] = useState(null); // { episodeId, data } - not saved: images are too large for localStorage
  const [packetInfo, setPacketInfo] = useState(null);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  // Full Script Input panel + lore discovery
  const [scriptText, setScriptText] = useState('');
  const [structuring, setStructuring] = useState(false);
  const [candidates, setCandidates] = useState([]);
  const [report, setReport] = useState(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [bridgeOpen, setBridgeOpen] = useState(false); // Manual AI Bridge (0 Quota), inline under the Full Script Input
  const [quotaHint, setQuotaHint] = useState(false);

  useEffect(() => {
    document.title = 'VScript';
  }, []);

  const episode = episodes.find((e) => e.id === activeId) || episodes[0];
  // The reference image belongs to the episode being edited, so switching episodes naturally clears it.
  const refImage = refImageState?.episodeId === episode.id ? refImageState.data : null;
  const setRefImage = useCallback(
    (data) => setRefImageState(data ? { episodeId: episode.id, data } : null),
    [episode.id]
  );

  const notify = useCallback((kind, message) => {
    clearTimeout(toastTimer.current);
    setToast({ kind, message });
    toastTimer.current = setTimeout(() => setToast(null), 7000);
  }, []);

  // Progress text while the AI retries or switches model. Every status object from geminiService carries a ready-to-show `message`.
  const onStatus = useCallback((s) => setBusyText(s.message || 'Working...'), []);

  // Track the last saved or storage-hydrated reference for each autosaved slice so mount
  // (including React StrictMode) and cross-tab sync never trigger redundant writes or loops.
  const syncedEpisodesRef = useRef(episodes);
  const syncedIdeaVaultRef = useRef(ideaVault);
  const syncedShortDraftRef = useRef(shortDraft);
  const syncedLiveSessionsRef = useRef(liveSessions);
  const syncedSwipeFileRef = useRef(swipeFile);
  const syncedSchedulePrefsRef = useRef(schedulePrefs);
  const syncedCalendarPlansRef = useRef(calendarPlans);
  const syncedQaDeckRef = useRef(qaDeck);
  const syncedSupportersRef = useRef(supporters);

  // Independent 400 ms debounced autosave per store (only the changed store is serialized and written).
  useDebouncedStore(episodes, syncedEpisodesRef, saveEpisodes, notify);
  useDebouncedStore(ideaVault, syncedIdeaVaultRef, saveIdeaVault, notify);
  useDebouncedStore(shortDraft, syncedShortDraftRef, saveShortDraft, notify);
  useDebouncedStore(liveSessions, syncedLiveSessionsRef, saveLiveSessions, notify);
  useDebouncedStore(swipeFile, syncedSwipeFileRef, saveSwipeFile, notify);
  useDebouncedStore(schedulePrefs, syncedSchedulePrefsRef, saveSchedulePrefs, notify);
  useDebouncedStore(calendarPlans, syncedCalendarPlansRef, saveCalendarPlans, notify);
  useDebouncedStore(qaDeck, syncedQaDeckRef, saveQaDeck, notify);
  useDebouncedStore(supporters, syncedSupportersRef, saveSupporters, notify);

  // Sync changes written by another VScript tab so an older tab never silently overwrites newer data.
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
      setSettings(loadSettings());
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
          setSettings(loadSettings());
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

  // Patch by id so slow AI answers still land on the episode they were started for.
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
      patch((e) => withBlocks(e, insertExpansions(e.blocks, [block]))); // inserts after the last block of that act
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
      return next.blocks.length ? withBlocks(next, next.blocks) : next; // chapters follow the imported blocks
    });
    setOpenIds(new Set());
    const p = parsed.episode;
    const n = parsed.warnings.length;
    notify(n ? 'warn' : 'ok', `SOP applied: ${p.blocks.length} blocks, ${p.abPackets.length} A/B packages.${n ? ` ${n} ${n === 1 ? 'warning' : 'warnings'}, review them in the import dialog next time.` : ''}`);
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
      else notify('ok', 'Title, thumbnail text, tags, Notion notes, Shorts cut and SFX keywords updated.');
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
      notify(r.warnings.length ? 'warn' : 'ok', `3 A/B packets ready. Option 1 is active.${r.warnings.length ? ' Check the warnings below the button.' : ''}`);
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
      // Offline modules are placeholders, so they start switched OFF and stay out of the cut.
      const mods = r.modules.map((m) => normalizeBlock({ ...m, isEnabled: !r.offline }));
      patchEpisode(id, (e) => withBlocks(e, insertExpansions(e.blocks, mods)));
      setOpenIds((s) => new Set([...s, ...mods.map((m) => m.id)]));
      const added = mods.reduce((sum, m) => sum + m.seconds, 0);
      notify(r.offline ? 'warn' : 'ok', r.offline ? `Added ${mods.length} draft modules, switched OFF. ${r.error ? `Gemini failed (${r.error}). ` : ''}Write your own lines in each card.` : `Added ${mods.length} expansion modules (${formatImpact(added)}).`);
    } catch (e) {
      notify('error', e.message);
    } finally {
      setBusy(null);
      setBusyText('');
    }
  };

  // Pasting only stores the text. No API call happens until AI Auto Structure or the Manual AI Bridge runs.
  const handlePasteText = useCallback(
    (text) => {
      setScriptText(text);
      setReport(null);
      notify('ok', `Script ditempel: ${rawSpokenWords(text).toLocaleString()} kata.`);
    },
    [notify]
  );

  const clearScript = () => {
    setScriptText('');
    setReport(null);
  };

  // Everything the AI must know besides the script: series recap, pinned director rules, rules from past reviews.
  const currentSeriesContext = () =>
    [
      buildSeriesContext(episode, episodes, loadContinuityPresets()),
      buildPinnedRulesBlock(pinned, episode.id),
      buildIdeaSeedBlock(episode),
      buildReviewRulesBlock(episodes, episode.id, 9, pinned?.rules || []),
    ]
      .filter(Boolean)
      .join('\n\n');

  // ----- Polish Phase: one request, one phase -----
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
      notify('ok', `${ACT_LABELS[act - 1]} ${mode === 'expand' ? 'expanded' : 'polished'}. Other phases untouched.${r.fellBack ? ' A backup model answered.' : ''}`);
    } catch (e) {
      notify('error', e.kind === 'quota' ? `${e.message} Use Copy Prompt (0 Quota) for this phase.` : e.message);
    } finally {
      setPolishingAct(null);
    }
  };

  const copyPolishPrompt = async (act, mode) => {
    try {
      await navigator.clipboard.writeText(buildPolishPrompt(polishInput(act, mode, true)));
      notify('ok', `Prompt for ${ACT_LABELS[act - 1]} copied. Paste it in a free web chat, then paste the new text into the card. 0 quota used.`);
    } catch {
      notify('error', 'Could not copy automatically.');
    }
  };

  const undoLastPolish = () => {
    if (!undoPolish) return;
    setBlockText(undoPolish.episodeId, undoPolish.blockId, undoPolish.text);
    setUndoPolish(null);
  };

  // Merge Legacy Blocks: dozens of one-line blocks -> 5 Act cards. Headers, notes and the title leave the dialogue.
  const mergeLegacy = () => {
    const r = mergeLegacyBlocks(episode.blocks, episode.phases);
    patch((e) => {
      let next = withBlocks(e, r.blocks);
      next = { ...next, phaseHeaders: normalizePhaseHeaders({ ...next.phaseHeaders, ...r.headers }), structuredAt: new Date().toISOString() };
      if (r.title && (!e.title.trim() || e.title.trim() === 'Untitled episode')) next = { ...next, title: r.title };
      const sheet = normalizeProductionSheet(next.productionSheet);
      for (const [key, list] of Object.entries(r.notes)) {
        const eq = list.join(' · ');
        sheet.phases = sheet.phases.some((p) => p.key === key)
          ? sheet.phases.map((p) => (p.key === key ? { ...p, eq, edited: true } : p))
          : [...sheet.phases, { key, eq, ambience: '', edited: true }];
      }
      return { ...next, productionSheet: sheet };
    });
    notify('ok', `Merged ${r.before} blocks into ${r.after} Act cards. Every spoken line kept.`);
  };

  const exportEpisode = (format) => {
    downloadText(exportFileName(episode, format), buildEpisodeExport(episode, format), format === 'md' ? 'text/markdown' : 'text/plain');
    notify('ok', `Exported ${exportFileName(episode, format)}.`);
  };

  // Clipboard with a textarea fallback for browsers that block navigator.clipboard.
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
    notify('ok', okMessage);
  };

  // v1.6.0 Copy for Notion: one Markdown block (title, status, series, pronouns, words, runtime, chapters, SFX / EQ sheet).
  const copyForNotion = () => copyText(buildNotionMarkdown(episode, loadContinuityPresets()), 'Copied for Notion. Paste it into a Notion page: headings, bullets and the SFX checklist keep their format.');

  // v1.7.0 Copy Clean VO Text: spoken lines only, ready for CapCut PC / DaVinci Resolve auto-caption.
  const copyCleanVo = () => {
    const text = buildCleanVoText(episode);
    if (!text) return notify('warn', 'No spoken script yet. Write or structure the 5 Acts first.');
    return copyText(text, 'Clean VO text copied: spoken lines only, no [SFX], [PAUSE], vocal tags or stage directions.');
  };

  // v1.7.0 Duplicate: new Draft with the same series preset, pronoun register and setup (no script).
  const duplicateActive = () => {
    const ep = duplicateEpisode(episode);
    setEpisodes((list) => [ep, ...list]);
    setActiveId(ep.id);
    setStudioTab('script');
    notify('ok', `Duplicated as "${ep.title}". Series preset, pronoun register and setup were copied.`);
  };

  // ----- Comment-to-Idea Vault -----
  const saveIdea = (input) => {
    const r = addIdea(ideaVault, input);
    if (!r.idea) return;
    if (!r.added) return notify('warn', 'This comment is already in the Idea Vault.');
    setIdeaVault(r.list);
    notify('ok', 'Saved to the Idea Vault (Dashboard > Idea Vault).');
  };
  const deleteIdea = (id) => setIdeaVault((l) => l.filter((i) => i.id !== id));
  const updateIdea = (id, changes) => setIdeaVault((l) => l.map((i) => (i.id === id ? { ...i, ...changes } : i)));
  // v1.7.0 manual Quick-Add. Returns false for a duplicate so the form can say so.
  const addManualIdea = (fields) => {
    const r = addIdea(ideaVault, manualIdea(fields));
    if (!r.added) return r.idea ? false : true;
    setIdeaVault(r.list);
    notify('ok', 'Idea added to the vault.');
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
    notify('ok', 'New Draft episode created from the idea. It is open in Episode Studio.');
  };

  // ----- Live Studio sessions -----
  const updateLiveSession = useCallback((id, changes) => setLiveSessions((l) => l.map((s) => (s.id === id ? { ...s, ...changes, updatedAt: new Date().toISOString() } : s))), []);
  const newLiveSession = () => {
    const s = createLiveSession({});
    setLiveSessions((l) => [s, ...l]);
    setActiveLiveId(s.id);
    notify('ok', 'New live session with the 65-minute rundown template.');
  };
  const duplicateLive = () => {
    const cur = liveSessions.find((x) => x.id === activeLiveId) || liveSessions[0];
    const s = duplicateLiveSession(cur);
    setLiveSessions((l) => [s, ...l]);
    setActiveLiveId(s.id);
    notify('ok', 'Session duplicated (rundown and cast kept, story text cleared).');
  };
  const deleteLive = () => {
    const cur = liveSessions.find((x) => x.id === activeLiveId) || liveSessions[0];
    if (!window.confirm(`Delete "${cur.title}"? This cannot be undone.`)) return;
    const rest = liveSessions.filter((x) => x.id !== cur.id);
    const next = rest.length ? rest : [createLiveSession({})];
    setLiveSessions(next);
    setActiveLiveId(next[0].id);
  };

  // ----- Hook & Title Bank (formerly Swipe File) -----
  // Returns true when saved, 'empty' or 'duplicate' otherwise (the Hook Bank form reads it).
  const addSwipeEntry = (fields) => {
    const r = addSwipe(swipeFile, fields);
    if (!r.item) return 'empty';
    if (!r.added) return 'duplicate';
    setSwipeFile(r.list);
    notify('ok', 'Added to the Hook & Title Bank.');
    return true;
  };
  const deleteSwipe = (id) => setSwipeFile((l) => l.filter((x) => x.id !== id));
  const saveVideoToSwipe = (video) => {
    const r = addSwipe(swipeFile, swipeFromVideo(video, episodes));
    if (!r.added) return notify('warn', 'This video is already in the Hook Bank.');
    setSwipeFile(r.list);
    notify('ok', `Saved to the Hook Bank under ${r.item.trope}.${r.item.hook ? '' : ' No linked episode, so the hook is empty. Add it in Dashboard > Hook & Title Bank.'}`);
  };

  // A backup restore wrote to localStorage: reload everything the app keeps in state.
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
    setSettings(loadSettings());
    notify('ok', 'Backup restored. Episodes, lore, series, Live Studio sessions, Q&A deck, supporters, calendar plans, Hook & Title Bank, Idea Vault and pinned rules are reloaded.');
  };

  // Shared by the direct Gemini call and the Manual AI Bridge: same result shape, same episode update.
  const applyStructured = (r, raw) => {
    const now = new Date().toISOString();
    patchEpisode(episode.id, (e) => {
      const next = applyPhasesToEpisode(e, r.phases, raw);
      let ep = applyProductionToEpisode(withBlocks(next, next.blocks), r.production);
      ep = { ...ep, phaseHeaders: normalizePhaseHeaders(r.headers), structuredAt: now };
      if (r.title && (!e.title.trim() || e.title.trim() === 'Untitled episode')) ep = { ...ep, title: r.title };
      if (r.polish && r.rawPhases) {
        // Snapshot of the raw 5-phase split + its production sheet, for "Revert to Raw Script".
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
      manual: r.manual,
      error: r.error,
      warnings: r.warnings,
      words: phasesSpokenWords(r.phases),
      lineCount: r.phases.reduce((n, p) => n + p.lines.length, 0),
      phaseCounts: phases.map((p) => ({ key: p.key, title: p.title, lines: p.lines.length })),
    });
    setMode('studio');
    setStudioTab('script');
  };

  const runAutoStructure = async ({ onStatusChange } = {}) => {
    const raw = scriptText.trim();
    if (!raw) return;
    if (episode.blocks.length && !window.confirm('AI Auto Structure mengganti script 5 phase episode ini. Lanjut?')) return;
    setStructuring(true);
    setQuotaHint(false);
    setBusyText('Mengunci 5 phase & AI Script Doctor…');
    const status = (s) => {
      onStatus(s);
      onStatusChange?.(s.message);
    };
    try {
      const r = await structureFullScript(raw, { onStatus: status, seriesContext: currentSeriesContext(), pronounRegister: episode.pronounRegister });
      applyStructured(r, raw);
      if (r.error && /quota|429|503|busy|cooling|server/i.test(r.error)) setQuotaHint(true);
      const blocking = r.issues.filter((i) => i.severity === 'error').length;
      const lockNote = r.locked ? 'FASE = Act terkunci 1:1. ' : '';
      notify(
        r.offline || blocking || !r.polish ? 'warn' : 'ok',
        r.polish
          ? `${lockNote}AI Script Doctor selesai: ${r.polish.polishedCount}/5 phase dipolish.${r.lore.length ? ` ${r.lore.length} lore baru.` : ''}${blocking ? ` ${blocking} canon error, cek laporan.` : ''}${r.fellBack ? ' Model cadangan dipakai.' : ''}`
          : `${lockNote}Dibagi ke 5 phase tanpa polish: ${r.error ? `Gemini gagal (${r.error})` : 'tidak ada Gemini key'}.`
      );
    } catch (e) {
      notify('error', e.message);
    } finally {
      setStructuring(false);
      setBusyText('');
    }
  };

  // Quick Split (0 Quota): FASE/ACT headers locked 1:1 locally, or the proportional local split. No AI call.
  const runQuickSplit = () => {
    const raw = scriptText.trim();
    if (!raw) return;
    if (episode.blocks.length && !window.confirm('Quick Split mengganti script 5 phase episode ini. Lanjut?')) return;
    try {
      const r = structureLocally(raw, { pronounRegister: episode.pronounRegister });
      applyStructured(r, raw);
      notify('ok', `${r.locked ? 'FASE = Act terkunci 1:1. ' : ''}Quick Split selesai. 0 quota dipakai.`);
    } catch (e) {
      notify('error', e.message);
    }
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
    notify('ok', 'Reverted to the raw 5-phase split.');
  };

  // Manual AI Bridge: JSON text from a free web chat -> the same pipeline. Throws readable errors for the bridge panel.
  const applyBridgeJson = async (jsonText) => {
    const raw = scriptText.trim();
    if (!raw) throw new Error('Paste your script in Full Script Input first.');
    if (episode.blocks.length && !window.confirm('Manual AI Bridge mengganti script 5 phase episode ini. Lanjut?')) return 'Cancelled. Nothing was changed.';
    const r = structureFromCompactJson(raw, jsonText, { pronounRegister: episode.pronounRegister });
    applyStructured(r, raw);
    const rows = r.production.sfx.length;
    return `Applied: ${r.phases.reduce((n, p) => n + p.lines.length, 0)} lines in 5 Acts, ${rows} SFX ${rows === 1 ? 'row' : 'rows'}, ${r.lore.length} lore ${r.lore.length === 1 ? 'suggestion' : 'suggestions'}, ${r.issues.length} audit ${r.issues.length === 1 ? 'flag' : 'flags'}. 0 API quota used.`;
  };

  const saveCandidate = (c, { text, category }) => {
    try {
      addDiscoveredLore({ text, category, source: c.source });
      setCandidates((list) => list.filter((x) => x.id !== c.id));
      notify('ok', 'Masuk ke Lore Dio. Dipakai di prompt Gemini berikutnya.');
    } catch (e) {
      notify('error', e.message);
    }
  };
  const dismissCandidate = (id) => setCandidates((list) => list.filter((x) => x.id !== id));

  // Episode Review > Pin Rules to Next Episode: saved in the global studio state, read by every prompt of another episode.
  const pinRules = () => {
    const p = makePinned(episode);
    if (!p) return;
    try {
      setPinned(savePinnedRules(p));
      notify('ok', 'Rules pinned. Your next script and every new prompt will follow them.');
    } catch (e) {
      notify('error', e.message);
    }
  };
  const unpinRules = () => {
    savePinnedRules(null);
    setPinned(null);
  };

  // Series tab: link an episode to a series and edit its recap.
  const updateEpisodeFields = useCallback((id, changes) => patchEpisode(id, (e) => ({ ...e, ...changes })), [patchEpisode]);

  // ----- episode list -----
  const newEpisode = () => {
    const ep = createEpisode({});
    setEpisodes((list) => [ep, ...list]);
    setActiveId(ep.id);
    setStudioTab('script');
  };

  const removeEpisode = ({ skipConfirm = false } = {}) => {
    if (!skipConfirm && !window.confirm(`Delete "${episode.title || 'Untitled episode'}"? This cannot be undone.`)) return;
    try {
      deleteEpisode(episode.id);
    } catch (e) {
      notify('error', e.message);
    }
    const rest = episodes.filter((e) => e.id !== episode.id);
    const next = rest.length ? rest : [createEpisode({})];
    setEpisodes(next);
    setActiveId(next[0].id);
  };

  // ----- pipeline (v1.9.0): the clicked step becomes the active "In Progress" step -----
  const setPipelineStep = (n) => patch((e) => ({ ...e, ...pipelineFields(n, false) }));
  const setPublished = (on) => patch((e) => ({ ...e, ...(on ? pipelineFields(5, true) : pipelineFields(5, false)) }));

  // ----- Ctrl+K command palette (v1.9.0) -----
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
        notify('ok', 'Recommended expansion cut applied.');
        break;
      case 'generateExpansions':
        setMode('studio');
        setStudioTab('script');
        suggestExpansions();
        break;
      case 'disableBlock':
        patch((e) => withBlocks(e, setBlockEnabled(e.blocks, action.blockId, false)));
        notify('ok', 'Expansion block disabled.');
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
        notify('ok', 'YouTube chapters rebuilt from the current 5 Acts.');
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
        newEpisode: () => {
          newEpisode();
          setMode('studio');
        },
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
            notify('ok', 'Workspace backup downloaded. Your API key is never included.');
          } catch (e) {
            notify('error', e.message);
          }
        },
        openSettings,
        startFocus: () => setFocusSignal((n) => n + 1),
      })
    : [];

  // ----- header status pills -----
  const keyCount = useMemo(() => parseApiKeys(settings.geminiApiKey).length, [settings.geminiApiKey]);
  const gemini = useMemo(
    () =>
      !keyCount
        ? { tone: 'idle', label: 'AI not set up' }
        : { tone: 'ok', label: `${MODEL_CHAIN[0].replace('models/', '')}${keyCount > 1 ? ` · ${keyCount} keys` : ''}` },
    [keyCount]
  );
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
  const activePinned = pinned && pinned.episodeId !== episode.id ? pinned : null; // banner: rules from a previous review

  return (
    <div className="flex min-h-screen min-w-0 flex-col overflow-x-clip bg-[#09090b] text-zinc-100">
      <TopBar mode={mode} onMode={setMode} gemini={gemini} yt={yt} onSettings={openSettings} onPalette={openPalette} episodes={episodes} liveSessions={liveSessions} notify={notify} focusSignal={focusSignal} />

      <main className="mx-auto w-full max-w-[1760px] min-w-0 flex-1 space-y-3 px-3 py-3 sm:px-4">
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
              onSelect={setActiveId}
              onStep={setPipelineStep}
              onPublish={setPublished}
              onNew={newEpisode}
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
                    paste={{
                      text: scriptText,
                      onTextChange: setScriptText,
                      onPasteText: handlePasteText,
                      onAutoStructure: runAutoStructure,
                      onQuickSplit: runQuickSplit,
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

      <footer className="mx-auto mt-auto w-full max-w-[1760px] border-t border-[#27272a] px-3 pb-6 pt-3 text-[13px] text-zinc-500 sm:px-4">VScript v{APP_VERSION} · Dark audio workstation for @diovesper</footer>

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
          <TeleprompterModal open onClose={() => setStudioOpen(false)} episode={episode} onMergeLegacy={mergeLegacy} />
        </Suspense>
      )}
      {Boolean(shortRecording) && (
        <Suspense fallback={null}>
          <TeleprompterModal open onClose={() => setShortRecording(null)} episode={shortRecording} />
        </Suspense>
      )}
      {Boolean(liveRecording) && (
        <Suspense fallback={null}>
          <TeleprompterModal open onClose={() => setLiveRecording(null)} episode={liveRecording} />
        </Suspense>
      )}

      {toast && (
        <div role="status" aria-live="polite" className={`fixed bottom-4 right-4 z-[60] max-w-sm rounded-lg border bg-[#121215] px-4 py-3 text-sm shadow-xl ${TOAST_TONES[toast.kind]}`}>
          {toast.message}
        </div>
      )}
    </div>
  );
}

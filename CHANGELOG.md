# Changelog

All notable changes to **VScript** are documented here, newest first.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [1.14.0] - 2026-12-08

**Final Production Readiness Patch: Purge Retired Codenames & Unified Multi-Format API Keys (`AQ.` / `AIza`), Recording Studio Line-by-Line Precision & OBS-Synced Retake Markers, Pre-Roll `3-2-1` Countdown & Opt-In Live Mic Meter, and Persistent 1-Click `Auto-Package Release Kit`**

### Added
- **OBS-Synced Retake Log & Editor Marker Exporters (`src/core/retakeExport.js`, `src/components/TeleprompterModal.jsx`).** Added a drift-free **OBS Session Stopwatch** (`obsElapsedSec` + `Reset OBS Sync`) that starts automatically on first Play and keeps running while the teleprompter is paused so retake timestamps match continuous OBS recordings. Every `M` / `Mark Retake (M)` press reads live refs (`obsTime`, `scriptTime`, `actLabel`, ~50-char spoken `snippet`, and `lineIndex`), supports 1-click jump-to-line from `Retake Log`, focus-safe quick reason pills (`Keseleo`, `Noise motor`, `Napas`, `Salah baca`, `Volume`, `Ulang kalimat`), **`Backspace` / `ArrowLeft` 1-line rewind**, optional **`Auto-rewind on M`**, and 1-click exports for **`Audacity (.txt)`**, **`Premiere / DaVinci (.csv)`** (`HH:MM:SS:00`), and **`Copy List`**.
- **Pre-Roll `3-2-1` Countdown & Opt-In Live Mic Level Meter (`src/components/TeleprompterModal.jsx`).** Added a default-ON **`3-2-1`** pre-roll overlay (~650ms per step, skippable via `Space`) when starting from the top/restart, plus a strictly opt-in **`Mic Meter`** toggle (`getUserMedia({ audio: true })`) displaying real-time Emerald/Refined Rose signal levels, Crimson **`CLIP!`** peak hold (`> -1 dBFS`), and **`Muted?`** silence detection (`> 4s`), with friendly toast handling when no mic is available and guaranteed `track.stop()` + `audioContext.close()` cleanup on off/close/unmount.
- **Persistent 1-Click `Auto-Package Release Kit` (`src/core/releaseKit.js`, `src/components/PackagingTab.jsx`, `src/components/PackagingSide.jsx`).** Added a modular Release Kit engine using the healthy Gemini Flash cascade with a deterministic **0-quota local fallback** (0 dead-ends) and per-episode persistence in `vscript_release_kits_v1` (survives tab switches & browser reloads with 0 `schema.js` / `storageAdapter.js` mutations). Generates 3 Mobile-safe CTR title options (`≤ 56` chars) with 1-click **`Use Title`** syncing live to `YouTube Feed CTR Simulator`, full YouTube Description + 5-Act Chapter Timestamps + canon-safe `Dio V.` credits, warm in-character Dio Pinned Comment, comma-separated SEO Tags, **`Apply Description & Tags`**, and **`Copy Description + Chapters`**.

### Changed
- **Unified `Gemini API keys` List & Prefix-Agnostic Key Rotation (`src/components/IntegrationsModal.jsx`, `src/core/geminiService.js`).** Removed the duplicate `"Backup Gemini API Key (optional)"` input in favor of a single dynamic **`Gemini API keys`** list (`+ Add another key`), automatically merging any legacy `vscript_gemini_backup_key_v1` entry once without duplicates and deleting the legacy key. Accepts all non-empty trimmed key formats (`AQ.*`, `AIza*`, etc.), masks `AQ.••••••••••••` / `AIza••••••••••••` previews, and automatically rotates across `Key 1 → Key 2 → Key N` on HTTP `429` / `403` / `401` strictly via `x-goog-api-key` headers.

### Fixed
- **Total Codename Model Purge (`src/core/geminiService.js`, `src/components/IntegrationsModal.jsx`, `src/components/TopBar.jsx`, `src/App.jsx`).** Added boot, `localStorage`, model-detection, and UI guards (`sanitizeGeminiStorage`, `isInvalidGeminiModel`) that strip retired/fictional codename IDs (`hydrogen`, `neon`, `carbon`, `argon`, `gemini-3.7/3.8-flash`) from saved selections and discovered caches and automatically migrate to the top healthy Flash model (`models/gemini-2.5-flash`).
- **Recording Studio Line-by-Line Scroll Precision & Anti Spacebar Focus-Trap (`src/components/TeleprompterModal.jsx`, `src/components/AmbientTester.jsx`).** Added stable `data-line-index` attributes to every spoken dialogue line, generous `pt-[22vh] pb-[55vh]` spacers with smooth top/bottom edge fades so Act 1 lines never clip under the progress bar and final Act 5 lines center cleanly on the reading line, `isProgrammaticScrollRef` locks (~400ms) to prevent `onScroll` fight during smooth jumps, live reading-line detection during manual wheel/drag scroll (fixing the stuck `00:11` retake timestamp bug), and automatic `e.currentTarget.blur()` across all studio buttons/pills so `Space`, `M`, and `Backspace` never get trapped on toolbar controls.

## [1.13.0] - 2026-12-08

**Autonomous AI Engine, Anti-503 Smart Model Cascade, Session Circuit Breaker, Optional Backup API Key Rotation, 1-Click `Auto-Fix Retention` Script Doctor, and Zero Dead-End Smart Local Fallback**

### Added
- **Anti-503 Smart Model Cascade, 16s Fast-Fail, & 4-Minute Session Circuit Breaker (`src/core/geminiService.js`, `src/components/TopBar.jsx`, `src/App.jsx`).** Replaced retired placeholder model IDs with an active production Flash/Flash-Lite cascade (`models/gemini-2.5-flash` → `models/gemini-2.5-flash-lite` → `models/gemini-2.0-flash` → `models/gemini-2.0-flash-lite`), unlocked Flash-Lite fallbacks, and lowered per-attempt timeout to **16 seconds** (`REQUEST_TIMEOUT_MS = 16_000`). On HTTP `503`, `429`, `500`, `502`, `504`, or `AbortError`/timeout, the engine immediately cascades to the next healthy model after `~350ms` (0 repeated retries on stuck models) and records a **4-minute session circuit breaker** (`sessionCircuitBreaker`) so subsequent AI calls skip overloaded models automatically. Real-time Bahasa Indonesia status callbacks report live cascade hops and emit an Emerald toast naming the winning model.
- **Optional Backup Gemini API Key Rotation (`src/components/IntegrationsModal.jsx`, `src/core/geminiService.js`).** Added an accessible password-masked `"Backup Gemini API Key (optional)"` field (`id="gemini-backup-key"`, `name="gemini-backup-key"`) persisted in an independent optional `localStorage` key (`vscript_gemini_backup_key_v1`, 0 schema/adapter migrations). Automatically rotates to the backup key on HTTP `429` / `401` / `403` while strictly transmitting all keys via `x-goog-api-key` headers only.
- **1-Click `Auto-Fix Retention` — Autonomous Script Doctor (`src/core/retentionEngine.js`, `src/core/scriptHud.js`, `src/components/ScriptHud.jsx`, `src/components/ContextSections.jsx`, `src/components/ScriptAuditModal.jsx`, `src/components/PhaseEditor.jsx`, `src/components/PhaseCard.jsx`, `src/components/ScriptStudioView.jsx`, `src/App.jsx`).** Added a 1-click 0-quota **`Auto-Fix Retention`** button directly inside `Retention Diagnostics` whenever 5-Act monotony / wall-of-text or missing Act 1 vocal/pause hook triggers are detected. Deterministically splits long uncued dialogue blocks at natural sentence/clause boundaries with `[PAUSE 1.5s]` / `[PAUSE 2s]` and contextual vocal cues (`[SOFT]`, `[WHISPER]`, `[WARM]`, `[DEEP]`, `[LOW VOICE]`) without deleting or altering a single spoken word, flashes fixed Act cards (`.vs-flash-new`), updates the retention score live, and includes 1-click **`Undo`** snapshot support.
- **Autonomous Packaging Draft & Zero Dead-End Fallback (`src/core/scriptStructurer.js`, `src/core/geminiService.js`, `src/components/FullScriptPastePanel.jsx`, `src/App.jsx`).** Automatically drafts and fills a clean Mobile-safe CTR episode title (`≤ 56` chars) and 2–4 word `thumbnail.mainHook` whenever `AI Auto Structure`, `Manual AI Bridge`, or `Smart Local Structurer` runs on an episode with an empty/default `Untitled episode*` title or empty hook. When all cloud models fail simultaneously (`503`/offline/missing API key), `FullScriptPastePanel` displays a **Zero Dead-End Fallback** bar with **`Run Smart Local Structurer (0 Kuota)`** (upgraded `< 1s` `architectOffline` with 5-Act split, SFX/Pixabay extraction, EQ/ambience mix, and CTR title/hook) and **`Copy Prompt & Open AI Bridge`**.

### Fixed
- **Structural Heading Pre-Clean & `[SFX: ...]` Anti-Duplication (`src/core/phaseParser.js`, `src/core/scriptStructurer.js`).** Added `parseStructuralHeading` / `isStructuralHeadingLine` so raw structural headings (`Pembukaan & Kedatangan`, `Immersion`, `Re-Hook`, `Klimaks`, `Outro`, `[00:00 - 01:30] ...`) are mapped to Act boundaries and metadata without ever entering spoken Act dialogue. Prevented duplicate `[SFX: ...]` injection when a dialogue line already contains an inherent `[SFX: ...]` tag while still capturing its English Pixabay search keyword in `Production Sheet`.

## [1.12.1] - 2026-12-08

**Patch Release: 5-Act Retention Priority, Timestamp/Tag Parser Hardening, Manual AI Bridge Auto-Collapse, Feed Simulator Badge Overlap Fix, Thumbnail Canvas Palette Sweep, and Synced Title Length Rules**

### Fixed
- **5-Act Priority in `Retention Diagnostics` (`src/core/retentionEngine.js`, `src/components/ScriptHud.jsx`, `src/components/ScriptStudioView.jsx`).** `diagnoseRetention` now always prioritizes structured 5-Act data (`blocks` / `phases`) whenever at least 1 line of text exists in the 5-Act editor, falling back to `rawScriptText` (`Raw` mode) only when all 5 Acts are completely empty. Removed mid-word `truncate` clipping on the `YT Overlay` note in `ScriptHud.jsx` in favor of clean `whitespace-normal leading-snug` wrapping and added a subtle `5-Act` source badge.
- **Timestamp & Technical Tag Leaks in SFX and Title/Hook Inference (`src/core/phaseParser.js`, `src/core/scriptStructurer.js`, `src/core/sopParser.js`, `src/core/geminiService.js`, `src/App.jsx`).** Added strict `isTimestampOrHeadingCue` filtering across tag extraction, Production Sheet generation, AI line-index assembly, and SOP parsing so timestamp ranges (`[00:00 - 01:30]`, `00:00 - 01:30`) and Act headings never appear as `SFX:` rows. Added `sanitizeTitleCandidate` and `sanitizeBottomTag` across auto-fill paths so episode titles and thumbnail hooks never inherit raw timestamps, `[SFX: ...]` tags, or generic section headers (e.g. `Pembukaan & Kedatangan`).
- **Auto-Collapse `Manual AI Bridge` After Apply (`src/App.jsx`, `src/components/ManualAiBridge.jsx`).** Automatically collapses the `Manual AI Bridge` panel (and `Full Script Input` textarea) upon successful `Apply JSON to Editor`, emits an Emerald confirmation toast, and keeps the compact `Hasil AI Auto Structure` summary banner visible above `Act 1`.
- **`YOUR VIDEO` Badge Overlap in `YouTubeFeedSimulator.jsx`.** Moved the `YOUR VIDEO` indicator out of the 16:9 thumbnail image area to a high-contrast pill beside the `Dio V.` channel name so it never covers the `Top tag` pill or thumbnail text in either `YT Dark` or `YT Light` mode.
- **Final Yellow / Amber Sweep (`src/core/thumbnailCanvas.js`, `src/components/ProductionSheet.jsx`).** Replaced the amber radial backdrop glow and yellow `Top tag` pill on the 16:9 thumbnail canvas with Monochrome Pro + Refined Rose (`#F0789E` pill with `#09090B` text and soft obsidian-rose glow, 0 yellow/amber pixels). Replaced the brown-amber `SFX Ready` pill in `ProductionSheet.jsx` with a neutral pill (`bg-white/[0.06] border-white/[0.12] text-zinc-300`) when incomplete and Emerald when all SFX are ready.
- **Synchronized YouTube Title Length Thresholds (`src/core/episodeHelpers.js`, `src/components/PackagingSide.jsx`, `src/components/YouTubeFeedSimulator.jsx`).** Unified `Packaging & Canon checklist` and `Title Truncation & Clarity Check` on identical thresholds (Mobile safe ≤ 56 chars, Desktop safe ≤ 68 chars), consistent status copy (`Truncates on mobile`, `Truncates on desktop & mobile`), and exact hidden character counts (`length - limit`).

## [1.12.0] - 2026-12-08

**AVD Retention Diagnostics (0-Quota + YouTube Overlay), YouTube Feed CTR Simulator, Hook-to-Thumbnail Promise Bar, and Final Yellow / VideoRenderer Polish**

### Added
- **Local AVD Retention Diagnostics & Closed-Loop YouTube Overlay (`src/core/retentionEngine.js`, `src/core/scriptHud.js`, `ScriptHud.jsx`, `ContextSections.jsx`, `ScriptAuditModal.jsx`).** Added 100% browser-local (0 API quota), real-time retention auditing that runs immediately on both pasted raw scripts in `Full Script Input` and structured 5-Act scripts:
  1. **Act 1 Hook Pressure (0–30s):** Detects flat AI small-talk openers and missing emotional/conflict/sensory triggers in the first 30 seconds.
  2. **AI Monotony / Wall-of-Text Detector:** Flags contiguous dialogue blocks (> 95 words or > 40s) without vocal cues (`[WHISPER]`, `[DEEP]`, `[SOFT]`, etc.), `[PAUSE ...]`, or `[SFX: ...]`, naming the exact Act.
  3. **Act Pacing Imbalance:** Flags disproportionate Act 1–5 runtime splits (overlong Act 1 / Act 2 / Act 5 or rushed Act 4 Climax).
  4. **Closed-Loop YouTube Retention Overlay:** Maps cached channel historical drop-off curves (`loadYouTubeCache`) onto the active script's Act 1–5 boundaries, with a calm non-blocking hint when YouTube is not yet connected.
  Compact score pill and clickable warnings appear in `ScriptHud` and expand into full fix hints inside `ScriptAuditModal`.
- **YouTube Feed CTR Simulator (`YouTubeFeedSimulator.jsx`, `PackagingTab.jsx`, `PackagingSide.jsx`).** Added a lazy-loaded YouTube Home simulator displaying the active episode's **Thumbnail + Title + Duration + Channel (`Dio V.`)** side-by-side with neutral comparator cards, instant **Desktop Home / Mobile Feed** and **YT Dark / YT Light** toggles, automatic **Title Truncation & Clarity Check** (highlighting ~56-char mobile cutoff and warning if emotional/hook keywords are clipped), and a sleek dark 16:9 wireframe fallback when no thumbnail artwork has been uploaded yet.
- **Hook-to-Thumbnail Promise Bar (`ScriptStudioView.jsx`, `App.jsx`).** Added an ultra-slim collapsible strip (~38px) directly above Act 1 displaying a mini 16:9 thumbnail preview, active episode title, and a quick jump button to `Packaging & SEO`, keeping Act 1 and `Quick Cue Toolbar` above the fold at `1024×904`.

### Changed
- **Final Yellow / Sand Sweep & `VideoRenderer` Polish (`src/core/videoMaker.js`, `VideoRenderer.jsx`, `PacingBar.jsx`, `ScheduleTab.jsx`).** Updated the 9:16 video renderer canvas from golden-yellow glow/waveform/hook stroke to Monochrome Pro + Refined Rose (soft obsidian-rose radial glow, `#FAFAFA` → `#F0789E` gradient waveform, Refined Rose hook border). Replaced browser-default `Choose File` buttons in `VideoRenderer.jsx` with accessible Monochrome Pro custom upload controls (`id`/`name`/`<label htmlFor>`). Converted `Under 10m` in `PacingBar.jsx` to a clean neutral pill (`bg-white/[0.05] border-white/[0.12] text-zinc-300`) and `Upload gap` in `ScheduleTab.jsx` to subtle rose-slate (`bg-[#F0789E]/10 border-[#F0789E]/25 text-[#F4A5BE]`).

## [1.11.1] - 2026-12-08

**Monochrome Pro + Refined Rose Palette Sweep, Crisp White Primary CTAs, Neutral Disabled States, Balanced Tinted Pills, and Portal-Backed Toast Visibility Fix**

### Changed
- **Monochrome Pro + Refined Rose Global Palette (`src/index.css`, `ui.jsx`, `formKit.jsx`, `TopBar.jsx`, `FocusWidget.jsx`, `BrandMark.jsx`, `public/favicon.svg`, `App.jsx`).** Replaced pastel `#F5A6BA` primary CTA buttons (`Recording Studio`, `AI Auto Structure`, `Generate with AI`, `Start stream clock`, `AI Generate`, FocusWidget Play/Save, Create confirmations) with **Crisp White (`#FAFAFA`, hover `#E4E4E7`, active `#D4D4D8`)** and **Matte Obsidian (`#09090B`)** `font-semibold` text. Deepened the rose accent to **Refined Rose (`#F0789E` / `#E86A92`)** reserved strictly for `BrandMark`, active tab indicators, input focus rings, active progress bars, and subtle highlights. Updated footer text to `VScript v1.11.1 · Audio Workstation`.
- **Global Amber / Yellow / Orange Sweep.** Audited and replaced all remaining hardcoded `amber-*`, `yellow-*`, and `orange-*` utility classes across `ScheduleTab`, `ShortFormStudio`, `LiveRundown`, `QaDeckCard`, `BedtimeStoryEditor`, `PacingBar`, `ProductionSheet`, `AnalyticsPanel`, `LoreTab`, `SeriesTab`, `IdeaVaultTab`, `SwipeFileTab`, `PackagingTab`, `EpisodeReviewPanel`, `EpisodeCoachModal`, `IntegrationsModal`, `TeleprompterModal`, and secondary modals with Monochrome Pro + Refined Rose, reserving **Muted Sand (`#D4A359`)** solely for soft semantic warning pills (`Under 10m`, `Upload gap`, fallback notices).
- **Balanced Tinted Pill System (`src/core/schedule.js`, `ScheduleTab.jsx`, `src/core/speakers.js`, `BedtimeStoryEditor.jsx`, `src/core/cues.js`, `CueToolbar.jsx`).** Standardized calendar formats (`YouTube Long-Form` Signature Rose `#F0789E`, `TikTok / IG Reels` Soft Periwinkle `#A78BFA`, `Live Stream` Muted Mint `#34D399`, `Upload gap` Muted Sand `#D4A359`, `Today` Crisp White badge with Refined Rose border), cast speakers (`[DIO]` Signature Rose `#F0789E`, `[JULIAN]` Ice Sky Blue `#7DD3FC`, 3rd Soft Mint `#6EE7B7`, 4th+ Soft Lavender `#C4B5FD`), and vocal cues to cohesive tinted pills (`bg-[color]/10 border-[color]/25 text-[color]`).

### Fixed
- **Disabled Button Contrast Defect.** Replaced opacity-faded disabled styles (`disabled:opacity-45`/`50`, which produced muddy brown-pink disabled states) with a clean neutral dark grey surface (`bg-[#16161B] text-[#52525B] border border-white/[0.06] cursor-not-allowed shadow-none opacity-100`) across all shared and local button primitives.
- **Toast Notification Visibility & Complete Action Coverage (`ToastViewport.jsx`, `App.jsx`, `ui.jsx`, `LiveRundown.jsx`, `QaDeckCard.jsx`, `ScheduleTab.jsx`).** Mounted `ToastViewport` via React `createPortal(..., document.body)` at `fixed bottom-5 right-5 z-[9999]` so ancestor `overflow-x-clip` and stacking contexts can never clip or bury toasts, ensured `vs-toast-in` settles deterministically at `opacity: 1` (`forwards`), set ~3.5s default display duration, and wired missing toast emissions for Live Rundown segment Add/Delete, Q&A Delete, Calendar Plan Delete, and `CopyButton` clipboard copies.

## [1.11.0] - 2026-12-07

**Sakura Noir Design System Revamp, New VScript Brand Mark, Hybrid Tactile Spring & Expressive 3-Layer Feedback Engine, Quick Create & Inline Rename, Writer-First Script Studio (Focus Mode / Zen), and Zero Form Accessibility Issues**

### Added
- **New `VScript` Brand Mark & Favicon (`public/favicon.svg`, `BrandMark.jsx`, `TopBar.jsx`, `public/manifest.json`, `index.html`).** Replaced the legacy Vite icon and `VesperScript` manifest naming with a clean 2D geometric **Bold Ribbon Two-Tone `V` + Sparkle** mark (`#09090B` Matte Obsidian rounded tile, `#FAFAFA` left stem flowing smoothly at the bottom bend into `#F5A6BA` Sakura Pink right stem, accompanied by a 4-point Sakura sparkle engineered for `16×16` sharpness). Unified brand identity strictly around **`VScript`** across HTML `<title>`, PWA `manifest.json`, `TopBar`, footer, and tooltips.
- **Quick Create Episode Modal (`QuickCreateEpisodeModal.jsx`).** Clicking `New Blank Episode` in `+ New ▾` (or `+ New Episode` in `Ctrl+K`) opens a focused single-field title dialog with immediate auto-focus, `Enter`-to-create, guaranteed-unique fallback numbering (`Untitled episode`, `Untitled episode 2`, …), highlight flash on `EpisodeBar`, and a named Emerald confirmation toast.
- **1-Click Inline Episode Rename (`EpisodeBar.jsx`).** Added a pencil **Rename** button directly beside the episode selector (plus `Rename Episode` inside the `⋯` menu) that transforms the selector into an auto-focused inline text field (`Enter` or click-outside saves with toast confirmation; `Esc` cancels cleanly).
- **Focus Mode / Zen (`ScriptStudioView.jsx`, `PhaseEditor.jsx`).** Added a **`Focus Mode (Zen)`** toggle (`Esc` to exit) in the 5-Act Script toolbar that hides non-essential side and paste panels so the 5-Act editor spans full width with a compact inline quick-cue strip.
- **Expressive 3-Layer Feedback Engine (`ToastViewport.jsx`, `src/core/uiFeedback.js`).** Upgraded notifications to a stacked spring-animated toast viewport with status icons, semantic accent bars (Emerald `#34D399` for Created/Renamed/Saved, Crimson `#E11D48`/`#FB7185` for Deleted/Error, Sakura `#F5A6BA` for Copied/Info, Amber `#F59E0B` for Warning), item-specific naming, `.vs-flash-new` / `.vs-item-enter` / `.vs-item-exit` transitions, and `useActionLock` anti-double-click guards across **Episodes**, **Scenes / Acts (`PhaseCard`)**, **SFX Rows (`ProductionSheet`)**, **Idea Vault**, and **Lore**.

### Changed
- **Sakura Noir Design System (`src/index.css`, `ui.jsx`, `formKit.jsx`, `AppShell.jsx`, `TopBar.jsx`, `SubTabs.jsx`, `FocusWidget.jsx`, `ErrorBoundary.jsx`).** Elevated surfaces replace heavy border noise (`#09090B` Matte Obsidian canvas, `#111114` elevated panels, `#18181D` / `#202027` interactive fields, `border-white/[0.06]` subtle hairlines). Disciplined Sakura Pink (`#F5A6BA`, hover `#F9BDD0`, active `#E88EA6`) is reserved for primary CTAs with high-contrast `#09090B` `font-semibold` text, focus rings, and progress bars, while active navigation tabs use quiet-luxury `#1E1E26` surfaces with thin Sakura indicators and destructive actions use distinct Crimson (`#E11D48` / `#FB7185`). Raised micro-badge contrast (`0 quota`, version, sprint counter) and enforced `tabular-nums` across timers, durations, and word counters.
- **Writer-First Above-the-Fold Script Studio (`FullScriptPastePanel.jsx`, `PacingBar.jsx`, `ScriptHud.jsx`, `CueToolbar.jsx`, `FreshnessCheck.jsx`).** Compacted `PacingBar` into a single horizontal strip, slimmed `FullScriptPastePanel` into a 1-row bar when collapsed/empty, and converted `ScriptHud`'s canon paragraph into a 1-line collapsible **`Dio Canon Summary ▾`** so **Act 1** and **Quick Cue Toolbar** both sit completely above the fold at `1024×904` and `1440px`.
- **Dead Vite template asset cleanup.** Verified zero imports via impact audit and removed `src/assets/hero.png`, `src/assets/react.svg`, `src/assets/vite.svg`, and unused `src/index.html` (retaining active `src/App.css` imported by `src/App.jsx`).

### Fixed
- **`TopBar.jsx` `< xl` status indicator.** Replaced the ambiguous 2-dot pill that resembled a toggle switch with explicit clickable **`AI`** and **`YT`** status badges opening Settings with descriptive tooltips.
- **`PipelineTracker.jsx` step styling consistency.** Unified all non-active pending steps (including `3. SFX & Mix`) under consistent subdued Sakura Noir styling with clear Emerald done checks and Sakura active indicators.
- **Chrome DevTools Form Accessibility Issues (`91 → 0`).** Added `useId()` automatic `id`/`name` injection in `formKit.jsx` `Field`, replaced non-input `<label htmlFor>` target in `IntegrationsModal.jsx` `SecretInput` preview with a `readOnly` `<input>`, and added unique `id`, `name`, and `aria-label` attributes across all `<input>`, `<select>`, and `<textarea>` controls.

## [1.10.0] - 2026-12-07

**P0 Security & Stability Hardening, Atomic Backup Rollback & Multi-Tab Sync, Code-Splitting (-75% Entry Bundle), Revived Coach & Quick Modals, and 1024px Responsive Layout Declutter**

### Fixed
- **`selectPacket` runtime crash in Packaging & SEO.** Imported `selectPacket` in `src/App.jsx` so `Generate 3 A/B Packets` saves and activates Option 1 without throwing `ReferenceError`.
- **Gemini API key transport & network timeout guards.** Moved the Gemini API key out of URL query strings (`?key=...`) into the `x-goog-api-key` HTTP header (`geminiService.js`), and added `AbortController` timeouts to both `requestJson()` (60s / 20s) and `youtubeService.js` `apiGet()` (25s) with clear timeout errors so hung requests never stall the UI or rate-limit queue.
- **Model selection synchronization.** Updated `buildModelChain()` in `geminiService.js` to honor the user's selected model / `geminiModelOverride` from Settings first while continuing to block `EXCLUDED_MODELS` (such as `flash-lite`) and falling back to the default `MODEL_CHAIN`.
- **1024px horizontal overflow & sticky header alignment.** Added `min-w-0` and `overflow-x-clip` layout guards across `App.jsx`, `ui.jsx`, `ScriptHud.jsx`, and `FullScriptPastePanel.jsx`, compacted `TopBar` and `FocusWidget` below `xl`, and synced `--vs-header` dynamically via `ResizeObserver` so sticky sidebars never collide with the header.

### Added
- **Global `ErrorBoundary` with Emergency Backup.** Wrapped `<App />` in `src/components/ErrorBoundary.jsx` (Dark Audio Workstation recovery UI) featuring **Reload App** and **Export Emergency Backup** (downloads all `vscript_*` localStorage keys as JSON while stripping `geminiApiKey`).
- **Atomic `importBackup()` with snapshot & rollback + Multi-Tab Storage Sync.** `importBackup()` in `storageAdapter.js` now validates and normalizes payloads in memory, snapshots all `vscript_*` keys before writing, and automatically rolls back on write failures (e.g. `QuotaExceededError`), preserving v4–v6 compatibility. `App.jsx` now skips redundant mount autosaves and syncs cross-tab edits via `window.addEventListener('storage', ...)` without infinite write loops.
- **Episode Coach & Pre-Publish Health Modal (`EpisodeCoachModal.jsx`).** Activated `aiCoachEngine.js` (0-quota audit across Runtime, Retention, Pacing, Thumbnail, and SEO with one-click fixes + optional **Run AI Coach**) paired with `BenchmarkSections` (`ContextSections.jsx`), accessible from the `EpisodeBar` **Coach** button and `Ctrl+K`.
- **Quick Lore & Visual Canon Modal (`LoreManagerModal.jsx`).** Activated as a lazy-loaded quick-reference modal from `ScriptHud`, `PackagingTab`, and `Ctrl+K`, with copy feedback (`Copied ✓`) on `DIO_VISUAL_PROMPT` and inline delete confirmation.
- **Full Script Audit & Canon Inspector (`ScriptAuditModal.jsx`).** Activated `AuditFlagsSection` and `LorePronounSection` (`ContextSections.jsx`) via **View all flags** in `ScriptHud`.
- **Quick Short-Form Teaser (`QuickTeaserModal.jsx`) & Quick Idea Picker (`QuickIdeaPickerModal.jsx`).** Composed `TikTokStudioTab.jsx` as a thin wrapper over `ShortFormStudio.jsx` (removing ~350 lines of duplication), exposed a lightweight script-only **Quick Teaser** modal without loading `VideoRenderer`, and revived `IdeaVaultPanel.jsx` as a **+ From Idea** picker modal in `EpisodeBar`, `ScheduleTab`, and `Ctrl+K`.

### Changed
- **Code-splitting & render optimization.** Added `React.lazy()` + `<Suspense>` across tabs and modals, split `react-vendor` in `vite.config.js`, dynamically imported `sopParser.js`, unmounted closed modals (including all 3 `TeleprompterModal` instances), split autosave into per-store effects, and cleaned 13 Oxlint warnings (`59 → 46`). Initial entry JS chunk dropped ~75% (`791.52 kB → ~212 kB`) with zero Vite `> 500 kB` chunk warnings.
- **Decluttered `EpisodeBar`, `PipelineTracker`, and `FullScriptPastePanel`.** Grouped `EpisodeBar` actions into 1 clean row (`+ New ▾`, `Export ▾`, `Coach`, `Recording Studio`, and `⋯` with inline rose delete confirmation), compacted `PipelineTracker` into a single horizontal stepper row, and tidied `FullScriptPastePanel` buttons with `0 quota` badges.

## [1.9.0] - 2026-12-05

**Pipeline direction fix, clickable Schedule calendar, masked credentials, Hook & Title Bank, Ctrl+K Command Palette, Focus Sprint Timer & Daily Word Target, True WPM Audio Calibrator, Live Studio Q&A Deck & Regular Supporters Cheat-Sheet**

### Fixed
- **`PipelineTracker` active-step direction.** The step you click is now the one you are working on: it turns **yellow** (`In progress`), every step to its left turns **green** (`✓`) and every step to its right stays **grey**. Clicking `2. Recorded` no longer marks it done and highlights `3. SFX & Mix`. Step 5 turns green only after you press the new **`Mark Published ✓`** button next to it, which also sets the status badge to `Published` (`Published ✓ (undo)` moves it back to in progress). Episodes saved before v1.9.0 migrate automatically (`N` finished steps become step `N+1` active; `5` becomes Published). The derived finished-step count (`pipelineStep`) and the status badge keep working for Schedule, Export and Review.

### Added
- **Interactive release calendar** (`Dashboard > Schedule`). Click any date to open **`Plan for <date>`**: add an existing episode or live session to that day, or type a brand-new standalone plan with a format tag (`YouTube Long-Form`, `TikTok / IG Reels`, `Live Stream`). Click any colored badge, on the calendar or in the day panel, to **Edit** (title, date, format) or **Delete** it in one click. A deleted plan can be undone for 9 seconds. For an episode or live session, the delete button reads `Unschedule` and only removes the date; the episode is never deleted from the calendar. Standalone plans are saved in the workspace (`vscript_calendar_plans_v1`) and included in the Full Workspace Backup. Upload-gap badges, Content Runway and `Next free day` now count plans too.
- **`Ctrl+K` / `Cmd+K` Command Palette** plus a visible **`Shortcuts (Ctrl+K)`** button in the top bar. Search and jump to `Dashboard`, `Episode Studio`, `Live Studio` and every sub-tab (`Analytics`, `Schedule`, `Hook & Title Bank`, `Lore`, `Series`, `Idea Vault`, `5-Act Script`, `Packaging & SEO`, `Episode Review`, `TikTok & IG Studio`), or run `+ New Episode`, `Open Recording Studio`, `Run AI Auto Structure`, `Copy Clean VO Text`, `Copy for Notion`, `Export Workspace Backup`, `Start Focus Sprint` and `Open Settings`. Arrow keys, `Enter` and `Esc` work; focus is trapped and returned. The modal carries a cheat-sheet (`Ctrl+K`, `M` Mark Retake, `Space` Play / Pause Teleprompter, `Esc` close). Keys pressed in the palette never reach the Recording Studio underneath.
- **Focus Sprint Timer & Daily Word Target** in the top bar (no external Pomodoro app). Timer: `25m Focus` / `5m Break`, Start / Pause / Reset, a soft WebAudio chime with a mute toggle, a tab-title countdown, a toast on completion and a sessions counter. It runs on a wall-clock end time, so it stays accurate in a background tab and survives a reload. Words: net **new** spoken words today (5-Act scripts and Live Studio bedtime stories) against an editable goal (default `1,500`), shown as `640 / 1,500 kata` with a progress bar. Old text never counts, deleting text takes words back off, and both the counter and the sessions reset at midnight. Saved on this device only (not part of backups).
- **`Calibrate WPM from Audio`** in `5-Act Script & Pacing` (100% client-side, 0 quota, nothing uploaded). Pick a `.mp3`, `.wav`, `.m4a` or `.ogg` voice-over (or drop it in); the browser reads its length through an HTML5 `<audio>` element. VScript divides the spoken word count by the audio minutes and shows `Actual pace: 114 WPM across 11:20`, then **`Apply 114 WPM to Episode`** re-times all 5 Acts, so the runtime, the `10:00` pacing bar, Auto-Chapters and the teleprompter follow your real tempo. Scripted `[PAUSE]` seconds are subtracted first, so the new estimate lands exactly on the audio length. `Clear calibration` returns to vocal-register pacing. The calibration is saved on the episode and in backups.
- **Live Studio: Google Forms Q&A Deck.** Paste viewer questions in bulk (one per line) or add one, with an optional sender (`Nama | pertanyaan`, `Nama: pertanyaan`, `[Nama] pertanyaan`, or rows pasted straight from Google Sheets). Filter by `Unanswered` / `Answered` / `All`, press **`Mark Answered ✓`** live, reopen, delete or `Clear answered`. Duplicates are skipped.
- **Live Studio: Regular Supporters & Inside Jokes cheat-sheet.** A compact editable card with one row per loyal supporter (name, handle, notes) and two notes areas for recurring chat jokes and stream reminders. Pre-filled with `Selena (@selinabhumi)` and `Eryn (@erynnaè)`.
- Both Live Studio lists are saved in the workspace (`vscript_qa_deck_v1`, `vscript_supporters_v1`) and included in the Full Workspace Backup.

### Changed
- **`Swipe File` is now `Hook & Title Bank`** (tab, `+ Save to Hook Bank` in Analytics, `Insert from Hook Bank` in Packaging & SEO). A one-line subtitle explains it: *Your personal vault of high-performing video titles, 30s opening hooks, and thumbnail text formulas ready to reuse*. Entries are organized by category (`Title Formula`, `30s Hook`, `Thumbnail Text`) and then by trope, with category and trope filters, and the add form shows only the fields of the chosen category. An empty bank is pre-seeded once with 3 starter `@diovesper` Indonesian templates (a saved empty bank stays empty). Storage key and backup field names are unchanged, so old backups import as before.
- **Settings now masks credentials.** The **YouTube OAuth Client ID** is a `type="password"` field. Each **Gemini API key** is its own row, shown as a masked preview (`AIza••••••••` / `sk-••••••••`, never the end of the key) with an individual **eye `Show / Hide`** button, a `Remove` button and `+ Add another key`. Pasting several keys at once creates one row per key. Everything starts hidden every time Settings opens, so nothing leaks in a screenshot or on a livestream.
- `Export Full Backup` (Settings and the palette) share one function and now name the file with your local date.
- Version badge and footer: `v1.9.0`.
- Full Workspace Backup file format is `version: 6`: adds `calendarPlans`, `qaDeck`, `supporterSheet` and the per-episode `wpmCalibration` and pipeline fields. Backups from v1.8.0 and older still import. The import preview lists plans, questions and supporters.

## [1.8.0] - 2026-12-05

**Live Studio, color-coded 2-character teleprompter, WebAudio Ambient Tester, Release Schedule & Batch Queue, Winning Hook & Title Swipe File, Freshness Check**

### Added
- **Top-level `Live Studio` mode** (`Dashboard` | `Episode Studio` | `Live Studio`, 60/40):
  - **Timed Live Stream Rundown Builder**: an editable ~65-minute `@diovesper` template (`Parking Intro` 5m, `Casual Chit-Chat` 15m, `Google Forms Q&A` 20m, `2-Character Bedtime Story` 20m, `Outro & Wrap-Up` 5m). Add, delete and reorder segments, edit names, notes and target minutes, and run a live countdown (segment time left, overrun in red, stream clock, planned time left, optional auto-advance, previous / next / reset). Sessions have a title, date, start time and status, can be duplicated, and are saved in the local workspace and included in the Full Workspace Backup.
  - **Bedtime Story Script Editor**: multi-character dialogue as `[CHARACTER NAME]: dialogue` (default `[DIO]` and `[JULIAN]`, up to 5 custom names), 1-click speaker insert at the cursor, word count and length estimate (tags excluded), per-speaker line counts, color preview, optional `AI Generate` (one request, same 5-RPM pacer, no `flash-lite`), `Local Template (0 Quota)`, `Copy Prompt (0 Quota)` with `Paste AI JSON`, and `Send to Recording Studio`. Dio's canon is enforced in the prompt and by the text safety net.
- **Color-coded `Recording Studio`**: `[NAME]:` lines show a speaker badge and color their dialogue per speaker (DIO warm amber, 2nd character sky cyan, 3rd soft emerald, then violet and rose) with a speaker legend. The tag is never counted as a spoken word (also in the Live Script HUD and `Copy Clean VO Text`). A speaker stays active until the next tag or a blank line. Scripts without tags behave exactly as before.
- **WebAudio Ambient Mood Tester** in the Recording Studio: `Off`, `Soft Rain`, `Night Room Hum` and `Vinyl Crackle`, synthesized in the browser (no audio files), with a volume slider. `Auto-Mute on Play` is on by default: pressing Play (button or Space) silences the bed at once so it never reaches OBS / VB-Cable, and it stays muted until you press `Unmute`. Closing the studio releases the synthesizer.
- **`Dashboard > Schedule`: Release Schedule & Batch Queue** (60/40): a pure-CSS monthly calendar with releases color-coded and labeled by format (`YouTube Long-Form`, `TikTok / IG Reels`, `Live Stream`) and an `Upload gap` badge on empty current and upcoming weeks. A **Content Runway** card (`3 Ready to Record · 2 Drafts · ~2.5 weeks buffer`, with an upload pace setting) and a **Batch Queue** where each unfinished episode or planned live session gets a date and a format in one click (`Next free day`, `Fill free days`). Dates are stored on the episode (`schedule`) and the live session.
- **`Dashboard > Swipe File`** (60/40): winning titles, 30-second open-loop hooks and 3-layer thumbnail formulas by trope (`Boyfriend POV`, `Comfort`, `Militer / Action`, `Yandere / Possessive`, `Slice of Life`), a manual `+ Add to Swipe File` form and copy buttons.
  - **`+ Save to Swipe File`** on synced videos in `Dashboard > Analytics` (Top Performers and the video table). The trope is guessed from the title; when the video is linked to an episode, the first 30 seconds of its Act 1 and its thumbnail layers come along.
  - **`Insert from Swipe File`** drawer in `Packaging & SEO`: browse by trope, adapt the wording, then insert as the episode title or the 3 thumbnail layers.
- **Freshness Check** in the Live Script HUD (100% local, 0 quota): compares the Act 1 opening 30 seconds and recurring 3-4 word phrases with every other saved episode (Indonesian stopwords and `aku`, `kamu`, `halo` ignored). Shows a `Freshness Score (0-100%)` with `Fresh`, `Minor Overlap` or `Repetitive Hook` and up to 3 repeated opening lines or phrases with the past episode title.

### Changed
- Version badge and footer: `v1.8.0`.
- Full Workspace Backup file format is `version: 5`: adds `liveSessions`, `swipeFile`, `schedulePrefs` and the per-episode `schedule`. Backups from v1.7.0 and older still import. The import preview lists live sessions and swipe entries.

## [1.7.0] - 2026-12-04

**Static footer, built-in 9:16 video maker, AI motion prompts, manual Idea Vault, production pipeline, thumbnail compositor**

### Added
- **9:16 Video Renderer** in `TikTok & IG Studio` (100% client-side, 0 API quota): upload a character image (PNG, JPG, WebP) and a voice-over (.mp3, .wav, .m4a, .ogg). Animated canvas preview with a dark vignette, slow breathing zoom, audio-reactive waveform bars (WebAudio `AnalyserNode`), a 3-second hook banner and timed subtitle captions chunked from the script (`[SFX]`, `[PAUSE]`, vocal tags and stage directions are never shown). `Render & Download Video` records a 1080x1920 canvas plus the audio track with `captureStream()` + `MediaRecorder` into .mp4 (or .webm) with a live progress bar and Cancel.
- **AI Video Motion Prompt** (Kling, Runway, Veo, Grok) by mood (teasing, comforting, late-night call, jealous): 1-click local preset and optional Gemini polish (one request, same pacer, no `flash-lite`). Dio's canon is enforced in code: single tiny black dot stud, minimalist silver rings, thin silver chain, no dangling or hoop earrings, no singing.
- **Idea Vault `+ Add Idea`**: premise, Trope / Category (Boyfriend POV, Comfort, Militer / Action, Yandere / Possessive, Slice of Life), Pronoun Register (aku - kamu, gue - lu, saya - kamu) and a source note. `Turn into Episode` (manual or from Comment Radar) creates a Draft seeded with the premise, trope note and register.
- **5-Step Production Pipeline Tracker** (Script, Recorded, SFX & Mix, Thumbnail & SEO, Published) replaces the status toggle. The status badge is derived from it (Draft, Ready to Record, In Production, Published), so the two never conflict. Stored status stays `draft` / `ready` / `published`; older episodes and backups migrate automatically.
- **Thumbnail compositor**: the Step 1 character image appears on the right of the live 16:9 thumbnail with Character Zoom and Horizontal / Vertical sliders (saved per episode). `Download Thumbnail (.png)` renders the exact composition at 1280x720.
- **`Copy Clean VO Text`**: spoken lines of all 5 Acts only, ready for CapCut or DaVinci auto-caption.
- **`Duplicate`**: new Draft with the same Series / Universe preset, pronoun register, pillar, scene, tags and thumbnail tags (`<Title> (Part 2)` for series episodes, `(Part N+1)` when it already ends in a part number, else `(Copy)`).

### Fixed
- The footer no longer floats up on short pages (Dashboard > Idea Vault, Series). The app shell is `min-h-screen flex flex-col`, the main block is `flex-1` and the footer is `mt-auto`.

### Changed
- Components renamed to `TikTokStudioTab.jsx` and `IdeaVaultTab.jsx`.
- Linking a YouTube video sets the pipeline to Published; unlinking steps it back to Thumbnail & SEO.

## [1.6.0] - 2026-12-04

**TikTok & IG Studio, Retake Marker, Vocal Register Cues, Auto-Chapters, Idea Vault, Full Workspace Backup**

### Added
- **Episode Studio > `TikTok & IG Studio`** (60/40, fourth sub-tab). Works without a 5-Act script. Modes: `Mini POV & Banter Receh` (15-30s), `Skit Balas Komentar`, `Hook Pendamping Sound Trend` (15-20s), `Teaser Cliffhanger YouTube` (45-60s, 115-130 words, never uses Act 5). Each mode has AI (`generateShortForm`, same 5-RPM pacer, key rotation, no `flash-lite`), `Local Template (0 Quota)` and `Manual AI Bridge (0 Quota)`. Optional `Pull Cliffhanger from Active Episode` (Act 1 or Act 4). 4-part Output Card: 3-second hook, script body, caption + hashtags, pinned comment. Right column: live 9:16 preview, 15s-60s duration meter, `Send to Recording Studio`. Output is cleaned: no em-dashes, no stiff `tidak`, no banned poetic words; checks flag singing and ear jewelry.
- **Recording Studio**: pre-record checklist bar (collapsible, auto-collapses when all 3 are checked); `Mark Retake (M)` button and `M` hotkey (ignored in text fields) tied to the teleprompter's elapsed time; per-mark note and quick tag chips; Retake Log with delete and `Copy Retake List` (`03:42 - Keseleo / noise motor`). `Restart` returns time to 00:00 and starts a new take number.
- **Vocal register cues** `[DEEP]`, `[WARM]`, `[WHISPER]`, `[SOFT]`, `[LOW VOICE]` in the Quick Cue Toolbar (5-Act and TikTok & IG Studio). Colored pills in `Preview Cues` and the teleprompter. They are direction only: not counted as words and not turned into SFX rows.
- **Auto-Chapters**: `MM:SS` start times per Act (`00:00`, `02:15`), shown in a Packaging & SEO panel with `Copy Chapters`, synced into block 4 of the description, with YouTube validity hints.
- **`Copy for Notion`** in the Episode Studio header and Packaging & SEO: title, status, series preset, pronoun register, total words, runtime, auto-chapters, SFX/EQ sheet.
- **Idea Vault**: `+ Save to Idea Vault` on every Comment Radar comment (duplicates blocked), `Dashboard > Idea Vault` with tags, delete and `Turn into Episode` (new Draft with an `ideaSeed` banner; the seed is sent to every AI prompt of that episode). Synced comments now keep `author` and `publishedAt`.
- **Settings > `Workspace Backup & Restore`**: `Export Full Backup (.json)` (adds Idea Vault, discovered lore and the short-form draft; records `Last backed up`), `Import Backup (.json)` with validation, a counts preview, merge or replace, and an automatic workspace reload.

### Changed
- Chapter timestamps are always padded `MM:SS`.
- Backup file format is `version: 4`. Older backups still import.

## [1.5.0] - 2026-12-03

**Deterministic FASE = Act Parser, AI Script Doctor, Dio Vesper Ear Stud & Silver Ring Canon, Wide-Screen Workstation**

### Fixed
- `AI Auto Structure` no longer splits a phase mid-dialogue or puts `FASE 2` inside `Act 2`. When the pasted script has `FASE 1-5`, `ACT 1-5` or `BABAK 1-5` headers, each phase is locked 100% to its own Act card (`FASE 1` -> `Act 1: Open Loop` ... `FASE 5` -> `Act 5: Outro`) by a local parser. No AI can move a line across a phase boundary.
- The mini vertical scrollbar next to the tab rows (`Series`, `Packaging & SEO`, `Episode Review`) is gone (`overflow-y-hidden` on the tab list).

### Added
- **Deterministic `FASE = ACT` parser** (`src/core/phaseParser.js`). Scripts without phase labels are still split by Gemini at natural scene and mood transitions, never mid-sentence.
- **Automatic non-dialogue extraction**: a script title on line 1 (`SCRIPT AUDIO ROLEPLAY: MILITER PART 2 (12-13 MENIT)`) is removed from the dialogue and fills the Episode Title when it is still `Untitled episode`; each `FASE n: ... (00:00 - 02:15)` header becomes the subtitle badge of its Act card; `(Catatan Editing: ...)` and `(Efek EQ ...)` notes move to the matching Act's `EQ / mix` field in the Production Sheet.
- **AI Script Doctor** (`src/core/scriptDoctor.js`): one Gemini request polishes all 5 locked phases (tongue-twisters, long single-breath sentences, story gaps, stiff `tidak` -> `ga` / `ngga`, banned poetic words, `[PAUSE Xs]` pacing, English Pixabay SFX keywords, empty `EQ / mix` and `Ambience` rows, new Lore candidates). Each phase must stay within +-10% of its raw word count, otherwise that phase keeps the raw text. It uses the 5-RPM pacer, multi-key rotation and the model chain (no `flash-lite`). A local safety net fixes any leftover stiff or banned words.
- **AI Polish Log** in the right-hand HUD with words per Act (raw vs polished) and a **`Revert to Raw Script`** button that restores the unpolished 5-phase split and its production sheet.
- **`Quick Split (0 Quota)`** next to `Manual AI Bridge (0 Quota)` and `AI Auto Structure`: local split, FASE/ACT headers locked 1:1, no API call.
- **Dashboard > Analytics**: `Last 10 videos performance` bar chart (Views and 30s hook retention with the 65% target marker) under the video table.
- **Dashboard > Series**: Quick-Start Series Templates (`Militer Arc`, `Boyfriend POV`, `Comfort Slice-of-Life`) and a Part 1 -> Part 2 Continuity Guide.
- **Episode Studio**: Act cards with script text auto-expand on load and after structuring; **Quick Cue Toolbar** (`[PAUSE 1.5s]`, `[PAUSE 2s]`, `[PAUSE 3s]`, `[WHISPER]`, `[SOFT]`, `[LOW VOICE]`, `[SFX: ]`) inserts at the cursor of the last used Act text box; stiff `tidak` (amber) and banned poetic words (rose) are highlighted inside `Preview Cues`.
- **Production Sheet**: SFX rows show `Act 1`..`Act 5` instead of `Outro · L8`, the keyword pill cloud is removed, every SFX row has a **downloaded** checkbox and the header shows a live `3/7 SFX Ready` pill.
- **`Export Episode (.md / .txt)`** in the Episode Studio sub-bar: title, status, clean voiceover script, Notion properties, SFX and EQ sheet and the 7-block YouTube description.
- **Episode Review**: `Comment Radar` shows the synced top YouTube comments as soon as a video is connected, without an AI call. `Review Episode` adds the summary, favorite moments and score on top.
- **Recording Studio**: `Merge Legacy Blocks` button folds legacy episodes (for example `block 1 of 122`) into the 5 Act cards by phase prefix without losing dialogue.

### Changed
- **Dio Vesper visual canon** (synced in `loreStore.js`, `schema.js`, `LoreTab`, Live Script HUD, Packaging & Canon checklist and the 3-packet thumbnail prompt generator): Dio wears a single tiny black dot stud piercing on the earlobe. `dangling earrings`, `hoop earrings` and `flashy ear jewelry` are banned (they replace the old `earrings` / `ear piercings` tags). `thin silver chain necklace` stays and `minimalist silver rings` are added. All other canon is unchanged (24 December birthday, tear allergy, motorcycle, no singing, slicked-back dusty pink hair with dark roots and two front bangs, thin slit on the right eyebrow, icy-blue eyes, no moles). Untouched v1.4.0 factory lore rules are upgraded automatically.
- Workspace container is `w-[96%] max-w-[1760px] mx-auto` (was `max-w-[1440px]`). Typography and controls go up one tier: `14px` card content, tables and inputs; `15-16px` headings and script editors; taller buttons and inputs.
- Recording Studio: tighter spacing between spoken blocks. `SCRIPT AUDIO ROLEPLAY...` and `FASE n:` headers are dimmed non-spoken dividers (hidden when SFX/markers are off) and are not counted in spoken words or runtime.

## [1.4.0] - 2026-12-02

**Compact 2-Column SaaS Workstation, Dashboard/Studio Separation & Episode Review Pinning**

### Changed
- Replaced the cramped 3-pane layout and the left sidebar with a compact top header bar (`max-w-[1440px]`): `VScript` brand, `v1.4.0` badge, a `Dashboard` / `Episode Studio` segmented switcher, and status pills (active Gemini model + key count, YouTube sync status, Settings gear).
- Every screen now uses proportional 2-column grids: `65% / 35%` for Episode Studio, `60% / 40%` for Dashboard Analytics, `50% / 50%` for Lore and Series. The right column is sticky on desktop.
- Tightened card padding (`p-4`) and grid gaps (`gap-3.5` / `gap-4`) across all components, `src/index.css` and `src/App.css`. Removed unused legacy CSS (sidebar, workbar, bento, console).
- Streamlined the Production Sheet & Pixabay SFX HUD: bulky empty textareas became compact editable rows with 1-click Copy buttons.
- `Lore` now shows Core Canon and Pronoun Registers on the left, and discovered-lore candidates plus a Quick Add form on the right.
- `Series` now shows the preset manager on the left, and the relationship arc plus episode recaps on the right.
- The app version is read from `package.json` and shown in the header and footer.

### Added
- **Dashboard** (global) with `Analytics`, `Lore` and `Series` sub-tabs. It never shows the episode selector, `New episode`, `Import SOP`, `Delete` or any `Connect Video` control.
- Analytics: 4 KPI cards, a channel video table (title, date, length, views, likes, 30s retention, average view duration), a Top Performers card (top 3 by views and by 30s hook retention) and a Channel Content Insights card (best themes and length buckets for `@diovesper`).
- **Episode Context Sub-Bar** (Episode Studio only): episode dropdown, a one-click production status badge (`Draft`, `Ready to Record`, `Published`), `+ New Episode`, `Import SOP`, `Delete`, and `Recording Studio` (only on the `5-Act Script & Pacing` tab).
- Live Script HUD: word count, estimated duration, stiff `tidak` vs `ga` / `ngga` check, banned poetic words check, pronoun consistency and canon check.
- Packaging & SEO right rail: live 16:9 thumbnail preview, YouTube home feed mockup (shows how a 70-character title truncates next to the thumbnail and `@diovesper`), and a Packaging & Canon checklist (title length, hook length, 3 thumbnail layers, no earrings or piercings in visual prompts).
- Episode Review scorecard: `Still watching at 30s` vs `65%+`, `Avg view %` vs `50%+`, and engagement rate.
- `Pin Rules to Next Episode`: saves the 3 review rules in the global studio state. A banner shows them on the `5-Act Script & Pacing` tab, and AI Auto Structure, Manual AI Bridge, Polish Phase and Expansion prompts receive them automatically.
- Episode `status` field (migrates automatically: episodes with a linked video become `Published`).

### Moved / Removed
- `Connect Published YouTube Video` moved from Dashboard to the top of `Episode Review`, so video linking only happens while reviewing one episode.
- Removed the duplicate `CTR %` / `Impressions` inputs from the left column of `Episode Review`. One manual input card remains in the right column.
- The standalone legacy "Description" generator card was removed from `Packaging & SEO`; the 7-block Release Package Generator replaces it. Tags and chapters stay in a compact card.

## [1.3.0] - 2026-12-01

**Unified Per-Phase 5-Act Cards, Decoupled Video Sync & Clean Teleprompter Cues**

### Fixed
- `scriptStructurer.js`: `AI Auto Structure` now produces 5 unified collapsible phase cards (`Act 1: Open Loop` to `Act 5: Outro`) instead of splitting every sentence into its own card.

### Added
- `Edit Text` / `Preview Cues` toggle on every phase card and a per-phase `Polish Phase` action.

### Changed
- `Recording Studio` is scoped strictly to `5-Act Script & Pacing`.
- `TeleprompterModal.jsx` sanitizes `<span style="color:#888888">[SFX]</span>` tags so cues render as clean badges.
- Attaching YouTube stats to an episode is instant and decoupled from the AI diagnosis, which conserves daily API quota.

## [1.2.0] - 2026-12-01

**Free-Tier Rate-Limit Guard, Multi-API Key Rotation, Manual AI Bridge & Release Package**

### Added
- Client-side 5-RPM pacer (`13s` spacing) and exponential backoff retries on `503` spikes.
- Multi-API key rotation across the model chain `gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.7-flash` (`flash-lite` models are excluded).
- Single-call compact line-index JSON mapping (`[L001]`) that cuts latency and preserves 100% of the original Indonesian dialogue.
- `Manual AI Bridge (0 Quota)` with a 3-step English tutorial for zero-quota web AI workflows.
- Automated Production Sheet and English Pixabay SFX keyword suggestions.
- 7-block SEO YouTube Description generator, 100% lowercase Community Premiere Post and Comment Reply generator.
- Series episode recap continuity injection into AI prompts.

## [1.1.0] - 2026-12-01

**Global Lore & Series Tabs + Scoped Full-Script Input**

### Changed
- Separated `Lore` and `Series` into dedicated global tabs.
- Scoped `Full Script Input` and its `Ctrl+V` paste listener exclusively to `5-Act Script & Pacing`.

## [1.0.0] - 2026-12-01

**Initial VScript Creator Studio Release**

### Added
- Dark audio workstation UI.
- 10-minute (`10:00`) 5-Act retention pacing engine.
- Dio Vesper canonical lore store and pronoun auditor.
- 3-layer 16:9 thumbnail simulator.
- YouTube Data & Analytics OAuth integration.
- `Recording Studio` teleprompter.

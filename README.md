# VScript `v1.9.0`

**Dark Audio Workstation & Retention Showrunner** built for the production of `@diovesper`, an M4F Indonesian ASMR roleplay channel. VScript takes a finished Bahasa Indonesia script and turns it into a paced 5-Act episode, a thumbnail and SEO package, a release kit, and a retention review of the published video. It also plans live streams, schedules releases and keeps a Hook & Title Bank of winning hooks and titles. Writing, recording and streaming tools (focus timer, word target, WPM calibrator, Q&A deck, command palette) live inside the app, so no external apps are needed.

The interface is English. Creator content (scripts, titles, descriptions, lore) is Bahasa Indonesia.

## Key features

### Dashboard (global, all episodes)
- **Analytics** (60/40): KPI cards, a channel videos table, a **Last 10 videos performance** bar chart (Views and 30s hook retention), Top Performers and Channel Content Insights.
- **Lore** (50/50): Dio Vesper's core canon, pronoun registers, discovered-lore approval and a Quick Add form.
- **Idea Vault**: `+ Add Idea` quick-add (premise, trope, pronoun register, source note) and viewer comments saved from Episode Review, with optional tag, delete and **Turn into Episode** (creates a Draft seeded with the idea).
- **Hook & Title Bank** (60/40): *your personal vault of high-performing video titles, 30s opening hooks, and thumbnail text formulas ready to reuse*. Entries are grouped by category (`Title Formula`, `30s Hook`, `Thumbnail Text`) and trope (`Boyfriend POV`, `Comfort`, `Militer / Action`, `Yandere / Possessive`, `Slice of Life`), with filters, copy buttons and a `+ Add to Hook Bank` form. It starts with 3 `@diovesper` starter templates. `+ Save to Hook Bank` in Analytics captures a synced video in one click.
- **Schedule** (60/40): **Release Schedule & Batch Queue**. **Click any date** to open `Plan for <date>`: schedule an existing episode or live session, or add a standalone plan (`YouTube Long-Form`, `TikTok / IG Reels`, `Live Stream`). **Click any badge to edit or delete it.** A monthly calendar color-codes releases by format (`YouTube Long-Form`, `TikTok / IG Reels`, `Live Stream`) and flags empty current and upcoming weeks with an `Upload gap` badge. The **Content Runway** card (`3 Ready to Record · 2 Drafts · ~2.5 weeks buffer`) and the **Batch Queue** assign a date and format to unfinished episodes and live sessions in one click.
- **Series** (50/50 + footer): Series & Universe presets, episode recaps, the relationship arc, **Quick-Start Series Templates** (Militer Arc, Boyfriend POV, Comfort Slice-of-Life) and a Part 1 to Part 2 continuity guide.

### Live Studio (top-level mode, 60/40)
- **Timed Live Stream Rundown Builder**: editable ~65-minute template (`Parking Intro` 5m, `Casual Chit-Chat` 15m, `Google Forms Q&A` 20m, `2-Character Bedtime Story` 20m, `Outro & Wrap-Up` 5m) with add, delete, reorder, notes, target minutes and a live countdown timer. Sessions are saved locally and included in the Full Workspace Backup.
- **Google Forms Q&A Deck**: paste viewer questions in bulk or one at a time (optional sender), filter `Unanswered` / `Answered`, press `Mark Answered ✓` live.
- **Regular Supporters & Inside Jokes** cheat-sheet: editable notes on loyal supporters (for example `Selena (@selinabhumi)`, `Eryn (@erynnaè)`), recurring chat jokes and stream reminders. Both lists are saved locally and included in the Full Workspace Backup.
- **Bedtime Story Script Editor**: `[CHARACTER NAME]: dialogue` scripts, 1-click speaker insert, AI / `Local Template (0 Quota)` / `Copy Prompt (0 Quota)` generator and `Send to Recording Studio`.

### Episode Studio (per episode, 65/35)
- **5-Act Script & Pacing**
  - Collapsible Full Script Input with three ways to structure a script: `AI Auto Structure`, `Quick Split (0 Quota)` and `Manual AI Bridge (0 Quota)`.
  - **Deterministic `FASE = ACT` parser**: `FASE 1-5`, `ACT 1-5` or `BABAK 1-5` headers lock each phase 1:1 to `Act 1: Open Loop` ... `Act 5: Outro`. The script title fills the Episode Title, phase headers become Act subtitle badges, and `(Catatan Editing: ...)` notes move to the Production Sheet `EQ / mix` field.
  - **AI Script Doctor**: polishes tongue-twisters, long sentences and story gaps; replaces stiff `tidak` and banned poetic words; keeps each phase within +-10% of its raw length. The **AI Polish Log** and **Revert to Raw Script** sit in the right HUD.
  - **Freshness Check** in the Live Script HUD (0 quota): `Freshness Score`, `Fresh` / `Minor Overlap` / `Repetitive Hook`, and up to 3 repeated opening lines or phrases with the past episode title.
  - **`Calibrate WPM from Audio`** (0 quota, nothing uploaded): pick your edited voice-over (`.mp3`, `.wav`, `.m4a`, `.ogg`), read its length in the browser, see `Actual pace: 114 WPM across 11:20` and press `Apply 114 WPM to Episode` to re-time all 5 Acts, runtime estimates and Auto-Chapters.
  - Five phase cards (auto-expanded when they contain text), `Preview Cues` with inline amber/rose highlighting of stiff and banned words, `10:00` pacing bar, Live Script HUD, **Quick Cue Toolbar** (vocal tags `[DEEP]` `[WARM]` `[WHISPER]` `[SOFT]` `[LOW VOICE]` plus pauses and SFX) and a Production Sheet with English Pixabay SFX keywords and a `n/N SFX Ready` download checklist.
- **Packaging & SEO**: collapsible `Insert from Hook Bank` drawer, title, character reference with 3 A/B packets, 3-layer thumbnail editor, live 16:9 preview, YouTube home feed mockup, Packaging & Canon checklist and the Release Package Generator (7-block description, lowercase Community Premiere Post, comment replies).
- **TikTok & IG Studio** (60/40) with a built-in **9:16 Video Renderer** (upload image + voice-over, animated preview with audio-reactive bars, hook banner and timed captions, `Render & Download Video` as .mp4/.webm via MediaRecorder, 0 quota) and an **AI Video Motion Prompt** generator (Kling, Runway, Veo, Grok; local preset or Gemini polish; Dio's visual canon locked). Short-form scripts: standalone 15-60s short-form scripts with 4 modes (`Mini POV & Banter Receh`, `Skit Balas Komentar`, `Hook Pendamping Sound Trend`, `Teaser Cliffhanger YouTube`), each with AI, `Local Template (0 Quota)` and `Manual AI Bridge (0 Quota)`. 4-part Output Card (3-second hook, script body, caption + hashtags, pinned comment), live 9:16 preview, duration meter and `Send to Recording Studio`.
- **Episode Review**: connect the published video, see its top comments live in **Comment Radar**, run the 4-block retention diagnosis and pin the 3 rules for the next script.
- **Production Pipeline Tracker** (Script > Recorded > SFX & Mix > Thumbnail & SEO > Published) in the Episode Studio bar. The step you click is the one you are working on now: **yellow** `In progress`, everything to its left **green** `✓`, everything to its right **grey**. `Mark Published ✓` turns step 5 green. The status badge (Draft, Ready to Record, In Production, Published) is derived from it. `Duplicate` makes a new Draft with the same series preset and setup; `Copy Clean VO Text` copies only the spoken lines.
- **Thumbnail compositor**: the Step 1 character image is placed on the right of the live 16:9 thumbnail with zoom and position sliders; `Download Thumbnail (.png)` exports the exact 1280x720 composition.
- **Auto-Chapters** (`MM:SS` from each Act's words, WPM and pauses) synced into the YouTube description, with `Copy Chapters`, and **Copy for Notion** (Markdown block).
- **Export Episode** (`.md` / `.txt`): title, status, voiceover script, Notion properties, SFX/EQ sheet and the YouTube description.
- **Recording Studio**: color-coded `[CHARACTER NAME]:` dialogue with speaker badges (tags never counted as words), a zero-asset **WebAudio Ambient Mood Tester** (`Off`, `Soft Rain`, `Night Room Hum`, `Vinyl Crackle`, volume, `Auto-Mute on Play` on by default), pre-record audio checklist, `Mark Retake (M)` timestamp marker with a Retake Log and `Copy Retake List`, vocal register pills, full-screen teleprompter with compact spacing, non-spoken headers shown as dim dividers (never read, never counted), and `Merge Legacy Blocks` for old episodes split into 100+ blocks.
- Production status per episode: `Draft`, `Ready to Record`, `Published`.

### Command Palette, focus timer and daily words (top bar)
- **`Shortcuts (Ctrl+K)`** button, or press `Ctrl+K` / `Cmd+K` anywhere: a searchable palette to jump to any mode or tab and run `+ New Episode`, `Open Recording Studio`, `Run AI Auto Structure`, `Copy Clean VO Text`, `Copy for Notion`, `Export Workspace Backup`. It also shows the cheat-sheet: `Ctrl+K` palette, `M` Mark Retake, `Space` Play / Pause Teleprompter, `Esc` close.
- **Focus Sprint Timer**: `25m Focus` / `5m Break`, Start / Pause / Reset, soft chime (mutable), tab-title countdown and a sessions counter.
- **Daily Word Target**: net new Indonesian words written or structured today against an editable goal (default `1,500`), for example `640 / 1,500 kata`. Resets at midnight. The timer and word count are stored on this device only.

### Dio Vesper visual canon (v1.5.0)
Slicked-back dusty pink hair with dark grown-out roots and two front bangs, a thin slit on the right eyebrow, icy-blue eyes, smooth skin with no moles, **a single tiny black dot stud piercing on the earlobe**, a thin silver chain necklace and **minimalist silver rings**. Banned: `dangling earrings`, `hoop earrings`, `flashy ear jewelry`. The same canon feeds the lore store, the Live Script HUD, the canon checklist and the thumbnail prompt generator.

### Free-tier friendly AI
- Client-side **5-RPM rate guard** with `13s` spacing, backoff on `503`, and multi-key rotation across the model chain (no `flash-lite`).
- A locked `FASE` script needs **one** AI request (the Script Doctor). An unlabeled script needs two (split, then Doctor).
- Every AI action has a zero-quota twin (`Quick Split`, `Manual AI Bridge`, `Copy Prompt`).

### Workspace backup
Settings > **Workspace Backup & Restore** (file format `version: 6`: episodes with release dates and WPM calibration, calendar plans, lore, series, Live Studio sessions, Q&A deck, supporters sheet, Hook & Title Bank, Idea Vault, pinned rules): `Export Full Backup (.json)` (`vscript-backup-YYYY-MM-DD.json`, never includes the API key, records `Last backed up`) and `Import Backup (.json)` (validates, shows counts, merge or replace, then reloads the workspace).

## Tech stack

- React 19 and Vite
- Tailwind CSS 3
- Google Gemini API
- YouTube Data API and YouTube Analytics API (OAuth)
- Oxlint

All data is stored in your browser's `localStorage`. There is no backend.

## Project structure

```text
src/
  App.jsx                  State, AI actions and screen routing
  App.css, index.css       Design tokens and shared styles
  components/
    TopBar.jsx             Brand, version, mode switcher, Focus widget, Shortcuts (Ctrl+K), status pills
    FocusWidget.jsx        Focus Sprint Timer and Daily Word Target
    CommandPaletteModal.jsx Ctrl+K command palette and shortcut cheat-sheet
    WpmCalibratorModal.jsx Calibrate WPM from Audio
    QaDeckCard.jsx         Google Forms Q&A Deck
    SupportersCard.jsx     Regular Supporters & Inside Jokes cheat-sheet
    PipelineTracker.jsx    5-step tracker (active step, Mark Published)
    SubTabs.jsx            Sub-tab bar and tab lists
    DashboardView.jsx      Analytics / Lore / Series / Idea Vault / Hook & Title Bank / Schedule
    ScheduleTab.jsx        Clickable release calendar, Plan for <date>, Content Runway, Batch Queue
    SwipeFileTab.jsx       Hook & Title Bank (titles, 30s hooks, thumbnail text)
    SwipeInsertDrawer.jsx  Insert from Hook Bank (Packaging & SEO)
    LiveStudioTab.jsx      Live Studio layout and session bar
    LiveRundown.jsx        Rundown builder and live countdown
    BedtimeStoryEditor.jsx 2-character story editor and generator
    FreshnessCheck.jsx     Freshness Score card in the Live Script HUD
    AmbientTester.jsx      Ambient Mood Tester bar in the Recording Studio
    AnalyticsPanel.jsx     KPIs, video table, top performers, insights
    LoreTab.jsx            Core canon, pronouns, candidates, Quick Add
    SeriesTab.jsx          Presets, relationship arc, recaps
    EpisodeBar.jsx         Episode selector, status badge, actions
    ScriptStudioView.jsx   5-Act Script & Pacing layout
    PhaseEditor.jsx        Five unified phase cards (PhaseCard.jsx)
    ScriptHud.jsx          Live script checks
    ProductionSheet.jsx    Audio mix, SFX rows and download checklist
    CueToolbar.jsx         Quick Cue Toolbar
    PolishLog.jsx          AI Polish Log and Revert
    PerformanceChart.jsx   Last 10 videos chart
    SeriesStarter.jsx      Series templates and continuity guide
    PackagingTab.jsx       Packaging & SEO layout
    PackagingSide.jsx      Thumbnail preview, feed mockup, checklist
    ReleasePackageSection.jsx   7-block description and community text
    EpisodeReviewPanel.jsx Video connect, diagnosis, scorecard
    TeleprompterModal.jsx  Recording Studio
    IntegrationsModal.jsx  Settings (API keys, YouTube client ID)
    ui.jsx                 Shared tokens, cards, buttons
  core/
    schema.js              Data shapes and normalizers
    storageAdapter.js      localStorage helpers
    geminiService.js       Gemini calls, pacer, key rotation, model chain
    phaseParser.js         FASE/ACT/BABAK locking, title and editing-note extraction
    scriptStructurer.js    Line-index structuring and compliance checks
    scriptDoctor.js        AI Script Doctor prompt, validation, safety net
    dioCanon.js            Ear stud, silver rings and banned ear-jewelry tags
    legacyMerge.js         Merge Legacy Blocks into 5 Act cards
    episodeExport.js       Export Episode (.md / .txt)
    reviewEngine.js        Retention audit and review prompts
    pinnedRules.js         Pinned next-episode director rules
    channelInsights.js     Top performers and theme insights
    speakers.js            [NAME]: speaker tags, colors, word-count stripping
    ambient.js             WebAudio ambient synthesizer (no audio files)
    liveStudio.js          Live sessions, rundown template, timer math
    storyScript.js         Bedtime story template, prompt, JSON, stats
    schedule.js            Calendar grid, gaps, runway, batch queue
    calendarPlans.js       Standalone calendar plans
    swipeFile.js           Hook & Title Bank model, starter templates, capture from Analytics
    qaDeck.js              Q&A deck parsing and supporters sheet
    focusTimer.js          Pomodoro and daily word math
    wpmCalibrator.js       Audio length to true WPM
    commands.js            Command palette registry and search
    backupDownload.js      Shared backup download
    freshness.js           Cross-episode repetition analyzer
    scriptHud.js           Live HUD numbers
    youtubeService.js      YouTube OAuth and sync
    loreStore.js, seriesContext.js, sopParser.js, releaseText.js, ...
```

## Local setup

Requirements: Node.js 20 or newer.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build in dist/
npm run lint
```

## Script format

Paste the full script into **Full Script Input** (or press `Ctrl+V` on the script tab):

```text
SCRIPT AUDIO ROLEPLAY: MILITER PART 2 (12-13 MENIT)

FASE 1: Panggilan Tengah Malam & Kabar Pahit (00:00 - 02:15)
[SFX: telepon berdering]
(Catatan Editing: Aktifkan efek EQ telepon...)
Halo? Kamu masih bangun? [PAUSE 2s]

FASE 2: ...
```

Line 1 is the title, each `FASE n:` line is a phase header, and parenthetical editing notes are not spoken.

Multi-character scripts (Live Studio, or any Act text) put the speaker first: `[DIO]: [SOFT] Duduk sini.` and `[JULIAN]: Iya.` The tag is not spoken or counted.

## Configuration

Open **Settings** (gear icon in the top bar).

1. **Gemini API keys**: one masked row per key (`AIza••••`), each with its own eye `Show / Hide` button. Paste several keys at once and VScript splits them. It rotates through them when one hits its quota. Keys stay in your browser and are never included in backups.
2. **YouTube OAuth Client ID** (hidden by default, with a `Show / Hide` button): create a Web OAuth client in Google Cloud Console, enable the YouTube Data API and YouTube Analytics API, add `http://localhost:5173` as an authorized JavaScript origin, and paste the client ID.
3. Open **Dashboard › Analytics** and click **Connect and sync**.

No key yet? Everything with an AI button also has a `Copy Prompt (0 Quota)` option.

## License

Private project. All rights reserved.

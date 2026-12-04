# VScript `v1.7.0`

**Dark Audio Workstation & Retention Showrunner** built for the production of `@diovesper`, an M4F Indonesian ASMR roleplay channel. VScript takes a finished Bahasa Indonesia script and turns it into a paced 5-Act episode, a thumbnail and SEO package, a release kit, and a retention review of the published video.

The interface is English. Creator content (scripts, titles, descriptions, lore) is Bahasa Indonesia.

## Key features

### Dashboard (global, all episodes)
- **Analytics** (60/40): KPI cards, a channel videos table, a **Last 10 videos performance** bar chart (Views and 30s hook retention), Top Performers and Channel Content Insights.
- **Lore** (50/50): Dio Vesper's core canon, pronoun registers, discovered-lore approval and a Quick Add form.
- **Idea Vault**: `+ Add Idea` quick-add (premise, trope, pronoun register, source note) and viewer comments saved from Episode Review.  viewer comments saved from Episode Review, with optional tag, delete and **Turn into Episode** (creates a Draft seeded with the idea).
- **Series** (50/50 + footer): Series & Universe presets, episode recaps, the relationship arc, **Quick-Start Series Templates** (Militer Arc, Boyfriend POV, Comfort Slice-of-Life) and a Part 1 to Part 2 continuity guide.

### Episode Studio (per episode, 65/35)
- **5-Act Script & Pacing**
  - Collapsible Full Script Input with three ways to structure a script: `AI Auto Structure`, `Quick Split (0 Quota)` and `Manual AI Bridge (0 Quota)`.
  - **Deterministic `FASE = ACT` parser**: `FASE 1-5`, `ACT 1-5` or `BABAK 1-5` headers lock each phase 1:1 to `Act 1: Open Loop` ... `Act 5: Outro`. The script title fills the Episode Title, phase headers become Act subtitle badges, and `(Catatan Editing: ...)` notes move to the Production Sheet `EQ / mix` field.
  - **AI Script Doctor**: polishes tongue-twisters, long sentences and story gaps; replaces stiff `tidak` and banned poetic words; keeps each phase within +-10% of its raw length. The **AI Polish Log** and **Revert to Raw Script** sit in the right HUD.
  - Five phase cards (auto-expanded when they contain text), `Preview Cues` with inline amber/rose highlighting of stiff and banned words, `10:00` pacing bar, Live Script HUD, **Quick Cue Toolbar** (vocal tags `[DEEP]` `[WARM]` `[WHISPER]` `[SOFT]` `[LOW VOICE]` plus pauses and SFX) and a Production Sheet with English Pixabay SFX keywords and a `n/N SFX Ready` download checklist.
- **Packaging & SEO**: title, character reference with 3 A/B packets, 3-layer thumbnail editor, live 16:9 preview, YouTube home feed mockup, Packaging & Canon checklist and the Release Package Generator (7-block description, lowercase Community Premiere Post, comment replies).
- **TikTok & IG Studio** (60/40) with a built-in **9:16 Video Renderer** (upload image + voice-over, animated preview with audio-reactive bars, hook banner and timed captions, `Render & Download Video` as .mp4/.webm via MediaRecorder, 0 quota) and an **AI Video Motion Prompt** generator (Kling, Runway, Veo, Grok; local preset or Gemini polish; Dio's visual canon locked). Short-form scripts: standalone 15-60s short-form scripts with 4 modes (`Mini POV & Banter Receh`, `Skit Balas Komentar`, `Hook Pendamping Sound Trend`, `Teaser Cliffhanger YouTube`), each with AI, `Local Template (0 Quota)` and `Manual AI Bridge (0 Quota)`. 4-part Output Card (3-second hook, script body, caption + hashtags, pinned comment), live 9:16 preview, duration meter and `Send to Recording Studio`.
- **Episode Review**: connect the published video, see its top comments live in **Comment Radar**, run the 4-block retention diagnosis and pin the 3 rules for the next script.
- **Production Pipeline Tracker** (Script > Recorded > SFX & Mix > Thumbnail & SEO > Published) in the Episode Studio bar; the status badge (Draft, Ready to Record, In Production, Published) is derived from it. `Duplicate` makes a new Draft with the same series preset and setup; `Copy Clean VO Text` copies only the spoken lines.
- **Thumbnail compositor**: the Step 1 character image is placed on the right of the live 16:9 thumbnail with zoom and position sliders; `Download Thumbnail (.png)` exports the exact 1280x720 composition.
- **Auto-Chapters** (`MM:SS` from each Act's words, WPM and pauses) synced into the YouTube description, with `Copy Chapters`, and **Copy for Notion** (Markdown block).
- **Export Episode** (`.md` / `.txt`): title, status, voiceover script, Notion properties, SFX/EQ sheet and the YouTube description.
- **Recording Studio**: pre-record audio checklist, `Mark Retake (M)` timestamp marker with a Retake Log and `Copy Retake List`, vocal register pills, full-screen teleprompter with compact spacing, non-spoken headers shown as dim dividers (never read, never counted), and `Merge Legacy Blocks` for old episodes split into 100+ blocks.
- Production status per episode: `Draft`, `Ready to Record`, `Published`.

### Dio Vesper visual canon (v1.5.0)
Slicked-back dusty pink hair with dark grown-out roots and two front bangs, a thin slit on the right eyebrow, icy-blue eyes, smooth skin with no moles, **a single tiny black dot stud piercing on the earlobe**, a thin silver chain necklace and **minimalist silver rings**. Banned: `dangling earrings`, `hoop earrings`, `flashy ear jewelry`. The same canon feeds the lore store, the Live Script HUD, the canon checklist and the thumbnail prompt generator.

### Free-tier friendly AI
- Client-side **5-RPM rate guard** with `13s` spacing, backoff on `503`, and multi-key rotation across the model chain (no `flash-lite`).
- A locked `FASE` script needs **one** AI request (the Script Doctor). An unlabeled script needs two (split, then Doctor).
- Every AI action has a zero-quota twin (`Quick Split`, `Manual AI Bridge`, `Copy Prompt`).

### Workspace backup
Settings > **Workspace Backup & Restore**: `Export Full Backup (.json)` (`vscript-backup-YYYY-MM-DD.json`, never includes the API key, records `Last backed up`) and `Import Backup (.json)` (validates, shows counts, merge or replace, then reloads the workspace).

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
    TopBar.jsx             Brand, version, mode switcher, status pills
    SubTabs.jsx            Sub-tab bar and tab lists
    DashboardView.jsx      Analytics / Lore / Series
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

## Configuration

Open **Settings** (gear icon in the top bar).

1. **Gemini API keys**: paste one key per line. VScript rotates through them when one hits its quota. Keys stay in your browser and are never included in backups.
2. **YouTube OAuth Client ID**: create a Web OAuth client in Google Cloud Console, enable the YouTube Data API and YouTube Analytics API, add `http://localhost:5173` as an authorized JavaScript origin, and paste the client ID.
3. Open **Dashboard › Analytics** and click **Connect and sync**.

No key yet? Everything with an AI button also has a `Copy Prompt (0 Quota)` option.

## License

Private project. All rights reserved.

# VScript `v1.4.0`

**Dark Audio Workstation & Retention Showrunner** built for the production of `@diovesper`, an M4F Indonesian ASMR roleplay channel. VScript takes a finished Bahasa Indonesia script and turns it into a paced 5-Act episode, a thumbnail and SEO package, a release kit, and a retention review of the published video.

The interface is English. Creator content (scripts, titles, descriptions, lore) is Bahasa Indonesia.

## Key features

### Dashboard (global, all episodes)
- **Analytics** (60/40): KPI cards, a channel videos table (views, likes, 30s retention, average view duration), Top Performers and Channel Content Insights.
- **Lore** (50/50): Dio Vesper's core canon (birthday, tear allergy, motorcycle, no singing, look and no earrings or piercings), pronoun registers, discovered-lore approval and a Quick Add form.
- **Series** (50/50): Series & Universe presets, episode recaps and a relationship arc tracker that feeds sequels.

### Episode Studio (per episode, 65/35)
- **5-Act Script & Pacing**: collapsible Full Script Input with `AI Auto Structure`, five unified phase cards, `10:00` pacing bar, Live Script HUD (stiff `tidak`, banned poetic words, pronoun consistency) and a compact Production Sheet with English Pixabay SFX keywords.
- **Packaging & SEO**: title, character reference with 3 A/B packets, a 3-layer thumbnail editor, a live 16:9 preview, a YouTube home feed mockup, a canon checklist, and the Release Package Generator (7-block description, lowercase Community Premiere Post, comment replies).
- **Episode Review**: connect the published video, run the 4-block retention diagnosis (30s hook, drop-off timeline, comment radar, 3 next-episode rules) and pin the rules so your next script follows them.
- **Recording Studio**: full-screen teleprompter, available on the script tab.
- Production status per episode: `Draft`, `Ready to Record`, `Published`.

### Free-tier friendly AI
- Client-side **5-RPM rate guard** with `13s` spacing, backoff on `503`, and multi-key rotation across the model chain (no `flash-lite`).
- **Manual AI Bridge (0 Quota)**: copy a prompt, run it in a free web chat, paste the JSON back. Every AI action has a zero-quota twin.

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
    ProductionSheet.jsx    Audio mix and SFX rows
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
    scriptStructurer.js    Line-index structuring and compliance checks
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

## Configuration

Open **Settings** (gear icon in the top bar).

1. **Gemini API keys**: paste one key per line. VScript rotates through them when one hits its quota. Keys stay in your browser and are never included in backups.
2. **YouTube OAuth Client ID**: create a Web OAuth client in Google Cloud Console, enable the YouTube Data API and YouTube Analytics API, add `http://localhost:5173` as an authorized JavaScript origin, and paste the client ID.
3. Open **Dashboard › Analytics** and click **Connect and sync**.

No key yet? Everything with an AI button also has a `Copy Prompt (0 Quota)` option.

## License

Private project. All rights reserved.

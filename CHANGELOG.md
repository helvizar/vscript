# Changelog

All notable changes to **VScript** are documented here, newest first.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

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

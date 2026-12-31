# Changelog

All notable changes to NextSet are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Entries are grouped by date; new changes go under **Unreleased** until they
are deployed.

## Unreleased

### Changed

- `GOOGLE_SHEETS_RANGE` and `SHEET_COLUMN_MAP` are now optional: they default
  in code to `AllSets!A1:Z` and to the `dj_set_randomizer` headers
  (`LinkYoutube`, `Artist`, `CustomGenres`, `Duration`, `Year`). Deployments
  only need `GOOGLE_SHEETS_ID` and `GOOGLE_SHEETS_API_KEY`; setting the two
  variables still overrides the defaults.

### Added

- This changelog.

## 2026-12-30

### Added

- Umami product analytics events: traffic attribution (UTM/referrer), click
  events with skip classification, set impression/exit, playback milestones,
  and listening/engaged time via heartbeat and session summary, plus tracker
  hardening (`data-domains`, Do Not Track, performance and error tracking).
  ([#9](https://github.com/dev-casolari/next-set/pull/9))
- The catalog now shows only rows whose `Active` column is `true`, in both
  the full (`AllSets`) and curated (`Sets`) catalogs. A worksheet without an
  `Active` column shows every valid row, and the configured Sheets range is
  widened to column Z so the flag is read even when appended after the old
  range. ([#8](https://github.com/dev-casolari/next-set/pull/8))

## 2026-12-01

### Changed

- README improvements and a live demo link.

### Added

- Initial Umami analytics tracking.

## 2026-10-26

### Added

- Filter counter showing how many sets match the current filters.
  ([#5](https://github.com/dev-casolari/next-set/pull/5))

## 2026-10-21

### Added

- Venue info and country flag on set cards.
- `AGENT.md` with setup and contribution notes.

### Changed

- Duration filter now reads the `DurationApprox` column.

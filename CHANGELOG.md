# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.9.0] - 2026-12-13

### Changed
- Run the build on every pull request by @BoxBoxJason in [#150](https://github.com/BoxBoxJason/achievements/pull/150)
- Update changelog by @BoxBoxJason
- Prepare 0.9.0 release by @BoxBoxJason
- Fetch full history to generate release notes by @BoxBoxJason
- Link icons in achievements overview by @BoxBoxJason
- Keep progressions and the achievement catalog in memory by @BoxBoxJason in [#123](https://github.com/BoxBoxJason/achievements/pull/123)
- Skip seeding an up to date catalog on startup by @BoxBoxJason in [#122](https://github.com/BoxBoxJason/achievements/pull/122)
- Look up completed achievements from the updated progressions by @BoxBoxJason in [#121](https://github.com/BoxBoxJason/achievements/pull/121)
- Migrate Renovate config by @renovate[bot] in [#120](https://github.com/BoxBoxJason/achievements/pull/120)
- Update softprops/action-gh-release action to v3.0.4 by @renovate[bot]

### Fixed
- Sort texts by code point, as SQLite does by @BoxBoxJason in [#148](https://github.com/BoxBoxJason/achievements/pull/148)
- Return no rows for a limit of 0 by @BoxBoxJason in [#147](https://github.com/BoxBoxJason/achievements/pull/147)
- Rename the saved database synchronously by @BoxBoxJason in [#146](https://github.com/BoxBoxJason/achievements/pull/146)
- Claim a stale lock before removing it by @BoxBoxJason in [#145](https://github.com/BoxBoxJason/achievements/pull/145)
- Never overwrite a damaged database that cannot be moved aside by @BoxBoxJason in [#144](https://github.com/BoxBoxJason/achievements/pull/144)
- Keep events counted during the shutdown save by @BoxBoxJason in [#143](https://github.com/BoxBoxJason/achievements/pull/143)
- Never record a negative session duration by @BoxBoxJason in [#142](https://github.com/BoxBoxJason/achievements/pull/142)
- Reload the ignore settings whichever listeners are enabled by @BoxBoxJason in [#141](https://github.com/BoxBoxJason/achievements/pull/141)
- Keep the lock next to the database too by @BoxBoxJason in [#140](https://github.com/BoxBoxJason/achievements/pull/140)
- Lock databases with long paths by @BoxBoxJason in [#139](https://github.com/BoxBoxJason/achievements/pull/139)
- Sum 14 days in the two week window by @BoxBoxJason in [#138](https://github.com/BoxBoxJason/achievements/pull/138)
- Do not count an unknown exit code as a failure by @BoxBoxJason in [#137](https://github.com/BoxBoxJason/achievements/pull/137)
- Unlock reached thresholds on activation by @BoxBoxJason in [#136](https://github.com/BoxBoxJason/achievements/pull/136)
- Do not count a conflicted pull --rebase as a rebase by @BoxBoxJason in [#135](https://github.com/BoxBoxJason/achievements/pull/135)
- Do not show the read-only warning when disabled by @BoxBoxJason in [#134](https://github.com/BoxBoxJason/achievements/pull/134)
- Count night owl and early bird sessions once per local date by @BoxBoxJason in [#133](https://github.com/BoxBoxJason/achievements/pull/133)
- Count the connection streak from the daily sessions by @BoxBoxJason in [#132](https://github.com/BoxBoxJason/achievements/pull/132)
- Do not count errors of closed or deleted files as fixed by @BoxBoxJason in [#131](https://github.com/BoxBoxJason/achievements/pull/131)
- Keep the focused interval when the window state changes again by @BoxBoxJason in [#130](https://github.com/BoxBoxJason/achievements/pull/130)
- Recognize the start of a pull rebase with arguments by @BoxBoxJason in [#129](https://github.com/BoxBoxJason/achievements/pull/129)
- Count a watcher event delivered twice once by @BoxBoxJason in [#128](https://github.com/BoxBoxJason/achievements/pull/128)
- Do not count a rename as a creation and a deletion by @BoxBoxJason in [#127](https://github.com/BoxBoxJason/achievements/pull/127)
- Prove the implicit invariants of the code by @BoxBoxJason in [#126](https://github.com/BoxBoxJason/achievements/pull/126)
- Compare numeric progressions as numbers when maximizing by @BoxBoxJason in [#125](https://github.com/BoxBoxJason/achievements/pull/125)

## [0.8.0] - 2026-11-04

### Added
- Add Shadow Clone Jutsu multi-cursor paste achievements by @BoxBoxJason
- Add Parallel Universes worktree achievements by @BoxBoxJason
- Add discover video by @BoxBoxJason
- Add SEO metadata and page descriptions by @BoxBoxJason in [#115](https://github.com/BoxBoxJason/achievements/pull/115)
- Add a documentation site published to GitHub Pages by @BoxBoxJason in [#113](https://github.com/BoxBoxJason/achievements/pull/113)

### Changed
- Update changelog by @BoxBoxJason
- Prepare 0.8.0 release by @BoxBoxJason
- Group achievement tiers into chains by @BoxBoxJason
- Update renovate config for vscode engine by @BoxBoxJason
- Enable automerge by @BoxBoxJason
- Update the shared hugo-theme to space the footer links by @BoxBoxJason in [#117](https://github.com/BoxBoxJason/achievements/pull/117)
- Build the docs site only when its sources change by @BoxBoxJason in [#116](https://github.com/BoxBoxJason/achievements/pull/116)
- Pin the shared hugo-theme to its main branch commit by @BoxBoxJason in [#114](https://github.com/BoxBoxJason/achievements/pull/114)
- Lock file maintenance by @renovate[bot] in [#111](https://github.com/BoxBoxJason/achievements/pull/111)
- Lock file maintenance by @renovate[bot] in [#110](https://github.com/BoxBoxJason/achievements/pull/110)
- Lock file maintenance by @renovate[bot] in [#109](https://github.com/BoxBoxJason/achievements/pull/109)
- Update changelog by @BoxBoxJason

### Fixed
- Request the profile only once by @BoxBoxJason
- Count commits made from a terminal by @BoxBoxJason
- Drop the unused forced pushes criteria by @BoxBoxJason
- Track amends by @BoxBoxJason
- Track merges and rebases by @BoxBoxJason
- Track created branches by @BoxBoxJason
- Extension update database corruption by @BoxBoxJason
- Update all dependencies by @renovate[bot] in [#112](https://github.com/BoxBoxJason/achievements/pull/112)
- Update all dependencies by @renovate[bot] in [#108](https://github.com/BoxBoxJason/achievements/pull/108)
- Update all dependencies by @renovate[bot] in [#107](https://github.com/BoxBoxJason/achievements/pull/107)

### Removed
- Remove the untrackable Snippets Master achievements by @BoxBoxJason

## [0.7.1] - 2026-08-29

### Added
- Add devcontainer db sharing guide by @BoxBoxJason in [#105](https://github.com/BoxBoxJason/achievements/pull/105)

### Changed
- Bump the npm_and_yarn group across 1 directory with 2 updates by @dependabot[bot] in [#106](https://github.com/BoxBoxJason/achievements/pull/106)
- Update all dependencies by @renovate[bot] in [#93](https://github.com/BoxBoxJason/achievements/pull/93)
- Update changelog to 0.7.0 by @BoxBoxJason

### Fixed
- Database init corruption events by @BoxBoxJason

## [0.7.0] - 2026-07-19

### Added
- Add status bar item & quickpick summary menu by @BoxBoxJason in [#104](https://github.com/BoxBoxJason/achievements/pull/104)
- Add extension walkthrough by @BoxBoxJason in [#103](https://github.com/BoxBoxJason/achievements/pull/103)
- Add achievements showcase gif by @BoxBoxJason in [#102](https://github.com/BoxBoxJason/achievements/pull/102)
- Add keywords and users count by @BoxBoxJason

### Changed
- Update changelog by @BoxBoxJason

## [0.6.0] - 2026-07-16

### Added
- Add Night Owl / Early Bird time-of-day achievements by @BoxBoxJason in [#96](https://github.com/BoxBoxJason/achievements/pull/96)

### Changed
- Track remote dev sessions and multi-root workspaces by @BoxBoxJason in [#97](https://github.com/BoxBoxJason/achievements/pull/97)
- Track editor ergonomics (split editors, multi-cursor, terminals) by @BoxBoxJason in [#95](https://github.com/BoxBoxJason/achievements/pull/95)
- Create copy ninja pastes listeners by @BoxBoxJason in [#94](https://github.com/BoxBoxJason/achievements/pull/94)
- Pin dependencies by @renovate[bot] in [#91](https://github.com/BoxBoxJason/achievements/pull/91)
- Configure renovate by @BoxBoxJason
- Update changelog by @BoxBoxJason

### Fixed
- Only one early bird / nigh owl trigger per day by @BoxBoxJason in [#98](https://github.com/BoxBoxJason/achievements/pull/98)

### New Contributors
* @renovate[bot] made their first contribution in [#91](https://github.com/BoxBoxJason/achievements/pull/91)

## [0.5.1] - 2026-07-14

### Added
- Add Content-Security-Policy and remove stray script tag by @BoxBoxJason in [#86](https://github.com/BoxBoxJason/achievements/pull/86)

### Changed
- Update all dependencies by @BoxBoxJason in [#89](https://github.com/BoxBoxJason/achievements/pull/89)
- Debounce search title input and drop stale query responses by @BoxBoxJason in [#85](https://github.com/BoxBoxJason/achievements/pull/85)
- Debounce full DB export/write on hot mutation paths by @BoxBoxJason in [#84](https://github.com/BoxBoxJason/achievements/pull/84)
- Clean up dead code, misleading comments and small maintainability issues by @BoxBoxJason in [#87](https://github.com/BoxBoxJason/achievements/pull/87)
- Bump the npm_and_yarn group across 1 directory with 2 updates by @dependabot[bot] in [#53](https://github.com/BoxBoxJason/achievements/pull/53)
- Make search case insensitive by @BoxBoxJason

### Fixed
- Non clickable filters by @BoxBoxJason in [#90](https://github.com/BoxBoxJason/achievements/pull/90)
- Stop error() from always popping a modal toast by @BoxBoxJason in [#76](https://github.com/BoxBoxJason/achievements/pull/76)
- Serialize diagnostics handler instead of dropping events by @BoxBoxJason in [#77](https://github.com/BoxBoxJason/achievements/pull/77)
- Gate marketplace outdated-extensions check behind opt-in setting by @BoxBoxJason in [#88](https://github.com/BoxBoxJason/achievements/pull/88)
- Use achievement title as stable React key in AchievementsHolder by @BoxBoxJason in [#83](https://github.com/BoxBoxJason/achievements/pull/83)
- Free prepared statements on error paths by @BoxBoxJason in [#82](https://github.com/BoxBoxJason/achievements/pull/82)
- Standardize achievedAt to ISO-8601 and harden date parsing by @BoxBoxJason in [#81](https://github.com/BoxBoxJason/achievements/pull/81)
- Validate sort criteria/direction in the model layer by @BoxBoxJason in [#80](https://github.com/BoxBoxJason/achievements/pull/80)
- Dispose onDidChangeBreakpoints and batch progression update by @BoxBoxJason in [#79](https://github.com/BoxBoxJason/achievements/pull/79)
- Clear time listener intervals on deactivate by @BoxBoxJason in [#78](https://github.com/BoxBoxJason/achievements/pull/78)

### Removed
- Remove process.exit from fatal to avoid killing extension by @BoxBoxJason in [#75](https://github.com/BoxBoxJason/achievements/pull/75)

### New Contributors
* @dependabot[bot] made their first contribution in [#53](https://github.com/BoxBoxJason/achievements/pull/53)

## [0.5.0] - 2026-05-30

### Added
- Add outdated extensions achievement tracking by @BoxBoxJason in [#51](https://github.com/BoxBoxJason/achievements/pull/51)

### Changed
- Upgrade all dependencies by @BoxBoxJason in [#52](https://github.com/BoxBoxJason/achievements/pull/52)
- Correct docstrings and guides by @BoxBoxJason
- Track lines of comments by @BoxBoxJason
- Run e2e tests in CI by @BoxBoxJason in [#49](https://github.com/BoxBoxJason/achievements/pull/49)
- Update changelog by @BoxBoxJason

## [0.4.1] - 2026-03-22

### Changed
- Harden linting rules by @BoxBoxJason in [#47](https://github.com/BoxBoxJason/achievements/pull/47)

## [0.4.0] - 2026-03-22

### Changed
- Bump package version by @BoxBoxJason
- Ignore files & directories in files achievements by @BoxBoxJason in [#46](https://github.com/BoxBoxJason/achievements/pull/46)
- Update all node dependencies by @BoxBoxJason

### Fixed
- Quick open - close database erasure by @BoxBoxJason

### Removed
- Remove ignore comment by @BoxBoxJason in [#45](https://github.com/BoxBoxJason/achievements/pull/45)

## [0.3.1] - 2026-01-05

### Added
- Add contributing guide by @BoxBoxJason
- Add issues templates by @BoxBoxJason
- Add vscode custom files by @BoxBoxJason
- Add watch commands by @BoxBoxJason

## [0.3.0] - 2026-01-02

### Added
- Add git cliff configuration by @BoxBoxJason
- Add database lockfile by @BoxBoxJason

### Changed
- Optimize database & queries by @BoxBoxJason
- Upgrade all by @BoxBoxJason

### Fixed
- Code monkey progression by @BoxBoxJason

## [0.2.0] - 2025-11-24

### Added
- Add connection streak achievement by @BoxBoxJason in [#32](https://github.com/BoxBoxJason/achievements/pull/32)

## [0.1.2] - 2025-11-23

### Added
- Add icon by @BoxBoxJason
- Add license by @BoxBoxJason
- Add CHANGELOG for vsce publish by @BoxBoxJason

## [0.1.1] - 2025-11-22

### Added
- Add unit tests by @BoxBoxJason
- Add renovate configuration file

### Changed
- Migrate from better-sqlite3 to sql.js by @BoxBoxJason
- Update dependency node to v24
- Update all-dependencies
- Update all-dependencies
- Update actions/setup-node action to v6

### Fixed
- Display text alignment by @BoxBoxJason

### Removed
- Remove useless deps by @BoxBoxJason
- Remove dependabot by @BoxBoxJason in [#30](https://github.com/BoxBoxJason/achievements/pull/30)

### New Contributors
* @ made their first contribution

## [0.1.0] - 2025-09-29

### Added
- Add publish workflows by @BoxBoxJason
- Add (temporary) speaker icons by @BoxBoxJason
- Add productivity icons by @BoxBoxJason
- Add extensions icons by @BoxBoxJason
- Add shortcuts icons by @BoxBoxJason
- Add debugger icons by @BoxBoxJason
- Add files icons by @BoxBoxJason
- Add terminal tasks icons by @BoxBoxJason
- Add git achievements icons by @BoxBoxJason
- Add creator achievements logos by @BoxBoxJason
- Add new file edited listeners by @BoxBoxJason
- Add debug listeners by @BoxBoxJason
- Add extensions listeners by @BoxBoxJason
- Add tab events listeners by @BoxBoxJason
- Add terminal event listeners by @BoxBoxJason
- Add webview profile section by @BoxBoxJason
- Add time time tracking by @BoxBoxJason
- Add docstrings everywhere by @BoxBoxJason
- Add git related achievements listeners by @BoxBoxJason
- Add resource creation / deletion listeners by @BoxBoxJason
- Add containers styling by @BoxBoxJason
- Add separate module to handle frontend requests by @BoxBoxJason
- Add generic AchievementRequirement SQL script by @BoxBoxJason
- Add toggle notifications command by @BoxBoxJason
- Add proper README by @BoxBoxJason
- Add skeleton for Achievements react webview by @BoxBoxJason
- Add pusheen icons by @BoxBoxJason
- Add extensions commands by @BoxBoxJason
- Add separate database populate module by @BoxBoxJason
- Add separate db migrations manager module by @BoxBoxJason
- Add config manager module (specific to vscode) by @BoxBoxJason
- Add new achievements linked constants by @BoxBoxJason
- Add vscode specific logger module by @BoxBoxJason
- Add achievements creating classes by @BoxBoxJason

### Changed
- Update changelog and install by @BoxBoxJason
- Complete build method by @BoxBoxJason
- Upgrade all dependencies by @BoxBoxJason
- Configuration by @BoxBoxJason
- Apply code formatters by @BoxBoxJason
- Prepare release by @BoxBoxJason
- Style using tailwindcss by @BoxBoxJason
- Proper image packaging by @BoxBoxJason
- Condition listeners setup by @BoxBoxJason
- Move settings from raw JSON to VSCode by @BoxBoxJason
- Update project description by @BoxBoxJason
- Replace terminal by tasks by @BoxBoxJason
- Rename points to EXP by @BoxBoxJason
- Cleanup db init to iterate over StackingTemplates by @BoxBoxJason
- UX by @BoxBoxJason
- Update logger module to accept any length / type arguments by @BoxBoxJason
- First UI release by @BoxBoxJason
- Upgrade progressions model (100x speedup) by @BoxBoxJason
- Yet another achievements model rework by @BoxBoxJason
- Upgrade achievements model (100x speedup) by @BoxBoxJason
- Move communication / requests to proper spots by @BoxBoxJason
- Move logger module by @BoxBoxJason
- Create Achievement webview page by @BoxBoxJason
- Upgrade Achievements controller by @BoxBoxJason
- Upgrade achievement model by @BoxBoxJason
- House cleaning by @BoxBoxJason
- House cleaning by @BoxBoxJason
- Create proper achievements workflow controller by @BoxBoxJason
- Standardize StackingTemplates by @BoxBoxJason
- Create progression management model by @BoxBoxJason
- Move and upgrade Achievements model by @BoxBoxJason
- Update model to use better-sqlite3 by @BoxBoxJason
- Housekeeping by @BoxBoxJason
- Prepare build & config for better-sqlite3 by @BoxBoxJason
- Replace Python achievements builder with typescript by @BoxBoxJason
- Standardize points attribution by @BoxBoxJason
- Create files stacking templates by @BoxBoxJason
- Create all productivity stacking templates by @BoxBoxJason
- Default vscode extension setup by @BoxBoxJason

### Fixed
- Issues fix by @BoxBoxJason
- Change some constants to enums & fix awarder by @BoxBoxJason
- Errors in some default achievements by @BoxBoxJason
- Fix progressions model & controller workflow by @BoxBoxJason
- Leave error messages in lowercase by @BoxBoxJason

### New Contributors
* @BoxBoxJason made their first contribution

[0.9.0]: https://github.com/BoxBoxJason/achievements/compare/0.8.0...0.9.0
[0.8.0]: https://github.com/BoxBoxJason/achievements/compare/0.7.1...0.8.0
[0.7.1]: https://github.com/BoxBoxJason/achievements/compare/0.7.0...0.7.1
[0.7.0]: https://github.com/BoxBoxJason/achievements/compare/0.6.0...0.7.0
[0.6.0]: https://github.com/BoxBoxJason/achievements/compare/0.5.1...0.6.0
[0.5.1]: https://github.com/BoxBoxJason/achievements/compare/0.5.0...0.5.1
[0.5.0]: https://github.com/BoxBoxJason/achievements/compare/0.4.1...0.5.0
[0.4.1]: https://github.com/BoxBoxJason/achievements/compare/0.4.0...0.4.1
[0.4.0]: https://github.com/BoxBoxJason/achievements/compare/0.3.1...0.4.0
[0.3.1]: https://github.com/BoxBoxJason/achievements/compare/0.3.0...0.3.1
[0.3.0]: https://github.com/BoxBoxJason/achievements/compare/0.2.0...0.3.0
[0.2.0]: https://github.com/BoxBoxJason/achievements/compare/0.1.2...0.2.0
[0.1.2]: https://github.com/BoxBoxJason/achievements/compare/0.1.1...0.1.2
[0.1.1]: https://github.com/BoxBoxJason/achievements/compare/0.1.0...0.1.1

<!-- generated by git-cliff -->

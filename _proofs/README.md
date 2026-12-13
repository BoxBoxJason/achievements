# Proofs

Machine-checked (Lean 4) proofs of invariants the code relies on without
asserting them.

```sh
npm run proofs:check   # needs elan: https://github.com/leanprover/elan
```

The command checks that the generated catalog data is current, builds every
proof and runs the tests.

## What a proof covers

The theorems are about hand-written **models** of the TypeScript, not the
TypeScript itself. Each file names what it models: update it when that code
changes. Only the catalog data is generated from the source
(`generate.mjs`), and `tests/` run the real code on the cases the proofs cover.

Assumed, not proven:

- Database operations await no I/O, so one event handler's update and
  achievement check never interleave with another's.
- `link` and `rename` are atomic, and `fsync` persists the file.
- A window removing a stale lock is not paused for 15 s while doing so.
- The process is not suspended for 5 s between the lock check and the database
  rename that follows it.
- Windows sharing a database see each other's files and have close clocks.
- Template titles never change: unlock rows are keyed by title.

The list of invariants was drawn up by reading `src/`; nothing proves it is
complete.

## Layout

`Proofs/` and `tests/` mirror `src/`. Put a proof under the directory of the
code it models, one topic per file; `lake` builds every file it finds.

## Invariants

Paths are under `Proofs/`.

| Invariant | File |
| --------- | ---- |
| At most one window passes the lock check at any instant | `Database/Lock/Exclusivity` |
| A lock checked fresh is not stale at a prompt rename | `Database/Lock/Exclusivity` |
| Any number of windows taking over an abandoned lock: the winner keeps it | `Database/Lock/Exclusivity` |
| The lock file can be created for every database path | `Database/Lock/FileName` |
| A crash during a save leaves the old or the new database | `Database/Persistence/Save` |
| Everything counted before the database closes is written | `Database/Persistence/Save` |
| Upgrades reach the latest schema and run once | `Database/Migrations/Upgrade` |
| Memory and table agree outside the dirty set; flush loses nothing | `Database/Progression/Store` |
| Stopping the check at the first unmet tier skips no unlock | `Database/Progression/Dependents` |
| Thresholds strictly increase with the tier | `Database/Catalog/Thresholds` |
| Shipped catalog: unique titles, existing progressions and icons, no obsolete criteria, exact numbers | `Database/Catalog/Shipped` |
| Nothing unlocks twice; `expCount` is the sum of unlocked worth | `Database/Achievement/Unlock` |
| Unlocked tiers are a prefix; one achievable tier per chain | `Database/Achievement/Chains` |
| Pages hold at most `limit` entries and neither skip nor repeat | `Database/Achievement/Pagination` |
| No session duration is negative, so wider time windows never count less | `Database/Time/Windows` |
| The streak is the number of consecutive active days; best ≥ current | `Database/Time/Streak` |
| One night owl / early bird session per local date | `Listeners/Time/OncePerDay` |
| Reflog counts ignore batching; appended entries are read once | `Listeners/Git/Reflog` |
| A branch or worktree is counted once | `Listeners/Git/CountOnce` |
| A failed command exited non-zero; outcomes never outnumber commands | `Listeners/Tasks/Outcomes` |
| Comment lines never outnumber lines | `Listeners/Files/Lines` |
| Multi-cursor pastes never outnumber pastes | `Listeners/Shortcuts/Pastes` |
| The read-only warning means another window holds the lock | `Activation` |
| A rename is not also a creation and a deletion | `Listeners/Files/Rename` |
| A watcher event delivered twice counts once | `Listeners/Files/Repeats` |
| The start of a `git pull` rebase is recognized whatever its arguments | `Listeners/Git/Rebase` |
| Focused time is counted, however many focus events arrive | `Listeners/Time/Focus` |
| Errors cleared by closing or deleting a file are not counted as fixed | `Listeners/Files/Diagnostics` |
| Pulls are not counted as rebases, conflicted or not | `Listeners/Git/Rebase` |
| After activation, every reached threshold is unlocked | `Database/Achievement/Completeness` |
| The two week window holds 14 days | `Database/Time/Windows` |
| Every window writing a database contends for the same lock | `Database/Lock/Exclusivity` |
| A changed ignore setting applies whichever listeners are enabled | `Listeners/Files/Ignore` |
| A damaged database is never overwritten without a backup | `Database/Persistence/Save` |
| Texts sort by code point, as SQLite orders them | `Utils/Ordering` |

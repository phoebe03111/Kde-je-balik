# 13: Daily mailbox check (Personal mode)

**What to build:** In Personal mode the agent checks the mailbox once a day and ingests new mail, so the person never has to ask for updates.

**Blocked by:** 12 (Gmail connector)

**Status:** resolved; the schedule was replaced by a button in ticket 28

- [x] A scheduled job runs `ingest` on mail received since the last successful run
- [x] A missed or failed run catches up on the next one without duplicating Events
- [x] The run outcome (time, messages ingested, failures) is visible in the app
- [x] No notifications are sent outside the app

## Comments

### 2026-12-04 · Implementation notes

**Decisions (the person's):** macOS launchd, not an in-app check on page load (runs without the app open; a missed time runs on wake). At most 50 new emails per scheduled check (`MAILBOX_CHECK_LIMIT`, about $0.70), so a search that suddenly matches too much cannot spend much.

**How it works:**

- `core.ingest({ limit, skipFailed })` returns `read`, `failed`, `waiting`. With `skipFailed`, an email the model fails on is not stored and is tried again next run, instead of blocking every later email. Without it (the eval, tests) a failure still stops the run.
- `src/core/mailbox-check.ts`: `runMailboxCheck` records each run in a `MailboxCheckLog` with outcome `ok`, `partial` (some failed), `over_limit` (some waiting) or `failed` (the run stopped: Gmail, login, database). A setup failure, such as a missing Gmail login, is recorded too.
- The window: days since the last `ok` check + 2, at least 3, at most the backfill. Only an `ok` check moves it, so missed, failed, partial and over-limit runs are covered by the next one. Already stored emails are skipped, so the overlap costs nothing and no Event is duplicated (one fact per message id).
- Overlap guard: `start` inserts the run only if no unfinished run started in the last two hours, in one statement. A run whose process died stops blocking after two hours.
- `mailbox_checks` table (migration `20261204020000_mailbox_checks.sql`, Personal mode only): counts, times, cost and a 300-character error line. The repository contract's no-email-content column list now includes it.
- `pnpm personal:check` (scheduled) and `pnpm personal:ingest` (manual, whole window, no limit) both record a check. The Personal-mode header shows the latest one, amber when it failed, hit the limit, or is over 36 hours old.
- `scripts/mailbox-check-launchd.sh install|status|run|uninstall`. macOS may refuse a launchd job access to `~/Desktop`, where this repo lives; documented in `docs/personal-mode.md` with two fixes.

**Not run:** the job was not installed and no real check ran (each reads mail with the model). Checks: typecheck, 205 tests passed (1 skipped), `pnpm build` passes.

# 28: A "Check for new mail" button instead of the daily job

**What to build:** Personal mode reads new mail when the person presses a button on the page, not on a schedule. The daily launchd job and everything that exists only for it are removed.

**Blocked by:** none

**Status:** ready-for-human

- [x] Personal mode's header has one button, "Check for new mail". It reads the days since the last ok check (plus two days of margin), at most `MAILBOX_CHECK_LIMIT` new emails, like the daily job did.
- [x] While it runs the button says "Checking…". When it ends the header line shows the result. A failed check says so in plain words and keeps the technical error out of the page.
- [x] A press while another check runs does not start a second one.
- [x] Demo mode has no button, and the server action refuses to run outside Personal mode.
- [x] Removed: `pnpm personal:check`, `scripts/mailbox-check-launchd.sh`, the installed launchd job, and the "no check for 36 hours" warning.
- [x] A check that never finished (its process died) shows nothing after two hours, like a failed one: the next check reads its days again.
- [x] `mailbox_checks.trigger` accepts `button`. Old `scheduled` rows stay.
- [x] Docs (README, PRODUCT, personal-mode) describe the button.

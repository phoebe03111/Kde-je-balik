# 13: Daily mailbox check (Personal mode)

**What to build:** In Personal mode the agent checks the mailbox once a day and ingests new mail, so the person never has to ask for updates.

**Blocked by:** 12 (Gmail connector)

**Status:** ready-for-agent

- [ ] A scheduled job runs `ingest` on mail received since the last successful run
- [ ] A missed or failed run catches up on the next one without duplicating Events
- [ ] The run outcome (time, messages ingested, failures) is visible in the app
- [ ] No notifications are sent outside the app

## Comments

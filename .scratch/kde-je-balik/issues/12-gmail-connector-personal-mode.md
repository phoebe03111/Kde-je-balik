# 12: Gmail connector (Personal mode)

**What to build:** In Personal mode, on the person's own machine, the mail source reads their real Gmail read-only and the same core tracks their Orders. Sources open the original email in Gmail.

**Blocked by:** 10 (Postgres adapter)

**Status:** needs-info

Open decisions to settle before this is ready for an agent: the Gmail auth approach (and OAuth consent status), and the backfill window.

- [ ] A Gmail mail source adapter reads messages with read-only scope only
- [ ] Personal mode uses its own Supabase project and runs only locally / privately
- [ ] Each Source in Personal mode opens the original email in Gmail
- [ ] Only the agreed backfill window is ingested on first run
- [ ] No email bodies or tokens are stored in the database
- [ ] Re-running ingestion is idempotent

## Comments

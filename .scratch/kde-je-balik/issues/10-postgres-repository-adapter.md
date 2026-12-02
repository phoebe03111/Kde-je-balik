# 10: Postgres repository adapter and migrations

**What to build:** The repository can run on Supabase Postgres as well as in memory, behind the same interface, so tracked data survives restarts. One Supabase project per mode (Demo and Personal).

**Blocked by:** 08 (follow-up highlights), 09 (Review queue and Ignore list)

**Status:** ready-for-agent

- [ ] Migrations create the schema for Orders, Items, Parcels, Events, Sources, Collected, the Review queue and the Ignore list
- [ ] The schema holds message identifiers and extracted fields only, never email bodies or secrets
- [ ] One shared repository contract test suite passes against both the in-memory and the Postgres adapter
- [ ] The adapter is chosen by configuration; the core does not change
- [ ] Setup steps for a fresh Supabase project are documented

## Comments

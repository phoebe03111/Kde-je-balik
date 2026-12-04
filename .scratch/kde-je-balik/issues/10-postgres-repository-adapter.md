# 10: Postgres repository adapter and migrations

**What to build:** The repository can run on Postgres (Neon for Demo) as well as in memory, behind the same interface, so tracked data survives restarts. One database per mode (Demo and Personal), each with its own credentials.

**Blocked by:** 08 (follow-up highlights), 09 (Review queue and Ignore list)

**Status:** resolved (46be193, 2026-12-03)

- [x] Migrations create the schema for Orders, Items, Parcels, Events, Sources, Collected, the Review queue and the Ignore list
- [x] The schema holds message identifiers and extracted fields only, never email bodies or secrets
- [x] One shared repository contract test suite passes against both the in-memory and the Postgres adapter
- [x] The adapter is chosen by configuration; the core does not change
- [x] Setup steps for a fresh Postgres database are documented

## Comments

### 2026-12-02 · implementation notes

- **Schema stores facts, not Orders.** Per ADR 0001 and 0003, Orders, Items, Parcels, Events and the Review queue are derived by the projection, so the migration has no tables for them. It creates `facts` (message id = Source, received time, extraction as jsonb), `collected`, `review_decisions` and `ignore_list`. Times are text so they round-trip exactly.
- **RLS on, no policies**, so Supabase's Data API keys read nothing; the app connects directly with the database password.
- **Contract tests** (`test/repository-contract.test.ts`) run on in-memory and on PGlite every time, and on a real Postgres when `TEST_DATABASE_URL` is set (own schema per run, dropped afterwards). The real-server run found a postgres.js jsonb double-encoding bug (see build log).
- **Configuration:** `REPOSITORY=memory|postgres` + `DATABASE_URL`, read by `repositoryFromEnv()`; Demo mode uses it. Setup steps in `docs/database-setup.md`.

### 2026-12-03 · Neon instead of Supabase

- The Demo database is a Neon project (`kde-je-balik-demo`, AWS Frankfurt, Postgres 17), chosen to avoid paying for Supabase. The user applied the initial migration there by hand. Personal mode is meant for a local Postgres (Docker) later, with its own credentials.
- The code was already provider-neutral (plain Postgres via postgres.js). Only docs changed: `docs/database-setup.md` became `docs/database-setup.md`. The migration folder keeps its name `supabase/migrations/` and the migration file is unchanged; its "RLS on, no policies" was written for Supabase's Data API and is harmless on Neon.
- Verified on the Neon Demo database with `next start` and `REPOSITORY=postgres` (pooled connection): the page loads with all Orders; a Collected tick (KL-204871) and a Review decision (remove the cancelled LS-30917) both survived two server restarts. After each restart the four tables were byte-for-byte the same as before (26 facts, same `seq` order). Re-saving an existing fact twice through the adapter gave no error, no new row and no `seq` change.
- Cold start: `ingest` lists stored facts first and skips every message already stored, so a restart writes nothing; only the very first start wrote the 26 facts. First page load after a restart took 0.9–1.2 s, later loads about 0.4 s. Each page load runs a few round trips to Frankfurt because the page asks the core for Orders, Review queue and follow-ups separately and each re-reads all four tables. Not changed; noted for ticket 11.

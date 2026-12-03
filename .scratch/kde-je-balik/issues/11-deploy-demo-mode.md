# 11: Deploy Demo mode with rate limit and spend cap

**What to build:** A public Demo-mode site anyone can try safely: synthetic data only, persisted in the Demo Postgres database (Neon for Demo), with Q&A limited so the public cannot exhaust the API budget.

**Blocked by:** 07 (search bar), 10 (Postgres adapter)

**Status:** ready-for-agent

- [ ] The site is deployed and runs only on the synthetic corpus; no Personal-mode code path or credential is reachable
- [ ] Demo mode uses its own API key and its own Postgres database (Neon for Demo)
- [ ] Q&A requests are rate-limited per visitor
- [ ] A spend cap stops Q&A when reached and the page says so clearly
- [ ] Demo data can be reset to the seeded corpus
- [ ] The deploy steps are documented

## Comments

**2026-12-03 · Neon instead of Supabase:** the Demo database is the Neon project `kde-je-balik-demo` (AWS Frankfurt, Postgres 17), tables already applied. On a serverless host use Neon's pooled connection string (host contains `-pooler`); see `docs/database-setup.md`. The Personal-mode database stays a separate project with separate credentials.

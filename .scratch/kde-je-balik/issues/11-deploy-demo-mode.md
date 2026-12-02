# 11: Deploy Demo mode with rate limit and spend cap

**What to build:** A public Demo-mode site anyone can try safely: synthetic data only, persisted in the Demo Supabase project, with Q&A limited so the public cannot exhaust the API budget.

**Blocked by:** 07 (search bar), 10 (Postgres adapter)

**Status:** ready-for-agent

- [ ] The site is deployed and runs only on the synthetic corpus; no Personal-mode code path or credential is reachable
- [ ] Demo mode uses its own API key and its own Supabase project
- [ ] Q&A requests are rate-limited per visitor
- [ ] A spend cap stops Q&A when reached and the page says so clearly
- [ ] Demo data can be reset to the seeded corpus
- [ ] The deploy steps are documented

## Comments

# 11: Deploy Demo mode with rate limit and spend cap

**What to build:** A public Demo-mode site anyone can try safely: synthetic data only, persisted in the Demo Postgres database (Neon for Demo), with Q&A limited so the public cannot exhaust the API budget.

**Blocked by:** 07 (search bar), 10 (Postgres adapter)

**Status:** resolved (96f7b80, deployed in 7676806, 2026-12-03)

- [x] The site is deployed and runs only on the synthetic corpus; no Personal-mode code path or credential is reachable
- [x] Demo mode uses its own API key and its own Postgres database (Neon for Demo)
- [x] Q&A requests are rate-limited per visitor
- [x] A spend cap stops Q&A when reached and the page says so clearly
- [x] Demo data can be reset to the seeded corpus
- [x] The deploy steps are documented

## Comments

**2026-12-03 · Neon instead of Supabase:** the Demo database is the Neon project `kde-je-balik-demo` (AWS Frankfurt, Postgres 17), tables already applied. On a serverless host use Neon's pooled connection string (host contains `-pooler`); see `docs/database-setup.md`. The Personal-mode database stays a separate project with separate credentials.

### 2026-12-03 · implementation

Decided with the user: 10 questions per visitor per day, $5 a month counted by the app, a $10 spend limit on a Demo-only Anthropic workspace as backstop, and a nightly reset. Hosting: Vercel. Design in ADR 0004.

- `qa_usage` table (second migration, applied to the Neon Demo database by `pnpm db:migrate`). A question reserves $0.10 before it reaches the model, then is charged its actual cost. Visitors are an HMAC of day and IP; no IP, question or answer stored.
- `askDemo` gives every question its own Q&A agent, so usage is per question. The search bar shows questions left today, and switches off with a message when a limit is reached.
- Nightly reset: Vercel Cron at 02:00 UTC calls `/api/cron/reset-demo` (needs `CRON_SECRET`); `pnpm demo:reset` does the same by hand. Clears ticks, decisions and the Ignore list; facts and usage stay.
- Deploy fixes found before deploying: fixture files are now traced into the server bundle (`outputFileTracingIncludes`), `pnpm install` failed on esbuild's unapproved build script (approved in `pnpm-workspace.yaml`), pnpm pinned via `packageManager`, functions in `fra1` next to Neon.
- Verified locally with `next start` against the Neon Demo database: both closed messages, the count of questions left, a real question charged at its actual cost, the last allowed question switching the bar off, the cron route refusing without the secret and resetting with it.
- Cost: a lookup cost $0.072 (33k input tokens), far above ADR 0002's $0.021 average from the eval; a refusal cost $0.004. $5 is therefore about 70 lookups a month. Not changed.
- Not done yet: the first deploy itself (the user's Vercel and Anthropic accounts; steps in `docs/deploy-demo.md`). The first checkbox stays open until the site is live.

**2026-12-03 · deployed.** Live on Vercel (fra1) from `96f7b80`. Checked on the live site: the search bar shows 10 questions left, one example question answered and the count went to 9, the question was charged its actual cost (about $0.03) in `qa_usage`, a Collected tick survived a reload, and the cron route returns 401 without the secret. The first deploy failed because `CRON_SECRET` had a trailing newline; Vercel refuses whitespace in it.

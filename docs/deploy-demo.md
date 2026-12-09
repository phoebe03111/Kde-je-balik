# Deploying Demo mode to Vercel

Demo mode is the public site: the synthetic corpus only, its data in the Neon Demo database, and questions limited so the public cannot run up the API bill. This guide sets it up from scratch. Every step happens in a dashboard, so the person with the accounts does it.

What runs where:

- **Vercel** hosts the Next.js app. Functions run in Frankfurt (`fra1`, set in `vercel.json`), next to the database.
- **Neon** (project `kde-je-balik-demo`) holds the tracked data and the Q&A usage. See [database-setup.md](database-setup.md).
- **Anthropic** answers questions with a key used only by Demo mode.

The deployed app has no Personal-mode code path: it only builds the Demo core on the synthetic emails, and it only gets Demo credentials. Never add Gmail or Personal-database variables to this Vercel project.

## 1. The database

The Demo database needs every migration in `supabase/migrations/` except those whose header says "Personal mode only" (`mailbox_checks`), oldest first, applied before the code that uses it is deployed. To apply one from your machine, with the Demo `DATABASE_URL` in `.env.local`:

```sh
pnpm db:migrate supabase/migrations/20261203000000_qa_usage.sql
pnpm db:migrate supabase/migrations/20261204000000_review_decision_reason.sql
pnpm db:migrate supabase/migrations/20261204010000_review_decision_after_sales.sql
pnpm db:migrate supabase/migrations/20261204030000_review_decision_misclassified.sql
pnpm db:migrate supabase/migrations/20261204040000_review_decision_not_mine.sql
pnpm db:migrate supabase/migrations/20261205000000_review_decision_partial.sql
pnpm db:migrate supabase/migrations/20261205010000_person_cancelled_mark.sql
```

Each file runs once; running it again fails because the tables exist.

## 2. A Demo-only Anthropic key

1. In the [Anthropic Console](https://console.anthropic.com), create a workspace for the demo, for example `kde-je-balik-demo`.
2. Set the workspace's **monthly spend limit** to $10. This is the hard backstop: if the app's own cap ever fails, Anthropic stops the key here.
3. Create an API key in that workspace. Copy it straight into Vercel (step 3); do not save it in the repo or in `.env`.

## 3. The Vercel project

1. In [Vercel](https://vercel.com/new), import the GitHub repository. Vercel detects Next.js and pnpm.
2. Before the first deploy, open **Environment Variables** and add these for **Production** (and Preview, if you use preview deploys):

   | Name | Value |
   |---|---|
   | `ANTHROPIC_API_KEY` | The Demo-only key from step 2 |
   | `REPOSITORY` | `postgres` |
   | `DATABASE_URL` | Neon's **pooled** connection string (host contains `-pooler`) |
   | `VISITOR_HASH_SECRET` | A random secret: `openssl rand -hex 32 \| tr -d '\n'` |
   | `ENABLE_EXPERIMENTAL_COREPACK` | `1`, so Vercel uses the pnpm version in `package.json` |

   Optional, to change the limits without a code change:

   | Name | Default | Meaning |
   |---|---|---|
   | `QA_VISITOR_DAILY_LIMIT` | `10` | Questions per visitor per day (Prague time) |
   | `QA_MONTHLY_BUDGET_USD` | `5` | What questions may cost per month, counted by the app |

   Paste values with no trailing newline or space. Variables only reach a build made after they are set, so add them all before the first deploy, and never add the API key to a build older than these limits.

3. Deploy. The build log should show pnpm 12 installing and `next build` finishing.

## 4. Check the deploy

On the site:

1. The page shows the Orders, and the search bar says "10 demo questions left today".
2. Ask one example question. It answers, and the count goes to 9.
3. Tick an Order as Collected, reload: the tick stays.
4. Open the site in a private window: the tick from step 3 is not there, and the Review queue has all its items.

## The limits

- **Per visitor:** 10 questions a day. A visitor is identified by an HMAC of their IP address and the day, keyed by `VISITOR_HASH_SECRET`. The IP itself is never stored, and ids change every day.
- **Per month:** $5 counted by the app from the tokens each question used. Each question first reserves $0.10, then is charged what it cost, so parallel questions cannot overshoot by much. When the budget is used up, the search bar is switched off with a message saying so until the 1st of the next month; everything else still works.
- **What a question costs:** measured on the deploy candidate on 2026-12-03 with Sonnet 5.5, a lookup ("Where is my hair mask?") cost between $0.03 and $0.07, and a refusal ("Cancel my book order") about $0.004. So $5 is roughly 70 to 180 lookups a month.
- **Backstop:** the Anthropic workspace limit of $10 from step 2.

To see this month's usage, run in Neon's SQL Editor:

```sql
select count(*) as questions, round(sum(cost_usd)::numeric, 2) as usd
from qa_usage where month = to_char(now() at time zone 'Europe/Prague', 'YYYY-MM');
```

## Each visitor's own choices

A visitor's Collected and cancelled marks, Review queue decisions and Ignore list are kept in a cookie in their own browser (`demo-choices`, HttpOnly, SameSite=Lax, Secure on Vercel, for one day), never in the database. Every visitor starts from the full Demo, and what one visitor does never shows for another. The cookie holds only those choices about the invented Orders: no question, answer or address. A cookie that cannot be read means no choices.

The database holds the seeded facts and the Q&A usage only. Until ticket 30, visitors shared their choices through it and Vercel Cron cleared them every night; that job, its route and `CRON_SECRET` are gone. A deployment made before ticket 30 left rows in `collected`, `review_decisions` and `ignore_list`; the Demo no longer reads them, and they can be deleted or left. `CRON_SECRET` can be removed from the Vercel project's settings.

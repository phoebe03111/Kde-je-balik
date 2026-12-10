# Personal mode: your own Gmail

Personal mode runs Kde je balík? on your own machine against your real Gmail, read-only. It never runs on Vercel (the app refuses to start Personal mode there) and never shares a database with Demo mode.

What it can do with your mailbox: list and read messages matching the shopping and shipping search. It cannot send, change, label or delete anything: the only scope it asks for is `gmail.readonly`, and the login fails if Google grants anything more. Spam and Trash are never read.

## 1. Create the Google OAuth client (once, about 10 minutes)

1. Go to the Google Cloud console and create a new project, for example `kde-je-balik-personal`.
2. Enable the **Gmail API** for the project (APIs & Services → Library → Gmail API → Enable).
3. Open the **Personal mode onboarding page**: Google Auth Platform → Overview → Personal, or `https://console.cloud.google.com/auth/overview/personal`. It sets the user type to **Personal** and creates an OAuth client in one step.
   - Personal means only your own Google account can log in. It needs no app verification, shows no "unverified app" screen, and its refresh token does not expire after 7 days ([Manage App Audience](https://support.google.com/cloud/answer/15549945)).
   - The user type cannot be changed later. That is fine: Personal mode is for you only.
4. If the client type is asked, choose **Desktop app**. Copy the client ID and client secret.
5. On **Data access**, add the scope `https://www.googleapis.com/auth/gmail.readonly` and nothing else.

If Personal is not offered for your account, use the fallback instead: user type **External**, add yourself as a test user, then on **Audience** press **Publish app** so the status is **In production** (do not submit for verification). You will see an "unverified app" warning once when you log in: choose Advanced → continue. Do not leave the app in **Testing**: its refresh tokens expire after 7 days and checking for new mail would stop working.

## 2. Create Personal mode's database

Create a **new Neon project** (not a branch of the Demo project), for example `kde-je-balik-personal`, and copy its connection string. Then create the tables:

```
pnpm db:migrate --personal supabase/migrations/20261202000000_initial_schema.sql
pnpm db:migrate --personal supabase/migrations/20261204000000_review_decision_reason.sql
pnpm db:migrate --personal supabase/migrations/20261204010000_review_decision_after_sales.sql
pnpm db:migrate --personal supabase/migrations/20261204020000_mailbox_checks.sql
pnpm db:migrate --personal supabase/migrations/20261204030000_review_decision_misclassified.sql
pnpm db:migrate --personal supabase/migrations/20261204040000_review_decision_not_mine.sql
pnpm db:migrate --personal supabase/migrations/20261205000000_review_decision_partial.sql
pnpm db:migrate --personal supabase/migrations/20261205010000_person_cancelled_mark.sql
pnpm db:migrate --personal supabase/migrations/20261209000000_mailbox_check_button.sql
```

The `qa_usage` migration holds Demo mode's visitor limits; Personal mode has none, so it does not need that table.

## 3. Settings in `.env.local`

```
PERSONAL_DATABASE_URL=<the new Neon project's connection string>
GOOGLE_CLIENT_ID=<from step 1>
GOOGLE_CLIENT_SECRET=<from step 1>
ANTHROPIC_API_KEY=<already in .env>
```

`.env.local` is ignored by git. Optional: `GMAIL_BACKFILL_DAYS` (default 90), `GMAIL_QUERY` (replaces the built-in search, see `DEFAULT_GMAIL_FILTER` in `src/adapters/gmail-mail-source.ts`), `GMAIL_EXCLUDE` (sender domains to leave out, see below), `GMAIL_TOKEN_FILE`.

Which mode runs is chosen when you start the app:

| Command | Mode |
|---|---|
| `pnpm dev:personal` | Personal mode, whatever `.env.local` says |
| `pnpm dev:demo` | Demo mode, whatever `.env.local` says |
| `pnpm dev` | `APP_MODE` from `.env.local` or `.env`; Demo mode if it is not set |

Only one of them can run at a time: stop one (Ctrl+C) before starting the other. Questions asked in Demo mode use your `ANTHROPIC_API_KEY` too.

## 4. Log in to Gmail

```
pnpm gmail:login
```

A browser opens Google's consent page. After you agree, the refresh token is saved to `~/.config/kde-je-balik/gmail-token.json`, readable only by you. It is never printed, stored in the database, or committed. To revoke access, remove the app at [myaccount.google.com/permissions](https://myaccount.google.com/permissions) and delete that file.

## 5. Read your mail

Check first how much mail would be read and what it would cost. This makes no model calls, and reads only each matching email's `From` header to count sender domains. It prints the search, the counts, the cost range and the 15 sender domains with most matching emails; never a subject, body or address:

```
pnpm personal:ingest --dry-run
```

Then read it:

```
pnpm personal:ingest
```

It reads the last `GMAIL_BACKFILL_DAYS` days of mail (90 by default) and nothing older, so an order placed before then is not tracked. To go further back, raise `GMAIL_BACKFILL_DAYS` before the run; the dry run shows how many more emails that means and what they cost.

Each new email costs one extraction on the default model: about $0.007 for a short notification, up to about $0.02 for a long HTML email. `--dry-run` prints that range for the emails waiting, and a real run prints what it actually cost. Emails already stored are never read or charged again, so running it again only reads new mail. Opening the page never reads mail.

Then start the app with `pnpm dev:personal`. Each Source link opens the original email in Gmail; the app never shows an email's body itself.

`pnpm dev`, `pnpm dev:personal`, `pnpm dev:demo` and `pnpm start` listen on `127.0.0.1` only, so the page opens on this computer and nowhere else. Do not start the app with plain `next dev` or `next start`, or with `-H 0.0.0.0`: they listen on every network interface, and anyone on the same Wi-Fi could open your Orders, ask questions on your API key and start a mailbox check. The page has no login.

A manual run is recorded like a button check, so the app's header shows it.

## 6. Check for new mail

The page's header has one button, **Check for new mail**. Opening the page never reads mail; pressing the button does. There is no schedule. (Until ticket 28 a daily launchd job did this. If you installed it, remove it: `launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/com.kde-je-balik.mailbox-check.plist`, then delete that file.)

Each check:

- reads mail received since the last fully successful check, plus two days of margin (at least 3 days, at most `GMAIL_BACKFILL_DAYS`). A failed check or one that hit the limit does not move that start, so the next check covers those days. Emails already stored are skipped, so nothing is read or charged twice.
- reads at most `MAILBOX_CHECK_LIMIT` new emails (50 by default, about $0.70). More than that means the search probably matches something it should not: the rest wait, and the header says so. Look with `pnpm personal:ingest --dry-run`, then read them with `pnpm personal:ingest` (no limit) or raise the limit.
- goes on past an email the model fails on; that email is tried again next time.
- does not start if another check started less than two hours ago and has not finished.

What has been read stays: nothing expires, so an Order tracked months ago is still on the page. The window only limits how far back one check looks. If more than `GMAIL_BACKFILL_DAYS` days pass between successful checks, a check reads only the last `GMAIL_BACKFILL_DAYS` days and the oldest part of the break is never read. After such a break, raise `GMAIL_BACKFILL_DAYS` to cover it and run `pnpm personal:ingest` once (it always reads the whole window); emails already stored are skipped.

The header shows the latest check: when, and how many new emails. It turns amber when a check hit the limit. A failed check says "The check failed" under the button, and the header line keeps showing nothing for it; the error itself stays in `mailbox_checks`. If the Gmail login expires, the check fails: run `pnpm gmail:login` again.

## What is stored

Only what the extraction found in each email (merchant, order number, Items, Parcels, dates) and the Gmail message id, never an email body. The refresh token stays in its file outside the repo.

The one exception is the private eval below: `pnpm personal:eval-labels` saves the emails it samples, bodies included, to `.private/real-eval/emails/` on your disk. Git ignores `.private/`, and the database is not involved. Delete `.private/real-eval/` to remove them.

## If too much or too little is matched

The built-in search fetches mail with shopping or shipping words or a carrier sender, and leaves out Gmail's Promotions, Social and Forums tabs, Spam and Trash.

**Too much** (the dry run's count or cost is higher than you want): look at the top sender domains in `pnpm personal:ingest --dry-run`, and list the ones that never send order or shipping mail in `GMAIL_EXCLUDE`, comma-separated:

```
GMAIL_EXCLUDE=newsletter.example.cz,shop.example.com
```

Each becomes `-from:<domain>` in the search, for the built-in search and for a custom `GMAIL_QUERY` alike. Only plain domains are accepted. Run the dry run again: it shows the count with and without the exclusions. Be careful with a shop's main domain: its order confirmations usually come from it too, so exclude its newsletter subdomain instead when it has one.

**Too little** (an order is missing): find its email in Gmail and check whether it sits in the Promotions tab, comes from an excluded domain, or uses words the search does not have. Add the words to `GMAIL_QUERY` (start from `DEFAULT_GMAIL_FILTER`), or take the domain out of `GMAIL_EXCLUDE`. Then run `pnpm personal:ingest` again; only the newly matching mail is read.

## What your Review queue decisions say about the agent

```
pnpm personal:scorecard
```

Counts what became of each Review queue item: how many unsure emails you tracked or removed (by the kind the agent guessed), how many Unmatched parcels you attached to an Order (a link the core missed), and what is still waiting. A Remove can carry an optional reason (not an order; someone else's order, such as one a family member forwarded; after-sales; duplicate; my order, but no need to track it), which the scorecard counts too. An email the agent set aside as not about an order can be attached to the Order it is about, or marked "About an order not on the list"; both count as the agent missing it.

It reads the Personal database only: no model call, no Gmail call, nothing written, and it prints counts only. It cannot see orders the agent wrongly set aside as not about an order, because those never reach the Review queue; it prints how many such emails there are.

## How accurate the agent is on your mail

The scorecard counts decisions; the private eval checks field by field. You label a sample of your own emails once, then any model or prompt change can be scored against them. See [Private real-mail eval](../evals/README.md#private-real-mail-eval) for the details.

```
pnpm personal:eval-labels        # free: pick emails, save them to .private/real-eval/, draft labels
```

Open `.private/real-eval/labels.json`. For each label, open its email (the `gmail` link), correct `expect`, and set `"reviewed": true`. Labels in the `sure-other` stratum start blank on purpose: say only whether the email is about an order, and of which kind. Then:

```
pnpm eval --corpus private --oracle   # free: checks your labels against the core
pnpm eval --corpus private            # paid: about $0.014 an email on Sonnet; stops above $1 unless --max-cost
```

It prints scores and counts only; `--show-failures` lists the failed checks with their real values, on your terminal only.

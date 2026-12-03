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

If Personal is not offered for your account, use the fallback instead: user type **External**, add yourself as a test user, then on **Audience** press **Publish app** so the status is **In production** (do not submit for verification). You will see an "unverified app" warning once when you log in: choose Advanced → continue. Do not leave the app in **Testing**: its refresh tokens expire after 7 days and the daily check (ticket 13) would stop.

## 2. Create Personal mode's database

Create a **new Neon project** (not a branch of the Demo project), for example `kde-je-balik-personal`, and copy its connection string. Then apply the migrations to it, oldest first:

```
pnpm db:migrate --personal supabase/migrations/20261202000000_initial_schema.sql
pnpm db:migrate --personal supabase/migrations/20261203000000_qa_usage.sql
```

## 3. Settings in `.env.local`

```
APP_MODE=personal
PERSONAL_DATABASE_URL=<the new Neon project's connection string>
GOOGLE_CLIENT_ID=<from step 1>
GOOGLE_CLIENT_SECRET=<from step 1>
ANTHROPIC_API_KEY=<already in .env>
```

`.env.local` is ignored by git. Optional: `GMAIL_BACKFILL_DAYS` (default 90), `GMAIL_QUERY` (replaces the built-in search, see `DEFAULT_GMAIL_FILTER` in `src/adapters/gmail-mail-source.ts`), `GMAIL_TOKEN_FILE`.

To switch back to Demo mode, remove `APP_MODE` or set it to `demo`.

## 4. Log in to Gmail

```
pnpm gmail:login
```

A browser opens Google's consent page. After you agree, the refresh token is saved to `~/.config/kde-je-balik/gmail-token.json`, readable only by you. It is never printed, stored in the database, or committed. To revoke access, remove the app at [myaccount.google.com/permissions](https://myaccount.google.com/permissions) and delete that file.

## 5. Read your mail

Check first how much mail would be read and what it would cost. This makes no model calls:

```
pnpm personal:ingest --dry-run
```

Then read it:

```
pnpm personal:ingest
```

Each new email costs one extraction on the default model: about $0.007 for a short notification, up to about $0.02 for a long HTML email. `--dry-run` prints that range for the emails waiting, and a real run prints what it actually cost. Emails already stored are never read or charged again, so running it again only reads new mail. Opening the page never reads mail.

Then start the app with `pnpm dev`. Each Source link opens the original email in Gmail; the app never shows an email's body itself.

## What is stored

Only what the extraction found in each email (merchant, order number, Items, Parcels, dates) and the Gmail message id, never an email body. The refresh token stays in its file outside the repo.

## If an order email is missed

The search only fetches mail with shopping or shipping words or a carrier sender. If an order is missing, find its email in Gmail, see which words it uses, and add them to `GMAIL_QUERY` (start from `DEFAULT_GMAIL_FILTER`). Then run `pnpm personal:ingest` again; only the newly matching mail is read.

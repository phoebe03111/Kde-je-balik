# 12: Gmail connector (Personal mode)

**What to build:** In Personal mode, on the person's own machine, the mail source reads their real Gmail read-only and the same core tracks their Orders. Sources open the original email in Gmail.

**Blocked by:** 10 (Postgres adapter)

**Status:** resolved (de9f209, 2026-12-03)

- [x] A Gmail mail source adapter reads messages with read-only scope only
- [x] Messages in Spam (and Trash) are never read; mail outside spam is trusted to come from its sender (see the trust assumption in ticket 03)
- [x] Personal mode uses its own Neon project, separate from the Demo one, and runs only locally / privately
- [x] Each Source in Personal mode opens the original email in Gmail
- [x] Only the agreed backfill window is ingested on first run
- [x] No email bodies or tokens are stored in the database
- [x] Re-running ingestion is idempotent

## Comments

**2026-12-02 · decision: images in emails (from the 02 session):**

- The Gmail mail source turns each message into the text-only `body` that `MailMessage` already has. Prefer the `text/plain` part; when there is none, convert `text/html` to text, keeping `<img>` alt text and link text.
- No network requests while converting: remote images (logos, product photos, tracking pixels) are never fetched. Fetching one tells the sender the email was opened, which breaks the read-only promise.
- Images are not sent to the LLM (no vision). It costs more, sends more personal data out, and an image can carry a prompt injection that is harder to check than text.
- When a key fact (tracking number, order number) exists only inside an image, the extraction leaves it null and the email goes to the Review queue. It is never guessed.
- Revisit vision only if the ticket 04 eval shows image-only emails are common and missed.

**2026-12-02 · decision: backfill window (from the user):**

- Settled: the first run reads the last 90 days of mail. The window applies to what the Gmail mail source reads (for example the query `newer_than:90d`), not to `ask`, which only queries tracked Orders. Make the number a setting, not a constant. After the first run, only new mail is read.
- Known edge: an Order confirmed more than 90 days ago whose parcel is still moving produces carrier emails inside the window with no matching Order. They become Unmatched parcels and go to the Review queue (ticket 09), so they are not lost silently. If this turns out to matter, a later option is to keep following every non-terminal Parcel already in the database regardless of age.
- Still open, so the status stays `needs-info`: the Gmail auth approach (and OAuth consent status).

**2026-12-03 · decision: Gmail auth and database (from the user):**

- Auth: OAuth 2.0 desktop (installed-app) flow with only the `gmail.readonly` scope. The Google Cloud project uses the **Personal** user type: Google limits it to the one account that created it, it needs no app verification, shows no "unverified app" screen, and is not subject to the 7-day refresh-token expiry of Testing apps ([Manage App Audience](https://support.google.com/cloud/answer/15549945)). Fallback if Personal is not offered for a consumer @gmail.com account: user type External, publishing status **In production**, unverified. The person clicks through the unverified-app screen once; the 100-user cap is irrelevant for one user. Testing status is rejected: its refresh tokens expire after 7 days, which would break the daily check (ticket 13).
- The code is the same for both setups; only the Google Cloud configuration differs. A Personal-type project can never be shared or switched to External later, which is fine for Personal mode.
- The refresh token is stored in a file outside the repo (for example under `~/.config/kde-je-balik/`), never in the database or git. Rejected: IMAP with an app password (full mailbox access, not read-only) and Google Takeout (one-off, no daily check).
- Database: a separate Neon project for Personal mode, never shared with the Demo database. The Postgres adapter from ticket 10 is provider-neutral, so no new adapter is needed.
- Cost note: the first run sends up to 90 days of real mail through the extraction model. Run it only with the user's go-ahead and a cost estimate first.

**2026-12-03 · decision: Gmail pre-filter (from the user):**

- Only mail matching a Gmail search query is fetched and extracted: shopping and shipping words in Czech, Slovak and English, and known carrier senders. Free, and it cuts a 90-day backfill from an estimated 500-2000 emails (about $3.5-14 on Sonnet at ~$0.007 each) to the transactional ones. The query is a setting, so it can be widened when an email is missed.
- Accepted risk: an oddly worded order email can be missed. Rejected: Haiku for every email (real mail is messier than the corpus Haiku was scored on) and reading everything on Sonnet (cost).
- Extraction stays on the default model.

**2026-12-03 · implementation notes:**

- All boxes are checked against fakes (unit tests with a fake Gmail API and token endpoint); nothing has run against a real mailbox yet. The live check needs the person's Google Cloud and Neon setup (`docs/personal-mode.md`) and costs one extraction per email, so it waits for their go-ahead.
- `MailSource` now lists ids (`listIds`) and ingest fetches only emails it has not stored, so a daily run does not re-read the 90-day window.
- Personal mode's database URL is `PERSONAL_DATABASE_URL`, never `DATABASE_URL`, and the app refuses if the two are equal: a leftover Demo setting cannot send personal data to the public Demo database. There is no in-memory option, since a restart would extract the whole backfill again.
- Opening the page never reads mail; `pnpm personal:ingest` does, with `--dry-run` to count and price it first.
- Unverified: the Gmail web link `https://mail.google.com/mail/u/0/#all/<message id>`. Check it opens the right email on the first live run.

**2026-12-03 · follow-up 12b: the first dry run matched too much:**

- The person's first `pnpm personal:ingest --dry-run` matched 1584 emails in 90 days, estimated at $11.09-31.68 to extract. Nothing was read or stored. The aim is about $2.
- Cause: broad words in the built-in filter (order, delivery, delivered, tracking, shipping, balík) also appear in marketing mail.
- Change: the built-in filter leaves out Gmail's Promotions, Social and Forums tabs. A new setting `GMAIL_EXCLUDE` lists sender domains to leave out (each becomes `-from:<domain>`, for a custom `GMAIL_QUERY` too). The dry run also prints the 15 sender domains with most matching emails and the count with and without the exclusions, so the person chooses what to exclude. It reads only the `From` header (`format=metadata`) and prints domains and counts only.
- Second dry run, categories excluded and no `GMAIL_EXCLUDE` yet: 478 emails ($3.35-9.56). Its sender lookup hit Gmail's per-user rate limit (403 `rateLimitExceeded`); requests are now paced and honour Retry-After.
- Accepted risk: an order confirmation filed under Promotions is missed. If that happens, the person widens `GMAIL_QUERY` or the category exclusion is revisited.

**2026-12-03 · first live runs on the person's mailbox (counts only):**

- 14-day run: 44 emails, $0.58. 13 transactional; two Orders, both chains correct: a duplicate confirmation merged, a Handoff linked carrier emails by tracking number, a merchant "delivered" mail did not override the carrier's Ready for pickup. The carrier sent no email after pickup; the person ticked Collected.
- The Gmail web link `#all/<message id>` opens the right email (checked by the person). Sources open in a new tab (12c).
- 90-day run: 196 more emails, $2.78. In all, 240 emails for $3.36, about $0.014 each, in the middle of the $0.007-0.02 estimate. 175 (73%) were not transactional; 32 order confirmations (16 physical goods, 14 services or digital, 2 food). 8 Orders tracked; Review queue 18 (12 unsure, 5 Unmatched parcels, 1 refund).
- Open question: 5 of the 8 Orders are Placed with no Parcel. They are likely delivered, but no Handoff email linked a tracking number to them; the 5 Unmatched parcels may belong to them. To look at with the person before changing anything.

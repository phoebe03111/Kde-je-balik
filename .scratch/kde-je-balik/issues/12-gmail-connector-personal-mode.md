# 12: Gmail connector (Personal mode)

**What to build:** In Personal mode, on the person's own machine, the mail source reads their real Gmail read-only and the same core tracks their Orders. Sources open the original email in Gmail.

**Blocked by:** 10 (Postgres adapter)

**Status:** needs-info

Open decisions to settle before this is ready for an agent: the Gmail auth approach (and OAuth consent status), and the backfill window.

- [ ] A Gmail mail source adapter reads messages with read-only scope only
- [ ] Messages in Spam (and Trash) are never read; mail outside spam is trusted to come from its sender (see the trust assumption in ticket 03)
- [ ] Personal mode uses its own Supabase project and runs only locally / privately
- [ ] Each Source in Personal mode opens the original email in Gmail
- [ ] Only the agreed backfill window is ingested on first run
- [ ] No email bodies or tokens are stored in the database
- [ ] Re-running ingestion is idempotent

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

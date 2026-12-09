# 31: A private ingestion eval on real mail (Personal mode)

**What to build:** A second ingestion corpus made of the person's own real emails, labelled by the person and scored by the same runner and categories as the synthetic corpus. Everything real (labels, bodies, run files) stays in the git-ignored `.private/`. Only scores and counts leave it.

**Blocked by:** none

**Status:** ready-for-agent

## Why

- The synthetic corpus no longer measures much. On 85 emails, Sonnet 5.5 and Haiku 5.5 each fail one check (`evals/history.md`, 2026-12-09). The build log has said since ticket 04 that real model weaknesses "will have to come from real, messier mail".
- `pnpm personal:scorecard` (ticket 17) counts only the Review queue. It cannot see two things the 2026-12-05 manual eval left open: whether the fields of tracked Orders are right, and recall among emails the agent was sure are not about an order (ticket 25, "Not in this ticket").
- Ticket 25 rewrote real misses as invented emails, but that only covers misses someone has already found. A real-mail eval also finds the ones nobody has noticed yet.

## How it fits what exists

- Email bodies are never stored in the database (`docs/database-setup.md`), but every fact keeps its Gmail `messageId`, and `GmailMailSource.get(id)` fetches a message by id. That is how the sampled emails are found and snapshotted.
- A label has the same shape as a corpus email minus its content: `messageId`, `lang`, `tags`, `expect`, `mustNotStore`. That way `evals/score.ts` and its categories can be reused unchanged.

## Scope

- [ ] **Label file** `.private/real-eval/labels.json`, with a loader that validates it. Each entry also carries a `stratum` and a `reviewed` flag.
- [ ] **Sample**, in three strata, with each stratum's size printed in every run:
  1. every email behind a tracked Order (field accuracy);
  2. every email the person decided in the Review queue;
  3. a random sample of N emails the agent stored as sure `other` (recall). The seed is fixed so the sample stays the same.
- [ ] **Draft labels and snapshot**: `pnpm personal:eval-labels` fetches each sampled email from Gmail once and saves it to `.private/real-eval/emails/`. For strata 1 and 2 it writes a draft label from the stored facts, corrected by the person's decisions (Track, Attach, Remove reasons). Stratum 3 entries start blank (see Decisions). Every entry starts with `reviewed: false`. The person checks each one against the email, and only reviewed entries are scored. The script writes only into `.private/`. Run again, it adds new sampled emails and leaves existing labels alone.
- [ ] **Runner**: `pnpm eval --suite ingest --corpus private` loads the labels and the snapshot and runs the usual extraction, ingest and scoring. It makes no Gmail call. A label whose email is missing from the snapshot is skipped and counted. Only per-email checks for now: there is no `expected-mailbox` for real mail yet.
- [ ] **Output stays private**: the run file (raw extractions, failed checks) goes to `.private/real-eval/runs/`, never `evals/runs/`. The runner refuses an output path outside `.private/`. The terminal shows scores per category, counts and cost. Failed checks show only on request (`--show-failures`), since they contain real values.
- [ ] `--oracle` and `--replay` work on the private corpus too, with no model or Gmail calls, so checking labels and rescoring after a core change stay free.
- [ ] **Tests**, on an invented label fixture: the loader, the output-path guard, unreviewed entries not being scored, and the printed summary containing no label values (merchant names, order and tracking numbers).
- [ ] **Docs**: a "Private real-mail eval" section in `evals/README.md`, and how to run it in `docs/personal-mode.md`.
- [ ] **First live baseline on Sonnet 5.5**. It is paid, so it needs the person's go-ahead first. Then a row in `evals/history.md` (scores and counts only) and a build-log entry.

## Decisions

- 2026-12-09: **bodies are snapshotted into `.private/real-eval/emails/`** when the labels are drafted (the same `MailMessage` shape the mail source returns). Runs read the snapshot, not Gmail, so they repeat exactly, work offline, and `--oracle` and `--replay` need no network. The snapshot is the only place real bodies sit on disk. It stays git-ignored, and deleting `.private/real-eval/` removes it.
- 2026-12-09: **stratum 3 samples N = 50** sure-`other` emails. A Sonnet run is kept under $1 (about $0.014 an email on the real mailbox). The runner prints the estimate before any model call and stops above the cap unless `--max-cost` raises it.
- 2026-12-09: **`evals/history.md` gets** the model, scores per category, the label count per stratum, emails skipped, and cost. No merchant names, sender domains or any label value.

- 2026-12-09: **no draft for stratum 3.** A draft built from the agent's own facts pulls the person toward the agent's answer. In stratum 3 that would mean a missed order gets confirmed as "not about an order", and recall would measure nothing. So stratum 3 entries start blank: for each email the person answers one question (is it about an order of physical goods, and if so which kind?), and the label is `expect.kind` (plus `purchaseType` when it is an order). Strata 1 and 2 get a draft, with every field shown for review, not only the fields the decisions changed.

## Not in this ticket

- A Q&A eval on real data.
- Committing any real email, label or run file, and a public "redacted real" subset.
- An `expected-mailbox` for real mail (Order-level checks). Add it later if per-email scores turn out not to be enough.

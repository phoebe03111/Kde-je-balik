# Kde je balík? (Where's my parcel?)

A parcel-tracking agent. It reads a person's email, follows every confirmed order of physical goods from purchase to collection, and answers questions like "where is my hair mask?". It only reads; it never changes or sends anything.

**Live demo:** https://kde-je-balik.vercel.app/ (synthetic emails only; no sign-in)

## Why I built it

Every online order in Czechia produces a trail of emails, such as the shop's confirmation, the carrier's tracking updates and a pickup-point notice with a deadline. They come from different senders, each in its own format. The facts are all in my inbox, but keeping track meant opening email after email. I built this project to do it for me: it turns that trail into a list of Orders and Parcels with a timeline, and flags what needs action (a pickup deadline in two days, a parcel that has gone quiet).

It is also a deliberate exercise in building an agent that can be trusted: grounded answers, no write access, prompt-injection tests, and measured accuracy.

## Two modes

| | Demo mode | Personal mode |
|---|---|---|
| Data | 30 invented emails (Czech and English), including Review queue cases: a Parcel with a suggested Order, a partial refund, an email the agent set aside | My own Gmail, read-only |
| Where | Public site on Vercel + Neon Postgres | The app runs only on my machine; its data is in a separate Neon database |
| Q&A | Limited: 10 questions per visitor per day, $5 per month in total | Not limited |
| Status | Live | In daily use: checked when I press "Check for new mail" |

The deployed site runs Demo mode only: Personal mode refuses to start on Vercel, and the deployment never gets Gmail credentials.

## How it works

```
mailbox → ingest → facts (database) → project → page / Q&A agent
```

1. **Ingest.** New emails are read once; an email whose id is already stored is skipped. A language model reads each new email once and returns a structured extraction: is this about a physical order, what kind of event (confirmed, shipped, ready for pickup, delivered, cancelled, refunded), the order number, tracking number, carrier, dates and pickup deadline.
2. **Store facts, not state.** The sanitised extraction is saved as a fact, one per email. Nothing like "this parcel is delivered" is stored (see [ADR 0001](docs/adr/0001-store-facts-derive-state.md)).
3. **Project.** A pure function rebuilds Orders, Parcels, Events and the Review queue from all facts, ordered by event time, then receive time, then message id. A Parcel's status is its latest Event, except that Delivered is final. The person's own marks, **received** and **cancelled by me**, are only ever set by the person, never inferred. Follow-up highlights (deadline within 2 days, no news for 3 days) are computed when read.
4. **Answer.** The Q&A agent has read-only tools over the projected data. Its replies are one of four kinds: answer, clarify, not found, refused. The core builds the cards shown next to the reply, so the model cannot invent an order (see [ADR 0002](docs/adr/0002-qa-agent-read-only-tools-grounded-answers.md)).

Because state is derived, fixing a rule means re-running the projection, not repairing data.

**The person stays in the loop.** Anything the agent is unsure of, a Parcel no Order explains, and a cancelled or refunded Order wait in the **Review queue** instead of being tracked or dropped silently. There the person tracks an item, attaches a Parcel or a set-aside email to an Order (the core preselects the likeliest one and says why), says a refund covered only part of an Order, or removes it with a reason. Those decisions are also the labels for measuring the agent on a real mailbox (see Evaluation).

The domain vocabulary (Order, Item, Parcel, Event, Handoff email, Source, Review queue, ...) is in [CONTEXT.md](CONTEXT.md).

## Architecture

Ports and adapters. The core is created with its dependencies passed in (`mailSource`, `llm`, `repository`, `qa`, `now`, `timeZone`), so the same core runs against recorded extractions in tests, a live model in evals, in-memory storage locally and Postgres in production.

- `src/core` — ingest, projection, follow-up rules, Q&A contract. No I/O.
- `src/adapters` — Anthropic extractor and Q&A agent, Gmail mail source and OAuth, in-memory and Postgres repositories, MCP server and client.
- `app`, `lib` — the Next.js app and the Demo and Personal composition roots.
- `evals` — corpus, labels, scoring, run history.
- `docs/adr` — decisions that were hard to reverse or surprising.

## MCP server

The Q&A agent's two read-only tools (`list_orders`, `get_order`) are also an MCP server, built with the official TypeScript SDK, so any MCP client can ask about parcels. It offers no write tool. See [ADR 0005](docs/adr/0005-qa-tools-as-mcp-server.md).

```sh
pnpm mcp                                  # Demo mailbox over stdio
pnpm mcp --transport http --port 3333     # Demo mailbox over Streamable HTTP at http://127.0.0.1:3333/mcp
pnpm mcp --mailbox personal               # Personal mode's tracked Orders, stdio only
claude mcp add kde-je-balik -- pnpm --dir /path/to/kde-je-balik -s mcp   # register with Claude Code
```

The Demo mailbox is built from recorded extractions, so serving it calls no model. Personal mode reads its own database only and is never served over HTTP. The HTTP server binds to localhost and refuses other `Host` and `Origin` headers; serving it remotely needs an authenticating proxy in front and the public hostname in `MCP_ALLOWED_HOSTS`.

Treat what the tools return as untrusted. Merchant and product names come from emails, and an email can carry text written as an instruction (the evals plant one in a product name). The app's own Q&A agent is told to ignore such text, and the core builds the cards it shows; over MCP neither protection applies, because the client's model reads the results directly. Connect Personal mode only to a client that has no tool to send, write or browse, so a planted instruction has nothing to act with.

## What the database stores

Postgres (Neon): one database for the Demo, a separate one for Personal mode.

- `facts` — one extraction per email (jsonb), keyed by message id.
- `collected` (Personal) — the person's own mark per Order: received, or cancelled by them.
- `review_decisions` and `ignore_list` (Personal) — what the person decided about the Review queue (with an optional reason from a fixed list) and which senders to ignore. A Demo visitor's marks and decisions are kept in a cookie in their own browser instead, so every visitor starts from the full Demo.
- `qa_usage` (Demo) — per-question cost and token counts, for the limits in [ADR 0004](docs/adr/0004-demo-qa-limits-counted-in-postgres.md).
- `mailbox_checks` (Personal) — each mailbox check's time, counts, cost and error line.

It does not store email bodies, phone numbers or addresses. Pickup codes, PINs and tokens are stripped from extractions, and the eval checks that none survive. The Q&A limit uses a visitor id that is an HMAC of the day and the IP address; the IP address, the question and the answer are never stored.

## Evaluation

Two suites, run against a live model and saved to `evals/runs/` (details in [evals/README.md](evals/README.md), results over time in [evals/history.md](evals/history.md)):

- **Ingestion**: 85 synthetic emails (70 Czech, 12 English, 3 Slovak) with expected extractions, and an expected mailbox the whole corpus must turn into. Categories include Czech and Slovak, several parcels in one email, secrets that must not be stored, and emails containing planted instructions. 19 of them are shaped like the agent's misses on my real mailbox (see below). The first 66 stopped telling models apart once Opus, Sonnet and Haiku all scored 100%; the real-miss cases brought back failures, which tickets 26 and 27 then fixed. On the latest run Sonnet and Haiku pass every check but one: a shop's name, where the model picked the brand from the subject over the full name in the signature. A Haiku run costs about $0.04; Sonnet about $0.8.
- **Q&A**: 27 questions covering status lookups, open orders, deadlines, ambiguous questions, things that are not found, refusals of write requests, replies in the question's language, short replies, and injection through retrieved data. All categories at 100% on the latest run. `--tools both` runs the suite with the in-process tools and again with the same tools through the MCP server, and prints the two score sets side by side.

An `--oracle` mode replays the labels as a perfect model would and must always score 100%; it catches labels that disagree with the core without spending anything. `--replay <run file>` scores a saved run's extractions through the current core, so a change to linking or projection is measured for free; only a prompt change needs a new paid run.

### On my real mailbox

The synthetic corpus shows behaviour, not accuracy on real mail, so I ran Personal mode on my own Gmail: 240 matching emails over 90 days (narrowed from 1,584 by search filters before any model call), extracted for $3.36 in total, giving 8 tracked Orders and 18 Review queue items. My decisions on those items are the labels; `pnpm personal:scorecard` turns them into counts (no names or numbers leave the machine):

- **Unsure, but the agent's guess was right:** 4 of 4 emails it flagged as unsure while naming a kind (shipping email, order confirmation) were right. The agent is over-cautious there.
- **Set aside wrongly:** 3 of 9 unsure emails it called "not about an order" were shipping or withdrawal emails. Worse, a return request read as surely "not an order" never reaches the Review queue at all. The extraction prompt now flags such emails (return, withdrawal, complaint) as unsure while keeping invoices and other noise sure ([ticket 27](docs/build-log.md)); confirmed on the synthetic corpus, not yet on new real mail.
- **Linking gap:** 4 of 5 Unmatched parcels belonged to a tracked Order. Diagnosed and fixed in the core ([ticket 22](docs/build-log.md)): replaying the same emails, 1 now links automatically and 3 get the right Order suggested, with no wrong suggestion. A later rule (a shop's brand matches its longer name, ticket 26) was checked against the real facts first, counts only: it changes no link there.
- **A partial refund read as a full one** removed a delivered Order. One email cannot tell partial from full, so the Review queue now asks the person.

The evaluation also reshaped the Review queue itself: the first version had no way to say "the agent was wrong, this is about an order", so that miss could not be counted. Not yet measured: field-by-field accuracy of the tracked Orders, and orders the agent missed entirely among the emails it was sure were noise.

The history is honest about misses: one early run lost points to a faulty check, not the model, and another to normal run-to-run variation. Both are explained in the history file.

## Tech stack

Next.js 16 (App Router) and React 19, TypeScript, Zod for the extraction and answer schemas, the Anthropic SDK, postgres.js on Neon Postgres, Vitest (with PGlite for repository tests), pnpm, hosted on Vercel in Frankfurt.

## Running locally

Requires Node and pnpm (the version in `package.json`).

```sh
pnpm install
cp .env.example .env          # add ANTHROPIC_API_KEY (used by evals and Q&A)
pnpm dev                      # Demo mode on in-memory storage, no database needed
pnpm test                     # unit and integration tests
pnpm typecheck
pnpm eval                     # live-model evals (costs money); add --oracle for a free dry run
pnpm mcp                      # the read-only Q&A tools as an MCP server (see above)
```

Personal mode (your own Gmail, read-only) has its own setup: an OAuth client, a separate database, `pnpm gmail:login`, then `pnpm personal:ingest --dry-run` to see what would be read and what it would cost. After the first run, the page's **Check for new mail** button reads what arrived since. See [docs/personal-mode.md](docs/personal-mode.md).

To run against Postgres, set `REPOSITORY=postgres` and `DATABASE_URL` in `.env.local`, then `pnpm db:migrate <file>` for each migration in `supabase/migrations/`. Point it at a separate database or branch, never the live one. See [docs/database-setup.md](docs/database-setup.md) and [docs/deploy-demo.md](docs/deploy-demo.md).

## Project documents

- [CONTEXT.md](CONTEXT.md) — glossary
- [docs/adr](docs/adr) — architecture decisions
- [docs/build-log.md](docs/build-log.md) — what was built and what went wrong
- [evals/history.md](evals/history.md) — eval results over time

## Known limits

- The agent says "unsure" more often than it needs to, and sets aside some shipping emails as noise (see the real-mailbox results). The prompt change for return and withdrawal emails is measured on synthetic mail only.
- Emails the agent is sure are noise are not checked by anyone, so an Order missed among them would go unseen.
- A Parcel's carrier name comes from the first email about it, which may be the shop's wording ("Česká pošta") rather than the carrier's own brand ("Balíkovna").
- Review queue decisions cannot be undone from the page yet.
- The Q&A eval builds its mailbox from emails only, so it does not cover the person's own marks.
- The Demo runs on invented emails, so it shows the behaviour, not accuracy on a real mailbox.
- Extraction is tuned for Czech e-shops and carriers; other markets would need new corpus and labels.
- Personal mode looks back at most 90 days (`GMAIL_BACKFILL_DAYS`) at a time: the first run reads nothing older, and a break of more than 90 days between checks leaves its oldest days unread unless the window is raised for one run. What has been read is kept.

## Privacy

The app reads email read-only. Demo mode never touches a real mailbox. The public Demo counts page visits with Vercel Web Analytics, which sets no cookies; Personal mode never loads it. The Demo sets one cookie of its own, for a day: the visitor's ticks and Review queue decisions about the invented Orders, which the server does not store. Notes from manual evals with real content live in a git-ignored `.private/` folder; only counts reach the repository.

## License

[MIT](LICENSE)

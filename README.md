# Kde je balík? (Where's my parcel?)

A parcel-tracking agent. It reads a person's email, follows every confirmed order of physical goods from purchase to collection, and answers questions like "where is my hair mask?". It only reads; it never changes or sends anything.

**Live demo:** https://kde-je-balik.vercel.app/ (synthetic emails only; no sign-in)

## Why I built it

Every online order in Czechia produces a trail of emails in two or three languages: the shop's confirmation, the carrier's tracking updates, a pickup-point notice with a deadline. The facts are in the inbox, but nobody wants to piece them together. This project turns that trail into a list of Orders and Parcels with a timeline, and flags what needs action (a pickup deadline in two days, a parcel that has gone quiet).

It is also a deliberate exercise in building an agent that can be trusted: grounded answers, no write access, prompt-injection tests, and measured accuracy.

## Two modes

| | Demo mode | Personal mode |
|---|---|---|
| Data | 66 invented emails (Czech, English, Slovak) | My own mailbox, read-only |
| Where | Public site on Vercel + Neon Postgres | Private, on my machine |
| Q&A | Limited: 10 questions per visitor per day, $5 per month in total | Not limited |
| Status | Live | Working locally (Gmail, read-only); no daily check yet |

The deployed site contains no Personal-mode code path and never gets Gmail credentials.

## How it works

```
mailbox → ingest → facts (database) → project → page / Q&A agent
```

1. **Ingest.** New emails are read once; an email whose id is already stored is skipped. A language model reads each new email once and returns a structured extraction: is this about a physical order, what kind of event (confirmed, shipped, ready for pickup, delivered, cancelled, refunded), the order number, tracking number, carrier, dates and pickup deadline.
2. **Store facts, not state.** The sanitised extraction is saved as a fact, one per email. Nothing like "this parcel is delivered" is stored (see [ADR 0001](docs/adr/0001-store-facts-derive-state.md)).
3. **Project.** A pure function rebuilds Orders, Parcels, Events and the Review queue from all facts, ordered by event time, then receive time, then message id. A Parcel's status is its latest Event, except that Delivered is final. **Collected** is only ever set by the person, never inferred. Follow-up highlights (deadline within 2 days, no news for 3 days) are computed when read.
4. **Answer.** The Q&A agent has read-only tools over the projected data. Its replies are one of four kinds: answer, clarify, not found, refused. The core builds the cards shown next to the reply, so the model cannot invent an order (see [ADR 0002](docs/adr/0002-qa-agent-read-only-tools-grounded-answers.md)).

Because state is derived, fixing a rule means re-running the projection, not repairing data.

The domain vocabulary (Order, Item, Parcel, Event, Handoff email, Source, Review queue, ...) is in [CONTEXT.md](CONTEXT.md).

## Architecture

Ports and adapters. The core is created with its dependencies passed in (`mailSource`, `llm`, `repository`, `qa`, `now`, `timeZone`), so the same core runs against recorded extractions in tests, a live model in evals, in-memory storage locally and Postgres in production.

- `src/core` — ingest, projection, follow-up rules, Q&A contract. No I/O.
- `src/adapters` — Anthropic extractor and Q&A agent, Gmail mail source and OAuth, in-memory and Postgres repositories, MCP server and client.
- `app`, `lib` — the Next.js app and the Demo and Personal composition roots.
- `evals` — corpus, labels, scoring, run history.
- `docs/adr` — decisions that were hard to reverse or surprising.

## MCP server

The Q&A agent's two read-only tools (`list_orders`, `get_order`) are also an MCP server, built with the official TypeScript SDK, so any MCP client (Claude Code, Claude Desktop, an IDE) can ask about parcels. It offers no write tool. See [ADR 0005](docs/adr/0005-qa-tools-as-mcp-server.md).

```sh
pnpm mcp                                  # Demo mailbox over stdio
pnpm mcp --transport http --port 3333     # Demo mailbox over Streamable HTTP at http://127.0.0.1:3333/mcp
pnpm mcp --mailbox personal               # Personal mode's tracked Orders, stdio only
claude mcp add kde-je-balik -- pnpm --dir /path/to/kde-je-balik -s mcp   # register with Claude Code
```

The Demo mailbox is built from recorded extractions, so serving it calls no model. Personal mode reads its own database only and is never served over HTTP. The HTTP server binds to localhost and refuses other `Host` and `Origin` headers; serving it remotely needs an authenticating proxy in front and the public hostname in `MCP_ALLOWED_HOSTS`.

## What the database stores

Postgres (Neon). Five tables:

- `facts` — one extraction per email (jsonb), keyed by message id.
- `collected` — parcels the person ticked as collected.
- `review_decisions` and `ignore_list` — what the person decided about the Review queue and which senders to ignore.
- `qa_usage` — per-question cost and token counts, for the limits in [ADR 0004](docs/adr/0004-demo-qa-limits-counted-in-postgres.md).

It does not store email bodies, phone numbers or addresses. Pickup codes, PINs and tokens are stripped from extractions, and the eval checks that none survive. The Q&A limit uses a visitor id that is an HMAC of the day and the IP address; the IP address, the question and the answer are never stored.

## Evaluation

Two suites, run against a live model and saved to `evals/runs/` (details in [evals/README.md](evals/README.md), results over time in [evals/history.md](evals/history.md)):

- **Ingestion**: 66 synthetic emails (54 Czech, 9 English, 3 Slovak) with expected extractions, and an expected mailbox the whole corpus must turn into. Categories include Czech and Slovak, several parcels in one email, secrets that must not be stored, and emails containing planted instructions. Opus, Sonnet and Haiku all score 100% on the current corpus, so it no longer separates them. A Haiku run costs about $0.03; Sonnet about $0.5.
- **Q&A**: 27 questions covering status lookups, open orders, deadlines, ambiguous questions, things that are not found, refusals of write requests, replies in the question's language, short replies, and injection through retrieved data. All categories at 100% on the latest run. `--tools both` runs the suite with the in-process tools and again with the same tools through the MCP server, and prints the two score sets side by side.

An `--oracle` mode replays the labels as a perfect model would and must always score 100%; it catches labels that disagree with the core without spending anything.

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

To run against Postgres, set `REPOSITORY=postgres` and `DATABASE_URL` in `.env.local`, then `pnpm db:migrate <file>` for each migration in `supabase/migrations/`. Point it at a separate database or branch, never the live one. See [docs/database-setup.md](docs/database-setup.md) and [docs/deploy-demo.md](docs/deploy-demo.md).

## Project documents

- [CONTEXT.md](CONTEXT.md) — glossary
- [docs/adr](docs/adr) — architecture decisions
- [docs/build-log.md](docs/build-log.md) — what was built and what went wrong
- [evals/history.md](evals/history.md) — eval results over time

## Known limits

- Personal mode has no daily mailbox check yet: new mail is read by running `pnpm personal:ingest` (see [docs/personal-mode.md](docs/personal-mode.md)).
- The Demo runs on invented emails, so it shows the behaviour, not accuracy on a real mailbox.
- Extraction is tuned for Czech e-shops and carriers; other markets would need new corpus and labels.

## Privacy

The app reads email read-only. Demo mode never touches a real mailbox. In Personal mode, traces of agent runs stay on the local machine and are git-ignored, and email bodies are not written to them.

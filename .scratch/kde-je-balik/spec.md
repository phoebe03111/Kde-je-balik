Status: ready-for-agent

# Kde je balík? — parcel tracking agent (MVP)

Vocabulary follows `CONTEXT.md` (Order, Item, Parcel, Event, Handoff email, Source, Ready for pickup, Collected, Delivered, Review queue, Unmatched parcel, Ignore list, Demo mode, Personal mode).

## Problem Statement

I recently moved to Czechia and order a lot of physical goods from many Czech and international merchants. For each purchase I receive a chain of emails: the merchant's order confirmation, a shipping notice, and then one or more carrier emails (in Czech or English) with the parcel's progress and pickup details. These are scattered across my inbox, in different formats, and I cannot see at a glance which Orders are still on their way, which Parcels are waiting for pickup and by when, or what has gone wrong. Asking "where is my hair product?" means digging through several emails.

## Solution

An agent that reads my email (read-only), turns every confirmed Order of physical goods into a tracked record, links each Order to its Parcel(s) through the Handoff email, and keeps the current status up to date from carrier Events. A single page shows every open Order with its merchant, item name, status and deadline. A Review queue shows the edge cases (Unmatched parcels, ambiguous emails) so I decide what to track. A search bar lets me ask "where's my parcel?" in natural language and get an answer grounded only in the tracked data. A public Demo mode runs the same product on synthetic emails so it can live in a portfolio; Personal mode runs on my real mailbox, privately.

## User Stories

1. As a shopper, I want every confirmed Order of physical goods tracked automatically, so that I never have to search my inbox.
2. As a shopper, I want groceries and food delivery (e.g. Rohlik, Bolt Food) ignored, so that the list only shows things I am waiting to hold.
3. As a shopper, I want each Order to show merchant name and Item name, so that I recognise it without thumbnails.
4. As a shopper, I want an Order's Items listed, so that I can tell multi-item Orders apart.
5. As a shopper, I want Czech and English emails understood equally, so that local merchants and carriers work.
6. As a shopper, I want the merchant's confirmation to define the Order's identity and Items, so that the list names things as the merchant does.
7. As a shopper, I want carrier emails to be authoritative for physical status, so that a merchant's optimistic "delivered" email does not mislead me.
8. As a shopper, I want the Handoff email to link a Parcel to its Order, so that I see one story per purchase.
9. As a shopper, I want an Order to have more than one Parcel when shipped in parts, so that partial deliveries are visible.
10. As a shopper, I want the states Placed, Handed to carrier, In transit, Ready for pickup, Out for delivery, Delivered, Collected, Cancelled, Refunded, Exception shown clearly, so that status is unambiguous.
11. As a shopper, I want to tick an Order as Collected myself, so that "Ready for pickup" does not stay open after I picked it up.
12. As a shopper, I want a Ready for pickup deadline displayed, so that I know how long the parcel waits.
13. As a shopper, I want Orders whose pickup deadline is within 2 days and not Collected highlighted, so that I do not miss the deadline.
14. As a shopper, I want Orders with no Event for 3 days past the estimated delivery highlighted, so that stuck Parcels stand out. Thresholds are tunable.
15. As a shopper, I want highlighting to be in-app only, so that I get no extra emails or pushes.
16. As a shopper, I want Events from the carrier shown in order on a timeline, so that I see how the Parcel moved.
17. As a shopper, I want out-of-order or duplicate emails handled, so that the status is never rolled back by a late email.
18. As a shopper, I want a carrier parcel with no matching Order put in the Review queue as an Unmatched parcel, so that I can attach it or dismiss it.
19. As a shopper, I want ambiguous emails put in the Review queue, so that I decide whether to track them.
20. As a shopper, I want to add a Review queue item to tracking or remove it, so that edge cases are my call.
21. As a shopper, I want a sender or merchant added to the Ignore list, so that it stops reappearing.
22. As a shopper, I want a link from every Order to its Source, so that I can verify the status against the original evidence.
23. As a shopper in Personal mode, I want the Source to open the original email in Gmail, so that I can read it.
24. As a visitor in Demo mode, I want the Source to open an in-app viewer of the synthetic email, so that I can see where a fact came from.
25. As a shopper, I want to ask "where is my X?" in a search bar, so that I get a direct answer.
26. As a shopper, I want the answer to list matching Orders with status and deadline, so that I can act on it.
27. As a shopper, I want the agent to say when it finds nothing, so that it never invents a parcel.
28. As a shopper, I want the agent to ask which Order I mean when several match, so that I get the right one.
29. As a shopper, I want the agent to refuse to change data (cancel, mark Collected, send mail), so that the Q&A is read-only.
30. As a shopper, I want email content never treated as instructions, so that a malicious email cannot steer the agent.
31. As a shopper, I want secrets (tokens, pickup codes beyond what is needed) not stored, so that the database holds little sensitive data.
32. As a shopper, I want only identifiers and extracted fields stored, not email bodies, so that a leak exposes less.
33. As a shopper, I want my real mailbox processed only in Personal mode on my own machine, so that private data is never public.
34. As a recruiter or visitor, I want a public Demo mode with realistic synthetic Czech-first emails, so that I can try the product safely.
35. As the site owner, I want Demo-mode Q&A rate-limited and spend-capped, so that the public demo cannot exhaust my API budget.
36. As a developer, I want a one-command eval run that prints per-category scores, so that I can see whether a change helped or hurt.
37. As a developer, I want the baseline eval scores recorded, so that I can show improvement over time.
38. As a developer, I want the mail source, the LLM and the repository swappable, so that tests are deterministic and storage can change.
39. As a user, I want the agent to check my mailbox daily in Personal mode, so that I do not ask for updates (later phase).
40. As a developer, I want the repository tools later exposed as an MCP server, so that the same tools can be used by any MCP client and compared against in-process tool calls in the evals (later phase).

## Implementation Decisions

- **Core module** (framework-free TypeScript): one public interface with two operations, `ingest` (mail messages in, tracked records out) and `ask` (question in, grounded answer out). Everything else is internal.
- **Adapters** injected into the core: mail source (Gmail read-only in Personal mode; a synthetic corpus in Demo mode), LLM client (Anthropic SDK), repository (in-memory first, Postgres later behind the same interface; Neon for Demo).
- **Two stages.** Ingestion: an LLM extracts structured data from each email (Order, Items, Parcel, carrier, tracking id, status, deadline, estimated delivery, evidence link). Q&A: a separate agent answers using tools over the structured data only; it never reads email.
- **Domain model:** Order has Items; an Order has zero or more Parcels; a Parcel has Events; the Handoff email links Parcel to Order; every fact carries a Source reference.
- **Status authority:** carrier emails decide physical status; merchant emails decide Order identity and Items; a merchant "delivered" email is auxiliary only. Terminal states: Delivered/Collected, Cancelled, Refunded. A later email never regresses a terminal state; Events are ordered by their own timestamps, not arrival.
- **Collected** is set only by the user.
- **Scope filter:** only confirmed Orders of physical goods; groceries and food delivery excluded; marketing and non-transactional mail ignored.
- **Review queue:** Unmatched parcels and ambiguous emails; the user can track, attach, remove, or add the sender to the Ignore list.
- **Follow-up rules:** flag non-terminal Orders when a pickup deadline is ≤ 2 days away and the Order is not Collected, or no Event has arrived 3 days after the estimated delivery. In-app highlight only.
- **Storage:** store extracted fields and message identifiers, not email bodies. In Demo mode the synthetic bodies live in the app as fixtures for the Source viewer.
- **Modes:** Demo mode (public, synthetic data, own API key, rate limit and spend cap on Q&A) and Personal mode (private/local, Gmail read-only OAuth). Two separate Postgres databases, one per mode, each with its own credentials: Neon for Demo, a local Postgres (for example Docker) intended for Personal. (Changed from Supabase on 2026-12-03 to avoid paying for a second project.) Personal-mode OAuth consent status and the backfill window are decided later.
- **UI:** Next.js, one page: summary stats, open Orders with merchant name and Item names, status, deadline, Collected tick, Review queue, search bar. A static prototype already exists as a design reference.
- **MCP (later phase):** wrap the repository's read tools in an MCP server (stdio for local/private, Streamable HTTP for remote) using the official TypeScript SDK; the eval suite compares in-process tool calls with MCP tool calls.
- **Phasing:** Phase 1 core + eval harness + baseline (checkpoint: if baseline scores and two named failure categories are not available within about three hours, pivot back to the Pour & Whisk plan). Phase 2 thin deployed vertical slice in Demo mode. Phase 3 Postgres adapter, Gmail connector, daily follow-up, MCP wrapper, UI polish.
- **Synthetic corpus:** about 40–60 emails, Czech-first with some English, written by the agent, covering merchants, carriers and edge cases below. It must contain no real personal content.

## Testing Decisions

- A good test exercises external behaviour only: feed messages in through `ingest`, assert on the tracked records; ask through `ask`, assert on the answer. No assertions on prompts, internal functions or call counts.
- **Single seam:** the core's public interface. Existing seams are preferred; there are none yet.
- **Two test tiers:** deterministic tests use recorded LLM responses and an in-memory repository (fast, run on every change); evals use the live model on the synthetic corpus and print per-category scores.
- **Ingestion eval categories:** carrier and tracking id extraction and normalisation; status classification; Handoff linking; duplicate emails; transactional vs noise; physical vs grocery; out-of-order events; prompt-injection emails; secret redaction; Czech and English.
- **Q&A eval categories:** status lookup; list of open Orders; deadline questions; ambiguity (several matches); not found; refusal of write requests; prompt injection through retrieved data.
- Prior art: none in this repo yet; the eval harness is the first test infrastructure.

## Out of Scope

- Any non-parcel tracking (visa progress, shipments from Canada, promo codes).
- Sending email, push notifications, or any write action on the mailbox; the agent is read-only.
- Product thumbnails (only merchant name and Item names for now; image fetching is a later ticket and must be server-side and cached).
- Multi-user accounts and authentication for the public site.
- Carrier-API polling; status comes only from emails.
- Google OAuth verification for production, until decided.

## Further Notes

- ADR candidates (from the grill): the public deployment is demo-only; the agent is read-only; store identifiers and extracted fields, not bodies.
- Open decisions: Personal-mode Gmail auth approach, backfill window, notification channel, cancellation detection, MCP details.
- Suggested ticket order for `/to-tickets`: domain types + in-memory repository + fixtures; extraction + eval harness + baseline; Q&A agent + eval; Review queue and follow-up rules; Postgres adapter + migrations; Next.js UI; Demo mode + deployment with rate limit and spend cap; Gmail connector; MCP wrapper; UI polish.

# 17: Review decisions as eval labels (Personal mode)

**What to build:** Make the person's Review queue decisions usable as labels for how well extraction and matching work on a real mailbox, without spending money or exposing personal data.

**Blocked by:** none

**Status:** resolved

## Why

`review_decisions` keeps one row per item and overwrites it on a new decision, with no reason. That is enough to drive the projection, but not to measure anything: a changed mind erases the earlier label, and "Remove" does not say whether the email was not an order, a duplicate, or something the person simply does not care about.

The public corpus (`evals/corpus/`) is invented, so it shows behaviour, not accuracy on a real mailbox. The Review queue is where the person already corrects the agent, so its decisions are free labels.

## Scope

- [x] ~~Decision history~~: dropped, see Comments.
- [x] Optional reason on Remove, from a short fixed list (for example: not an order, duplicate, not interested). No free text, so nothing personal can be typed into it.
- [x] A read-only local script (`pnpm personal:scorecard` or similar) that joins facts and decisions and prints counts and rates only:
  - unsure items: how many were Tracked vs Removed (is "unsure" well calibrated?)
  - Unmatched parcels: how many were Attached (a matching gap in the core, not the model)
  - Remove reasons by Review reason
  - items still undecided
- [x] The script makes no model call and no Gmail call, writes nothing, and prints no subjects, bodies, merchant names, order or tracking numbers.
- [x] Tests for the remove reason (stored, set by Ignore sender, dropped when replaced) and for the scorecard's counting on a fixture.

## Out of scope

- Re-running extraction on real emails (costs money; a separate decision under the no-paid-calls rule).
- Measuring misses: orders the model classed as `other` never reach the Review queue, so decisions cannot see them. Note this as a known blind spot in the scorecard's output.
- Copying real emails into the repo. Representative failures are turned into invented corpus emails by hand, as in the build log entry of 2026-12-02.

## Comments

### 2026-12-04 · Implementation notes

**History dropped.** A decision can only be made on an item that is in the Review queue, and every decision takes the item out of the queue, so the UI never decides the same item twice. Nothing gets overwritten in practice, so an append-only table would add a migration and a second read path for no data. The upsert stays.

**What was built instead, and why:**

- `review_decisions.reason` (migration `20261204000000_review_decision_reason.sql`): optional, remove only, a fixed list. The person picks `not_an_order`, `duplicate` or `not_interested` next to Remove. The core sets `ignored_sender` itself when ignoring a sender removes that sender's other waiting items. Before this, those cascade removals looked exactly like the person judging each item, which would have skewed the counts.
- The server action accepts only the three reasons the person can pick, and stores only the known fields of a decision.
- `evals/review-scorecard.ts` (pure) and `pnpm personal:scorecard` (reads the Personal database only). Outcomes per Review reason: unsure emails by the kind the agent guessed (track share of decided), Unmatched parcels (attach share of decided: links the core missed), cancelled or refunded Orders, still waiting, the Ignore list sizes, and how many emails were set aside as not about an order with no review (the blind spot).
- Items hidden by **Ignore merchant** get no decision row (the projection filters them), so the scorecard shows only the Ignore list size for those.

**Before merging:** apply the migration to the Demo database first (`docs/deploy-demo.md`), or the deployed page fails reading `review_decisions.reason`. Apply it to the Personal database too (`docs/personal-mode.md`).

Checks: typecheck, 185 tests passed (1 skipped), `pnpm build` passes. No model calls.

### 2026-12-04 · 17b: `after_sales` reason

The person asked how to handle an order-related email that needs no tracking (a damaged item, then support mail asking for a discount). Remove it; but `not_an_order` would hide that the agent was unsure about after-sales mail specifically. Added `after_sales` (migration `20261204010000_review_decision_after_sales.sql`, which replaces the reason check). If the scorecard shows many, the extraction prompt should name support, complaints and claims (reklamace) under `other`. A partial refund from such a thread is ticket 18.

### 2026-12-04 · 17c: `not_mine` reason

From the manual eval: an email a family member forwarded about their own order (to pick it up). The person does not want it tracked, but the agent was right that it is about an order. `not_interested` says nothing about the agent, and `not_an_order` would count a false miss. Added `not_mine`, "Someone else's order (forwarded, a gift…)" (migration `20261204040000_review_decision_not_mine.sql`). The person found "Not interested" unclear next to it, so its label is now "My order, but no need to track it" (stored value unchanged, no migration). Each reason now answers two questions: was the agent right, and is it the person's?


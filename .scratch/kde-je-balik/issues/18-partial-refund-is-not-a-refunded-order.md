# 18: A partial refund does not make an Order Refunded

**What to build:** Only a refund of the whole Order sets its status to Refunded. A partial refund or a discount (for example after a complaint about a damaged item) leaves the Order's status as it was.

**Blocked by:** none

**Status:** resolved

## Why

The extraction defines `order_refunded` as "a merchant saying the money for the order was refunded", with no word on how much. An after-sales email that refunds part of the price, or grants a discount, can be extracted as `order_refunded`. The projection then sets the Order to Refunded (final, never reopened by email) and puts it in the Review queue as `refunded`.

That is a trap for the person: Remove on an Order's item removes the whole Order for good, and Track keeps it but with the wrong status. Neither says what happened.

## Scope

- [ ] The extraction tells a whole-order refund from a partial one or a discount. Either narrow `order_refunded` to a full refund and send partial refunds to `other`, or add a field (for example `refundScope: "full" | "partial"`). Decide in triage; the narrower prompt is cheaper and keeps the schema.
- [ ] The projection sets Refunded only for a full refund. A partial refund adds nothing to the Order's status (it may add a timeline Event, if the field route is chosen).
- [ ] Corpus: invented emails (Czech and English) for a partial refund after a complaint, a goodwill discount, and a full refund, labelled; plus the expected mailbox. `pnpm eval --oracle` stays at 100%.
- [ ] Unit tests for the projection rule.
- [ ] A live ingestion eval run to confirm the change (costs money: about $0.5 on Sonnet; needs the person's go-ahead under the no-paid-calls rule). History row and build-log entry.

## Out of scope

- Tracking after-sales threads (support, complaints, returns). They stay `other`; see 17b's `after_sales` Remove reason.
- Returns as their own flow (a parcel going back to the merchant).

## Comments

### 2026-12-04 · Seen in the manual eval

A real case: the person asked the shop to drop one item, the payment provider emailed that an amount was refunded for the order, and the rest was delivered. The agent extracted `order_refunded`, the Order went to the Review queue as `refunded`, and the person, reading it as an after-sales email, chose Remove, which removed the whole delivered Order. The decision was deleted by hand to bring the Order back.

What this changes in the plan: **the refund email alone cannot tell partial from full.** It states an amount, not the order total, and the agent reads one email at a time. So narrowing the prompt is not enough. Options, to decide in triage:

- Let the person decide: a refunded Order's Review queue item offers "Fully refunded (close it)" and "Partly refunded (keep tracking)". The item is already in the queue for the person's decision; this only names the two real choices. Cheapest, and the person knows.
- Extract the refunded amount and the order total, and let the core compare. Needs both in emails (confirmations do not always state a total) and a currency check.

Either way, Remove on an Order's item must say it removes the whole Order (see the Review queue dead ends in the build log).

### 2026-12-04 · Triage: the person decides; the original scope is set aside

The person chose the first option above. The original scope (narrow the prompt or add a `refundScope` field, corpus cases, a live eval) is set aside: the manual eval showed one email cannot carry the answer, and the cancelled or refunded Order already waits in the Review queue for the person.

**Built:**

- A new Review queue decision, `partial` (migration `20261205000000_review_decision_partial.sql`), only for a cancelled or refunded Order. The projection then records the merchant's email as a `partly_cancelled` or `partly_refunded` Order event and changes no status, so the Order is tracked as usual and can be marked received.
- The queue item offers "Only part of it: keep tracking", "Fully refunded" (or "Fully cancelled", the old Track), and "Remove this order", which now asks for confirmation. The explanation says that one email cannot tell partial from full and that removing removes the whole Order.
- A later full cancellation or refund still comes back: a partly cancelled Order that is then refunded gets a new `refunded` item to decide.
- Not changed: the extraction prompt, the schema, the Q&A tool view (it does not show partial refunds).

Checks: typecheck, 213 tests passed (1 skipped), `pnpm eval --oracle` 100%. No model calls.


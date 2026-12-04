# 18: A partial refund does not make an Order Refunded

**What to build:** Only a refund of the whole Order sets its status to Refunded. A partial refund or a discount (for example after a complaint about a damaged item) leaves the Order's status as it was.

**Blocked by:** none

**Status:** needs-triage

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

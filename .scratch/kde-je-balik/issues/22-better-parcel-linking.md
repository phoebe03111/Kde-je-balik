# 22: Link Parcels whose emails do not name their Order exactly

**What to build:** Fewer Unmatched parcels that belong to a tracked Order. Link automatically when a Handoff writes the order number short; otherwise suggest the likeliest Order in the Review queue for the person to attach.

**Blocked by:** none

**Status:** resolved

## Why

The first manual eval on a real mailbox (2026-12-04, scorecard): 4 of 5 Unmatched parcels were attached by the person to a tracked Order, a linking gap in the core. Read-only diagnosis of the four:

1. A Handoff wrote the order number short (the last 6 digits of the tracked number).
2. A Handoff named the carrier but no tracking number; the carrier's email had the tracking number and a longer form of the shop's name, no order number.
3. A carrier email for a different service of the same carrier (a freight service), no shop; the Order's Handoff named the carrier without a tracking number.
4. The Handoff had all it needed but the agent was unsure, so it did not count until tracked (an extraction calibration issue, not this ticket); the carrier email named the shop's branch.

## Scope

- [x] Same shop (case, accents, domain ending, punctuation ignored), both numbers digits only, the shorter at least 6 digits and the end of the longer, exactly one tracked Order fits: the Handoff links to it, as if exact. Used for Handoff Parcels, Handoff Events and merchant Order events (cancel, refund, delivered).
- [x] An Unmatched parcel carries `suggestedOrder`: a tracked Order with the same shop (from any email about the Parcel; a longer name like "Shop Brno 12" counts) and/or a Handoff of its own that named the same carrier family without a tracking number ("DHL Freight" is DHL, Packeta is Zásilkovna), and the Parcel's first news between a day before the order and 30 days after. Score: shop 2, carrier 2, Order still without a Parcel 1; a tie suggests nothing.
- [x] The Review queue preselects the suggestion in "Attach to order" and says why. Nothing is attached without the person.
- [x] Tests on invented data for each rule, its limits (other shop, under 6 digits, two Orders fit, no lead, too late, a tie).

## Comments

### 2026-12-05 · Implementation notes

Code in `src/core/linking.ts` (`shopKey`, `sameShop`, `carrierFamily`, `resolveOrder`, `suggestOrder`), used by the projection. Suggestions point only at Orders the person tracks.

Checked read-only on the real facts projected with no decisions: rule 1 links case 1 automatically; cases 2, 3 and 4 each get the Order the person actually attached as the suggestion; the fifth Unmatched parcel (not the person's) gets none. 4 of 4 right, no wrong suggestion. Counts only here; no names.

Checks: typecheck, tests, `pnpm eval --oracle` 100%, `pnpm build`. No model calls, no data change.

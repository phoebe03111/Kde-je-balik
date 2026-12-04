# 19: Mark an Order received when no email says so

**What to build:** The person can tick any open Order as Collected, not only one with a Parcel Ready for pickup. Collected comes to mean "the person has it": taken from a pickup point, or delivered to the door when no email says so.

**Blocked by:** none

**Status:** resolved

## Why

Found in the first manual eval on a real mailbox (2026-12-04). Some carriers and shops send no delivered or picked-up email. A home delivery then stays at Out for delivery forever, and an Order whose shipping emails were never recognised stays at Placed. Both stay open, keep showing in "open orders" answers, and get the "no news for 3 days" highlight: a false alarm the person cannot clear.

The tick existed, but showed only for a Parcel Ready for pickup, because Collected was defined as "taken from the pickup point".

## Scope

- [x] The tick shows on every open Order (any Parcel status, or no Parcel yet), and on a Collected one so it can be unticked.
- [x] Its label says "Mark as collected" when a Parcel is Ready for pickup, "Mark as received" otherwise. A ticked Order's pill and note say Collected or Received the same way.
- [x] No change to the stored data, the core rule (only the person sets it, never an email) or the Q&A tools: a ticked Order is closed, as before.
- [x] `CONTEXT.md`: Collected redefined.
- [x] Tests: a core test that an Order In transit, and one with no Parcel, can be ticked and is then closed with no follow-up highlight.

## Comments

### 2026-12-04 · Implementation notes

The core already let the person tick any tracked Order; only the page hid the tick unless a Parcel was Ready for pickup. So the change is in `app/page.tsx` (`canTick` is now "open, or already ticked"; `haveWord` picks Collected or Received) and `app/collected-tick.tsx` (takes its label). Stored data, core rules and Q&A are unchanged. The Q&A still calls a ticked Order "Collected".

**Added in review: emails the agent set aside.** An unsure email the agent called `other` offered no Track (its extraction holds no order data) and no Attach (no tracking number). The person had no way to say "the agent was wrong, this is about an order", which is exactly the miss the eval wants to count.

- First try: a Remove reason "Agent missed it". Rejected by the person: removing an email they know is about an order reads as a contradiction, and it still could not be linked to its Order.
- Built: such an email can be **attached to a tracked Order** (same dropdown as Unmatched parcels). The projection adds a `linked_email` Order event, shown as "Email you linked to this order" with its Source; no status changes, since the email's content was never extracted. When its Order is not tracked, the button **"About an order not on the list"** stores `remove` with reason `misclassified` (migration `20261204030000_review_decision_misclassified.sql`, not offered in the Remove reasons).
- The scorecard shows, for unsure `other` emails, the "agent missed" share: attached or marked misclassified, out of decided.
- Fixed on the way: the Q&A tool view's `merchantSaysDelivered` was true for any Order event, including cancellations and refunds (build log).
- Later, if the manual eval shows many such emails: a paid "Re-read" that re-extracts the email with the person's hint, so a tracking number in it can link its Parcel.

Checks: typecheck, 210 tests passed (1 skipped), `pnpm eval --oracle` 100%, `pnpm build` passes. No model calls.

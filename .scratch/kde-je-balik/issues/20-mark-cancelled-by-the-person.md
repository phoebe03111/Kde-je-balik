# 20: Mark an Order cancelled by the person

**What to build:** The person can mark a tracked Order as cancelled by them (withdrawn, cancelled before shipping, sent back), from its card, the same way they mark it received. The Order then shows "Cancelled (by you)", is closed, and the Q&A knows.

**Blocked by:** none

**Status:** needs-triage

## Why

Found in the first manual eval on a real mailbox (2026-12-04). The person withdrew an order. The confirmation was tracked, but the withdrawal email was set aside by the agent as not about an order (unsure, `other`). Attaching it to the Order (ticket 19) records the agent's miss and links the email, but the Order stays Placed: open, listed in "open orders" answers, and neither "Mark as received" nor anything else fits.

Today an Order becomes Cancelled only from a merchant's cancellation email. When the person cancels and the merchant sends nothing, or the agent misreads it, there is no way to say so.

## Scope

- [ ] A "Mark as cancelled" control on every open Order's card, and on an Order the person cancelled, so it can be undone.
- [ ] Stored as a person mark, like Collected: only the person sets it, no email ever sets or clears it. A small migration (Postgres and in-memory repositories; the repository contract test covers both).
- [ ] The projection: a person-cancelled Order has status Cancelled and is closed. The Order's own Cancelled or Refunded from email still wins over it (a refund is more information). Collected and person-cancelled are exclusive: setting one clears the other.
- [ ] The card shows "Cancelled (by you)"; the timeline shows when the person marked it.
- [ ] Q&A: the tool view tells a merchant cancellation from the person's (for example `cancelledBy: "merchant" | "you"`). The Q&A eval gets a question about it; `--oracle` stays at 100%. A live Q&A run needs the person's go-ahead (costs money).
- [ ] `CONTEXT.md`: Cancelled covers both, with who cancelled.
- [ ] Tests: core (mark, undo, exclusive with Collected, email Cancelled or Refunded wins), projection, repository contract.

## Out of scope

- Telling the merchant anything. The app stays read-only.
- Returns as their own flow (a parcel going back), and partial refunds (ticket 18).

## Comments

# 20: Mark an Order cancelled by the person

**What to build:** The person can mark a tracked Order as cancelled by them (withdrawn, cancelled before shipping, sent back), from its card, the same way they mark it received. The Order then shows "Cancelled (by you)", is closed, and the Q&A knows.

**Blocked by:** none

**Status:** resolved

## Why

Found in the first manual eval on a real mailbox (2026-12-04). The person withdrew an order. The confirmation was tracked, but the withdrawal email was set aside by the agent as not about an order (unsure, `other`). Attaching it to the Order (ticket 19) records the agent's miss and links the email, but the Order stays Placed: open, listed in "open orders" answers, and neither "Mark as received" nor anything else fits.

Today an Order becomes Cancelled only from a merchant's cancellation email. When the person cancels and the merchant sends nothing, or the agent misreads it, there is no way to say so.

## Scope

- [x] A "Mark as cancelled" control on every open Order's card, and on an Order the person cancelled, so it can be undone.
- [x] Stored as a person mark, like Collected: only the person sets it, no email ever sets or clears it. A small migration (Postgres and in-memory repositories; the repository contract test covers both).
- [x] The projection: a person-cancelled Order has status Cancelled and is closed. The Order's own Cancelled or Refunded from email still wins over it (a refund is more information). Collected and person-cancelled are exclusive: setting one clears the other.
- [x] The card shows "Cancelled by you" and, in its note, the date the person marked it. (Not a timeline row: timeline rows are emails with a Source.)
- [~] Q&A: the tool view tells a merchant cancellation from the person's (for example `cancelledBy: "merchant" | "you"`). The Q&A eval gets a question about it; `--oracle` stays at 100%. A live Q&A run needs the person's go-ahead (costs money).
- [x] `CONTEXT.md`: Cancelled covers both, with who cancelled.
- [x] Tests: core (mark, undo, exclusive with Collected, email Cancelled or Refunded wins), projection, repository contract.

## Out of scope

- Telling the merchant anything. The app stays read-only.
- Returns as their own flow (a parcel going back), and partial refunds (ticket 18).

## Comments

### 2026-12-05 · Implementation notes

- Storage: the `collected` table, which already held the person's one mark per Order, gets a `kind` column, `collected` (default) or `cancelled` (migration `20261205010000_person_cancelled_mark.sql`). One row per Order makes the two marks exclusive with no extra rule. `CollectedMark` gains `kind`; both repositories and the contract test cover it.
- Core: `setCancelled(order, on)`. Projection step 4 reads the mark into `Order.cancelledByPersonAt`; step 5 sets status Cancelled only when the Order has no Review queue reason, so a merchant's Cancelled or Refunded email wins and still goes to the queue.
- Page: "Mark as cancelled by me" on every open Order and on one the person cancelled (to undo). The pill says "Cancelled by you"; the note gives the date.
- Q&A: the tool view gets `cancelledBy: "merchant" | "you" | null`, unit-tested. **Not done:** a Q&A eval question. The Q&A eval builds its mailbox from emails only and has no way to set a person's mark; adding that, and a live run to check the answer, is left for when a live Q&A run is due anyway (it costs money).

Checks: typecheck, 222 tests passed (1 skipped). No model calls.


### 2026-12-05 · 20b: fold cancelled and refunded Orders

The person asked not to show cancelled Orders. They are folded instead of hidden: below the other Orders, a closed "Show N cancelled or refunded orders" (`<details>`), so a mark can still be undone and a Q&A card can still link to its Order. `app/open-on-hash.tsx` opens the fold when the URL's fragment points inside it (not every browser does that for a closed `<details>`). Refunded Orders fold too; Collected, Received and Delivered stay in the list. The summary counts are unchanged. Page only, no data change.

Also in 20b: within the same status (and pickup deadline), Orders are now sorted by their latest news from email, newest first, instead of by merchant name. On a real mailbox most Orders are Collected or Received with no deadline, so the old last key, the merchant name, decided almost everything. The person expected "by date".

### 2026-12-05 · 20c: finished Orders sorted by order date

20b's "latest news first" still looked wrong to the person on the real mailbox: Delivered ranked below Collected, so the newest order (Delivered by the carrier) sat under the oldest (Collected by the person), and the person thinks in order dates, not news dates. Now open Orders come first, sorted as before (follow-ups, status, deadline); finished Orders (Collected, Received, Delivered) are one group; within each, the newest order first. An Order's `placedAt` now falls back to the day its confirmation arrived when the email states no order date (it is sent when the order is placed), so such an Order sorts by its real order day and its timeline shows a date. Order date is the confirmation date, or the earliest email news for an Order found only through its Parcel. `pnpm eval --oracle` 100%; 222 tests pass.

Also in 20c: one label for "the person has it". The pill said Collected, Received or Delivered, which the person found redundant and confusing: all three mean they have it, and differ only in who said so. The page now shows **Received** for Collected and Delivered alike, and the note says who: "Delivered by the carrier" or "You marked it received on <date>". The tick is always "Mark as received" (ticket 19's collected/received wording is gone). The core and the Q&A still tell Collected from Delivered.


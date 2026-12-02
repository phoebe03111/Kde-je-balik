# 09: Review queue and Ignore list

**What to build:** Edge cases are the person's call. Unmatched parcels (carrier emails with no matching Order) and ambiguous extractions land in a Review queue on the page instead of being tracked or dropped silently. From the queue the person can track an item, attach an Unmatched parcel to an existing Order, remove it, or add its sender to the Ignore list so it stops coming back.

**Blocked by:** 03 (scope filter and safety), 06 (Demo-mode page)

**Status:** ready-for-human (implemented, awaiting review)

- [x] A carrier email with no matching Order produces an Unmatched parcel in the Review queue
- [x] Cancelled or refunded Orders and extractions the agent is unsure about go to the Review queue (payment-pending dropped, see comment)
- [x] The person can track, attach (Unmatched parcel to Order), or remove each Review queue item
- [x] The person can add a sender or merchant to the Ignore list; later emails from it are not tracked or queued
- [x] The Review queue shows on the page with its Source links
- [x] Deterministic tests cover queueing, each action, and the Ignore list through the core's public interface

## Comments

- 2026-12-02 · Payment-pending Orders are not queued: decided on review that they are rare and the queue should stay small; they are tracked like any other Order. Demo mode shows only an Unmatched parcel and a cancelled Order in the queue, below the Orders; the other edge cases are covered by tests only. See ADR 0003.

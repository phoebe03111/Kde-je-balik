# 09: Review queue and Ignore list

**What to build:** Edge cases are the person's call. Unmatched parcels (carrier emails with no matching Order) and ambiguous extractions land in a Review queue on the page instead of being tracked or dropped silently. From the queue the person can track an item, attach an Unmatched parcel to an existing Order, remove it, or add its sender to the Ignore list so it stops coming back.

**Blocked by:** 03 (scope filter and safety), 06 (Demo-mode page)

**Status:** ready-for-agent

- [ ] A carrier email with no matching Order produces an Unmatched parcel in the Review queue
- [ ] Payment-pending, cancelled or refunded Orders and extractions the agent is unsure about go to the Review queue
- [ ] The person can track, attach (Unmatched parcel to Order), or remove each Review queue item
- [ ] The person can add a sender or merchant to the Ignore list; later emails from it are not tracked or queued
- [ ] The Review queue shows on the page with its Source links
- [ ] Deterministic tests cover queueing, each action, and the Ignore list through the core's public interface

## Comments

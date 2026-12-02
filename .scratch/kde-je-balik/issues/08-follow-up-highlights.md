# 08: Follow-up highlights

**What to build:** Orders that need attention stand out on the page, with no email or push. An Order is highlighted when its pickup deadline is 2 days away or less and it is not Collected, or when no Event has arrived 3 days after its estimated delivery. Both thresholds are tunable.

**Blocked by:** 06 (Demo-mode page)

**Status:** ready-for-human (implemented, awaiting review)

- [x] The core flags non-terminal Orders by both rules, given a "now" so tests are deterministic
- [x] Collected and terminal Orders are never flagged
- [x] Thresholds (default 2 days and 3 days) are configurable
- [x] Flagged Orders are visibly highlighted on the page with the reason (deadline soon / stuck)
- [x] No notifications leave the app
- [x] Deterministic tests cover both rules and the boundaries

## Comments

Implemented on branch `ticket/08-follow-up-highlights`, 2026-12-02.

- Core: `followUpReasons(order, today, timeZone, thresholds)` in `src/core/follow-up.ts` (pure) and `core.followUps()`, which uses the injected `now` and time zone. Thresholds come from `CoreDeps.followUp`, default `{ deadlineDays: 2, stuckDays: 3 }`.
- Deadline soon: days left = pickup deadline minus today's date where the person lives; flagged at 2 or fewer, including the deadline day and a deadline that has passed. Uses the Order's earliest Ready for pickup deadline, so a Collected Order never has one.
- Stuck, per Parcel: it has an estimated delivery, is not Delivered and not Ready for pickup (the deadline rule covers that), and both the estimated delivery and its last Event are 3 or more days old. Counting from the later of the two means a Parcel heard from after its estimate and then silent is caught too. A Parcel with no estimate is never flagged.
- Collected Orders and Orders whose Parcels are all Delivered are never flagged.
- Page: flagged Orders come first, with an amber border and "Needs attention". The deadline box adds the days left; each stuck Parcel gets a red line with the last update and the date it was due. Nothing is sent: the core has no port that sends anything.
- On the Demo-mode morning (26 Nov), KL-204871 is flagged twice: 2 days to its deadline, and its second Parcel was due 23 Nov and last heard of on the 22nd. DJ-30917's DPD Parcel only counts as stuck from 28 Nov, so the demo shows no Order flagged for being stuck alone.
- Tests: `test/follow-up.test.ts`, 19 cases: both rules at their boundaries, time zone, several Parcels, finished and Collected Orders, tuned thresholds, and `core.followUps()` on the fixture mailbox.

# 23: Demo emails for the new Review queue features

**What to build:** A few invented emails in the Demo so a visitor sees the features of tickets 18, 19 and 22 work, not only read about them.

**Blocked by:** none

**Status:** resolved

## Scope

- [x] A Parcel whose emails never name its Order: the shop's Handoff names the carrier but no tracking number, and the carrier's pickup notice names a branch of the shop. The Review queue suggests the Order (ticket 22); attached, the Order shows Ready for pickup with its deadline.
- [x] A refund that covers part of an Order: one item out of stock, the rest shipped, and a payment email stating only an amount. The Order waits as refunded; "Only part of it" keeps it tracked (ticket 18).
- [x] An email the agent set aside: the shop's support asking about the out-of-stock item, extracted as unsure `other`. It can be attached to its Order (ticket 19).
- [x] Kept out of the tests' fixture mailbox, so existing tests and recorded Q&A runs are unchanged; a test walks each scenario through its steps.

## Comments

### 2026-12-05 · Implementation notes

7 Czech emails in `test/fixtures/demo/` (two invented shops on `.example` domains), read by `lib/demo-deps.ts` after the usual fixtures. Their extractions are written by hand, as a correct extraction would be, so adding them cost nothing; `RecordedLlmClient` validates each against `ExtractionSchema`. The Demo now has 33 emails (README corrected: it said 66, which is the eval corpus).

Checks: typecheck, 239 tests passed (1 skipped), `pnpm eval --oracle` 100%, `pnpm build`. No model calls.

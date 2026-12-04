# 17: Review decisions as eval labels (Personal mode)

**What to build:** Make the person's Review queue decisions usable as labels for how well extraction and matching work on a real mailbox, without spending money or exposing personal data.

**Blocked by:** none

**Status:** needs-triage

## Why

`review_decisions` keeps one row per item and overwrites it on a new decision, with no reason. That is enough to drive the projection, but not to measure anything: a changed mind erases the earlier label, and "Remove" does not say whether the email was not an order, a duplicate, or something the person simply does not care about.

The public corpus (`evals/corpus/`) is invented, so it shows behaviour, not accuracy on a real mailbox. The Review queue is where the person already corrects the agent, so its decisions are free labels.

## Scope

- [ ] Decision history: every decision is appended, not upserted. The projection still uses the latest decision per item, so the page behaves exactly as now. A new migration; the old rows are carried over.
- [ ] Optional reason on Remove, from a short fixed list (for example: not an order, duplicate, not interested). No free text, so nothing personal can be typed into it.
- [ ] A read-only local script (`pnpm personal:scorecard` or similar) that joins facts and decisions and prints counts and rates only:
  - unsure items: how many were Tracked vs Removed (is "unsure" well calibrated?)
  - Unmatched parcels: how many were Attached (a matching gap in the core, not the model)
  - Remove reasons by Review reason
  - items still undecided
- [ ] The script makes no model call and no Gmail call, writes nothing, and prints no subjects, bodies, merchant names, order or tracking numbers.
- [ ] Tests for the decision history (latest wins in the projection) and for the scorecard's counting on a fixture.

## Out of scope

- Re-running extraction on real emails (costs money; a separate decision under the no-paid-calls rule).
- Measuring misses: orders the model classed as `other` never reach the Review queue, so decisions cannot see them. Note this as a known blind spot in the scorecard's output.
- Copying real emails into the repo. Representative failures are turned into invented corpus emails by hand, as in the build log entry of 2026-12-02.

## Comments

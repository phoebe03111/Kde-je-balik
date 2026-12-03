# 15: One email can report on several Parcels

**What to build:** The extraction holds a list of Parcels instead of one tracking number, so a Handoff email that names two Parcels links both to the Order. This fixes the known gap found in ticket 04 (Order SK-77031 in the eval corpus) and records the eval score before and after.

**Blocked by:** 04 (corpus and eval harness)

**Status:** resolved (bf9b9c9, 2026-12-02)

- [x] `ExtractionSchema` has `parcels`: one entry per Parcel with carrier, tracking number, status, estimated delivery and pickup deadline; `eventAt` stays per email
- [x] The sanitiser checks each Parcel entry and keeps them only for Handoff and carrier emails
- [x] The projection creates a Parcel for every tracking number a Handoff names, and applies each carrier report to its own Parcel
- [x] The system prompt asks for every Parcel the email reports on
- [x] Corpus labels moved into `parcels`; the SK-77031 Handoff is labelled with both Parcels and its `knownGap` is removed
- [x] Recordings re-recorded from the live model; a deterministic test covers a two-Parcel Handoff
- [x] Eval run before and after the change, recorded in `evals/history.md`

## Comments

**2026-12-02 · implementation:**

- Before (Sonnet 5.5, ticket 04 code, fresh run): Handoff linking 98% (40/41), everything else 100%.
- First after-run: SK-77031 fixed, but the alt-text Handoff (DS-90017) lost its tracking number because of the new prompt wording. Reworded; see the build log.
- After: 100% in all 11 categories on two runs in a row, and `--oracle` 100% with no known gap left. Category totals grew slightly (tracking 82→87, status 89→92 on the oracle) because SK-77031's Handoff now has two labelled Parcels.
- New fixtures: `cz-confirmation-dilna-javor`, `cz-handoff-two-parcels-dilna-javor`, `cz-dpd-in-transit-dilna-javor-2`.
- ADR 0001 amended (one Handoff, several Parcels) and `CONTEXT.md` notes that a Handoff email can name several Parcels.
- Not re-run on Opus 5.5: Sonnet is the default extraction model since ticket 04.

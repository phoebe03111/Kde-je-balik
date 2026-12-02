# 04: Synthetic corpus, ingestion eval and baseline (Phase 1 checkpoint)

**What to build:** A developer runs one command that ingests a realistic synthetic mailbox with the live model and prints a score per ingestion category. The first run is recorded as the baseline, with the two weakest categories named. This is the Phase 1 checkpoint: if it is not reached within about three hours of starting Phase 1, pivot back to the Pour & Whisk plan.

**Blocked by:** 02 (Parcels and Events), 03 (scope filter and safety)

**Status:** ready-for-agent

- [ ] A synthetic corpus of about 40–60 emails, Czech-first with some English, written by the agent, with no real personal content
- [ ] The corpus covers several merchants and carriers, multi-Parcel Orders, and every ingestion category below, each email labelled with its expected outcome
- [ ] The corpus includes emails as the Gmail mail source will hand them over from HTML: an HTML-only email converted to text, one whose tracking number appears only in image alt text, and one whose tracking number is only in an image (expected: tracking number null, not guessed). See the image decision in ticket 12
- [ ] One command runs the eval against the live model and prints per-category scores for: carrier and tracking id extraction and normalisation; status classification; Handoff linking; duplicate emails; transactional vs noise; physical vs grocery; out-of-order events; prompt-injection emails; secret redaction; Czech and English
- [ ] Baseline scores are recorded in the repo with the date and model used
- [ ] The two weakest categories are named alongside the baseline
- [ ] The hand-written recordings used by the deterministic tests (added in 01, and any added in 02–03) are replaced with real responses recorded from the live LLM client, and the deterministic tests still pass. If a real response differs from the hand-written one, fix the test fixture or the core, not the recording
- [ ] One command re-records the deterministic-test recordings from the live LLM client, for use after a prompt or model change

## Comments

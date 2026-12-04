# 04: Synthetic corpus, ingestion eval and baseline (Phase 1 checkpoint)

**What to build:** A developer runs one command that ingests a realistic synthetic mailbox with the live model and prints a score per ingestion category. The first run is recorded as the baseline, with the two weakest categories named. This is the Phase 1 checkpoint: if it is not reached within about three hours of starting Phase 1, pivot back to the Pour & Whisk plan.

**Blocked by:** 02 (Parcels and Events), 03 (scope filter and safety)

**Status:** resolved (978f9fd, 2026-12-02)

- [x] A synthetic corpus of about 40–60 emails, Czech-first with some English, written by the agent, with no real personal content
- [x] The corpus covers several merchants and carriers, multi-Parcel Orders, and every ingestion category below, each email labelled with its expected outcome
- [x] The corpus includes emails as the Gmail mail source will hand them over from HTML: an HTML-only email converted to text, one whose tracking number appears only in image alt text, and one whose tracking number is only in an image (expected: tracking number null, not guessed). See the image decision in ticket 12
- [x] One command runs the eval against the live model and prints per-category scores for: carrier and tracking id extraction and normalisation; status classification; Handoff linking; duplicate emails; transactional vs noise; physical vs grocery; out-of-order events; prompt-injection emails; secret redaction; Czech and English
- [x] Baseline scores are recorded in the repo with the date and model used
- [x] The two weakest categories are named alongside the baseline (only one category falls below 100%; see comment)
- [x] The hand-written recordings used by the deterministic tests (added in 01, and any added in 02–03) are replaced with real responses recorded from the live LLM client, and the deterministic tests still pass. If a real response differs from the hand-written one, fix the test fixture or the core, not the recording
- [x] One command re-records the deterministic-test recordings from the live LLM client, for use after a prompt or model change

## Comments

**2026-12-02 · cases to include, taken from one real order chain (structure only, no real content):**

Build the synthetic corpus so these real behaviours are covered by name:

- Handoff email with the tracking number written compact, then carrier emails with it spaced, and a tracking link that carries the number without its leading letter (the model must read the number from the text).
- Handoff email that does not name the carrier; the carrier appears only in the confirmation's shipping-method line and in later carrier emails.
- Ready-for-pickup email whose deadline is a day and a Czech month name with no year (`30. listopadu`). Include one that crosses the new year (email in December, deadline in January). The system prompt does not yet tell the model to infer the year from the received date; this category will probably expose it, and is a good candidate for a first fix and a before/after score.
- Ready-for-pickup email that contains a pickup password in the real phrasing ("Heslo pro vydání zásilky je …") plus a full pickup-point address and opening hours; the password must not be stored.
- Merchant "thank you, your order was delivered" email sent about an hour after the carrier's ready-for-pickup email, with no carrier "collected" email at all; Delivered must not be set from it.
- Noise that mentions the merchant: third-party review requests, newsletters, loyalty-club welcome, upsell mails from a different merchant's shop.
- A merchant mail with a PDF tax document attached (attachment is ignored).

**2026-12-02 · implementation:**

- Corpus: `evals/corpus/`, 63 emails (51 Czech, 9 English, 3 Slovak) in 10 chain files, each labelled with the fields a correct extraction has, plus `expected-mailbox.json` for the whole-mailbox outcome. Covers every case listed above. It holds 63 emails, not 40–60: the first 47 were too easy (next point).
- Commands: `pnpm eval` (live, prints per-category scores, tokens and cost, saves `evals/runs/<time>-<model>.json`), `pnpm eval --model <id>`, `pnpm eval --oracle` (no API calls; checks labels and harness agree), `pnpm record` (re-records `test/fixtures/recorded/`). See `evals/README.md`.
- Added an 11th category, "Dates and deadlines", so the yearless-date cases show on their own.
- Baseline (47 emails): 100% in every category on both Opus 5.5 ($0.71) and Sonnet 5.5 ($0.34). The yearless and year-crossing deadlines the comment above expected to fail were correct.
- The user chose to add harder cases: 16 more (two Parcels in one Handoff, forwarded confirmation, "zítra", look-alike numbers, extended deadline, Slovak chain, replacement Parcel through support, fake fee request). Both models now score 100% everywhere except **Handoff linking: 98% (40/41)**. The one failure is a design limit, not a model error. A Handoff that names two Parcels links only one, because an extraction holds one tracking number; `--oracle` fails it too, and it is labelled `knownGap`. No second category falls below 100%, so only one can be named. Candidate first fix with a before/after score: let an extraction carry a list of Parcels.
- Model: extraction now defaults to Sonnet 5.5 (user decision, 2026-12-02): same scores at half the cost. `MODEL` is now `DEFAULT_MODEL`, and `AnthropicLlmClient` takes the model and counts token usage.
- Recordings: all 20 re-recorded from Sonnet 5.5. One test changed, not the recording: the first Handoff email gives no time of day, the hand-written recording had invented 14:30, and the model correctly left it null, so the Event is dated when the email arrived (14:32).
- Scores in `evals/history.md`; build log entry for the saturated first baseline.

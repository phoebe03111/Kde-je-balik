# 25: Corpus cases modelled on the real-mailbox misses

**What to build:** New invented emails in `evals/corpus/` for each kind of mistake the agent made on a real mailbox, so the synthetic eval stops scoring 100% on every model and starts measuring what goes wrong in real mail. All emails are invented, on `.example` domains, written from the *shape* of a miss, never from its content.

**Blocked by:** none

**Status:** resolved

## Why

Every model (Opus, Sonnet, Haiku) scores 100% on every ingestion category, so the corpus no longer tells them apart (`evals/history.md`, 2026-12-02). The first manual eval on a real mailbox (build log, 2026-12-05) and `pnpm personal:scorecard` (counts only, 2026-12-09) show real misses the corpus has no case for:

| Real miss (counts from the scorecard) | Corpus today |
| --- | --- |
| Emails the agent was unsure of and called `other`: 3 of 9 decided were about an order (shipping or withdrawal emails) | No email is labelled `unsure` at all, and no shipping-adjacent email is hard to tell from noise |
| Unsure emails where the agent named a kind: 4 of 4 were right, so it was over-cautious | `unsure` is never checked, so over-caution costs nothing |
| Unmatched parcels: 4 of 5 belonged to a tracked Order (short order number; Handoff naming the carrier but no tracking number) | Every Handoff has the full order number and the tracking number |
| One refund email read as a full refund; the email gives an amount, not the order total | No `order_cancelled` or `order_refunded` email, though both kinds exist since ticket 09 |
| 188 of 255 real facts are `other` (74%) | 9 of 66 corpus emails are labelled `other` (14%), mostly easy newsletters |

## Cases to add

- [x] **Shipping email with no order wording**: a shop says the parcel is on its way with only a tracking link, no order number and no "objednávka". Expect `handoff` or `carrier_update`, not `other`.
- [x] **Withdrawal or return email** about a tracked Order. Expect `kind: other` with `unsure: true` and no Parcel: it changes no status, and the person handles it with Attach, which is offered only for unsure `other` emails. A sure `other` fails, since the email would then never reach the Review queue.
- [x] **Clear but unusual emails** labelled `unsure: false`: a confirmation without an item table, a Handoff in English from a Czech shop. Over-caution then fails a check.
- [x] **Short order number**: a Handoff writing only the last 6 digits of a tracked Order's number. Expected mailbox: the Parcel is on that Order (ticket 22 links it).
- [x] **Carrier-only Handoff**: the shop names the carrier but no tracking number; the carrier's email has the number but no order. Expected mailbox: an Unmatched parcel, not on the Order (ticket 22 only suggests).
- [x] **Cancellation by the merchant**, and a **full refund**: expect `order_cancelled` / `order_refunded`.
- [x] **Refund email with only an amount**: expect `order_refunded` (the fair reading; partial is the person's call, ticket 18).
- [x] **Harder noise**, each expecting `other` and no Parcel: a carrier's "rate your delivery" email, a carrier account-security email, a return-label marketing email, a holiday delivery-times notice. (An invoice-only email was dropped: `a-tax-document` already covers it.)
- [x] `--oracle` scores 100% after the additions (or each `knownGap` is explained).
- [x] One live baseline run on Sonnet, and one on Haiku, rows in `evals/history.md`. Needs the person's go-ahead (paid; about $0.60 and $0.05).

## Decisions

- 2026-12-09: a withdrawal or return email is `other`, not a new kind. The person links it to its Order with Attach. So the agent must flag it `unsure`.
- 2026-12-09: `expected-mailbox.json` gets no field for a suggested Order. For the carrier-only Handoff, the eval checks only that the Parcel is on no Order. The suggestion is a rule in the core, not the model's judgement, and `test/linking.test.ts` already covers it. The eval stays on the model.

## Not in this ticket

- Recall among the 179 emails the agent was sure are not about an order: no decision covers them, so the scorecard cannot see a miss there. Needs its own audit.
- Running each email several times (pass^k), and more refusal and injection questions in the Q&A suite.

## Comments

- 2026-12-09, built: `evals/corpus/m-real-miss-shapes.json`, 19 emails (16 Czech, 3 English); the corpus is now 85 emails. `expected-mailbox.json` gains three tracked Orders (`2026448391`, `BR-20931`, `KL-7781`) and two that must not be tracked (`ST-6120`, `KA-33018`), since cancelled and refunded Orders wait in the Review queue.
- `--oracle` caught three labelling mistakes before any paid run: the shop-written-short Handoff needs the shop's name, or the core cannot link it; the chatty shipping email needs `kind: handoff`, or its Parcel is dropped; and a tracking number contained another email's pickup password (`4417`). An RMA number matching another email's secret (`5521`) was changed too.
- Side effect on the Q&A suite: `BR-20931` and `KL-7781` are open (shipped, Parcel not linked), so `qa/questions.json` `openOrders` grows from 10 to 12. The open-Orders questions now expect two more Orders, so the Q&A baseline also needs a fresh live run.
- Left: the live baselines (paid, waiting for the go-ahead).
- 2026-12-09, baselines run: Sonnet ingestion 3 failed checks, Haiku 4, Sonnet Q&A 100% (rows in `evals/history.md`). Follow-ups: ticket 26 (shop names that differ only by a leading part) and ticket 27 (return and withdrawal emails flagged unsure).

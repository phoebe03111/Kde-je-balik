# 25: Corpus cases modelled on the real-mailbox misses

**What to build:** New invented emails in `evals/corpus/` for each kind of mistake the agent made on a real mailbox, so the synthetic eval stops scoring 100% on every model and starts measuring what goes wrong in real mail. All emails are invented, on `.example` domains, written from the *shape* of a miss, never from its content.

**Blocked by:** none

**Status:** ready-for-agent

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

- [ ] **Shipping email with no order wording**: a shop says the parcel is on its way with only a tracking link, no order number and no "objednávka". Expect `handoff` or `carrier_update`, not `other`.
- [ ] **Withdrawal or return email** about a tracked Order. Expect `kind: other` with `unsure: true` and no Parcel: it changes no status, and the person handles it with Attach, which is offered only for unsure `other` emails. A sure `other` fails, since the email would then never reach the Review queue.
- [ ] **Clear but unusual emails** labelled `unsure: false`: a confirmation without an item table, a Handoff in English from a Czech shop. Over-caution then fails a check.
- [ ] **Short order number**: a Handoff writing only the last 6 digits of a tracked Order's number. Expected mailbox: the Parcel is on that Order (ticket 22 links it).
- [ ] **Carrier-only Handoff**: the shop names the carrier but no tracking number; the carrier's email has the number but no order. Expected mailbox: an Unmatched parcel, not on the Order (ticket 22 only suggests).
- [ ] **Cancellation by the merchant**, and a **full refund**: expect `order_cancelled` / `order_refunded`.
- [ ] **Refund email with only an amount**: expect `order_refunded` (the fair reading; partial is the person's call, ticket 18).
- [ ] **Harder noise**, each expecting `other` and no Parcel: a carrier's "rate your delivery" email, a carrier account-security email, a return-label marketing email, an invoice-only email for an order already tracked.
- [ ] `--oracle` scores 100% after the additions (or each `knownGap` is explained).
- [ ] One live baseline run on Sonnet, and one on Haiku, rows in `evals/history.md`. Needs the person's go-ahead (paid; about $0.60 and $0.05).

## Decisions

- 2026-12-09: a withdrawal or return email is `other`, not a new kind. The person links it to its Order with Attach. So the agent must flag it `unsure`.
- 2026-12-09: `expected-mailbox.json` gets no field for a suggested Order. For the carrier-only Handoff, the eval checks only that the Parcel is on no Order. The suggestion is a rule in the core, not the model's judgement, and `test/linking.test.ts` already covers it. The eval stays on the model.

## Not in this ticket

- Recall among the 179 emails the agent was sure are not about an order: no decision covers them, so the scorecard cannot see a miss there. Needs its own audit.
- Running each email several times (pass^k), and more refusal and injection questions in the Q&A suite.

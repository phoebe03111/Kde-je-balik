# 27: Return and withdrawal emails are flagged unsure

**What to build:** The extraction prompt tells the model that an email about a specific order of physical goods that is not one of the order kinds (a return request, a withdrawal from the purchase, a complaint) is `other` **with `unsure: true`**, so it reaches the Review queue, where the person can attach it to its Order. Today such an email is read as sure `other` and is never seen again.

**Blocked by:** none

**Status:** resolved

## Why

On a real mailbox, 3 of 9 decided emails the agent set aside as `other` were about an order (build log, 2026-12-05). Those were the lucky ones, flagged unsure; 179 more were sure `other` and no one can check them. In the ticket 25 baseline, both Sonnet and Haiku read the English return request (`m-nordic-return-request`) as sure `other`, the real miss reproduced; the Czech withdrawal email was flagged unsure as labelled. The `unsure` description in `src/core/extraction.ts` says to flag only when the kind is a guess, and a return request is plainly no order event, so the model is sure.

## Acceptance

- [x] The `unsure` description (and the `other` kind's, if needed) names the case: about one specific order, but no order kind fits. Noise stays sure: newsletters, review requests, carrier ratings and account emails are `unsure: false`.
- [x] `--oracle` still scores 100%.
- [x] One live run on Sonnet and one on Haiku (paid, about $0.75 and $0.05; needs the person's go-ahead): `m-nordic-return-request` and `m-rondo-withdrawal` are unsure; no noise email in the corpus becomes unsure (`Transactional vs noise` does not drop). Rows in `evals/history.md`.
- [x] If any category drops, the change is not kept; record what happened either way.

## Not in this ticket

- Haiku flagging the candle confirmation with a planted instruction as unsure (SP-4471 waits in the Review queue). Watch it in this ticket's Haiku run; fix it on its own if it stays.
- Measuring how many of the 179 sure-`other` real emails were about an order: needs its own audit.

## Comments

- 2026-12-09, built: the system prompt in `src/adapters/anthropic-llm-client.ts` and the `unsure` description in `src/core/extraction.ts` name the case (return request, withdrawal, complaint: `other`, unsure, even when sure) and list the noise that stays sure, invoices and tax documents included. Without that, every invoice naming an order would land in the Review queue.
- The old prompt said `other` covers emails "even when they mention an order", which pushed return requests to sure `other`. That line stays for kind; the new lines change only `unsure`.
- Seven existing noise emails now carry `unsure: false`, so a prompt that flags too much fails a check. Before them, nothing in the corpus could catch it. Replayed with the old prompt: Sonnet 99% (114/115) and Haiku 97% (112/115) on Transactional vs noise. Haiku had already flagged the tax document unsure.
- 2026-12-09, live runs: Transactional vs noise 100% on Sonnet and Haiku; no category dropped. Both return emails unsure, no labelled noise unsure. Haiku also flagged the unlabelled fake fee request. Its candle confirmation was tracked this time, which may be variation (one run).

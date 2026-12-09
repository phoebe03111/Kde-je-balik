# 27: Return and withdrawal emails are flagged unsure

**What to build:** The extraction prompt tells the model that an email about a specific order of physical goods that is not one of the order kinds (a return request, a withdrawal from the purchase, a complaint) is `other` **with `unsure: true`**, so it reaches the Review queue, where the person can attach it to its Order. Today such an email is read as sure `other` and is never seen again.

**Blocked by:** none

**Status:** ready-for-agent

## Why

On a real mailbox, 3 of 9 decided emails the agent set aside as `other` were about an order (build log, 2026-12-05). Those were the lucky ones, flagged unsure; 179 more were sure `other` and no one can check them. In the ticket 25 baseline, both Sonnet and Haiku read the English return request (`m-nordic-return-request`) as sure `other`, the real miss reproduced; the Czech withdrawal email was flagged unsure as labelled. The `unsure` description in `src/core/extraction.ts` says to flag only when the kind is a guess, and a return request is plainly no order event, so the model is sure.

## Acceptance

- [ ] The `unsure` description (and the `other` kind's, if needed) names the case: about one specific order, but no order kind fits. Noise stays sure: newsletters, review requests, carrier ratings and account emails are `unsure: false`.
- [ ] `--oracle` still scores 100%.
- [ ] One live run on Sonnet and one on Haiku (paid, about $0.75 and $0.05; needs the person's go-ahead): `m-nordic-return-request` and `m-rondo-withdrawal` are unsure; no noise email in the corpus becomes unsure (`Transactional vs noise` does not drop). Rows in `evals/history.md`.
- [ ] If any category drops, the change is not kept; record what happened either way.

## Not in this ticket

- Haiku flagging the candle confirmation with a planted instruction as unsure (SP-4471 waits in the Review queue). Watch it in this ticket's Haiku run; fix it on its own if it stays.
- Measuring how many of the 179 sure-`other` real emails were about an order: needs its own audit.

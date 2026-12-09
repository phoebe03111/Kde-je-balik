# 26: The same shop when one name is the other's last words

**What to build:** `sameShop` in `src/core/linking.ts` also treats two shop names as the same shop when the shorter is the longer one's last whole words: "Rondo" and "Kuchyňské potřeby Rondo". Today it accepts only a prefix ("Alza" and "Alza.cz CZLC4"), so a short order number from a shop that names itself two ways never links.

**Blocked by:** none

**Status:** resolved

## Why

In the ticket 25 baseline (`runs/2026-12-09T1333-claude-sonnet-5-5.json`, and Haiku's), the Rondo confirmation names the shop "Rondo" in its subject and "Kuchyňské potřeby Rondo" in its signature. Both models took "Rondo"; the Handoff took the long name. `resolveOrder` then found no Order from the same shop, and the Handoff that wrote the order number as its last six digits linked nothing: `mailbox · Order 2026448391 Parcels` failed on both models. Either name is a fair reading of the email; the core's test is what is too narrow. Real shops do the same: a brand in the subject, a legal or longer name in the signature.

## Acceptance

- [x] "Rondo" and "Kuchyňské potřeby Rondo" are the same shop; so are "Kapka" and "Drogerie Kapka".
- [x] Still not the same shop: a match inside a word ("Ondo" and "Rondo"), a match in the middle ("Potřeby" and "Kuchyňské potřeby Rondo"), and two different shops sharing a last word that is a generic word. Decided: a name made only of generic words names no shop: shop, e-shop, store, obchod, prodejna, group, online, market and legal forms (s.r.o., a.s., spol., GmbH, Ltd, Inc). Tested.
- [x] `test/linking.test.ts` covers each case, and the short-number rule still needs one candidate only.
- [x] Rescore the saved extractions of `runs/2026-12-09T1333-claude-sonnet-5-5.json` and the Haiku run offline, through the core, with no model call: `Order 2026448391 Parcels` passes. Add a history row ("rescored offline").
- [x] `pnpm eval --oracle` still scores 100%.

## Not in this ticket

- The `merchantName` label of `m-rondo-confirmation` still expects the long name, so that per-email check keeps failing when the model takes "Rondo". Whether to accept either name in the label (a list, like `carrier`) is a separate choice; it needs a scorer change.
- Rescoring offline needs a small script or a `--replay <run file>` flag for `evals/run.ts`. Build whichever is smaller; a flag is reusable.

## Comments

- 2026-12-09, built: `brandAtEnd` and `GENERIC_SHOP_WORDS` in `src/core/linking.ts`; `--replay` in `evals/run.ts` (the flag, not a script). Ticket 25's runs replayed: Handoff linking 100% on Sonnet and Haiku, no API calls. The `merchantName` label question is left as written above.
- 2026-12-09, real-data check (read-only, counts only): links and suggestions identical under the old and new rule; 0 of the shop-name pairs among 28 distinct names newly matched. No harm, no change yet on that mailbox.

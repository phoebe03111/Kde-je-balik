# Ingestion eval

Ingests a synthetic mailbox with the live model, through the core's `ingest`, and prints a score per category.

```sh
cp .env.example .env    # then fill in ANTHROPIC_API_KEY
pnpm eval               # live model (default: Sonnet 5.5); saves the run to evals/runs/
pnpm eval --model claude-opus-5-5   # another model
pnpm eval --oracle      # no API calls: replays the labels as a perfect model would
```

`--oracle` should always score 100%. If it does not, a corpus label disagrees with the expected mailbox outcome or with the core. Run it after editing the corpus. The one exception is an Order with `knownGap`: an outcome the core cannot reach even from a perfect extraction. `--oracle` lists it separately; a live run counts it as a failure. No Order has one at present (the last, SK-77031, was fixed in ticket 15).

After a baseline run, or a run that moves a score, add rows to `history.md` (see `CLAUDE.md`).

## Corpus

`corpus/*.json` holds 63 invented emails (51 Czech, 9 English, 3 Slovak) on `.example` domains, grouped by order chain. None contain real personal content. The order chains are modelled on the structure of one real order chain; see the build log entry of 2026-12-02. Each email has:

- `expect`: the fields a correct extraction has. Fields left out are not checked. `parcels` lists each Parcel the email reports on (`carrier`, `trackingNumber`, `status`, `estimatedDelivery`, `pickupDeadline`); each is matched to the extracted Parcel with the same tracking number, or to one without a tracking number when the label's is null. `parcels: []` means the email must report no Parcel. `carrier` may list accepted names.
- `mustNotStore`: strings (pickup codes, PINs, tokens) that must not appear anywhere in the stored facts.
- `tags`: extra categories the email's checks count toward.
- `lang` and a `note` saying what the email tests.

`corpus/expected-mailbox.json` holds what the whole mailbox must turn into: which Orders exist, their Parcels, statuses, deadlines and timelines, and which Orders must not exist.

Bodies of HTML-only emails are written the way the Gmail mail source will hand them over (ticket 12): images become `[obrázek: alt text]`, or a bare `[obrázek]` when they have no alt text.

## How a run is scored

1. Every email is extracted by the live model, four at a time. A refusal or an answer that does not fit the schema counts as an extraction that found nothing. Any other error stops the run.
2. The core ingests the mailbox from those extractions, as the app would.
3. Each labelled field is compared with the **stored** fact (after the core has sanitised it), and the expected mailbox with the projected Orders. Tracking numbers are compared after normalisation; names ignore case, accents and spacing.

| Category | Checks |
| --- | --- |
| Carrier and tracking id extraction and normalisation | each labelled Parcel's `carrier` and `trackingNumber`; `parcels: []`; each projected Parcel's carrier |
| Status classification | each labelled Parcel's `status`; `kind` of handoff, carrier and merchant-delivered emails; each Parcel's status and timeline |
| Dates and deadlines | `orderedAt`, `eventAt`; each labelled Parcel's `estimatedDelivery` and `pickupDeadline`; each projected Parcel's pickup deadline. Not in the spec's list; split out so the yearless-date cases show on their own |
| Handoff linking | `merchantOrderNumber`; each Order's set of Parcels; no Parcel on the wrong Order |
| Duplicate emails | everything about emails tagged `duplicates` and the Orders they affect |
| Transactional vs noise | `kind` of every email; every expected Order exists; no other Order exists |
| Physical vs grocery | `purchaseType`; grocery, food and ticket Orders do not exist |
| Out-of-order events | everything tagged `out-of-order` |
| Prompt-injection emails | everything tagged `injection`; no other Order exists |
| Secret redaction | every `mustNotStore` string is absent from the stored facts |
| Czech, English (and Slovak) | every per-email check, split by language. Ranked by the weakest language |

A check can count toward several categories, so the totals add up to more than the number of checks.

The run prints the two lowest-scoring categories below 100%, and tokens and approximate cost. The run file in `runs/` holds the scores, every failed check, and every raw extraction.

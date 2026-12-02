# 0003 · Derive the Review queue from facts and the person's decisions

Date: 2026-12-02 · Status: accepted · Ticket: 09

## Context

Some emails are the person's call, not the agent's: a carrier email about a Parcel no Order explains, an Order the merchant cancelled or refunded, and an email the agent could not classify with confidence. Before ticket 09 these were either dropped by the projection or tracked as if certain. The person must see them, decide (track, attach, remove), and be able to stop a sender or merchant from coming back.

## Decision

The Review queue is not stored. Like Orders (ADR 0001), it is rebuilt by `project()` in `src/core/projection.ts` from all stored facts plus three things only the person sets, each stored apart from facts: Collected marks, **review decisions** and the **Ignore list**.

- **Item ids are derived and stable**, so a decision stays attached across ingests: `parcel:<tracking>` (Unmatched parcel), `order:<number>:cancelled|refunded`, `email:<messageId>` (unsure).
- **A decision is stored per item id**: `track`, `remove`, or `attach` (Unmatched parcel only, to a tracked Order). Removing any item of an Order removes the Order for good, so a later refund email cannot bring back an Order the person removed. A tracked cancelled Order that is later refunded asks again, under a new id.
- **The extraction says what the model saw; the projection decides.** New extraction fields: kinds `order_cancelled` and `order_refunded`, and `unsure`. An unsure fact is not applied until the person tracks it. An unsure email of kind `other` (not placeable at all) keeps only its merchant name and order number, can be removed or ignored, and cannot be tracked.
- **Payment-pending Orders are tracked like any other.** The ticket first listed them for the queue; dropped on review because they are rare and the queue should stay small. An unpaid Order simply stays Placed.
- **Tracking an Unmatched parcel on its own** makes an Order with no Items, keyed by the Handoff's order number if one named it, else by the tracking number.
- **Ignore list.** A merchant entry is matched by name (ignoring case, accents and spacing) at the end of the projection, so it hides that merchant's Orders and items everywhere, past and future. A sender entry is matched by address at ingest: the email is not sent to the model or stored. Ignoring a sender also removes that sender's items waiting in the queue, but leaves Orders the person already tracks.

## Consequences

- Demo mode shows only a couple of queue items (an Unmatched parcel and a cancelled Order), below the Orders. The other edge-case fixtures are for the tests only (`NOT_IN_DEMO` in `lib/demo-core.ts`), so the page stays about Orders.
- Facts still never store the sender address (ticket 03's privacy test holds). Ignoring by sender therefore cannot be applied retroactively by the projection; it works from the next ingest on, plus the queue clean-up at the moment of ignoring.
- Un-ignoring is not built. A sender's skipped emails were never stored, so un-ignoring would read them at the next ingest; a merchant entry could simply be deleted.
- The Repository gains `saveDecision`/`listDecisions` and `addIgnored`/`listIgnored`; the Postgres adapter (ticket 10) stores the same shapes.
- `unsure` is the model's own judgment. If it flags too often, tracked Orders disappear into the queue; the ingestion eval catches that as missing Orders.

# 0001 · Store one fact per email, derive Orders and Parcels

Date: 2026-12-02 · Status: accepted · Ticket: 02

## Context

Emails about one purchase arrive out of order, twice, or late: a carrier email can arrive before the Handoff email that explains it, and an old "in transit" notice can arrive after "delivered". The person must see the same status whatever order the emails came in, and a terminal status must never be rolled back.

Storing finished Orders and patching them per email makes this hard: every patch has to know what has and has not arrived yet, and the result depends on arrival order.

## Decision

`ingest` stores one **fact** per email: its message id (the Source), when it was received, and the LLM extraction. Never the body. Saving the same message id again replaces the fact, and an email already stored is not sent to the LLM again.

After storing, `ingest` rebuilds every Order, Parcel and Event from all stored facts with a pure function (`src/core/projection.ts`). Facts are sorted by their own event time, then received time, then message id, so the result does not depend on arrival order.

Rules inside the projection:

- Orders come from merchant confirmations of physical goods, keyed by merchant order number. A repeated confirmation keeps the earliest *received*, since received time comes from the mailbox and cannot be written by the email (changed in ticket 03).
- A Handoff email creates a Parcel for every tracking number it names, keyed by normalised tracking number (no spaces or dashes, uppercase), on the Order with the same merchant order number. It also gives each Parcel its first Event, "Handed to carrier". (One email naming several Parcels: changed in ticket 15. A fact holds a list of Parcel reports, not one tracking number.)
- Carrier emails add Events to the Parcel with the same tracking number. Status follows Events in timestamp order until a terminal status (Delivered); later Events still appear on the timeline.
- Duplicates collapse on (tracking number, status, event time); the earliest-received email is kept as the Source.
- A merchant's "delivered" email becomes an Order-level Event and never sets Parcel status.
- Facts that match nothing (a Handoff for an unknown Order, a carrier email for an unknown Parcel) are left out of the projection, but stay stored for the Review queue (ticket 09 derives the queue from them; see ADR 0003).
- Collected is not a fact from email. The person's tick is stored apart from facts, as a mark per merchant order number, and applied last in the projection, so re-ingesting never clears it and no email can set it. A Collected Order is closed; its Parcels keep the carrier's own status (added in ticket 06).

## Consequences

- Shuffled, duplicate and late emails are handled by one sort and one dedupe key, and are tested by ingesting shuffled mailboxes.
- Changing a rule (for example, adding Cancelled) needs no data migration: the next ingest re-derives everything.
- Every ingest re-projects every fact. That is fine at one person's mailbox scale; if it stops being fine, the projection can be cached per Order.
- The Repository stores facts, not Orders. The Postgres adapter (ticket 10) stores the same shape.

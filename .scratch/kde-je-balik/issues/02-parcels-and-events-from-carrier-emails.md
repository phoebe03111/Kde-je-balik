# 02: Parcels and Events from carrier emails

**What to build:** After an Order exists, its Handoff email creates a Parcel linked to that Order, and later carrier emails (Czech or English) add Events that drive the Parcel's status. The person sees one story per purchase, with an ordered timeline, and a late or duplicate email never makes the status wrong.

**Blocked by:** 01 (walking skeleton)

**Status:** resolved (0a169c5, 2026-12-02)

- [x] A Handoff email links a Parcel (carrier + normalised tracking number) to its Order by merchant order number
- [x] An Order shipped in parts has several Parcels, each with its own status
- [x] Carrier emails set physical status: Handed to carrier, In transit, Ready for pickup (with deadline), Out for delivery, Delivered, Exception; estimated delivery is captured when present
- [x] A merchant's own "delivered" email is recorded but does not set Delivered
- [x] Events are ordered by their own timestamps, not arrival order; ingesting the same emails in a shuffled order yields the same final state
- [x] A duplicate email does not create a second Event
- [x] Terminal states (Delivered, Cancelled, Refunded; Collected later) are never regressed by a later email (Delivered done; no email produces Cancelled or Refunded yet)
- [x] Every Event carries its Source
- [x] Covered by deterministic tests through `ingest` only

## Comments

**2026-12-02 · design notes from the 01 session (a suggestion, not a decision):**

- **Store facts, derive state.** Shuffled order, duplicates and late emails are all easiest if `ingest` stores one fact per email (message id, received time, the extraction, never the body) and then rebuilds every Order and Parcel from all stored facts, sorted by each fact's own event time. Storing finished Orders and patching them per email makes "shuffled order gives the same final state" hard, because a carrier email can arrive before its Handoff email. If this approach is taken, it is a good ADR candidate.
- **Extraction grows**, still one schema shared by the live and recorded LLM clients: a kind (order confirmation / Handoff / carrier update / merchant "delivered" / other), carrier, tracking number, parcel status, the event's own timestamp, estimated delivery, pickup deadline. The two existing recordings need the new fields.
- **Link by normalised tracking number**: strip spaces and dashes, uppercase. The Handoff email maps tracking number to merchant order number. A carrier update whose tracking number matches no Parcel is an Unmatched parcel: ticket 09 queues it; in 02 it can simply be left out.
- **Status rules**: the Handoff email gives a "Handed to carrier" Event; carrier Events then set status in timestamp order; once Delivered, no later Event changes status but it still appears on the timeline. Duplicates collapse on (tracking number, status, event time). A merchant "delivered" email becomes an Order-level Event that never sets Parcel status.
- **Open question for review**: Order status. Keep it merchant-level (Placed now; Cancelled/Refunded later) with each Parcel carrying its own status, or derive one Order status from its Parcels? The page in ticket 06 will need a single status to show.
- **Fixtures**: Czech-first carrier emails (e.g. Zásilkovna, PPL), a Handoff email that writes the tracking number with spaces, a duplicate notification under a different message id, a carrier email that arrives after a later event, and a second Handoff for a split shipment. Keep `.example` sender domains and no real personal content.

**2026-12-02 · implementation:**

- Took the "store facts, derive state" approach; recorded as `docs/adr/0001-store-facts-derive-state.md`. `Repository` now stores facts (`saveFact`/`listFacts`) and `src/core/projection.ts` rebuilds Orders, Parcels and Events on every ingest. An email already stored is not sent to the LLM again.
- Extraction gained `kind` values `handoff`, `carrier_update`, `merchant_delivered`, plus `carrier`, `trackingNumber`, `parcelStatus`, `eventAt`, `estimatedDelivery`, `pickupDeadline`. The two existing recordings have the new fields as null.
- Order status stays merchant-level (`Placed`); each Parcel carries its own status. The open question of one derived status for the page is left for ticket 06.
- Unmatched Handoffs and carrier emails are stored as facts but left out of the projection, ready for ticket 09.
- 13 new synthetic fixtures (Zásilkovna split shipment, PPL with a late in-transit email, a resent notification, an Exception after Delivered, a merchant "delivered" email, an unmatched parcel). Tests: `test/parcels.test.ts`.

**2026-12-02 · check against one real order chain (no real content copied):**

- Confirmed: the Handoff carries both the order number and the tracking number; carrier emails carry only the merchant name and the tracking number. A real merchant "delivered" mail arrived about an hour after the carrier's ready-for-pickup mail and says "delivered" while the carrier only reported "ready for pickup". The mailbox cannot show whether the parcel was collected by then (the carrier sends no "collected" email), so the "does not set Delivered" criterion matters in practice.
- The real Handoff email does not name the carrier. The current code fills the carrier from the first carrier email (`carrier ??=`), which is enough; reading it from the confirmation's shipping-method line is optional.
- The same tracking number appears compact in the Handoff and spaced in carrier emails; normalisation already covers this. Tracking links carry a third form without the leading letter; the extraction should read the number from the text, not from a link (eval case in 04).

# 02: Parcels and Events from carrier emails

**What to build:** After an Order exists, its Handoff email creates a Parcel linked to that Order, and later carrier emails (Czech or English) add Events that drive the Parcel's status. The person sees one story per purchase, with an ordered timeline, and a late or duplicate email never makes the status wrong.

**Blocked by:** 01 (walking skeleton)

**Status:** ready-for-agent

- [ ] A Handoff email links a Parcel (carrier + normalised tracking number) to its Order by merchant order number
- [ ] An Order shipped in parts has several Parcels, each with its own status
- [ ] Carrier emails set physical status: Handed to carrier, In transit, Ready for pickup (with deadline), Out for delivery, Delivered, Exception; estimated delivery is captured when present
- [ ] A merchant's own "delivered" email is recorded but does not set Delivered
- [ ] Events are ordered by their own timestamps, not arrival order; ingesting the same emails in a shuffled order yields the same final state
- [ ] A duplicate email does not create a second Event
- [ ] Terminal states (Delivered, Cancelled, Refunded; Collected later) are never regressed by a later email
- [ ] Every Event carries its Source
- [ ] Covered by deterministic tests through `ingest` only

## Comments

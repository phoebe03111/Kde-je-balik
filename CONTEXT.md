# Parcel tracking

Follows every confirmed order of physical goods from a person's email, from purchase to collection, and answers questions about them. It only reads; it never changes or sends anything.

## Language

### Orders and parcels

**Order**:
A merchant-confirmed purchase of physical goods. It has one or more Items and may have one or more Parcels.
_Avoid_: Purchase, transaction

**Item**:
A product line in an Order. The "product" view a person asks about is derived from Order, Parcel and Events.
_Avoid_: Product, SKU

**Parcel**:
One carrier shipment with its own carrier tracking number. It belongs to an Order.
_Avoid_: Package, shipment, delivery

**Event**:
A dated status change about an Order or a Parcel, taken from exactly one email.
_Avoid_: Update, notification

**Handoff email**:
The merchant email saying the Order was given to the carrier. It is the only email carrying both the merchant order number and the carrier tracking number, so it links a Parcel to its Order. One Handoff email can name several Parcels.
_Avoid_: Shipping confirmation

**Source**:
The evidence behind an Event: the email it came from, shown to the person as an "open original email" link.
_Avoid_: Reference, citation

### Status

**Ready for pickup**:
The carrier reports the Parcel is at a pickup point. It carries a collection deadline.
_Avoid_: Arrived, waiting

**Collected**:
The person has the Order: taken from the pickup point, or delivered to them when no email says so. Only the person can set it; it is never inferred from email. The page shows Collected and Delivered alike as "Received" (the person has it), with a note saying who said so: the person, or the carrier.
_Avoid_: Picked up, delivered (Delivered is the carrier's own report)

**Cancelled by you**:
The person marked the Order cancelled: withdrawn, or cancelled before shipping, when no email says so or the agent missed it. Only the person can set it, and only on an open Order; it replaces a Collected mark. A merchant's own Cancelled or Refunded wins over it. The Q&A tells it apart from a merchant's cancellation.
_Avoid_: Withdrawn, returned

**Delivered**:
The carrier confirms delivery to the person's address. A merchant's own "delivered" email is not enough to set it.
_Avoid_: Arrived, completed

### Review and modes

**Review queue**:
Items waiting for the person to decide whether to track or remove them: cancelled or refunded orders, Unmatched parcels, and extractions the agent is unsure about. For a cancelled or refunded order the person can also say it was only partly cancelled or refunded (one item dropped, a discount): it is then tracked as usual. One email cannot tell partial from full, since it states an amount and not the order total.
_Avoid_: Inbox, exceptions

**Unmatched parcel**:
A Parcel the carrier emailed about for which no Order email was found.
_Avoid_: Orphan, unknown parcel

**Ignore list**:
Merchants and senders the person has chosen not to track, such as grocery and food delivery. Nothing from them is tracked or put in the Review queue.
_Avoid_: Blocklist, blacklist

**Demo mode**:
The public version, running only on invented emails. Its Sources open an in-app viewer instead of Gmail. Each visitor's marks and Review queue decisions are their own: every visitor starts from the full Demo.
_Avoid_: Sample mode

**Personal mode**:
The private version, reading the person's own mailbox read-only. Its Sources open the original email in Gmail.
_Avoid_: Real mode, production

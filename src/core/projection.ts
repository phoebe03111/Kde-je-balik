import type { CollectedMark, Fact, Order, OrderEvent, Parcel, ParcelEvent, ParcelStatus } from "./types";

/** Once a Parcel reaches one of these, no later Event changes its status. */
const TERMINAL_PARCEL_STATUSES: ReadonlySet<ParcelStatus> = new Set(["Delivered"]);

/** Strip spaces and dashes, uppercase: "z 482-1937" and "Z4821937" are the same Parcel. */
export function normaliseTrackingNumber(raw: string): string {
  return raw.replace(/[\s-]/g, "").toUpperCase();
}

/** When the fact happened: the email's own event time, else when it arrived. */
function factTime(fact: Fact): string {
  return fact.extraction.eventAt ?? fact.receivedAt;
}

/**
 * A total order over facts that does not depend on arrival order:
 * event time, then received time, then message id.
 */
function compareFacts(a: Fact, b: Fact): number {
  return (
    Date.parse(factTime(a)) - Date.parse(factTime(b)) ||
    Date.parse(a.receivedAt) - Date.parse(b.receivedAt) ||
    a.source.messageId.localeCompare(b.source.messageId)
  );
}

interface ParcelDraft {
  parcel: Parcel;
  orderNumber: string;
  eventKeys: Set<string>;
}

/**
 * Rebuild every Order, Parcel and Event from all stored facts, then apply the
 * person's Collected ticks. Pure: the same facts in any order give the same result. Facts that match nothing (a Handoff
 * for an unknown Order, a carrier update for an unknown Parcel) are left out;
 * ticket 09 turns them into Unmatched parcels.
 */
export function projectOrders(facts: Fact[], collected: CollectedMark[] = []): Order[] {
  const sorted = [...facts].sort(compareFacts);
  const orders = new Map<string, Order>();
  const orderEventKeys = new Set<string>();
  const parcels = new Map<string, ParcelDraft>();

  // 1. Orders from confirmations of physical goods. A repeated confirmation keeps the
  // earliest received: received time comes from the mailbox, not from the email's text.
  const byArrival = [...facts].sort(
    (a, b) =>
      Date.parse(a.receivedAt) - Date.parse(b.receivedAt) ||
      a.source.messageId.localeCompare(b.source.messageId),
  );
  for (const fact of byArrival) {
    const { kind, purchaseType, merchantName, merchantOrderNumber, orderedAt, items } = fact.extraction;
    if (kind !== "order_confirmation" || purchaseType !== "physical_goods") continue;
    if (!merchantName || !merchantOrderNumber) continue;
    if (orders.has(merchantOrderNumber)) continue;
    orders.set(merchantOrderNumber, {
      merchantName,
      merchantOrderNumber,
      status: "Placed",
      placedAt: orderedAt,
      // Facts stored before Items had an English name fall back to the name as written.
      items: items.map((item) => ({ ...item, nameEnglish: item.nameEnglish ?? item.name })),
      source: fact.source,
      parcels: [],
      events: [],
      collectedAt: null,
    });
  }

  // 2. Parcels from Handoff emails, linked to their Order by merchant order number.
  // One Handoff email can name several Parcels.
  for (const fact of sorted) {
    const { kind, merchantOrderNumber, parcels: reports } = fact.extraction;
    if (kind !== "handoff" || !merchantOrderNumber) continue;
    const order = orders.get(merchantOrderNumber);
    if (!order) continue;
    for (const { trackingNumber, carrier } of reports) {
      if (!trackingNumber) continue;
      const tracking = normaliseTrackingNumber(trackingNumber);
      if (parcels.has(tracking)) continue;
      const parcel: Parcel = {
        carrier,
        trackingNumber: tracking,
        status: "Handed to carrier",
        estimatedDelivery: null,
        pickupDeadline: null,
        events: [],
      };
      order.parcels.push(parcel);
      parcels.set(tracking, { parcel, orderNumber: merchantOrderNumber, eventKeys: new Set() });
    }
  }

  // 3. Events, applied in timestamp order.
  for (const fact of sorted) {
    const x = fact.extraction;
    const at = factTime(fact);

    if (x.kind === "merchant_delivered") {
      const order = x.merchantOrderNumber ? orders.get(x.merchantOrderNumber) : undefined;
      const key = `${x.merchantOrderNumber}|${Date.parse(at)}`;
      if (!order || orderEventKeys.has(key)) continue;
      orderEventKeys.add(key);
      const event: OrderEvent = { kind: "merchant_delivered", at, source: fact.source };
      order.events.push(event);
      continue;
    }

    if (x.kind !== "handoff" && x.kind !== "carrier_update") continue;
    for (const report of x.parcels) {
      if (!report.trackingNumber) continue;
      const draft = parcels.get(normaliseTrackingNumber(report.trackingNumber));
      if (!draft) continue;
      if (x.kind === "handoff" && x.merchantOrderNumber !== draft.orderNumber) continue;

      const status: ParcelStatus | null = x.kind === "handoff" ? "Handed to carrier" : report.status;
      if (!status) continue;

      // The same notification sent twice (under different message ids) is one Event.
      const key = `${status}|${Date.parse(at)}`;
      if (draft.eventKeys.has(key)) continue;
      draft.eventKeys.add(key);

      const { parcel } = draft;
      const event: ParcelEvent = { status, at, source: fact.source };
      parcel.events.push(event);
      parcel.carrier ??= report.carrier;

      // A terminal status is never regressed; later Events still show on the timeline.
      if (TERMINAL_PARCEL_STATUSES.has(parcel.status)) continue;
      parcel.status = status;
      if (report.estimatedDelivery) parcel.estimatedDelivery = report.estimatedDelivery;
      if (report.pickupDeadline) parcel.pickupDeadline = report.pickupDeadline;
    }
  }

  // 4. Collected comes only from the person, never from an email.
  for (const { merchantOrderNumber, at } of collected) {
    const order = orders.get(merchantOrderNumber);
    if (order) order.collectedAt = at;
  }

  return [...orders.values()];
}

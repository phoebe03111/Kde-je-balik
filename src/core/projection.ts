import type {
  CollectedMark,
  Fact,
  IgnoreEntry,
  Order,
  OrderEvent,
  Parcel,
  ParcelEvent,
  ParcelStatus,
  ReviewDecision,
  ReviewItem,
} from "./types";
import type { ParcelReport } from "./extraction";
import { resolveOrder, suggestOrder } from "./linking";

/** Once a Parcel reaches one of these, no later Event changes its status. */
const TERMINAL_PARCEL_STATUSES: ReadonlySet<ParcelStatus> = new Set(["Delivered"]);

/** The name an Order gets when the person tracks an Unmatched parcel whose emails name no merchant. */
export const UNKNOWN_MERCHANT = "Unknown merchant";

/** Strip spaces and dashes, uppercase: "z 482-1937" and "Z4821937" are the same Parcel. */
export function normaliseTrackingNumber(raw: string): string {
  return raw.replace(/[\s-]/g, "").toUpperCase();
}

/** Merchant names compare without case, accents or extra spaces: "Kosmetika Lípa" is "kosmetika lipa". */
export function merchantKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Review queue item ids. Stable across ingests, so a decision stays attached to its item. */
export const reviewItemId = {
  unsure: (messageId: string) => `email:${messageId}`,
  unmatched: (trackingNumber: string) => `parcel:${trackingNumber}`,
  order: (merchantOrderNumber: string, reason: "cancelled" | "refunded") =>
    `order:${merchantOrderNumber}:${reason}`,
};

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
  /** Linked by the person, not by a Handoff email: any Handoff naming it counts. */
  attached: boolean;
  eventKeys: Set<string>;
}

/** What the person has said, stored apart from email facts. */
export interface PersonInput {
  collected?: CollectedMark[];
  decisions?: ReviewDecision[];
  ignored?: IgnoreEntry[];
}

export interface Projection {
  /** Orders the page shows and Q&A answers about. */
  orders: Order[];
  /** Items waiting for the person's decision, newest first. */
  reviewQueue: ReviewItem[];
}

/**
 * Rebuild every Order, Parcel, Event and Review queue item from all stored
 * facts, then apply what the person decided. Pure: the same facts in any order
 * give the same result.
 *
 * Nothing is tracked or dropped silently when it is the person's call: an
 * unsure extraction, a Parcel no Order explains, and a cancelled or
 * refunded Order wait in the Review queue until the person tracks
 * or removes them. Anything from a merchant on the Ignore list is left out.
 */
export function project(facts: Fact[], person: PersonInput = {}): Projection {
  const decisions = new Map((person.decisions ?? []).map((d) => [d.itemId, d]));
  const ignoredMerchants = new Set(
    (person.ignored ?? []).filter((e) => e.kind === "merchant").map((e) => merchantKey(e.value)),
  );
  const isIgnored = (name: string | null) => name !== null && ignoredMerchants.has(merchantKey(name));
  const queue: ReviewItem[] = [];

  // 0. An extraction the agent is unsure about counts only once the person tracks it.
  // An email the person attached to an Order adds only a timeline entry: its extraction holds no order data.
  const applied: Fact[] = [];
  const linked: { fact: Fact; orderNumber: string }[] = [];
  for (const fact of facts) {
    if (!fact.extraction.unsure) {
      applied.push(fact);
      continue;
    }
    const id = reviewItemId.unsure(fact.source.messageId);
    const decision = decisions.get(id);
    if (decision?.action === "track") applied.push(fact);
    else if (decision?.action === "attach") linked.push({ fact, orderNumber: decision.merchantOrderNumber });
    else if (!decision) queue.push(unsureItem(id, fact));
  }

  const sorted = [...applied].sort(compareFacts);
  const orders = new Map<string, Order>();
  const orderEventKeys = new Set<string>();
  const parcels = new Map<string, ParcelDraft>();

  // 1. Orders from confirmations of physical goods. A repeated confirmation keeps the
  // earliest received: received time comes from the mailbox, not from the email's text.
  const byArrival = [...applied].sort(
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
      // The email's own order date, else the day the confirmation arrived: it is sent when the order is placed.
      placedAt: orderedAt ?? fact.receivedAt.slice(0, 10),
      // Facts stored before Items had an English name fall back to the name as written.
      items: items.map((item) => ({ ...item, nameEnglish: item.nameEnglish ?? item.name })),
      source: fact.source,
      parcels: [],
      events: [],
      collectedAt: null,
      cancelledByPersonAt: null,
    });
  }

  const addParcel = (order: Order, tracking: string, carrier: string | null, attached: boolean) => {
    const parcel: Parcel = {
      carrier,
      trackingNumber: tracking,
      status: "Handed to carrier",
      estimatedDelivery: null,
      pickupDeadline: null,
      events: [],
    };
    order.parcels.push(parcel);
    parcels.set(tracking, { parcel, orderNumber: order.merchantOrderNumber, attached, eventKeys: new Set() });
  };

  // 2. Parcels from Handoff emails, linked to their Order by merchant order number.
  // One Handoff email can name several Parcels.
  for (const fact of sorted) {
    const { kind, merchantOrderNumber, merchantName, parcels: reports } = fact.extraction;
    if (kind !== "handoff" || !merchantOrderNumber) continue;
    // The exact order number, or the same shop's number written short (ticket 22).
    const order = resolveOrder(orders, merchantOrderNumber, merchantName);
    if (!order) continue;
    for (const { trackingNumber, carrier } of reports) {
      if (!trackingNumber) continue;
      const tracking = normaliseTrackingNumber(trackingNumber);
      if (!parcels.has(tracking)) addParcel(order, tracking, carrier, false);
    }
  }

  // 2b. Parcels no Handoff email linked: the person attaches them to an Order or
  // tracks them on their own. The rest are Unmatched parcels (step 6).
  const unmatched = new Map<string, { fact: Fact; report: ParcelReport }[]>();
  for (const fact of sorted) {
    const { kind, parcels: reports } = fact.extraction;
    if (kind !== "handoff" && kind !== "carrier_update") continue;
    for (const report of reports) {
      if (!report.trackingNumber) continue;
      const tracking = normaliseTrackingNumber(report.trackingNumber);
      if (parcels.has(tracking)) continue;
      unmatched.set(tracking, [...(unmatched.get(tracking) ?? []), { fact, report }]);
    }
  }
  for (const [tracking, reports] of unmatched) {
    const decision = decisions.get(reviewItemId.unmatched(tracking));
    const carrier = reports.find((r) => r.report.carrier)?.report.carrier ?? null;
    if (decision?.action === "attach") {
      const order = orders.get(decision.merchantOrderNumber);
      if (order) addParcel(order, tracking, carrier, true);
    } else if (decision?.action === "track") {
      const handoff = reports.find((r) => r.fact.extraction.kind === "handoff" && r.fact.extraction.merchantOrderNumber);
      const number = handoff?.fact.extraction.merchantOrderNumber ?? tracking;
      let order = orders.get(number);
      if (!order) {
        order = {
          merchantName: reports.find((r) => r.fact.extraction.merchantName)?.fact.extraction.merchantName ?? UNKNOWN_MERCHANT,
          merchantOrderNumber: number,
          status: "Placed",
          placedAt: null,
          items: [],
          source: reports[0]!.fact.source,
          parcels: [],
          events: [],
          collectedAt: null,
          cancelledByPersonAt: null,
        };
        orders.set(number, order);
      }
      addParcel(order, tracking, carrier, true);
    }
    if (parcels.has(tracking)) unmatched.delete(tracking);
  }

  // 3. Events, applied in timestamp order.
  for (const fact of sorted) {
    const x = fact.extraction;
    const at = factTime(fact);

    if (x.kind === "merchant_delivered" || x.kind === "order_cancelled" || x.kind === "order_refunded") {
      const order = resolveOrder(orders, x.merchantOrderNumber, x.merchantName);
      const kind: OrderEvent["kind"] =
        x.kind === "merchant_delivered" ? "merchant_delivered" : x.kind === "order_cancelled" ? "cancelled" : "refunded";
      const key = `${kind}|${x.merchantOrderNumber}|${Date.parse(at)}`;
      if (!order || orderEventKeys.has(key)) continue;
      orderEventKeys.add(key);
      // The person said this cancellation or refund covers only part of the Order: it changes no status.
      if (kind !== "merchant_delivered" && decisions.get(reviewItemId.order(order.merchantOrderNumber, kind))?.action === "partial") {
        order.events.push({ kind: kind === "cancelled" ? "partly_cancelled" : "partly_refunded", at, source: fact.source });
        continue;
      }
      order.events.push({ kind, at, source: fact.source });
      // Refunded outranks Cancelled; a cancelled or refunded Order is never reopened by email.
      if (kind === "refunded") order.status = "Refunded";
      else if (kind === "cancelled" && order.status === "Placed") order.status = "Cancelled";
      continue;
    }

    if (x.kind !== "handoff" && x.kind !== "carrier_update") continue;
    for (const report of x.parcels) {
      if (!report.trackingNumber) continue;
      const draft = parcels.get(normaliseTrackingNumber(report.trackingNumber));
      if (!draft) continue;
      if (x.kind === "handoff" && !draft.attached && resolveOrder(orders, x.merchantOrderNumber, x.merchantName)?.merchantOrderNumber !== draft.orderNumber) {
        continue;
      }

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

  // 4. Collected and the person's own cancellation come only from the person, never from an email.
  // A person's cancellation is applied in step 5, after the Review queue check, so an email's Cancelled or Refunded wins.
  for (const { merchantOrderNumber, at, kind = "collected" } of person.collected ?? []) {
    const order = orders.get(merchantOrderNumber);
    if (!order) continue;
    if (kind === "cancelled") order.cancelledByPersonAt = at;
    else order.collectedAt = at;
  }

  // 4b. Emails the person attached to an Order: a timeline entry, no status change.
  for (const { fact, orderNumber } of linked) {
    const order = orders.get(orderNumber);
    if (!order) continue;
    order.events.push({ kind: "linked_email", at: factTime(fact), source: fact.source });
    order.events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }

  // 5. Orders the person has to decide on. Removing any of an Order's items
  // removes the Order for good, so a later email cannot bring it back.
  const shown: Order[] = [];
  for (const order of orders.values()) {
    if (isIgnored(order.merchantName)) continue;
    const number = order.merchantOrderNumber;
    const removed = [...decisions.values()].some(
      (d) => d.action === "remove" && d.itemId.startsWith(`order:${number}:`),
    );
    if (removed) continue;
    const reason = orderReviewReason(order);
    if (!reason) {
      if (order.cancelledByPersonAt) order.status = "Cancelled";
      shown.push(order);
      continue;
    }
    const id = reviewItemId.order(number, reason);
    if (decisions.get(id)?.action === "track") shown.push(order);
    else queue.push(orderItem(id, reason, order));
  }

  // Suggestions point only at Orders the person tracks: the ones an Unmatched parcel can be attached to.
  const tracked = new Map(shown.map((o) => [o.merchantOrderNumber, o]));

  // 6. Unmatched parcels: carrier or Handoff emails about a Parcel no Order explains.
  for (const [tracking, reports] of unmatched) {
    const id = reviewItemId.unmatched(tracking);
    if (decisions.get(id)?.action === "remove") continue;
    queue.push(unmatchedItem(id, tracking, reports, suggestOrder(tracked, applied, {
      carrier: reports.find((r) => r.report.carrier)?.report.carrier ?? null,
      merchantNames: reports.map((r) => r.fact.extraction.merchantName).filter((n): n is string => n !== null),
      firstAt: factTime(reports[0]!.fact),
    })));
  }

  return {
    orders: shown,
    reviewQueue: queue
      .filter((item) => !isIgnored(item.merchantName))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id)),
  };
}

/** Why an Order waits for the person, strongest first; null when it is simply tracked. */
function orderReviewReason(order: Order): OrderReason | null {
  if (order.status === "Refunded") return "refunded";
  if (order.status === "Cancelled") return "cancelled";
  return null;
}

type OrderReason = "cancelled" | "refunded";

function orderItem(id: string, reason: OrderReason, order: Order): ReviewItem {
  // The emails behind a cancellation or refund: the confirmation and every such notice.
  const news = order.events.filter((e) => e.kind === reason);
  const firstParcel = order.parcels[0];
  return {
    id,
    reason,
    kind: null,
    merchantName: order.merchantName,
    merchantOrderNumber: order.merchantOrderNumber,
    carrier: firstParcel?.carrier ?? null,
    trackingNumber: firstParcel?.trackingNumber ?? null,
    status: firstParcel?.status ?? null,
    items: order.items,
    sources: [order.source, ...news.map((e) => e.source)],
    at: news.at(-1)!.at,
    suggestedOrder: null,
  };
}

function unmatchedItem(
  id: string,
  tracking: string,
  reports: { fact: Fact; report: ParcelReport }[],
  suggestedOrder: ReviewItem["suggestedOrder"],
): ReviewItem {
  const withStatus = reports.filter((r) => r.report.status);
  return {
    id,
    reason: "unmatched_parcel",
    kind: null,
    merchantName: reports.find((r) => r.fact.extraction.merchantName)?.fact.extraction.merchantName ?? null,
    merchantOrderNumber: reports.find((r) => r.fact.extraction.merchantOrderNumber)?.fact.extraction.merchantOrderNumber ?? null,
    carrier: reports.find((r) => r.report.carrier)?.report.carrier ?? null,
    trackingNumber: tracking,
    status: withStatus.at(-1)?.report.status ?? null,
    items: [],
    sources: [...new Map(reports.map((r) => [r.fact.source.messageId, r.fact.source])).values()],
    at: factTime(reports.at(-1)!.fact),
    suggestedOrder,
  };
}

function unsureItem(id: string, fact: Fact): ReviewItem {
  const x = fact.extraction;
  const parcel = x.parcels[0];
  return {
    id,
    reason: "unsure",
    kind: x.kind,
    merchantName: x.merchantName,
    merchantOrderNumber: x.merchantOrderNumber,
    carrier: parcel?.carrier ?? null,
    trackingNumber: parcel?.trackingNumber ? normaliseTrackingNumber(parcel.trackingNumber) : null,
    status: parcel?.status ?? null,
    items: x.items.map((item) => ({ ...item, nameEnglish: item.nameEnglish ?? item.name })),
    sources: [fact.source],
    at: factTime(fact),
    suggestedOrder: null,
  };
}

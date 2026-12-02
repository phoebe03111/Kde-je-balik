import type { Extraction, PARCEL_STATUSES } from "./extraction.js";

/** One email as the mail source hands it to the core. The body is never stored. */
export interface MailMessage {
  id: string;
  from: string;
  subject: string;
  receivedAt: string;
  body: string;
}

/** The evidence behind a fact: the email it came from. */
export interface Source {
  messageId: string;
}

/**
 * What the core stores per email: its extraction and where it came from,
 * never the body. Orders, Parcels and Events are derived from all facts.
 */
export interface Fact {
  source: Source;
  receivedAt: string;
  extraction: Extraction;
}

export interface Item {
  name: string;
  quantity: number;
}

/** Merchant-level status. Cancelled and Refunded arrive with cancellation detection. */
export type OrderStatus = "Placed";

export type ParcelStatus = (typeof PARCEL_STATUSES)[number];

/** A dated status change about a Parcel, from exactly one email. */
export interface ParcelEvent {
  status: ParcelStatus;
  at: string;
  source: Source;
}

/** A dated Order-level Event. A merchant's "delivered" email never sets Parcel status. */
export interface OrderEvent {
  kind: "merchant_delivered";
  at: string;
  source: Source;
}

export interface Parcel {
  carrier: string | null;
  /** Normalised: no spaces or dashes, uppercase. */
  trackingNumber: string;
  status: ParcelStatus;
  estimatedDelivery: string | null;
  pickupDeadline: string | null;
  /** Ordered by each Event's own timestamp. */
  events: ParcelEvent[];
}

export interface Order {
  merchantName: string;
  merchantOrderNumber: string;
  status: OrderStatus;
  placedAt: string | null;
  items: Item[];
  source: Source;
  parcels: Parcel[];
  events: OrderEvent[];
}

// Adapters injected into the core.

export interface MailSource {
  list(): Promise<MailMessage[]>;
}

export interface LlmClient {
  extract(message: MailMessage): Promise<Extraction>;
}

export interface Repository {
  /** Store one fact per email; saving the same message id again replaces it. */
  saveFact(fact: Fact): Promise<void>;
  listFacts(): Promise<Fact[]>;
}

import type { Extraction, PARCEL_STATUSES } from "./extraction";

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
  /** As the merchant wrote it; used to match questions and to check against the Source. */
  name: string;
  /** The same name in English, for display. Brand names stay as written. */
  nameEnglish: string;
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
  /** When the person ticked the Order as Collected; null until then. Never set from email. */
  collectedAt: string | null;
}

/** The person ticked an Order as Collected. Stored apart from email facts. */
export interface CollectedMark {
  merchantOrderNumber: string;
  at: string | null;
}

// Adapters injected into the core.

export interface MailSource {
  list(): Promise<MailMessage[]>;
  /** One email by id, for showing a Source; null if the mail source does not have it. */
  get(id: string): Promise<MailMessage | null>;
}

export interface LlmClient {
  extract(message: MailMessage): Promise<Extraction>;
}

export interface Repository {
  /** Store one fact per email; saving the same message id again replaces it. */
  saveFact(fact: Fact): Promise<void>;
  listFacts(): Promise<Fact[]>;
  /** Store the person's Collected tick for an Order; `at: null` removes it. */
  setCollected(mark: CollectedMark): Promise<void>;
  listCollected(): Promise<CollectedMark[]>;
}

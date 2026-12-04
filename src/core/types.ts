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

/** Merchant-level status. Refunded outranks Cancelled; neither is ever undone by a later email. */
export type OrderStatus = "Placed" | "Cancelled" | "Refunded";

export type ParcelStatus = (typeof PARCEL_STATUSES)[number];

/** A dated status change about a Parcel, from exactly one email. */
export interface ParcelEvent {
  status: ParcelStatus;
  at: string;
  source: Source;
}

/** A dated Order-level Event. A merchant's "delivered" email never sets Parcel status. */
export interface OrderEvent {
  /**
   * `linked_email`: an email the agent set aside, which the person attached to this Order.
   * `partly_cancelled`, `partly_refunded`: a cancellation or refund the person said covers only part of the Order.
   */
  kind: "merchant_delivered" | "cancelled" | "refunded" | "partly_cancelled" | "partly_refunded" | "linked_email";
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
  /**
   * YYYY-MM-DD: the confirmation's own order date, else the day it arrived.
   * Null for an Order found only through its Parcel (no confirmation).
   */
  placedAt: string | null;
  items: Item[];
  source: Source;
  parcels: Parcel[];
  events: OrderEvent[];
  /** When the person ticked the Order as Collected; null until then. Never set from email. */
  collectedAt: string | null;
  /**
   * When the person marked the Order cancelled (withdrawn, cancelled before
   * shipping). Its status is then Cancelled, unless an email made it Cancelled
   * or Refunded first. Never set from email.
   */
  cancelledByPersonAt: string | null;
}

/** The person ticked an Order as Collected. Stored apart from email facts. */
/**
 * The person's own mark on an Order: `collected` (they have it) or `cancelled`
 * (they cancelled or withdrew it, ticket 20). One mark per Order; `at: null` removes it.
 */
export interface CollectedMark {
  merchantOrderNumber: string;
  at: string | null;
  /** Collected when left out. */
  kind?: "collected" | "cancelled";
}

/** Why an item waits in the Review queue for the person's decision. */
export type ReviewReason = "unmatched_parcel" | "cancelled" | "refunded" | "unsure";

/**
 * One item in the Review queue, derived from stored facts like everything else.
 * Its id is stable across ingests, so the person's decision stays attached to it.
 */
export interface ReviewItem {
  id: string;
  reason: ReviewReason;
  /** For an unsure item: what the agent guessed the email is. */
  kind: Extraction["kind"] | null;
  merchantName: string | null;
  merchantOrderNumber: string | null;
  carrier: string | null;
  /** Normalised. Set for an Unmatched parcel. */
  trackingNumber: string | null;
  /** The latest Parcel status the emails report, if any. */
  status: ParcelStatus | null;
  items: Item[];
  /** Every email behind the item, oldest first. */
  sources: Source[];
  /** When the latest of those emails says its news happened. */
  at: string;
  /**
   * For an Unmatched parcel: the tracked Order it most likely belongs to, and
   * why (ticket 22). Only a suggestion; the person attaches. Null otherwise.
   */
  suggestedOrder: { merchantOrderNumber: string; why: string[] } | null;
}

/**
 * Why a Review queue item was removed. The person picks one of REMOVE_REASONS,
 * or none (`not_mine`: really about an order or parcel, but someone else's,
 * such as one forwarded by a family member; `after_sales`: about an Order, but
 * nothing to track, such as a complaint or a discount for a damaged item;
 * `not_interested`: the person's own order, which they choose not to track). `misclassified` has its own
 * button: the agent set the email aside as not about an order, but it is, and
 * there is no tracked Order to attach it to. `ignored_sender` is set by the core when ignoring a sender removes
 * the sender's other waiting items. A fixed list, so nothing personal is typed in.
 */
export const REMOVE_REASONS = ["not_an_order", "not_mine", "after_sales", "duplicate", "not_interested"] as const;
export type RemoveReason = (typeof REMOVE_REASONS)[number] | "misclassified" | "ignored_sender";

/** What the person decided about a Review queue item. */
export type ReviewAction =
  | { action: "track" }
  /**
   * Only for a cancelled or refunded Order: the cancellation or refund covers only
   * part of it (one item dropped, a discount), so the Order is tracked as usual.
   * One email cannot tell, since it states an amount and not the order total.
   */
  | { action: "partial" }
  | { action: "remove"; reason?: RemoveReason }
  /**
   * It belongs to this tracked Order. For an Unmatched parcel, or for an email
   * the agent set aside (unsure, guessed `other`) that the person knows is about the Order.
   */
  | { action: "attach"; merchantOrderNumber: string };

export type ReviewDecision = ReviewAction & { itemId: string; at: string };

/** A sender address or a merchant name the person chose not to track. */
export interface IgnoreEntry {
  kind: "sender" | "merchant";
  /** A sender is a lowercase email address; a merchant is a name as the merchant writes it. */
  value: string;
}

// Adapters injected into the core.

export interface MailSource {
  /**
   * Ids of the emails the mail source offers, oldest first. Ids are cheap to
   * list; ingest fetches only emails it has not stored yet.
   */
  listIds(): Promise<string[]>;
  /** One email by id, for ingest and for showing a Source; null if the mail source does not have it. */
  get(id: string): Promise<MailMessage | null>;
}

export interface LlmClient {
  extract(message: MailMessage): Promise<Extraction>;
}

export interface Repository {
  /** Store one fact per email; saving the same message id again replaces it. */
  saveFact(fact: Fact): Promise<void>;
  listFacts(): Promise<Fact[]>;
  /** Store the person's mark on an Order (Collected, or cancelled by them), replacing any other; `at: null` removes it. */
  setCollected(mark: CollectedMark): Promise<void>;
  listCollected(): Promise<CollectedMark[]>;
  /** Store the person's decision on a Review queue item; a new decision on the same item replaces it. */
  saveDecision(decision: ReviewDecision): Promise<void>;
  listDecisions(): Promise<ReviewDecision[]>;
  /** Add to the Ignore list; adding an entry already there changes nothing. */
  addIgnored(entry: IgnoreEntry): Promise<void>;
  listIgnored(): Promise<IgnoreEntry[]>;
}

import type { Extraction, ParcelReport } from "./extraction";

/** More Parcel entries than this in one email are dropped. */
const MAX_PARCELS_PER_EMAIL = 20;

/**
 * The extraction comes from a model that read an untrusted email, so the core
 * does not trust it either. Before a fact is stored:
 * - emails out of scope keep only what says why they are out of scope;
 * - identifiers and dates must look like identifiers and dates;
 * - free text cannot carry links, secrets or long copied passages;
 * - an event cannot be dated after the email that reports it arrived;
 * - an unsure email goes to the Review queue; if the agent could not place it
 *   at all (kind "other"), only its merchant name and order number are kept.
 */
export function sanitiseExtraction(x: Extraction, receivedAt: string): Extraction {
  const empty: Extraction = {
    kind: "other",
    purchaseType: null,
    merchantName: null,
    merchantOrderNumber: null,
    orderedAt: null,
    items: [],
    parcels: [],
    eventAt: null,
    unsure: false,
  };

  // Noise is dropped; an email the agent could not place waits in the Review queue, named only.
  if (x.kind === "other") {
    return x.unsure
      ? {
          ...empty,
          merchantName: freeText(x.merchantName, 100),
          merchantOrderNumber: matching(x.merchantOrderNumber, ORDER_NUMBER),
          eventAt: eventTime(x.eventAt, receivedAt),
          unsure: true,
        }
      : empty;
  }

  const merchantName = freeText(x.merchantName, 100);

  if (x.kind === "order_confirmation" && x.purchaseType !== "physical_goods") {
    return { ...empty, kind: x.kind, purchaseType: x.purchaseType, merchantName };
  }

  return {
    kind: x.kind,
    purchaseType: x.kind === "order_confirmation" ? x.purchaseType : null,
    merchantName,
    merchantOrderNumber: matching(x.merchantOrderNumber, ORDER_NUMBER),
    orderedAt: date(x.orderedAt),
    items:
      x.kind === "order_confirmation"
        ? x.items.slice(0, 50).map((item) => ({
            name: freeText(item.name, 200) ?? "[removed]",
            nameEnglish: freeText(item.nameEnglish, 200) ?? freeText(item.name, 200) ?? "[removed]",
            quantity: item.quantity,
          }))
        : [],
    parcels:
      x.kind === "carrier_update" || x.kind === "handoff"
        ? x.parcels.slice(0, MAX_PARCELS_PER_EMAIL).map(sanitiseParcel)
        : [],
    eventAt: eventTime(x.eventAt, receivedAt),
    unsure: x.unsure,
  };
}

function sanitiseParcel(p: ParcelReport): ParcelReport {
  return {
    carrier: freeText(p.carrier, 50),
    trackingNumber: matching(p.trackingNumber, /^[A-Za-z0-9 -]{6,50}$/),
    status: p.status,
    estimatedDelivery: date(p.estimatedDelivery),
    pickupDeadline: date(p.pickupDeadline),
  };
}

const ORDER_NUMBER = /^[A-Za-z0-9#\-/_. ]{1,40}$/;
const LINK = /(?:https?:\/\/|www\.)\S/i;
/**
 * A secret keyword followed by a value, e.g. "PIN: 4821", "Kód pro vyzvednutí: 731 905",
 * "token=abc", "Heslo pro vydání zásilky je 4821".
 */
const SECRET = /(?:pin|kód|kod|code|heslo|password|token|otp)[^:=\n]{0,30}(?:[:=]|\sje\s|\sis\s)\s*\S/iu;

function freeText(value: string | null, maxLength: number): string | null {
  if (value === null) return null;
  const text = value.trim();
  if (!text || text.length > maxLength || LINK.test(text) || SECRET.test(text)) return null;
  return text;
}

function matching(value: string | null, pattern: RegExp): string | null {
  if (value === null) return null;
  const text = value.trim();
  return pattern.test(text) ? text : null;
}

function date(value: string | null): string | null {
  return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function eventTime(value: string | null, receivedAt: string): string | null {
  if (value === null) return null;
  const at = Date.parse(value);
  if (!Number.isFinite(at) || at > Date.parse(receivedAt)) return null;
  return value;
}

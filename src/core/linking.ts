/**
 * Linking Parcels to Orders when the emails do not match exactly (ticket 22).
 *
 * The first manual eval on a real mailbox found that 4 of 5 Unmatched parcels
 * belonged to a tracked Order. Two rules close part of that gap:
 *
 * - An order number written short: a Handoff names "336626" for the tracked
 *   Order "2025336626" of the same shop. Linked automatically, because the
 *   rule is narrow (same shop, digits only, at least 6 digits, one candidate).
 * - A Parcel with no order number at all: the core suggests the likeliest
 *   tracked Order (same shop, or a Handoff that named the same carrier without
 *   a tracking number, and the right dates). Only suggested: the person attaches.
 */
import type { Fact, Order } from "./types";

/** A shop's name for comparing: no case, accents, domain ending or punctuation. "Alza.cz CZLC4" is "alza czlc4". */
export function shopKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\.(cz|sk|com|eu|de|at|pl|hu|net|shop)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Words that say what kind of business a name is, not which one: a shop name
 * made only of these ("shop", "e shop", "s r o") names no shop on its own.
 */
const GENERIC_SHOP_WORDS = new Set(
  "shop eshop e store obchod prodejna group online market s r o sro a as spol gmbh ltd inc".split(" "),
);

/** `short` is the last whole words of `long`, and says more than what kind of business it is. */
function brandAtEnd(long: string, short: string): boolean {
  return long.endsWith(` ${short}`) && !short.split(" ").every((w) => GENERIC_SHOP_WORDS.has(w));
}

/**
 * The same shop: equal keys; one is the other followed by more words ("alza
 * czlc4" is "alza", "kulina group a s" is "kulina"); or one is the other's
 * last words, its brand after a description ("kuchynske potreby rondo" is
 * "rondo", ticket 26).
 */
export function sameShop(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const [x, y] = [shopKey(a), shopKey(b)];
  if (!x || !y) return false;
  return x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `) || brandAtEnd(x, y) || brandAtEnd(y, x);
}

/** A carrier's family: its first word, so "DHL Freight" is "dhl". Packeta is Zásilkovna. */
export function carrierFamily(carrier: string | null): string | null {
  if (!carrier) return null;
  const first = shopKey(carrier).split(" ")[0] ?? "";
  if (first === "packeta") return "zasilkovna";
  return first || null;
}

const MIN_SUFFIX_DIGITS = 6;

/** "336626" and "2025336626": both digits, the shorter one at least 6 digits and the end of the longer. */
function sameNumberWrittenShort(a: string, b: string): boolean {
  if (a === b || !/^\d+$/.test(a) || !/^\d+$/.test(b)) return false;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.length >= MIN_SUFFIX_DIGITS && long.endsWith(short);
}

/**
 * The tracked Order an email's order number means: the exact number, else the
 * one Order from the same shop whose number is the same written short (or
 * long). None when nothing or more than one fits.
 */
export function resolveOrder(
  orders: Map<string, Order>,
  number: string | null,
  merchantName: string | null,
): Order | undefined {
  if (!number) return undefined;
  const exact = orders.get(number);
  if (exact) return exact;
  const fits = [...orders.values()].filter(
    (o) => sameShop(o.merchantName, merchantName) && sameNumberWrittenShort(o.merchantOrderNumber, number),
  );
  return fits.length === 1 ? fits[0] : undefined;
}

export interface Suggestion {
  merchantOrderNumber: string;
  /** Why, in a few words for the page: "same shop", "same carrier". */
  why: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** A Parcel's first news must come from a day before the order to this many days after. */
const MAX_DAYS_AFTER_ORDER = 30;

/**
 * The tracked Order an Unmatched parcel most likely belongs to, or null.
 *
 * A candidate needs the same shop (from any email about the Parcel) or a
 * Handoff email of its own that named the same carrier family without a
 * tracking number; and the Parcel's first news within the order's dates.
 * The best score wins (same shop 2, same carrier 2, Order still without a
 * Parcel 1), and only when no other candidate has the same score.
 */
export function suggestOrder(
  orders: Map<string, Order>,
  facts: Fact[],
  parcel: { carrier: string | null; merchantNames: string[]; firstAt: string },
): Suggestion | null {
  const family = carrierFamily(parcel.carrier);
  const first = Date.parse(parcel.firstAt);
  const scored: { order: Order; score: number; why: string[] }[] = [];

  for (const order of orders.values()) {
    if (order.placedAt) {
      const placed = Date.parse(order.placedAt);
      if (first < placed - DAY_MS || first > placed + MAX_DAYS_AFTER_ORDER * DAY_MS) continue;
    }
    const why: string[] = [];
    let score = 0;
    if (parcel.merchantNames.some((name) => sameShop(name, order.merchantName))) {
      score += 2;
      why.push("same shop");
    }
    const handoffNamedCarrier =
      family !== null &&
      facts.some(
        (f) =>
          f.extraction.kind === "handoff" &&
          resolveOrder(orders, f.extraction.merchantOrderNumber, f.extraction.merchantName) === order &&
          f.extraction.parcels.some((p) => !p.trackingNumber && carrierFamily(p.carrier) === family),
      );
    if (handoffNamedCarrier) {
      score += 2;
      why.push("its shipping email names the same carrier");
    }
    if (score === 0) continue;
    if (order.parcels.length === 0) {
      score += 1;
      why.push("no parcel yet");
    }
    scored.push({ order, score, why });
  }

  scored.sort((a, b) => b.score - a.score);
  const [best, next] = scored;
  if (!best || (next && next.score === best.score)) return null;
  return { merchantOrderNumber: best.order.merchantOrderNumber, why: best.why };
}

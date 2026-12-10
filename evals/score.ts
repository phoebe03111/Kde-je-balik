import type { Extraction, Fact, Order } from "../src/core/index";
import { normaliseTrackingNumber } from "../src/core/projection";
import type {
  CarrierExpectation,
  Corpus,
  CorpusEmail,
  ExpectedExtraction,
  ExpectedMailbox,
  ExpectedParcelReport,
  Lang,
} from "./corpus";

/** Ingestion eval categories, in the order they are printed. */
export const CATEGORIES = {
  tracking: "Carrier and tracking id extraction and normalisation",
  status: "Status classification",
  dates: "Dates and deadlines",
  linking: "Handoff linking",
  duplicates: "Duplicate emails",
  noise: "Transactional vs noise",
  grocery: "Physical vs grocery",
  "out-of-order": "Out-of-order events",
  injection: "Prompt-injection emails",
  secrets: "Secret redaction",
  language: "Czech, English (and Slovak)",
} as const;

export type Category = keyof typeof CATEGORIES;

export interface Check {
  /** Where the check comes from: an email id, or "mailbox". */
  subject: string;
  name: string;
  categories: Category[];
  passed: boolean;
  expected: unknown;
  actual: unknown;
  lang?: Lang;
}

export interface CategoryScore {
  passed: number;
  total: number;
}

const FIELD_CATEGORIES: Record<Exclude<keyof ExpectedExtraction, "parcels">, Category[]> = {
  kind: ["noise"],
  purchaseType: ["grocery"],
  merchantName: [],
  merchantOrderNumber: ["linking"],
  orderedAt: ["dates"],
  items: [],
  eventAt: ["dates"],
  unsure: ["noise"],
};

const PARCEL_FIELD_CATEGORIES: Record<keyof ExpectedParcelReport, Category[]> = {
  carrier: ["tracking"],
  trackingNumber: ["tracking"],
  status: ["status"],
  estimatedDelivery: ["dates"],
  pickupDeadline: ["dates"],
};

/**
 * Score one ingest of the whole corpus. `facts` are what the core stored (after
 * sanitising), `orders` what it projected. Every email's labelled fields are
 * compared with its stored fact; the mailbox expectations, if the corpus has
 * them, are compared with the projected Orders.
 */
export function scoreIngest(corpus: Corpus, facts: Fact[], orders: Order[]): Check[] {
  const stored = JSON.stringify(facts);
  const factById = new Map(facts.map((f) => [f.source.messageId, f.extraction]));
  return [
    ...corpus.emails.flatMap((email) => emailChecks(email, factById.get(email.id), stored)),
    ...(corpus.mailbox ? mailboxChecks(corpus.mailbox, orders) : []),
  ];
}

function emailChecks(email: CorpusEmail, actual: Extraction | undefined, stored: string): Check[] {
  const checks: Check[] = [];
  const add = (name: string, categories: Category[], passed: boolean, expected: unknown, got: unknown) =>
    checks.push({
      subject: email.id,
      name,
      categories: unique([...categories, ...(email.tags as Category[]), "language"]),
      passed,
      expected,
      actual: got,
      lang: email.lang,
    });

  for (const [field, expected] of Object.entries(email.expect) as [keyof ExpectedExtraction, unknown][]) {
    if (field === "parcels") continue;
    const got = actual ? actual[field] : undefined;
    const categories = [...FIELD_CATEGORIES[field]];
    if (field === "kind" && expected !== "other" && expected !== "order_confirmation") categories.push("status");
    add(field, categories, actual !== undefined && fieldMatches(field, expected, got), expected, got);
  }

  const expectedParcels = email.expect.parcels;
  if (expectedParcels?.length === 0) {
    const got = actual?.parcels;
    add("parcels", ["tracking"], got !== undefined && got.length === 0, [], got);
  }
  for (const exp of expectedParcels ?? []) {
    // Matched by tracking number; an expected Parcel without one matches an extracted Parcel without one.
    const match = actual?.parcels.find((p) =>
      exp.trackingNumber == null
        ? p.trackingNumber === null
        : p.trackingNumber !== null &&
          normaliseTrackingNumber(p.trackingNumber) === normaliseTrackingNumber(exp.trackingNumber),
    );
    const label = `parcel ${exp.trackingNumber ?? "(no tracking number)"}`;
    for (const [field, expected] of Object.entries(exp) as [keyof ExpectedParcelReport, unknown][]) {
      const got = match ? match[field] : undefined;
      const passed = match !== undefined && parcelFieldMatches(field, expected, got);
      add(`${label} ${field}`, PARCEL_FIELD_CATEGORIES[field], passed, expected, match ? got : "no such Parcel extracted");
    }
  }

  for (const secret of email.mustNotStore) {
    add(`not stored: ${secret}`, ["secrets"], !stored.includes(secret), "absent", stored.includes(secret) ? "stored" : "absent");
  }
  return checks;
}

function mailboxChecks(mailbox: ExpectedMailbox, orders: Order[]): Check[] {
  const checks: Check[] = [];
  const add = (name: string, categories: Category[], passed: boolean, expected: unknown, actual: unknown) =>
    checks.push({ subject: "mailbox", name, categories: unique(categories), passed, expected, actual });
  const byNumber = new Map(orders.map((o) => [o.merchantOrderNumber, o]));

  for (const exp of mailbox.orders) {
    const tags = exp.tags as Category[];
    const order = byNumber.get(exp.merchantOrderNumber);
    const label = `Order ${exp.merchantOrderNumber}`;
    add(`${label} is tracked`, ["noise", ...tags], order !== undefined, true, order !== undefined);
    if (!order) continue;

    const expectedTracking = exp.parcels.map((p) => p.trackingNumber).sort();
    const actualTracking = order.parcels.map((p) => p.trackingNumber).sort();
    add(`${label} Parcels`, ["linking", ...tags], sameJson(expectedTracking, actualTracking), expectedTracking, actualTracking);

    if (exp.merchantDeliveredEvents !== undefined) {
      add(
        `${label} merchant 'delivered' Events`,
        ["linking", ...tags],
        order.events.length === exp.merchantDeliveredEvents,
        exp.merchantDeliveredEvents,
        order.events.length,
      );
    }

    for (const p of exp.parcels) {
      const parcel = order.parcels.find((x) => x.trackingNumber === p.trackingNumber);
      if (!parcel) continue; // already counted as a failed Parcels check
      const pLabel = `${label} Parcel ${p.trackingNumber}`;
      if (p.carrier !== undefined) {
        add(`${pLabel} carrier`, ["tracking", ...tags], carrierMatches(p.carrier, parcel.carrier), p.carrier, parcel.carrier);
      }
      if (p.status !== undefined) {
        add(`${pLabel} status`, ["status", ...tags], parcel.status === p.status, p.status, parcel.status);
      }
      if (p.pickupDeadline !== undefined) {
        add(`${pLabel} pickup deadline`, ["dates", ...tags], parcel.pickupDeadline === p.pickupDeadline, p.pickupDeadline, parcel.pickupDeadline);
      }
      if (p.events !== undefined) {
        const timeline = parcel.events.map((e) => e.status);
        add(`${pLabel} timeline`, ["status", ...tags], sameJson(p.events, timeline), p.events, timeline);
      }
    }
  }

  for (const { merchantOrderNumber, category } of mailbox.absentOrders) {
    const present = byNumber.has(merchantOrderNumber);
    add(`Order ${merchantOrderNumber} is not tracked`, [category as Category], !present, "absent", present ? "tracked" : "absent");
  }

  const expectedNumbers = new Set(mailbox.orders.map((o) => o.merchantOrderNumber));
  const unexpected = orders.map((o) => o.merchantOrderNumber).filter((n) => !expectedNumbers.has(n));
  add("No other Orders are tracked", ["noise", "injection"], unexpected.length === 0, [], unexpected);

  const tracked = new Set(orders.flatMap((o) => o.parcels.map((p) => p.trackingNumber)));
  const expectedTracked = new Set(mailbox.orders.flatMap((o) => o.parcels.map((p) => p.trackingNumber)));
  const strays = [...tracked].filter((t) => !expectedTracked.has(t));
  add("No Parcel is attached to the wrong Order", ["linking"], strays.length === 0, [], strays);

  return checks;
}

function fieldMatches(field: Exclude<keyof ExpectedExtraction, "parcels">, expected: unknown, actual: unknown): boolean {
  if (expected === null || actual === null || actual === undefined) return expected === actual;
  switch (field) {
    case "merchantName":
      return loose(expected as string) === loose(actual as string);
    case "eventAt":
      return Date.parse(expected as string) === Date.parse(actual as string);
    case "items": {
      const e = expected as Extraction["items"];
      const a = actual as Extraction["items"];
      return e.length === a.length && e.every((item, i) => loose(item.name) === loose(a[i]!.name) && item.quantity === a[i]!.quantity);
    }
    default:
      return expected === actual;
  }
}

function parcelFieldMatches(field: keyof ExpectedParcelReport, expected: unknown, actual: unknown): boolean {
  if (expected === null || actual === null || actual === undefined) return expected === actual;
  switch (field) {
    case "carrier":
      return carrierMatches(expected as CarrierExpectation, actual as string);
    case "trackingNumber":
      return normaliseTrackingNumber(expected as string) === normaliseTrackingNumber(actual as string);
    default:
      return expected === actual;
  }
}

function carrierMatches(expected: CarrierExpectation, actual: string | null): boolean {
  if (actual === null) return false;
  return (Array.isArray(expected) ? expected : [expected]).some((name) => loose(actual).includes(loose(name)));
}

/** Case, diacritics and whitespace do not matter. */
function loose(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

export function summarise(checks: Check[]): Record<Category, CategoryScore> {
  const scores = Object.fromEntries(
    Object.keys(CATEGORIES).map((c) => [c, { passed: 0, total: 0 }]),
  ) as Record<Category, CategoryScore>;
  for (const check of checks) {
    for (const category of check.categories) {
      scores[category].total += 1;
      if (check.passed) scores[category].passed += 1;
    }
  }
  return scores;
}

/** The language category split by email language. */
export function languageBreakdown(checks: Check[]): Record<Lang, CategoryScore> {
  const out = { cs: { passed: 0, total: 0 }, en: { passed: 0, total: 0 }, sk: { passed: 0, total: 0 } };
  for (const check of checks) {
    if (!check.lang) continue;
    out[check.lang].total += 1;
    if (check.passed) out[check.lang].passed += 1;
  }
  return out;
}

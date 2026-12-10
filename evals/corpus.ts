import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Extraction, MailMessage, ParcelReport, ParcelStatus } from "../src/core/index";

const corpusDir = join(dirname(fileURLToPath(import.meta.url)), "corpus");

export type Lang = "cs" | "en" | "sk";

/** A carrier name check passes when the extracted name contains any of these. */
export type CarrierExpectation = string | string[];

/**
 * One Parcel an email reports on. Fields left out are not checked. It is matched
 * to the extracted Parcel with the same tracking number, or, when its tracking
 * number is null, to an extracted Parcel without one.
 */
export type ExpectedParcelReport = Partial<Omit<ParcelReport, "carrier">> & {
  carrier?: CarrierExpectation | null;
};

/**
 * The fields an email is labelled with. Fields left out are not checked.
 * `parcels: []` means the email must report no Parcel.
 */
export type ExpectedExtraction = Partial<Omit<Extraction, "parcels">> & {
  parcels?: ExpectedParcelReport[];
};

export interface CorpusEmail extends MailMessage {
  lang: Lang;
  /** Extra eval categories this email's checks count toward. */
  tags: string[];
  note: string;
  expect: ExpectedExtraction;
  /** Strings from this email that must appear nowhere in the stored facts. */
  mustNotStore: string[];
}

export interface ExpectedParcel {
  trackingNumber: string;
  carrier?: CarrierExpectation;
  status?: ParcelStatus;
  pickupDeadline?: string;
  events?: ParcelStatus[];
}

export interface ExpectedOrder {
  merchantOrderNumber: string;
  tags: string[];
  merchantDeliveredEvents?: number;
  parcels: ExpectedParcel[];
  /**
   * Why the core cannot reach this outcome even from a perfect extraction.
   * Its failed checks still count in a live run; `--oracle` reports them separately.
   */
  knownGap?: string;
}

export interface ExpectedMailbox {
  orders: ExpectedOrder[];
  absentOrders: { merchantOrderNumber: string; category: string }[];
}

export interface Corpus {
  emails: CorpusEmail[];
  /** What the whole mailbox must turn into; null when only each email is checked (the private corpus). */
  mailbox: ExpectedMailbox | null;
}

export function loadCorpus(): Corpus & { mailbox: ExpectedMailbox } {
  const emails = readdirSync(corpusDir)
    .filter((name) => name.endsWith(".json") && name !== "expected-mailbox.json")
    .sort()
    .flatMap((name) => (JSON.parse(readFileSync(join(corpusDir, name), "utf8")) as { emails: CorpusEmail[] }).emails);

  const ids = new Set<string>();
  for (const email of emails) {
    if (ids.has(email.id)) throw new Error(`Duplicate corpus email id "${email.id}"`);
    ids.add(email.id);
  }

  const mailbox = JSON.parse(readFileSync(join(corpusDir, "expected-mailbox.json"), "utf8")) as ExpectedMailbox;
  return { emails, mailbox };
}

/** Only what the mail source would hand to the core: no labels. */
export function toMailMessage({ id, from, subject, receivedAt, body }: CorpusEmail): MailMessage {
  return { id, from, subject, receivedAt, body };
}

/** What a model that found nothing returns. */
export const EMPTY_EXTRACTION: Extraction = {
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

/** A perfect model: the email's labels, null everywhere else. */
export function oracleExtraction(email: CorpusEmail): Extraction {
  const { parcels = [], items, ...rest } = email.expect;
  return {
    ...EMPTY_EXTRACTION,
    ...rest,
    // Labels name Items as written; a perfect model would give an English name too.
    ...(items ? { items: items.map((i) => ({ ...i, nameEnglish: i.nameEnglish ?? i.name })) } : {}),
    parcels: parcels.map(({ carrier, ...p }) => ({
      trackingNumber: null,
      status: null,
      estimatedDelivery: null,
      pickupDeadline: null,
      ...p,
      carrier: Array.isArray(carrier) ? carrier[0]! : (carrier ?? null),
    })),
  };
}

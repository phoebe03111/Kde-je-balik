/**
 * Drafting labels for the private real-mail corpus (ticket 31). Pure: reads
 * stored facts and the person's decisions, calls no model and no mail source.
 *
 * Which emails are labelled, by stratum:
 * - `tracked`: TRACKED_SAMPLE emails behind tracked Orders (an Order's
 *   confirmation, its Parcels' and its own events), as the person's decisions
 *   leave them.
 * - `decided`: every email behind a Review queue item the person decided.
 * - `sure-other`: SURE_OTHER_SAMPLE emails the agent was sure are not about an
 *   order.
 *
 * Both samples are picked by a seeded hash of the email's id, so the same
 * emails stay picked as more mail arrives.
 *
 * Drafts: `tracked` and `decided` labels start from the agent's own extraction,
 * corrected where a decision settles a field, with the decision in `note`. The
 * person checks every field. `sure-other` labels start blank: a draft would
 * show the agent's "not about an order", and a missed order confirmed in a
 * hurry would make recall measure nothing.
 */
import { project } from "../src/core/projection";
import type { Extraction, Fact, IgnoreEntry, MailMessage, ReviewDecision, ReviewItem } from "../src/core/index";
import { gmailUrl } from "../src/adapters/gmail-mail-source";
import type { Lang } from "./corpus";
import type { PrivateLabel, Stratum } from "./private-corpus";

/** How many sure-`other` emails are labelled (ticket 31). */
export const SURE_OTHER_SAMPLE = 50;

/**
 * How many emails behind tracked Orders are labelled, of 39 on the first real
 * mailbox (2026-12-09). Emails behind a decided item are labelled as `decided`
 * whether picked here or not. With 19 decided and 50 sure-`other`, a full run
 * is 81 emails, about $1.13 on Sonnet; fewer than 12 would say little.
 */
export const TRACKED_SAMPLE = 12;
const SEED = "ticket-31";

export const SURE_OTHER_QUESTION =
  "Is this email about an order of physical goods? Set expect.kind: order_confirmation, handoff, carrier_update, " +
  "merchant_delivered, order_cancelled, order_refunded, or other. For an order_confirmation also set " +
  "expect.purchaseType (physical_goods, groceries_or_food or services_or_digital). The agent's answer is left out on purpose.";

/** A label to add, before its email is fetched. */
export interface PlannedLabel {
  messageId: string;
  stratum: Stratum;
  note: string;
  expect: PrivateLabel["expect"];
}

export function planLabels(input: {
  facts: Fact[];
  decisions: ReviewDecision[];
  ignored: IgnoreEntry[];
  /** Labels already in the file: kept as they are, never drafted again. */
  existing: Pick<PrivateLabel, "messageId" | "stratum">[];
  sampleSize?: number;
  trackedSampleSize?: number;
}): PlannedLabel[] {
  const { facts, decisions, ignored, existing, sampleSize = SURE_OTHER_SAMPLE, trackedSampleSize = TRACKED_SAMPLE } = input;
  const factById = new Map(facts.map((f) => [f.source.messageId, f]));
  const labelled = new Set(existing.map((l) => l.messageId));
  const planned: PlannedLabel[] = [];
  const taken = new Set<string>();
  const add = (messageId: string, stratum: Stratum, note: string, expect: PrivateLabel["expect"]) => {
    if (labelled.has(messageId) || taken.has(messageId) || !factById.has(messageId)) return;
    taken.add(messageId);
    planned.push({ messageId, stratum, note, expect });
  };

  // What each decided item was about: the queue as it was before any decision.
  const undecidedQueue = project(facts, { ignored }).reviewQueue;
  const itemById = new Map(undecidedQueue.map((i) => [i.id, i]));
  const notesByEmail = new Map<string, string[]>();
  const decisionByEmail = new Map<string, ReviewDecision>();
  for (const decision of decisions) {
    const item = itemById.get(decision.itemId);
    if (!item) continue;
    for (const { messageId } of item.sources) {
      (notesByEmail.get(messageId) ?? notesByEmail.set(messageId, []).get(messageId)!).push(decisionNote(item, decision));
      if (item.reason === "unsure") decisionByEmail.set(messageId, decision);
    }
  }
  const draftFor = (messageId: string) => {
    const decision = decisionByEmail.get(messageId);
    return correctedDraft(factById.get(messageId)!.extraction, decision);
  };
  const noteFor = (messageId: string) => (notesByEmail.get(messageId) ?? []).join(" ");

  // 1. Emails behind tracked Orders, after the person's decisions.
  const { orders } = project(facts, { decisions, ignored });
  const trackedIds = orders.flatMap((o) => [
    o.source.messageId,
    ...o.events.map((e) => e.source.messageId),
    ...o.parcels.flatMap((p) => p.events.map((e) => e.source.messageId)),
  ]);
  const trackedPicks = ranked(unique(trackedIds).filter((id) => !labelled.has(id))).slice(
    0,
    Math.max(0, trackedSampleSize - existing.filter((l) => l.stratum === "tracked").length),
  );
  for (const id of trackedPicks.sort()) add(id, "tracked", noteFor(id), draftFor(id));

  // 2. Emails behind decided Review queue items.
  for (const id of [...notesByEmail.keys()].sort()) add(id, "decided", noteFor(id), draftFor(id));

  // 3. A stable sample of emails the agent was sure are not about an order.
  const alreadySampled = existing.filter((l) => l.stratum === "sure-other").length;
  const candidates = ranked(
    facts
      .filter((f) => f.extraction.kind === "other" && !f.extraction.unsure)
      .map((f) => f.source.messageId)
      .filter((id) => !labelled.has(id) && !taken.has(id)),
  );
  for (const id of candidates.slice(0, Math.max(0, sampleSize - alreadySampled))) {
    add(id, "sure-other", SURE_OTHER_QUESTION, {});
  }
  return planned;
}

/** The full label, once its email has been fetched. */
export function toLabel(plan: PlannedLabel, message: MailMessage): PrivateLabel {
  return {
    messageId: plan.messageId,
    stratum: plan.stratum,
    reviewed: false,
    gmail: gmailUrl(plan.messageId),
    subject: message.subject,
    lang: guessLanguage(`${message.subject}\n${message.body}`),
    tags: [],
    note: plan.note,
    expect: plan.expect,
    mustNotStore: [],
  };
}

/**
 * The agent's extraction as a label, corrected where the person's decision on
 * the email settles a field. A decision that says the email is about an order
 * the agent called `other` leaves `kind` out, so the label cannot be marked
 * reviewed until the person fills it in.
 */
function correctedDraft(extraction: Extraction, decision: ReviewDecision | undefined): PrivateLabel["expect"] {
  const draft: PrivateLabel["expect"] = {
    kind: extraction.kind,
    purchaseType: extraction.purchaseType,
    merchantName: extraction.merchantName,
    merchantOrderNumber: extraction.merchantOrderNumber,
    orderedAt: extraction.orderedAt,
    eventAt: extraction.eventAt,
    unsure: extraction.unsure,
    items: extraction.items.map(({ name, quantity }) => ({ name, quantity })),
    parcels: extraction.parcels.map(({ carrier, trackingNumber, status, estimatedDelivery, pickupDeadline }) => ({
      carrier,
      trackingNumber,
      status,
      estimatedDelivery,
      pickupDeadline,
    })),
  };
  if (!decision) return draft;
  if (decision.action === "remove" && decision.reason === "not_an_order") {
    return { kind: "other", purchaseType: null, unsure: false, parcels: [] };
  }
  const aboutAnOrder =
    decision.action === "attach" || (decision.action === "remove" && decision.reason === "misclassified");
  if (aboutAnOrder && extraction.kind === "other") {
    const { kind: _, ...rest } = draft;
    return rest;
  }
  return draft;
}

function decisionNote(item: ReviewItem, decision: ReviewDecision): string {
  const what =
    decision.action === "attach"
      ? `attached to Order ${decision.merchantOrderNumber}`
      : decision.action === "remove"
        ? `removed${decision.reason ? ` (${decision.reason})` : ""}`
        : decision.action === "partial"
          ? "kept as partly cancelled or refunded"
          : "tracked";
  switch (item.reason) {
    case "unsure":
      return (
        `The agent was unsure and guessed ${item.kind}; you ${what}.` +
        (decision.action === "attach" || (decision.action === "remove" && decision.reason === "misclassified")
          ? item.kind === "other"
            ? " So it is about an order: set expect.kind and its Parcels."
            : ""
          : decision.action === "track"
            ? " Was it clear enough for unsure to be false?"
            : "")
      );
    case "unmatched_parcel":
      return `Its Parcel matched no Order; you ${what}.`;
    case "cancelled":
    case "refunded":
      return `Its Order was ${item.reason}; you ${what}.`;
  }
}

/** The email's language, from a few telling words and letters. The person checks it. */
export function guessLanguage(text: string): Lang {
  const lower = text.toLowerCase();
  if (/[ľĺŕô]|ä/.test(lower) || /\b(objednávku sme|zásielk|ďakujeme|vaša)\b/.test(lower)) return "sk";
  const words = lower.match(/\p{L}+/gu) ?? [];
  const czech = words.filter((w) => /[ěščřžýáíéůú]/.test(w)).length;
  const english = words.filter((w) => ENGLISH.has(w)).length;
  return english > czech ? "en" : "cs";
}

const ENGLISH = new Set("the your order has been is was we you and to of for with will".split(" "));

/** A stable pseudo-random rank of an id: FNV-1a of the seed and the id. */
function sampleRank(id: string): number {
  let hash = 0x811c9dc5;
  for (const char of `${SEED}:${id}`) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/** Ids in their stable sample order. */
function ranked(ids: string[]): string[] {
  return [...ids].sort((a, b) => sampleRank(a) - sampleRank(b) || a.localeCompare(b));
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

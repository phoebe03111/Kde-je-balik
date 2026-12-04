/**
 * The Review queue scorecard (ticket 17): what the person's decisions say
 * about the agent on a real mailbox. Counts only, so its output can be shared:
 * no subjects, bodies, merchant names, order or tracking numbers.
 *
 * Pure: it reads stored facts, decisions, the current Review queue and the
 * Ignore list, and calls no model and no mail source.
 */
import type { Fact, IgnoreEntry, ReviewDecision, ReviewItem, ReviewReason } from "../src/core/types";

/** What became of the items of one Review reason. Keys are outcomes, values counts. */
export type Outcomes = Record<string, number>;

export interface Scorecard {
  facts: number;
  /** Facts by the kind the agent gave them. */
  kinds: Record<string, number>;
  /**
   * Unsure emails by the kind the agent guessed, and what the person did:
   * `track`, `remove`, `remove:<reason>`, or `waiting`.
   */
  unsure: Record<string, Outcomes>;
  /** Unmatched parcels: `attach` means the core missed a link the person could see. */
  unmatchedParcels: Outcomes;
  cancelledOrRefunded: Outcomes;
  ignored: { senders: number; merchants: number };
  /**
   * Emails the agent was sure are not about an order. They never reach the
   * Review queue, so no decision can say whether they were right.
   */
  notReviewable: number;
}

type ItemKind = "unsure" | "unmatched" | "order" | "unknown";

/** The kind of item an id names (see `reviewItemId` in the projection). */
function itemKind(id: string): ItemKind {
  if (id.startsWith("email:")) return "unsure";
  if (id.startsWith("parcel:")) return "unmatched";
  if (id.startsWith("order:")) return "order";
  return "unknown";
}

function outcome(decision: ReviewDecision): string {
  if (decision.action === "remove" && decision.reason) return `remove:${decision.reason}`;
  return decision.action;
}

const add = (counts: Record<string, number>, key: string) => {
  counts[key] = (counts[key] ?? 0) + 1;
};

const QUEUE_GROUP: Record<ReviewReason, ItemKind> = {
  unsure: "unsure",
  unmatched_parcel: "unmatched",
  cancelled: "order",
  refunded: "order",
};

export function reviewScorecard(input: {
  facts: Fact[];
  decisions: ReviewDecision[];
  queue: ReviewItem[];
  ignored: IgnoreEntry[];
}): Scorecard {
  const factsById = new Map(input.facts.map((f) => [f.source.messageId, f]));
  const guessedKind = (itemId: string) => factsById.get(itemId.slice("email:".length))?.extraction.kind ?? "unknown";

  const card: Scorecard = {
    facts: input.facts.length,
    kinds: {},
    unsure: {},
    unmatchedParcels: {},
    cancelledOrRefunded: {},
    ignored: {
      senders: input.ignored.filter((e) => e.kind === "sender").length,
      merchants: input.ignored.filter((e) => e.kind === "merchant").length,
    },
    notReviewable: input.facts.filter((f) => f.extraction.kind === "other" && !f.extraction.unsure).length,
  };
  for (const f of input.facts) add(card.kinds, f.extraction.kind);

  const record = (group: ItemKind, itemId: string, result: string) => {
    if (group === "unsure") add((card.unsure[guessedKind(itemId)] ??= {}), result);
    else if (group === "unmatched") add(card.unmatchedParcels, result);
    else if (group === "order") add(card.cancelledOrRefunded, result);
  };
  for (const d of input.decisions) record(itemKind(d.itemId), d.itemId, outcome(d));
  for (const item of input.queue) record(QUEUE_GROUP[item.reason], item.id, "waiting");
  return card;
}

/** The scorecard as plain text lines, for the terminal. */
export function formatScorecard(card: Scorecard): string[] {
  const list = (counts: Record<string, number>) =>
    Object.keys(counts).length === 0
      ? "none"
      : Object.entries(counts)
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .map(([k, n]) => `${k} ${n}`)
          .join(" · ");
  const total = (counts: Record<string, number>) => Object.values(counts).reduce((s, n) => s + n, 0);
  /** The share of decided items whose outcome is one of `keys` (a key also matches its `key:reason` forms). */
  const share = (counts: Outcomes, label: string, keys: string[]) => {
    const decided = total(counts) - (counts.waiting ?? 0);
    if (decided === 0) return "";
    const n = Object.entries(counts)
      .filter(([k]) => keys.some((key) => k === key || k.startsWith(`${key}:`)))
      .reduce((s, [, v]) => s + v, 0);
    return ` (${label} ${Math.round((100 * n) / decided)}% of decided)`;
  };

  const lines = [`Facts: ${card.facts} · ${list(card.kinds)}`, "", "Unsure emails, by the kind the agent guessed:"];
  const guesses = Object.keys(card.unsure).sort();
  if (guesses.length === 0) lines.push("  none");
  for (const kind of guesses) {
    const counts = card.unsure[kind]!;
    // An email the agent called `other` cannot be tracked: the telling share is how often it was
    // about an order after all (attached to one, or marked as about an order not on the list).
    const telling =
      kind === "other" ? share(counts, "agent missed", ["attach", "remove:misclassified"]) : share(counts, "track", ["track"]);
    lines.push(`  ${kind}: ${list(counts)}${telling}`);
  }
  lines.push(
    "",
    `Unmatched parcels: ${list(card.unmatchedParcels)}${share(card.unmatchedParcels, "attach", ["attach"])}`,
    `Cancelled or refunded Orders: ${list(card.cancelledOrRefunded)}`,
    `Ignore list: ${card.ignored.senders} sender(s), ${card.ignored.merchants} merchant(s)`,
    "",
    `Not reviewable: ${card.notReviewable} email(s) the agent was sure are not about an order.`,
    "No decision covers them, so a missed order among them does not show here.",
  );
  return lines;
}

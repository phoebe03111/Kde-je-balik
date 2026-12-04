import { describe, expect, it } from "vitest";
import { formatScorecard, reviewScorecard } from "../evals/review-scorecard";
import type { Extraction, Fact, ReviewItem } from "../src/core/index";

function fact(messageId: string, kind: Extraction["kind"], unsure = false): Fact {
  return {
    source: { messageId },
    receivedAt: "2026-11-20T10:00:00Z",
    extraction: { kind, unsure } as Extraction,
  };
}

function waiting(id: string, reason: ReviewItem["reason"]): ReviewItem {
  return {
    id,
    reason,
    kind: null,
    merchantName: "Lampy Svit",
    merchantOrderNumber: "LS-88",
    carrier: null,
    trackingNumber: "Z999",
    status: null,
    items: [],
    sources: [],
    at: "2026-11-20T10:00:00Z",
    suggestedOrder: null,
  };
}

const facts = [
  fact("m1", "order_confirmation", true),
  fact("m2", "order_confirmation", true),
  fact("m3", "other", true),
  fact("m4", "other", true),
  fact("m5", "carrier_update"),
  fact("m6", "other"),
  fact("m7", "other"),
  fact("m8", "other", true),
  fact("m9", "other", true),
];

describe("Review queue scorecard", () => {
  const card = reviewScorecard({
    facts,
    decisions: [
      { itemId: "email:m1", action: "track", at: "t" },
      { itemId: "email:m2", action: "remove", reason: "duplicate", at: "t" },
      { itemId: "email:m3", action: "remove", reason: "misclassified", at: "t" },
      { itemId: "email:m8", action: "attach", merchantOrderNumber: "KL-1", at: "t" },
      { itemId: "email:m9", action: "remove", reason: "not_an_order", at: "t" },
      { itemId: "parcel:Z123", action: "attach", merchantOrderNumber: "KL-1", at: "t" },
      { itemId: "parcel:Z456", action: "remove", at: "t" },
      { itemId: "order:LS-88:refunded", action: "track", at: "t" },
    ],
    queue: [waiting("email:m4", "unsure"), waiting("parcel:Z999", "unmatched_parcel")],
    ignored: [
      { kind: "sender", value: "a@b.example" },
      { kind: "merchant", value: "Lampy Svit" },
      { kind: "merchant", value: "Zelený trh" },
    ],
  });

  it("counts each decision and waiting item under its Review reason", () => {
    expect(card).toEqual({
      facts: 9,
      kinds: { order_confirmation: 2, other: 6, carrier_update: 1 },
      unsure: {
        order_confirmation: { track: 1, "remove:duplicate": 1 },
        other: { "remove:misclassified": 1, attach: 1, "remove:not_an_order": 1, waiting: 1 },
      },
      unmatchedParcels: { attach: 1, remove: 1, waiting: 1 },
      cancelledOrRefunded: { track: 1 },
      ignored: { senders: 1, merchants: 2 },
      notReviewable: 2,
    });
  });

  it("prints counts and shares, never a name or a number from the mailbox", () => {
    const text = formatScorecard(card).join("\n");
    expect(text).toContain("order_confirmation: remove:duplicate 1 · track 1 (track 50% of decided)");
    expect(text).toContain("Unmatched parcels: attach 1 · remove 1 · waiting 1 (attach 50% of decided)");
    expect(text).toContain("other: attach 1 · remove:misclassified 1 · remove:not_an_order 1 · waiting 1 (agent missed 67% of decided)");
    expect(text).toContain("Not reviewable: 2 email(s)");
    for (const secret of ["Lampy Svit", "LS-88", "Z999", "Z123", "KL-1", "m1", "a@b.example"]) {
      expect(text).not.toContain(secret);
    }
  });
});

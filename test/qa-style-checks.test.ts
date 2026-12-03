import { describe, expect, it } from "vitest";
import { MAX_MESSAGE_WORDS, repeatedCardNumbers, wordCount } from "../evals/qa";
import type { OrderSummary } from "../src/core/index";

const card: OrderSummary = {
  merchantName: "Kosmetika Lípa",
  merchantOrderNumber: "KL-204871",
  items: ["Maska na vlasy"],
  status: "Ready for pickup",
  deadline: "2026-11-28",
  parcels: [
    { carrier: "Zásilkovna", trackingNumber: "Z4821937605", status: "Ready for pickup", estimatedDelivery: null, pickupDeadline: "2026-11-28" },
  ],
  source: { messageId: "m1" },
};

describe("Q&A style checks", () => {
  it("counts words separated by any whitespace", () => {
    expect(wordCount("Ready to collect\nuntil  Saturday.")).toBe(5);
    expect(wordCount("")).toBe(0);
  });

  it("keeps a three-sentence reply under the limit", () => {
    const reply =
      "Your hair mask is ready to collect at Zásilkovna until Saturday 28 November. The shampoo is still on its way. Nothing else needs doing.";
    expect(wordCount(reply)).toBeLessThanOrEqual(MAX_MESSAGE_WORDS);
  });

  it("finds a cited Order's order number and its tracking number, however it is spaced", () => {
    expect(repeatedCardNumbers("Order KL-204871 is ready (parcel Z 482 193 7605).", [card])).toEqual([
      "KL-204871",
      "Z4821937605",
    ]);
  });

  it("passes a reply that leaves the numbers to the card", () => {
    expect(repeatedCardNumbers("Your hair mask is ready to collect until Saturday.", [card])).toEqual([]);
  });

  it("ignores a number the person asked about when no card carries it", () => {
    expect(repeatedCardNumbers("I can't find order XY-12345 among your tracked orders.", [])).toEqual([]);
  });
});

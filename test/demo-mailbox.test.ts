import { describe, expect, it } from "vitest";
import { demoDeps } from "../lib/demo-deps";
import { createCore, summarise } from "../src/core/index";
import { InMemoryRepository } from "../src/adapters/in-memory-repository";

/**
 * Ticket 23: the Demo's extra emails show the Review queue features of
 * tickets 18, 19 and 22 to a visitor, and each one works through its steps.
 */
async function demo() {
  const core = createCore({ ...demoDeps(), repository: new InMemoryRepository() });
  await core.ingest();
  return core;
}

describe("the Demo mailbox's extra emails", () => {
  it("queue a Parcel with a suggested Order, a refund that was partial, and an email the agent set aside", async () => {
    const queue = await (await demo()).reviewQueue();

    expect(queue.find((i) => i.trackingNumber === "40312345678")).toMatchObject({
      reason: "unmatched_parcel",
      suggestedOrder: { merchantOrderNumber: "SV-50213", why: ["same shop", "its shipping email names the same carrier", "no parcel yet"] },
    });
    expect(queue.find((i) => i.merchantOrderNumber === "KT-77120" && i.reason === "refunded")).toBeDefined();
    expect(queue.find((i) => i.reason === "unsure" && i.sources[0]!.messageId === "cz-question-sport-kotva")).toMatchObject({ kind: "other" });
  });

  it("let a visitor attach the Parcel, link the email, and keep the partly refunded Order tracked", async () => {
    const core = await demo();
    const queue = await core.reviewQueue();
    const parcel = queue.find((i) => i.trackingNumber === "40312345678")!;
    const question = queue.find((i) => i.reason === "unsure" && i.sources[0]!.messageId === "cz-question-sport-kotva")!;
    const refund = queue.find((i) => i.reason === "refunded")!;

    await core.resolveReview(parcel.id, { action: "attach", merchantOrderNumber: "SV-50213" });
    await core.resolveReview(refund.id, { action: "partial" });
    await core.resolveReview(question.id, { action: "attach", merchantOrderNumber: "KT-77120" });

    const orders = await core.orders();
    const candles = orders.find((o) => o.merchantOrderNumber === "SV-50213")!;
    const sport = orders.find((o) => o.merchantOrderNumber === "KT-77120")!;
    expect(summarise(candles)).toMatchObject({ status: "Ready for pickup", deadline: "2026-12-02" });
    expect(sport.status).toBe("Placed");
    expect(sport.events.map((e) => e.kind)).toEqual(["linked_email", "partly_refunded"]);
    expect(sport.parcels.map((p) => p.trackingNumber)).toEqual(["Z7330412589"]);
  });
});

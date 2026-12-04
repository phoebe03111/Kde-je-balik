import { describe, expect, it } from "vitest";
import type { Order } from "../src/core/index";
import { readOnlyTools } from "../src/core/qa";

const order = (events: Order["events"]): Order => ({
  merchantName: "Lampy Svit",
  merchantOrderNumber: "LS-30917",
  status: "Placed",
  placedAt: "2026-11-20",
  items: [],
  parcels: [],
  events,
  source: { messageId: "m-confirm" },
  collectedAt: null,
  cancelledByPersonAt: null,
});

const view = async (o: Order) => {
  const list = readOnlyTools(async () => [o]).find((t) => t.name === "list_orders")!;
  const [result] = (await list.run({ which: "all" })) as { merchantSaysDelivered: boolean }[];
  return result!;
};

describe("Q&A tool view: merchantSaysDelivered", () => {
  it("is true only for the merchant's own delivery email", async () => {
    expect((await view(order([{ kind: "merchant_delivered", at: "2026-11-22T10:00:00Z", source: { messageId: "m1" } }]))).merchantSaysDelivered).toBe(true);
  });

  it("is false for a cancellation, a refund or an email the person linked (it was true for any Order event)", async () => {
    for (const kind of ["cancelled", "refunded", "linked_email"] as const) {
      expect((await view(order([{ kind, at: "2026-11-22T10:00:00Z", source: { messageId: "m1" } }]))).merchantSaysDelivered).toBe(false);
    }
  });
});

describe("Q&A tool view: cancelledBy", () => {
  it("is the merchant when an email cancelled the Order", async () => {
    const o = { ...order([{ kind: "cancelled", at: "2026-11-22T10:00:00Z", source: { messageId: "m1" } }]), status: "Cancelled" as const };
    expect(await view(o)).toMatchObject({ cancelledBy: "merchant" });
  });

  it("is null for an Order that is not cancelled", async () => {
    expect(await view(order([]))).toMatchObject({ cancelledBy: null });
  });
});


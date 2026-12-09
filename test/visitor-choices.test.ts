import { describe, expect, it } from "vitest";
import { demoDeps } from "../lib/demo-deps";
import { InMemoryRepository } from "../src/adapters/in-memory-repository";
import {
  decodeChoices,
  encodeChoices,
  NO_CHOICES,
  VisitorChoicesRepository,
  type VisitorChoices,
} from "../src/adapters/visitor-choices-repository";
import { createCore, type Repository } from "../src/core/index";

/**
 * Ticket 30: a Demo visitor's marks, Review queue decisions and Ignore list live
 * in a cookie in their browser. The shared database holds facts only.
 */

/** The Demo's facts, ingested once into a shared repository, as the deployed Demo has them. */
async function sharedDemo(): Promise<Repository> {
  const shared = new InMemoryRepository();
  await createCore({ ...demoDeps(), repository: shared }).ingest();
  return shared;
}

/** A visitor: a core over the shared facts with their own choices, and the cookie it would set. */
async function visitor(shared: Repository, cookie?: string) {
  const jar = { value: cookie };
  const repository = await VisitorChoicesRepository.open(shared, decodeChoices(cookie), (choices) => {
    jar.value = encodeChoices(choices);
  });
  return { core: createCore({ ...demoDeps(), repository }), jar };
}

describe("a Demo visitor's choices", () => {
  it("are their own: another visitor still sees the full Review queue", async () => {
    const shared = await sharedDemo();
    const first = await visitor(shared);
    for (const item of await first.core.reviewQueue()) {
      await first.core.resolveReview(item.id, { action: "remove", reason: "not_interested" });
    }
    await first.core.setCollected("SV-50213", true);

    expect(await first.core.reviewQueue()).toHaveLength(0);
    const second = await visitor(shared);
    expect(await second.core.reviewQueue()).toHaveLength(3);
    expect((await second.core.orders()).find((o) => o.merchantOrderNumber === "SV-50213")!.collectedAt).toBeNull();
    expect(await shared.listDecisions()).toEqual([]);
    expect(await shared.listCollected()).toEqual([]);
    expect(await shared.listIgnored()).toEqual([]);
  });

  it("come back from the cookie on the visitor's next request", async () => {
    const shared = await sharedDemo();
    const before = await visitor(shared);
    const [first] = await before.core.reviewQueue();
    await before.core.resolveReview(first!.id, { action: "remove", reason: "duplicate" });
    await before.core.setCancelled("SV-50213", true);
    await before.core.ignore((await before.core.reviewQueue())[0]!.id, "merchant");

    const after = await visitor(shared, before.jar.value);
    expect(await after.core.reviewQueue()).toEqual(await before.core.reviewQueue());
    expect(await after.core.orders()).toEqual(await before.core.orders());
    expect(await after.core.ignoreList()).toEqual(await before.core.ignoreList());
  });

  it("are what the Q&A tools see: an Order the visitor ticked Collected is not open", async () => {
    const shared = await sharedDemo();
    const { core } = await visitor(shared);
    const openBefore = (await core.qaTools().find((t) => t.name === "list_orders")!.run({ which: "open" })) as {
      merchantOrderNumber: string;
    }[];
    const ticked = openBefore[0]!.merchantOrderNumber;
    await core.setCollected(ticked, true);

    const openAfter = (await core.qaTools().find((t) => t.name === "list_orders")!.run({ which: "open" })) as {
      merchantOrderNumber: string;
    }[];
    expect(openAfter.map((o) => o.merchantOrderNumber)).not.toContain(ticked);
  });

  it("fit in one cookie when a visitor ticks every Order and decides every Review queue item", async () => {
    const shared = await sharedDemo();
    const { core, jar } = await visitor(shared);
    for (const order of await core.orders()) await core.setCollected(order.merchantOrderNumber, true);
    for (const item of await core.reviewQueue()) await core.resolveReview(item.id, { action: "remove", reason: "not_an_order" });
    for (const order of await core.orders()) await core.setCancelled(order.merchantOrderNumber, true);

    // Browsers keep at most 4096 bytes per cookie, name and attributes included.
    expect(jar.value!.length).toBeLessThan(3500);
    expect(decodeChoices(jar.value).collected.length).toBe((await core.orders()).length);
  });
});

describe("the choices cookie", () => {
  const choices: VisitorChoices = {
    collected: [{ merchantOrderNumber: "SV-50213", at: "2026-11-26T08:00:00.000Z", kind: "cancelled" }],
    decisions: [
      { itemId: "parcel:40312345678", action: "attach", merchantOrderNumber: "SV-50213", at: "2026-11-26T08:01:00.000Z" },
      { itemId: "order:KT-77120:refunded", action: "remove", reason: "after_sales", at: "2026-11-26T08:02:00.000Z" },
    ],
    ignored: [{ kind: "sender", value: "news@shop.example" }],
  };

  it("reads back what was written", () => {
    expect(decodeChoices(encodeChoices(choices))).toEqual(choices);
  });

  it("is a plain cookie value", () => {
    expect(encodeChoices(choices)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["not base64", "%%%"],
    ["not JSON", Buffer.from("not json").toString("base64url")],
    ["another shape", Buffer.from(JSON.stringify({ collected: "all" })).toString("base64url")],
    ["an unknown action", Buffer.from(JSON.stringify({ ...choices, decisions: [{ itemId: "x", action: "delete", at: "2026-11-26T08:00:00.000Z" }] })).toString("base64url")],
    ["too long", "a".repeat(5000)],
  ])("means no choices when %s", (_name, value) => {
    expect(decodeChoices(value)).toEqual(NO_CHOICES);
  });
});

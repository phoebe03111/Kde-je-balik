import { describe, expect, it } from "vitest";
import { createCore, isOpen, summarise, type Order } from "../src/core/index";
import { InMemoryRepository } from "../src/adapters/in-memory-repository";
import { RecordedLlmClient } from "../src/adapters/recorded-llm-client";
import { StaticMailSource } from "../src/adapters/static-mail-source";
import { loadEmails, loadRecordings } from "./fixtures/load";

const KOSMETIKA_LIPA = [
  "cz-confirmation-kosmetika-lipa",
  "cz-handoff-kosmetika-lipa-1",
  "cz-zasilkovna-in-transit-1",
  "cz-zasilkovna-ready-1",
];

const NOW = new Date("2026-11-25T09:30:00Z");

function coreWith(fixtureIds: string[], repository = new InMemoryRepository()) {
  return createCore({
    mailSource: new StaticMailSource(loadEmails(fixtureIds)),
    llm: new RecordedLlmClient(loadRecordings(fixtureIds)),
    repository,
    now: () => NOW,
  });
}

function order(orders: Order[], merchantOrderNumber: string): Order {
  const found = orders.find((o) => o.merchantOrderNumber === merchantOrderNumber);
  if (!found) throw new Error(`No Order ${merchantOrderNumber}`);
  return found;
}

describe("orders: reading tracked Orders without ingesting", () => {
  it("returns what the last ingest tracked", async () => {
    const core = coreWith(KOSMETIKA_LIPA);
    const { orders: ingested } = await core.ingest();

    expect(await core.orders()).toEqual(ingested);
  });

  it("is empty before anything is ingested", async () => {
    expect(await coreWith(KOSMETIKA_LIPA).orders()).toEqual([]);
  });
});

describe("setCollected: the person ticks an Order as Collected", () => {
  it("closes an Order that no email ever reports as delivered or picked up (ticket 19)", async () => {
    for (const fixtures of [KOSMETIKA_LIPA.slice(0, 1), KOSMETIKA_LIPA.slice(0, 3)]) {
      const core = coreWith(fixtures);
      await core.ingest();
      const before = summarise(order(await core.orders(), "KL-204871")).status;
      expect(["Placed", "In transit"]).toContain(before);

      await core.setCollected("KL-204871", true);
      const kl = order(await core.orders(), "KL-204871");
      expect(summarise(kl).status).toBe("Collected");
      expect(isOpen(kl)).toBe(false);
      expect(await core.followUps()).toEqual([]);
    }
  });

  it("sets the Order to Collected and closes it", async () => {
    const core = coreWith(KOSMETIKA_LIPA);
    await core.ingest();

    await core.setCollected("KL-204871", true);

    const kl = order(await core.orders(), "KL-204871");
    expect(kl.collectedAt).toBe(NOW.toISOString());
    expect(isOpen(kl)).toBe(false);
    expect(summarise(kl).status).toBe("Collected");
    expect(summarise(kl).deadline).toBeNull();
    // The carrier's own status is still shown on the Parcel.
    expect(kl.parcels[0]!.status).toBe("Ready for pickup");
  });

  it("can be unticked, which reopens the Order", async () => {
    const core = coreWith(KOSMETIKA_LIPA);
    await core.ingest();
    await core.setCollected("KL-204871", true);

    await core.setCollected("KL-204871", false);

    const kl = order(await core.orders(), "KL-204871");
    expect(kl.collectedAt).toBeNull();
    expect(isOpen(kl)).toBe(true);
    expect(summarise(kl).status).toBe("Ready for pickup");
  });

  it("survives later ingests, because the tick is stored apart from email facts", async () => {
    const repository = new InMemoryRepository();
    await coreWith(KOSMETIKA_LIPA.slice(0, 3), repository).ingest();
    await coreWith(KOSMETIKA_LIPA.slice(0, 3), repository).setCollected("KL-204871", true);

    const { orders } = await coreWith(KOSMETIKA_LIPA, repository).ingest();

    expect(order(orders, "KL-204871").collectedAt).toBe(NOW.toISOString());
  });

  it("is never set by email: a freshly ingested Order is not Collected", async () => {
    const { orders } = await coreWith(KOSMETIKA_LIPA).ingest();

    expect(order(orders, "KL-204871").collectedAt).toBeNull();
  });

  it("refuses an Order that is not tracked", async () => {
    const core = coreWith(KOSMETIKA_LIPA);
    await core.ingest();

    await expect(core.setCollected("NOPE-1", true)).rejects.toThrow(/No tracked Order/);
  });
});

describe("orders: facts stored under an older extraction schema", () => {
  it("shows an Item's name as written when its fact has no English name", async () => {
    const repository = new InMemoryRepository();
    await coreWith(["cz-confirmation-kosmetika-lipa"], repository).ingest();
    // A fact saved before Items had nameEnglish.
    const [fact] = await repository.listFacts();
    for (const item of fact!.extraction.items) delete (item as { nameEnglish?: string }).nameEnglish;
    await repository.saveFact(fact!);

    const kl = order(await coreWith([], repository).orders(), "KL-204871");

    expect(kl.items.map((i) => i.nameEnglish)).toEqual([
      "Regenerační maska na vlasy s arganovým olejem 200 ml",
      "Šampon pro suché vlasy 250 ml",
    ]);
  });
});

describe("source: the email behind a fact", () => {
  it("returns the email a stored fact came from", async () => {
    const core = coreWith(KOSMETIKA_LIPA);
    await core.ingest();

    const email = await core.source("cz-zasilkovna-ready-1");

    expect(email).toMatchObject({ id: "cz-zasilkovna-ready-1" });
    expect(email!.body.length).toBeGreaterThan(0);
  });

  it("returns nothing for a message that is not a stored Source", async () => {
    const core = coreWith(KOSMETIKA_LIPA);
    await core.ingest();

    expect(await core.source("cz-grocery-zeleny-trh")).toBeNull();
    expect(await core.source("../../etc/passwd")).toBeNull();
  });
});

describe("setCancelled: the person marks an Order cancelled by them (ticket 20)", () => {
  it("cancels and closes an Order no email cancelled, and can be undone", async () => {
    const core = coreWith(KOSMETIKA_LIPA.slice(0, 1));
    await core.ingest();

    await core.setCancelled("KL-204871", true);
    let kl = order(await core.orders(), "KL-204871");
    expect(kl.status).toBe("Cancelled");
    expect(kl.cancelledByPersonAt).toBe(NOW.toISOString());
    expect(isOpen(kl)).toBe(false);
    expect(await core.reviewQueue()).toEqual([]);

    await core.setCancelled("KL-204871", false);
    kl = order(await core.orders(), "KL-204871");
    expect(kl.status).toBe("Placed");
    expect(isOpen(kl)).toBe(true);
  });

  it("replaces a Collected tick, and a Collected tick replaces it", async () => {
    const core = coreWith(KOSMETIKA_LIPA);
    await core.ingest();

    await core.setCollected("KL-204871", true);
    await core.setCancelled("KL-204871", true);
    let kl = order(await core.orders(), "KL-204871");
    expect([kl.status, kl.collectedAt]).toEqual(["Cancelled", null]);

    await core.setCollected("KL-204871", true);
    kl = order(await core.orders(), "KL-204871");
    expect([kl.status, kl.cancelledByPersonAt, summarise(kl).status]).toEqual(["Placed", null, "Collected"]);
  });

  it("lets a merchant's refund win: the Order still goes to the Review queue as refunded", async () => {
    const fixtures = ["en-confirmation-fernhill-outfitters", "en-refund-fernhill-outfitters"];
    const repository = new InMemoryRepository();
    const core = coreWith(fixtures.slice(0, 1), repository);
    await core.ingest();
    await core.setCancelled("FO-88213", true);

    const later = coreWith(fixtures, repository);
    await later.ingest();
    expect((await later.reviewQueue()).map((i) => [i.reason, i.merchantOrderNumber])).toEqual([["refunded", "FO-88213"]]);
  });

  it("tells the Q&A who cancelled", async () => {
    const core = coreWith(KOSMETIKA_LIPA.slice(0, 1));
    await core.ingest();
    await core.setCancelled("KL-204871", true);
    const { readOnlyTools } = await import("../src/core/qa");
    const list = readOnlyTools(() => core.orders()).find((t) => t.name === "list_orders")!;
    expect(await list.run({ which: "all" })).toMatchObject([{ status: "Cancelled", open: false, cancelledBy: "you" }]);
  });

  it("refuses an Order that is not tracked", async () => {
    const core = coreWith(KOSMETIKA_LIPA);
    await core.ingest();
    await expect(core.setCancelled("NOPE-1", true)).rejects.toThrow();
  });
});


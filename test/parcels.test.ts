import { describe, expect, it } from "vitest";
import { createCore, type Order, type Repository } from "../src/core/index.js";
import { InMemoryRepository } from "../src/adapters/in-memory-repository.js";
import { RecordedLlmClient } from "../src/adapters/recorded-llm-client.js";
import { StaticMailSource } from "../src/adapters/static-mail-source.js";
import { loadEmails, loadRecordings } from "./fixtures/load.js";

const KOSMETIKA_LIPA = [
  "cz-confirmation-kosmetika-lipa",
  "cz-handoff-kosmetika-lipa-1",
  "cz-zasilkovna-in-transit-1",
  "cz-zasilkovna-ready-1",
  "cz-zasilkovna-ready-1-resend",
  "cz-handoff-kosmetika-lipa-2",
  "cz-zasilkovna-in-transit-2",
];

const PINECRAFT_BOOKS = [
  "en-confirmation-pinecraft-books",
  "en-handoff-pinecraft-books",
  "en-merchant-delivered-pinecraft",
  "cz-ppl-in-transit-pinecraft",
  "en-ppl-out-for-delivery-pinecraft",
  "cz-ppl-delivered-pinecraft",
  "cz-ppl-exception-after-delivered-pinecraft",
];

const MAILBOX = [...KOSMETIKA_LIPA, ...PINECRAFT_BOOKS, "cz-zasilkovna-unmatched"];

async function ingest(fixtureIds: string[], repository: Repository = new InMemoryRepository()) {
  const core = createCore({
    mailSource: new StaticMailSource(loadEmails(fixtureIds)),
    llm: new RecordedLlmClient(loadRecordings(fixtureIds)),
    repository,
  });
  return (await core.ingest()).orders;
}

function order(orders: Order[], merchantOrderNumber: string): Order {
  const found = orders.find((o) => o.merchantOrderNumber === merchantOrderNumber);
  if (!found) throw new Error(`No Order ${merchantOrderNumber}`);
  return found;
}

/** Deterministic Fisher–Yates shuffle with a small LCG, so failures are reproducible. */
function shuffled<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let state = seed;
  for (let i = out.length - 1; i > 0; i--) {
    state = (state * 1103515245 + 12345) % 2 ** 31;
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

describe("ingest: Handoff emails link Parcels to Orders", () => {
  it("links a Parcel to its Order by merchant order number, with a normalised tracking number", async () => {
    const orders = await ingest(["cz-confirmation-kosmetika-lipa", "cz-handoff-kosmetika-lipa-1"]);

    expect(order(orders, "KL-204871").parcels).toEqual([
      {
        carrier: "Zásilkovna",
        trackingNumber: "Z4821937605",
        status: "Handed to carrier",
        estimatedDelivery: null,
        pickupDeadline: null,
        events: [
          {
            status: "Handed to carrier",
            // The email gives no time of day, so the Event is dated when the email arrived.
            at: "2026-11-19T14:32:00+01:00",
            source: { messageId: "cz-handoff-kosmetika-lipa-1" },
          },
        ],
      },
    ]);
  });

  it("gives an Order shipped in parts one Parcel per Handoff, each with its own status", async () => {
    const orders = await ingest(KOSMETIKA_LIPA);

    expect(
      order(orders, "KL-204871").parcels.map((p) => [p.trackingNumber, p.status]),
    ).toEqual([
      ["Z4821937605", "Ready for pickup"],
      ["Z4821940218", "In transit"],
    ]);
  });

  it("links every Parcel a single Handoff email names, and carrier emails move only their own Parcel", async () => {
    const orders = await ingest([
      "cz-confirmation-dilna-javor",
      "cz-handoff-two-parcels-dilna-javor",
      "cz-dpd-in-transit-dilna-javor-2",
    ]);

    expect(
      order(orders, "DJ-30917").parcels.map((p) => [p.carrier, p.trackingNumber, p.status, p.estimatedDelivery]),
    ).toEqual([
      ["DPD", "13965500311001", "Handed to carrier", null],
      ["DPD", "13965500311002", "In transit", "2026-11-25"],
    ]);
    expect(order(orders, "DJ-30917").parcels[0]?.events).toEqual([
      {
        status: "Handed to carrier",
        at: "2026-11-23T13:20:00+01:00",
        source: { messageId: "cz-handoff-two-parcels-dilna-javor" },
      },
    ]);
  });

  it("leaves out a Handoff whose Order is unknown and a carrier email whose Parcel is unknown", async () => {
    const orders = await ingest(["en-handoff-pinecraft-books", "cz-zasilkovna-unmatched"]);

    expect(orders).toEqual([]);
  });
});

describe("ingest: carrier emails drive Parcel status", () => {
  it("captures Ready for pickup with its deadline and the estimated delivery", async () => {
    const orders = await ingest([
      "cz-confirmation-kosmetika-lipa",
      "cz-handoff-kosmetika-lipa-1",
      "cz-zasilkovna-in-transit-1",
      "cz-zasilkovna-ready-1",
    ]);

    const [parcel] = order(orders, "KL-204871").parcels;
    expect(parcel).toMatchObject({
      status: "Ready for pickup",
      estimatedDelivery: "2026-11-21",
      pickupDeadline: "2026-11-28",
    });
    expect(parcel?.events.map((e) => e.status)).toEqual([
      "Handed to carrier",
      "In transit",
      "Ready for pickup",
    ]);
  });

  it("reads Czech and English carrier emails through to Out for delivery and Delivered", async () => {
    const orders = await ingest([
      "en-confirmation-pinecraft-books",
      "en-handoff-pinecraft-books",
      "cz-ppl-in-transit-pinecraft",
      "en-ppl-out-for-delivery-pinecraft",
    ]);
    const [beforeDelivery] = order(orders, "PB-88213").parcels;
    expect(beforeDelivery).toMatchObject({
      carrier: "PPL",
      trackingNumber: "40712233998",
      status: "Out for delivery",
      estimatedDelivery: "2026-11-24",
    });

    const after = await ingest([
      "en-confirmation-pinecraft-books",
      "en-handoff-pinecraft-books",
      "cz-ppl-delivered-pinecraft",
    ]);
    expect(order(after, "PB-88213").parcels[0]?.status).toBe("Delivered");
  });

  it("records a merchant's own 'delivered' email on the Order without setting Delivered", async () => {
    const orders = await ingest([
      "en-confirmation-pinecraft-books",
      "en-handoff-pinecraft-books",
      "en-merchant-delivered-pinecraft",
    ]);

    const pinecraft = order(orders, "PB-88213");
    expect(pinecraft.events).toEqual([
      {
        kind: "merchant_delivered",
        at: "2026-11-23T12:00:00+00:00",
        source: { messageId: "en-merchant-delivered-pinecraft" },
      },
    ]);
    expect(pinecraft.parcels[0]?.status).toBe("Handed to carrier");
  });
});

describe("ingest: late, duplicate and shuffled emails", () => {
  it("orders the timeline by each Event's own timestamp, not by arrival", async () => {
    // The in-transit email arrives on 25 Nov, after the delivery on 24 Nov.
    const orders = await ingest(PINECRAFT_BOOKS);

    const [parcel] = order(orders, "PB-88213").parcels;
    expect(parcel?.events.map((e) => [e.status, e.source.messageId])).toEqual([
      ["Handed to carrier", "en-handoff-pinecraft-books"],
      ["In transit", "cz-ppl-in-transit-pinecraft"],
      ["Out for delivery", "en-ppl-out-for-delivery-pinecraft"],
      ["Delivered", "cz-ppl-delivered-pinecraft"],
      ["Exception", "cz-ppl-exception-after-delivered-pinecraft"],
    ]);
  });

  it("never regresses Delivered, though later Events still appear on the timeline", async () => {
    const orders = await ingest(PINECRAFT_BOOKS);

    const [parcel] = order(orders, "PB-88213").parcels;
    expect(parcel?.status).toBe("Delivered");
    expect(parcel?.events.at(-1)?.status).toBe("Exception");
  });

  it("does not create a second Event for the same notification sent twice", async () => {
    const orders = await ingest(KOSMETIKA_LIPA);

    const [parcel] = order(orders, "KL-204871").parcels;
    const ready = parcel?.events.filter((e) => e.status === "Ready for pickup");
    expect(ready).toEqual([
      {
        status: "Ready for pickup",
        at: "2026-11-21T11:45:00+01:00",
        source: { messageId: "cz-zasilkovna-ready-1" },
      },
    ]);
  });

  it("reaches the same final state whatever order the emails arrive in", async () => {
    const expected = await ingest(MAILBOX);

    for (const seed of [1, 7, 42, 2026, 31337]) {
      expect(await ingest(shuffled(MAILBOX, seed))).toEqual(expected);
    }
    expect(await ingest([...MAILBOX].reverse())).toEqual(expected);
  });

  it("reaches the same final state when emails arrive across several ingests, carrier first", async () => {
    const expected = await ingest(MAILBOX);

    const repository = new InMemoryRepository();
    const carrierFirst = MAILBOX.filter((id) => id.includes("zasilkovna") || id.includes("ppl"));
    await ingest(carrierFirst, repository);
    const final = await ingest(MAILBOX, repository);

    expect(final).toEqual(expected);
  });

  it("is idempotent: ingesting the same mailbox twice changes nothing", async () => {
    const repository = new InMemoryRepository();
    const first = await ingest(MAILBOX, repository);
    const second = await ingest(MAILBOX, repository);

    expect(second).toEqual(first);
  });
});

describe("ingest: Sources", () => {
  it("gives every Event the email it came from", async () => {
    const orders = await ingest(MAILBOX);

    const events = orders.flatMap((o) => [...o.events, ...o.parcels.flatMap((p) => p.events)]);
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      expect(MAILBOX).toContain(event.source.messageId);
    }
  });
});

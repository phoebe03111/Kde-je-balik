import { describe, expect, it } from "vitest";
import { createCore, followUpReasons, type Order, type Parcel } from "../src/core/index";
import { InMemoryRepository } from "../src/adapters/in-memory-repository";
import { RecordedLlmClient } from "../src/adapters/recorded-llm-client";
import { StaticMailSource } from "../src/adapters/static-mail-source";
import { allEmailIds, loadEmails, loadRecordings } from "./fixtures/load";

const TZ = "Europe/Prague";

function parcel(overrides: Partial<Parcel>): Parcel {
  return {
    carrier: "PPL",
    trackingNumber: "T1",
    status: "In transit",
    estimatedDelivery: null,
    pickupDeadline: null,
    events: [],
    ...overrides,
  };
}

function order(parcels: Parcel[], overrides: Partial<Order> = {}): Order {
  return {
    merchantName: "Shop",
    merchantOrderNumber: "O-1",
    status: "Placed",
    placedAt: "2026-11-10",
    items: [{ name: "Lamp", nameEnglish: "Lamp", quantity: 1 }],
    source: { messageId: "m-confirmation" },
    parcels,
    events: [],
    collectedAt: null,
    cancelledByPersonAt: null,
    ...overrides,
  };
}

const event = (status: Parcel["status"], at: string) => ({ status, at, source: { messageId: `m-${at}` } });

/** An Order whose one Parcel waits at a pickup point until `deadline`. */
const waitingUntil = (deadline: string, overrides: Partial<Order> = {}) =>
  order(
    [parcel({ status: "Ready for pickup", pickupDeadline: deadline, events: [event("Ready for pickup", "2026-11-20T10:00:00Z")] })],
    overrides,
  );

/** An Order whose one Parcel is In transit, estimated for `estimate`, last heard of at `lastEventAt`. */
const inTransit = (estimate: string, lastEventAt: string, status: Parcel["status"] = "In transit") =>
  order([parcel({ status, estimatedDelivery: estimate, events: [event(status, lastEventAt)] })]);

const kinds = (o: Order, today: string, thresholds?: { deadlineDays: number; stuckDays: number }) =>
  followUpReasons(o, today, TZ, thresholds).map((r) => r.kind);

describe("follow-up: pickup deadline soon", () => {
  it("is not flagged 3 days before the deadline", () => {
    expect(kinds(waitingUntil("2026-11-28"), "2026-11-25")).toEqual([]);
  });

  it("is flagged 2 days before the deadline, with the days left", () => {
    expect(followUpReasons(waitingUntil("2026-11-28"), "2026-11-26", TZ)).toEqual([
      { kind: "deadline_soon", deadline: "2026-11-28", daysLeft: 2 },
    ]);
  });

  it("is flagged on the deadline day and after it has passed", () => {
    expect(followUpReasons(waitingUntil("2026-11-28"), "2026-11-28", TZ)[0]).toMatchObject({ daysLeft: 0 });
    expect(followUpReasons(waitingUntil("2026-11-28"), "2026-11-30", TZ)[0]).toMatchObject({ daysLeft: -2 });
  });

  it("is never flagged once the person ticked the Order Collected", () => {
    expect(kinds(waitingUntil("2026-11-28", { collectedAt: "2026-11-27T08:00:00Z" }), "2026-11-28")).toEqual([]);
  });
});

describe("follow-up: stuck after the estimated delivery", () => {
  it("is not flagged 2 days after the estimate with nothing heard since", () => {
    expect(kinds(inTransit("2026-11-25", "2026-11-24T07:15:00Z"), "2026-11-27")).toEqual([]);
  });

  it("is flagged 3 days after the estimate with nothing heard since", () => {
    expect(followUpReasons(inTransit("2026-11-25", "2026-11-24T07:15:00Z"), "2026-11-28", TZ)).toEqual([
      {
        kind: "stuck",
        trackingNumber: "T1",
        carrier: "PPL",
        estimatedDelivery: "2026-11-25",
        lastEventAt: "2026-11-24T07:15:00Z",
        daysQuiet: 3,
      },
    ]);
  });

  it("counts from the last Event when one arrived after the estimate", () => {
    // Out for delivery the day after the estimate, then silence.
    const o = inTransit("2026-11-25", "2026-11-26T06:00:00Z", "Out for delivery");
    expect(kinds(o, "2026-11-28")).toEqual([]);
    expect(followUpReasons(o, "2026-11-29", TZ)[0]).toMatchObject({ kind: "stuck", daysQuiet: 3 });
  });

  it("dates the last Event in the person's time zone", () => {
    // 23:30 UTC on the 25th is already the 26th in Prague, so only 2 quiet days by the 28th.
    expect(kinds(inTransit("2026-11-24", "2026-11-25T23:30:00Z"), "2026-11-28")).toEqual([]);
  });

  it("is not flagged without an estimated delivery", () => {
    const o = order([parcel({ status: "Handed to carrier", events: [event("Handed to carrier", "2026-11-01T10:00:00Z")] })]);
    expect(kinds(o, "2026-11-28")).toEqual([]);
  });

  it("does not flag a Parcel waiting at a pickup point as stuck", () => {
    const o = order([
      parcel({
        status: "Ready for pickup",
        estimatedDelivery: "2026-11-15",
        pickupDeadline: "2026-12-20",
        events: [event("Ready for pickup", "2026-11-15T10:00:00Z")],
      }),
    ]);
    expect(kinds(o, "2026-11-28")).toEqual([]);
  });

  it("flags only the quiet Parcel of an Order with several", () => {
    const o = order([
      parcel({ trackingNumber: "QUIET", estimatedDelivery: "2026-11-20", events: [event("In transit", "2026-11-19T10:00:00Z")] }),
      parcel({ trackingNumber: "MOVING", estimatedDelivery: "2026-11-20", events: [event("In transit", "2026-11-27T10:00:00Z")] }),
    ]);
    expect(followUpReasons(o, "2026-11-28", TZ).map((r) => r.kind === "stuck" && r.trackingNumber)).toEqual(["QUIET"]);
  });
});

describe("follow-up: finished Orders", () => {
  it("never flags an Order whose Parcels are all Delivered", () => {
    const o = order([
      parcel({ status: "Delivered", estimatedDelivery: "2026-11-01", events: [event("Delivered", "2026-11-02T10:00:00Z")] }),
    ]);
    expect(kinds(o, "2026-11-28")).toEqual([]);
  });

  it("never flags a Collected Order, even with a stuck Parcel", () => {
    const o = order([parcel({ estimatedDelivery: "2026-11-01", events: [event("In transit", "2026-10-31T10:00:00Z")] })], {
      collectedAt: "2026-11-05T10:00:00Z",
    });
    expect(kinds(o, "2026-11-28")).toEqual([]);
  });
});

describe("follow-up: thresholds", () => {
  it("can be tuned", () => {
    const strict = { deadlineDays: 5, stuckDays: 1 };
    expect(kinds(waitingUntil("2026-11-30"), "2026-11-25", strict)).toEqual(["deadline_soon"]);
    expect(kinds(inTransit("2026-11-27", "2026-11-26T10:00:00Z"), "2026-11-28", strict)).toEqual(["stuck"]);
  });
});

describe("core.followUps: on the fixture mailbox", () => {
  function coreAt(now: string, followUp?: { deadlineDays?: number; stuckDays?: number }) {
    const ids = allEmailIds();
    return createCore({
      mailSource: new StaticMailSource(loadEmails(ids)),
      llm: new RecordedLlmClient(loadRecordings(ids)),
      repository: new InMemoryRepository(),
      now: () => new Date(now),
      followUp,
    });
  }

  it("flags the Order waiting at a pickup point 2 days before its deadline, and its other, quiet Parcel", async () => {
    const core = coreAt("2026-11-26T09:00:00+01:00");
    await core.ingest();

    // KL-204871's second Parcel was due on 23 Nov and last heard of on the 22nd.
    expect(await core.followUps()).toEqual([
      {
        merchantOrderNumber: "KL-204871",
        reasons: [
          { kind: "deadline_soon", deadline: "2026-11-28", daysLeft: 2 },
          expect.objectContaining({ kind: "stuck", trackingNumber: "Z4821940218", daysQuiet: 3 }),
        ],
      },
    ]);
  });

  it("flags the quiet DPD Parcel 3 days after its estimate", async () => {
    const core = coreAt("2026-11-28T09:00:00+01:00");
    await core.ingest();

    const dj = (await core.followUps()).find((f) => f.merchantOrderNumber === "DJ-30917");
    expect(dj?.reasons).toEqual([expect.objectContaining({ kind: "stuck", estimatedDelivery: "2026-11-25", daysQuiet: 3 })]);
  });

  it("decides today's date in the person's time zone", async () => {
    // 23:30 UTC on the 25th is the 26th in Prague: 2 days left, so flagged.
    const core = coreAt("2026-11-25T23:30:00Z");
    await core.ingest();

    const kl = (await core.followUps()).find((f) => f.merchantOrderNumber === "KL-204871");
    expect(kl?.reasons[0]).toEqual({ kind: "deadline_soon", deadline: "2026-11-28", daysLeft: 2 });
  });

  it("stops flagging an Order once the person ticks it Collected", async () => {
    const core = coreAt("2026-11-27T09:00:00+01:00");
    await core.ingest();
    await core.setCollected("KL-204871", true);

    expect((await core.followUps()).map((f) => f.merchantOrderNumber)).not.toContain("KL-204871");
  });

  it("uses the configured thresholds", async () => {
    const core = coreAt("2026-11-26T09:00:00+01:00", { deadlineDays: 1, stuckDays: 1 });
    await core.ingest();

    // 2 days left is outside a 1-day deadline threshold; both quiet Parcels count after 1 day.
    expect((await core.followUps()).map((f) => [f.merchantOrderNumber, f.reasons.map((r) => r.kind)])).toEqual([
      ["KL-204871", ["stuck"]],
      ["DJ-30917", ["stuck"]],
    ]);
  });
});

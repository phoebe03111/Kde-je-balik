import { describe, expect, it } from "vitest";
import {
  createCore,
  isOpen,
  summarise,
  UNKNOWN_MERCHANT,
  type Extraction,
  type LlmClient,
  type MailMessage,
  type MailSource,
  type Order,
} from "../src/core/index";
import { InMemoryRepository } from "../src/adapters/in-memory-repository";
import { RecordedLlmClient } from "../src/adapters/recorded-llm-client";
import { loadEmails, loadRecordings } from "./fixtures/load";

const KOSMETIKA_LIPA = [
  "cz-confirmation-kosmetika-lipa",
  "cz-handoff-kosmetika-lipa-1",
  "cz-zasilkovna-in-transit-1",
  "cz-zasilkovna-ready-1",
];
const UNMATCHED = "cz-zasilkovna-unmatched";
const LAMPY_SVIT = ["cz-confirmation-lampy-svit", "cz-cancelled-lampy-svit"];
const FERNHILL = ["en-confirmation-fernhill-outfitters", "en-refund-fernhill-outfitters"];
const FRIEND = "cz-forwarded-gift-from-friend";

/** The friend's email as a model that could not place it at all reports it. */
const UNPLACED: Partial<Extraction> = {
  kind: "other",
  merchantName: null,
  merchantOrderNumber: null,
  items: [],
  parcels: [],
  unsure: true,
};

const NOW = new Date("2026-11-26T09:00:00+01:00");

/** A mailbox that can receive more mail between ingests. */
class Mailbox implements MailSource {
  constructor(private messages: MailMessage[]) {}
  receive(...messages: MailMessage[]) {
    this.messages.push(...messages);
  }
  async listIds() {
    return this.messages.map((m) => m.id);
  }
  async get(id: string) {
    return this.messages.find((m) => m.id === id) ?? null;
  }
}

/** Recorded extractions, with some fields overridden for some message ids. */
class OverriddenLlmClient implements LlmClient {
  constructor(
    private readonly recorded: RecordedLlmClient,
    private readonly overrides: Record<string, Partial<Extraction>>,
  ) {}
  async extract(message: MailMessage): Promise<Extraction> {
    return { ...(await this.recorded.extract(message)), ...this.overrides[message.id] };
  }
}

/**
 * A core over the given fixtures. The mailbox starts with `start` (default:
 * all of them); the rest can be delivered later with `mailbox.receive`.
 */
function setup(
  fixtureIds: string[],
  overrides: Record<string, Partial<Extraction>> = {},
  start: string[] = fixtureIds,
) {
  const repository = new InMemoryRepository();
  const mailbox = new Mailbox(loadEmails(start));
  const recorded = new RecordedLlmClient(loadRecordings(fixtureIds));
  const core = createCore({
    mailSource: mailbox,
    llm: new OverriddenLlmClient(recorded, overrides),
    repository,
    now: () => NOW,
  });
  return { core, mailbox, repository };
}

function find(orders: Order[], merchantOrderNumber: string): Order | undefined {
  return orders.find((o) => o.merchantOrderNumber === merchantOrderNumber);
}

describe("review queue: what goes in", () => {
  it("puts a carrier email with no matching Order in the queue as an Unmatched parcel, not on an Order", async () => {
    const { core } = setup([...KOSMETIKA_LIPA, UNMATCHED]);
    const { orders } = await core.ingest();

    expect(orders.flatMap((o) => o.parcels.map((p) => p.trackingNumber))).not.toContain("Z9990001112");
    expect(await core.reviewQueue()).toEqual([
      expect.objectContaining({
        reason: "unmatched_parcel",
        trackingNumber: "Z9990001112",
        carrier: "Zásilkovna",
        status: "In transit",
        sources: [{ messageId: UNMATCHED }],
      }),
    ]);
  });

  it("moves a cancelled Order to the queue with both emails as its Sources", async () => {
    const { core } = setup(LAMPY_SVIT);
    const { orders } = await core.ingest();

    expect(orders).toEqual([]);
    expect(await core.reviewQueue()).toEqual([
      expect.objectContaining({
        reason: "cancelled",
        merchantOrderNumber: "LS-30917",
        sources: [{ messageId: "cz-confirmation-lampy-svit" }, { messageId: "cz-cancelled-lampy-svit" }],
      }),
    ]);
  });

  it("moves a refunded Order to the queue", async () => {
    const { core } = setup(FERNHILL);
    await core.ingest();

    expect((await core.reviewQueue()).map((i) => [i.reason, i.merchantOrderNumber])).toEqual([
      ["refunded", "FO-88213"],
    ]);
  });

  it("holds an email the agent was unsure about, rather than tracking or dropping it", async () => {
    const { core } = setup([...KOSMETIKA_LIPA, FRIEND], {
      "cz-confirmation-kosmetika-lipa": { unsure: true },
      [FRIEND]: UNPLACED,
    });
    const { orders } = await core.ingest();

    expect(find(orders, "KL-204871")).toBeUndefined();
    const queue = await core.reviewQueue();
    expect(queue.map((i) => [i.reason, i.kind, i.sources[0]?.messageId])).toEqual([
      ["unsure", "other", FRIEND],
      // With its Order on hold, the Handoff's Parcel has no Order either.
      ["unmatched_parcel", null, "cz-handoff-kosmetika-lipa-1"],
      ["unsure", "order_confirmation", "cz-confirmation-kosmetika-lipa"],
    ]);
    // The friend's email could not be placed: only what names it is kept.
    expect(queue[0]?.items).toEqual([]);
  });

  it("leaves the tracked Orders as they were", async () => {
    const { core: plain } = setup(KOSMETIKA_LIPA);
    const { orders: expected } = await plain.ingest();

    const { core } = setup([...KOSMETIKA_LIPA, UNMATCHED, ...LAMPY_SVIT, ...FERNHILL, FRIEND]);
    const { orders } = await core.ingest();

    expect(orders).toEqual(expected);
    expect(await core.reviewQueue()).toHaveLength(4);
  });
});

describe("review queue: the person's decisions", () => {
  it("keeps a tracked cancelled Order on the list as Cancelled and closed", async () => {
    const { core } = setup(LAMPY_SVIT);
    await core.ingest();
    const [item] = await core.reviewQueue();

    await core.resolveReview(item!.id, { action: "track" });

    const order = find(await core.orders(), "LS-30917")!;
    expect(summarise(order).status).toBe("Cancelled");
    expect(isOpen(order)).toBe(false);
  });

  it("asks again when an Order the person kept tracking is refunded", async () => {
    const refund = "en-refund-fernhill-outfitters";
    const { core, mailbox } = setup(
      [...LAMPY_SVIT, refund],
      { [refund]: { merchantName: "Lampy Svit", merchantOrderNumber: "LS-30917" } },
      LAMPY_SVIT,
    );
    await core.ingest();
    const [cancelled] = await core.reviewQueue();
    await core.resolveReview(cancelled!.id, { action: "track" });

    mailbox.receive(...loadEmails([refund]));
    await core.ingest();

    expect((await core.reviewQueue()).map((i) => [i.reason, i.merchantOrderNumber])).toEqual([
      ["refunded", "LS-30917"],
    ]);
    expect(find(await core.orders(), "LS-30917")).toBeUndefined();
  });

  it("removes an item for good: it stays gone after the next ingest", async () => {
    const { core } = setup(LAMPY_SVIT);
    await core.ingest();
    const [item] = await core.reviewQueue();

    await core.resolveReview(item!.id, { action: "remove" });
    await core.ingest();

    expect(await core.reviewQueue()).toEqual([]);
    expect(await core.orders()).toEqual([]);
  });

  it("does not bring a removed Order back when a refund for it arrives later", async () => {
    const refund = "en-refund-fernhill-outfitters";
    const { core, mailbox } = setup(
      [...LAMPY_SVIT, refund],
      { [refund]: { merchantName: "Lampy Svit", merchantOrderNumber: "LS-30917" } },
      LAMPY_SVIT,
    );
    await core.ingest();
    const [item] = await core.reviewQueue();
    await core.resolveReview(item!.id, { action: "remove" });

    mailbox.receive(...loadEmails([refund]));
    await core.ingest();

    expect(await core.reviewQueue()).toEqual([]);
    expect(await core.orders()).toEqual([]);
  });

  it("tracks an email the agent was unsure about as if it were sure", async () => {
    const { core: plain } = setup(KOSMETIKA_LIPA);
    const { orders: expected } = await plain.ingest();
    const { core } = setup(KOSMETIKA_LIPA, { "cz-confirmation-kosmetika-lipa": { unsure: true } });
    await core.ingest();
    const item = (await core.reviewQueue()).find((i) => i.reason === "unsure");

    await core.resolveReview(item!.id, { action: "track" });

    expect(await core.orders()).toEqual(expected);
  });

  it("refuses to track an email the agent could not place, but lets the person remove it", async () => {
    const { core } = setup([FRIEND], { [FRIEND]: UNPLACED });
    await core.ingest();
    const [item] = await core.reviewQueue();

    await expect(core.resolveReview(item!.id, { action: "track" })).rejects.toThrow();
    await core.resolveReview(item!.id, { action: "remove" });

    expect(await core.reviewQueue()).toEqual([]);
  });

  it("attaches an Unmatched parcel to a tracked Order, with its carrier Events", async () => {
    const { core } = setup([...KOSMETIKA_LIPA, UNMATCHED]);
    await core.ingest();
    const [item] = await core.reviewQueue();

    await core.resolveReview(item!.id, { action: "attach", merchantOrderNumber: "KL-204871" });

    const order = find(await core.orders(), "KL-204871")!;
    const attached = order.parcels.find((p) => p.trackingNumber === "Z9990001112");
    expect(attached?.status).toBe("In transit");
    expect(attached?.events.map((e) => e.source.messageId)).toEqual([UNMATCHED]);
    expect(await core.reviewQueue()).toEqual([]);
  });

  it("tracks an Unmatched parcel on its own when there is no Order to attach it to", async () => {
    // The carrier email names the sending shop.
    const { core } = setup([UNMATCHED], { [UNMATCHED]: { merchantName: "Obchod Neznámý" } });
    await core.ingest();
    const [item] = await core.reviewQueue();

    await core.resolveReview(item!.id, { action: "track" });

    const [order] = await core.orders();
    expect(order).toMatchObject({
      merchantName: "Obchod Neznámý",
      merchantOrderNumber: "Z9990001112",
      items: [],
      source: { messageId: UNMATCHED },
    });
    expect(order?.parcels.map((p) => [p.trackingNumber, p.status])).toEqual([["Z9990001112", "In transit"]]);
  });

  it("names a tracked Unmatched parcel's merchant as unknown when no email names one", async () => {
    const { core } = setup([UNMATCHED], { [UNMATCHED]: { merchantName: null } });
    await core.ingest();
    const [item] = await core.reviewQueue();

    await core.resolveReview(item!.id, { action: "track" });

    expect((await core.orders()).map((o) => o.merchantName)).toEqual([UNKNOWN_MERCHANT]);
  });

  it("keeps a partly refunded Order tracked as usual, with the refund on its timeline (ticket 18)", async () => {
    const { core } = setup(FERNHILL);
    await core.ingest();
    const [item] = await core.reviewQueue();
    expect(item!.reason).toBe("refunded");

    await core.resolveReview(item!.id, { action: "partial" });

    const [order] = await core.orders();
    expect(await core.reviewQueue()).toEqual([]);
    expect(order!.status).toBe("Placed");
    expect(isOpen(order!)).toBe(true);
    expect(order!.events.map((e) => e.kind)).toEqual(["partly_refunded"]);
    await core.setCollected(order!.merchantOrderNumber, true);
    expect(summarise((await core.orders())[0]!).status).toBe("Collected");
  });

  it("keeps a partly cancelled Order tracked as usual", async () => {
    const { core } = setup(LAMPY_SVIT);
    await core.ingest();
    const [item] = await core.reviewQueue();
    await core.resolveReview(item!.id, { action: "partial" });

    const [order] = await core.orders();
    expect(order!.status).toBe("Placed");
    expect(order!.events.map((e) => e.kind)).toEqual(["partly_cancelled"]);
  });

  it("refuses 'partial' for anything but a cancelled or refunded Order", async () => {
    const { core } = setup([...KOSMETIKA_LIPA, UNMATCHED, FRIEND]);
    await core.ingest();
    for (const item of await core.reviewQueue()) {
      await expect(core.resolveReview(item.id, { action: "partial" })).rejects.toThrow();
    }
  });

  it("attaches an email the agent set aside to a tracked Order, as a timeline entry only (ticket 19)", async () => {
    const { core } = setup([...KOSMETIKA_LIPA, FRIEND], { [FRIEND]: UNPLACED });
    await core.ingest();
    const before = (await core.orders()).find((o) => o.merchantOrderNumber === "KL-204871")!;
    const setAside = (await core.reviewQueue()).find((i) => i.reason === "unsure")!;

    await core.resolveReview(setAside.id, { action: "attach", merchantOrderNumber: "KL-204871" });

    const after = (await core.orders()).find((o) => o.merchantOrderNumber === "KL-204871")!;
    expect(await core.reviewQueue()).toEqual([]);
    expect(after.events).toEqual([expect.objectContaining({ kind: "linked_email", source: { messageId: FRIEND } })]);
    expect({ ...after, events: [] }).toEqual({ ...before, events: [] });
    expect(summarise(after).status).toBe(summarise(before).status);
  });

  it("refuses to attach an unsure email the agent did place: that one is tracked instead", async () => {
    const { core } = setup([...KOSMETIKA_LIPA, FRIEND]);
    await core.ingest();
    const unsure = (await core.reviewQueue()).find((i) => i.reason === "unsure")!;
    expect(unsure.kind).not.toBe("other");

    await expect(
      core.resolveReview(unsure.id, { action: "attach", merchantOrderNumber: "KL-204871" }),
    ).rejects.toThrow();
  });

  it("refuses to attach to an Order that is not tracked, or to attach anything but an Unmatched parcel", async () => {
    const { core } = setup([...KOSMETIKA_LIPA, UNMATCHED, ...LAMPY_SVIT]);
    await core.ingest();
    const queue = await core.reviewQueue();
    const unmatched = queue.find((i) => i.reason === "unmatched_parcel")!;
    const cancelled = queue.find((i) => i.reason === "cancelled")!;

    // LS-30917 is cancelled and waiting in the queue, so it is not a tracked Order.
    await expect(
      core.resolveReview(unmatched.id, { action: "attach", merchantOrderNumber: "LS-30917" }),
    ).rejects.toThrow();
    await expect(
      core.resolveReview(cancelled.id, { action: "attach", merchantOrderNumber: "KL-204871" }),
    ).rejects.toThrow();
    await expect(core.resolveReview("parcel:NOPE", { action: "remove" })).rejects.toThrow();
    expect(await core.reviewQueue()).toEqual(queue);
  });
});

describe("ignore list", () => {
  it("ignores a merchant: its item leaves the queue and its later Orders are not tracked or queued", async () => {
    const later = "en-confirmation-fernhill-outfitters";
    const { core, mailbox } = setup(
      [...LAMPY_SVIT, later],
      // A later Order from the same merchant, its name written differently.
      { [later]: { merchantName: "LAMPY  svit", merchantOrderNumber: "LS-40001" } },
      LAMPY_SVIT,
    );
    await core.ingest();
    const [item] = await core.reviewQueue();

    expect(await core.ignore(item!.id, "merchant")).toEqual({ kind: "merchant", value: "Lampy Svit" });
    mailbox.receive(...loadEmails([later]));
    await core.ingest();

    expect(await core.reviewQueue()).toEqual([]);
    expect(await core.orders()).toEqual([]);
    expect(await core.ignoreList()).toEqual([{ kind: "merchant", value: "Lampy Svit" }]);
  });

  it("ignores a sender: its later emails are not even read, and its waiting items are removed", async () => {
    const { core, mailbox } = setup([...KOSMETIKA_LIPA, FRIEND, UNMATCHED]);
    await core.ingest();
    const friend = (await core.reviewQueue()).find((i) => i.reason === "unsure")!;

    expect(await core.ignore(friend.id, "sender")).toEqual({ kind: "sender", value: "jana.k@posta.example" });
    // No recording exists for this email: ingest would throw if it sent it to the model.
    const [original] = loadEmails([FRIEND]);
    mailbox.receive({ ...original!, id: "friend-again", from: "Jana K. <Jana.K@posta.example>" });
    await core.ingest();

    expect((await core.reviewQueue()).map((i) => i.reason)).toEqual(["unmatched_parcel"]);
    expect(await core.ignoreList()).toEqual([{ kind: "sender", value: "jana.k@posta.example" }]);
  });

  it("records the items an ignored sender removes as removed for that reason", async () => {
    const { core, repository } = setup([...KOSMETIKA_LIPA, FRIEND, UNMATCHED]);
    await core.ingest();
    const friend = (await core.reviewQueue()).find((i) => i.reason === "unsure")!;
    await core.ignore(friend.id, "sender");

    expect(await repository.listDecisions()).toEqual([
      { itemId: friend.id, action: "remove", reason: "ignored_sender", at: NOW.toISOString() },
    ]);
  });

  it("stores the reason the person gives for a remove", async () => {
    const { core, repository } = setup([...KOSMETIKA_LIPA, FRIEND]);
    await core.ingest();
    const friend = (await core.reviewQueue()).find((i) => i.reason === "unsure")!;
    await core.resolveReview(friend.id, { action: "remove", reason: "not_an_order" });

    expect(await core.reviewQueue()).toEqual([]);
    expect(await repository.listDecisions()).toEqual([
      { itemId: friend.id, action: "remove", reason: "not_an_order", at: NOW.toISOString() },
    ]);
  });

  it("keeps the Orders the person already tracks when their sender is ignored", async () => {
    const { core } = setup([...KOSMETIKA_LIPA, UNMATCHED]);
    const { orders: before } = await core.ingest();
    const [unmatched] = await core.reviewQueue();

    // The Unmatched parcel came from the same carrier as Kosmetika Lípa's Parcel.
    await core.ignore(unmatched!.id, "sender");

    expect(await core.orders()).toEqual(before);
    expect(await core.reviewQueue()).toEqual([]);
  });

  it("refuses to ignore the merchant of an item that names none", async () => {
    const { core } = setup([FRIEND], { [FRIEND]: UNPLACED });
    await core.ingest();
    const [item] = await core.reviewQueue();

    await expect(core.ignore(item!.id, "merchant")).rejects.toThrow();
    expect(await core.ignoreList()).toEqual([]);
  });
});

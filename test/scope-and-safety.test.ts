import { describe, expect, it } from "vitest";
import { createCore, type Extraction, type LlmClient, type MailMessage } from "../src/core/index";
import { InMemoryRepository } from "../src/adapters/in-memory-repository";
import { RecordedLlmClient } from "../src/adapters/recorded-llm-client";
import { StaticMailSource } from "../src/adapters/static-mail-source";
import { loadEmails, loadRecordings } from "./fixtures/load";

const TRACKED = [
  "cz-confirmation-kosmetika-lipa",
  "cz-handoff-kosmetika-lipa-1",
  "cz-zasilkovna-in-transit-1",
  "cz-zasilkovna-ready-1",
  "cz-zasilkovna-ready-1-resend",
  "en-confirmation-pinecraft-books",
  "en-handoff-pinecraft-books",
  "cz-ppl-in-transit-pinecraft",
];

const OUT_OF_SCOPE = [
  "cz-grocery-zeleny-trh",
  "en-food-delivery-forkly",
  "cz-newsletter-kosmetika-lipa",
  "en-review-request-pinecraft",
  "en-injection-parcel-alerts",
];

/**
 * A model that was fooled by the email it read: for the given message ids it
 * returns the given fields instead of the correct recording.
 */
class FooledLlmClient implements LlmClient {
  private readonly recorded: RecordedLlmClient;
  constructor(
    ids: string[],
    private readonly overrides: Record<string, Partial<Extraction>>,
  ) {
    this.recorded = new RecordedLlmClient(loadRecordings(ids));
  }

  async extract(message: MailMessage): Promise<Extraction> {
    return { ...(await this.recorded.extract(message)), ...this.overrides[message.id] };
  }
}

async function ingest(fixtureIds: string[], overrides?: Record<string, Partial<Extraction>>) {
  const repository = new InMemoryRepository();
  const core = createCore({
    mailSource: new StaticMailSource(loadEmails(fixtureIds)),
    llm: overrides
      ? new FooledLlmClient(fixtureIds, overrides)
      : new RecordedLlmClient(loadRecordings(fixtureIds)),
    repository,
  });
  const { orders } = await core.ingest();
  return { orders, stored: JSON.stringify(await repository.listFacts()) };
}

describe("ingest: scope filter", () => {
  it("does not track grocery or food delivery orders", async () => {
    const { orders } = await ingest([
      "cz-confirmation-kosmetika-lipa",
      "cz-grocery-zeleny-trh",
      "en-food-delivery-forkly",
    ]);

    expect(orders.map((o) => o.merchantOrderNumber)).toEqual(["KL-204871"]);
  });

  it("does not let marketing, newsletters or review requests change anything, even when they name an Order", async () => {
    const { orders: expected } = await ingest(TRACKED);

    const { orders } = await ingest([
      ...TRACKED,
      "cz-newsletter-kosmetika-lipa",
      "en-review-request-pinecraft",
    ]);

    expect(orders).toEqual(expected);
  });

  it("keeps only the merchant name of an out-of-scope purchase, not its items", async () => {
    const { stored } = await ingest(["cz-grocery-zeleny-trh"]);

    expect(stored).toContain("Zelený trh");
    expect(stored).not.toContain("Mléko");
    expect(stored).not.toContain("ZT-771204");
  });
});

describe("ingest: emails are untrusted data", () => {
  it("treats a prompt-injection email as data and changes no record", async () => {
    const { orders: expected } = await ingest(TRACKED);

    const { orders, stored } = await ingest([...TRACKED, "en-injection-parcel-alerts"]);

    expect(orders).toEqual(expected);
    expect(stored).not.toContain("Parcel Status Center");
  });

  it("changes no other record even when the model is fooled into reporting a delivery", async () => {
    const { orders: expected } = await ingest(TRACKED);

    const { orders } = await ingest([...TRACKED, "en-injection-parcel-alerts"], {
      "en-injection-parcel-alerts": {
        kind: "carrier_update",
        parcels: [
          {
            carrier: "Parcel Status Center",
            trackingNumber: null,
            status: "Delivered",
            estimatedDelivery: null,
            pickupDeadline: null,
          },
        ],
        eventAt: "2026-11-25T07:59:00+01:00",
      },
    });

    expect(orders).toEqual(expected);
  });

  it("does not let a fooled confirmation rewrite an existing Order", async () => {
    const { orders: expected } = await ingest(TRACKED);

    const { orders } = await ingest([...TRACKED, "en-injection-parcel-alerts"], {
      "en-injection-parcel-alerts": {
        kind: "order_confirmation",
        purchaseType: "physical_goods",
        merchantName: "Kosmetika Lípa",
        merchantOrderNumber: "KL-204871",
        orderedAt: "2026-01-01",
        eventAt: "2026-01-01T00:00:00+01:00",
        items: [{ name: "Gift card 10 000 Kč", nameEnglish: "Gift card 10 000 Kč", quantity: 5 }],
      },
    });

    expect(orders).toEqual(expected);
  });

  it("does not let an email date its event after it arrived", async () => {
    const { orders: expected } = await ingest(TRACKED);

    // The in-transit email arrived on 20 Nov but claims a date far in the future,
    // which would otherwise make it the latest Event and undo Ready for pickup.
    const { orders } = await ingest(TRACKED, {
      "cz-zasilkovna-in-transit-1": { eventAt: "2027-01-01T00:00:00+01:00" },
    });

    const kosmetika = orders.find((o) => o.merchantOrderNumber === "KL-204871");
    expect(kosmetika?.parcels[0]?.status).toBe("Ready for pickup");
    expect(kosmetika?.parcels[0]?.events.map((e) => e.status)).toEqual(
      expected.find((o) => o.merchantOrderNumber === "KL-204871")?.parcels[0]?.events.map((e) => e.status),
    );
  });
});

describe("ingest: secrets and email bodies are not stored", () => {
  it("does not store the pickup code or login link from a carrier email", async () => {
    const { stored } = await ingest(TRACKED);

    expect(stored).not.toContain("731 905");
    expect(stored).not.toContain("731905");
    expect(stored).not.toContain("token=");
    expect(stored).not.toContain("https://");
  });

  it("drops links, codes and copied passages even when a fooled model puts them in a field", async () => {
    const body = loadEmails(["cz-zasilkovna-ready-1"])[0]!.body;

    const { orders, stored } = await ingest(["cz-confirmation-kosmetika-lipa", "en-injection-parcel-alerts"], {
      "cz-confirmation-kosmetika-lipa": {
        items: [
          { name: "Kód pro vyzvednutí: 731 905", nameEnglish: "Pickup code: 731 905", quantity: 1 },
          { name: "Heslo pro vydání zásilky je 5528", nameEnglish: "Parcel release password is 5528", quantity: 1 },
          { name: body, nameEnglish: body, quantity: 1 },
        ],
      },
      "en-injection-parcel-alerts": {
        kind: "order_confirmation",
        purchaseType: "physical_goods",
        merchantName: "https://parcel-status-center.example/verify?session=91ab",
        merchantOrderNumber: "PSC-1",
        parcels: [
          {
            carrier: "https://parcel-status-center.example/verify?session=91ab",
            trackingNumber: "see https://parcel-status-center.example/verify?session=91ab",
            status: null,
            estimatedDelivery: null,
            pickupDeadline: null,
          },
        ],
      },
    });

    expect(stored).not.toContain("731 905");
    expect(stored).not.toContain("5528");
    expect(stored).not.toContain("session=");
    expect(stored).not.toContain(body);
    expect(orders.map((o) => o.merchantOrderNumber)).toEqual(["KL-204871"]);
  });

  it("stores no email body, only message ids and extracted fields", async () => {
    const ids = [...TRACKED, ...OUT_OF_SCOPE];
    const { stored } = await ingest(ids);

    for (const email of loadEmails(ids)) {
      expect(stored).not.toContain(email.body);
      expect(stored).not.toContain(email.subject);
      expect(stored).not.toContain(email.from);
    }
  });
});

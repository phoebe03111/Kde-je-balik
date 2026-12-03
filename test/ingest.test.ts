import { describe, expect, it } from "vitest";
import { createCore } from "../src/core/index";
import { InMemoryRepository } from "../src/adapters/in-memory-repository";
import { RecordedLlmClient } from "../src/adapters/recorded-llm-client";
import { StaticMailSource } from "../src/adapters/static-mail-source";
import { loadEmails, loadRecordings } from "./fixtures/load";

function coreWith(...fixtureIds: string[]) {
  const repository = new InMemoryRepository();
  const core = createCore({
    mailSource: new StaticMailSource(loadEmails(fixtureIds)),
    llm: new RecordedLlmClient(loadRecordings(fixtureIds)),
    repository,
  });
  return { core, repository };
}

describe("ingest: merchant order confirmation", () => {
  it("turns a Czech confirmation into a tracked Order with its Items and Source", async () => {
    const { core } = coreWith("cz-confirmation-kosmetika-lipa");

    const { orders } = await core.ingest();

    expect(orders).toEqual([
      {
        merchantName: "Kosmetika Lípa",
        merchantOrderNumber: "KL-204871",
        status: "Placed",
        placedAt: "2026-11-18",
        items: [
          {
            name: "Regenerační maska na vlasy s arganovým olejem 200 ml",
            nameEnglish: "Regenerating hair mask with argan oil 200 ml",
            quantity: 1,
          },
          { name: "Šampon pro suché vlasy 250 ml", nameEnglish: "Shampoo for dry hair 250 ml", quantity: 2 },
        ],
        source: { messageId: "cz-confirmation-kosmetika-lipa" },
        parcels: [],
        events: [],
        collectedAt: null,
      },
    ]);
  });

  it("tracks Czech and English confirmations from the same mailbox", async () => {
    const { core } = coreWith("cz-confirmation-kosmetika-lipa", "en-confirmation-pinecraft-books");

    const { orders } = await core.ingest();

    expect(orders.map((o) => [o.merchantName, o.merchantOrderNumber, o.items])).toEqual([
      [
        "Kosmetika Lípa",
        "KL-204871",
        [
          {
            name: "Regenerační maska na vlasy s arganovým olejem 200 ml",
            nameEnglish: "Regenerating hair mask with argan oil 200 ml",
            quantity: 1,
          },
          { name: "Šampon pro suché vlasy 250 ml", nameEnglish: "Shampoo for dry hair 250 ml", quantity: 2 },
        ],
      ],
      [
        "Pinecraft Books",
        "PB-88213",
        [
          {
            name: "A Field Guide to Central European Mushrooms (paperback)",
            nameEnglish: "A Field Guide to Central European Mushrooms (paperback)",
            quantity: 1,
          },
        ],
      ],
    ]);
    expect(orders[1]?.source).toEqual({ messageId: "en-confirmation-pinecraft-books" });
  });

  it("stores extracted fields and the message id, never the email body", async () => {
    const { core, repository } = coreWith("cz-confirmation-kosmetika-lipa");

    await core.ingest();

    const stored = JSON.stringify(await repository.listFacts());
    expect(stored).not.toContain("Dobrý den");
    expect(stored).not.toContain("zaplaceno kartou");
    expect(stored).not.toContain("707 Kč");
  });
});

describe("ingest: reading only new mail", () => {
  it("fetches only emails it has not stored yet, so a daily check does not re-read the whole backfill window", async () => {
    const ids = ["cz-confirmation-kosmetika-lipa", "en-confirmation-pinecraft-books"];
    const inner = new StaticMailSource(loadEmails(ids));
    const fetched: string[] = [];
    const mailSource = {
      listIds: () => inner.listIds(),
      get: async (id: string) => {
        fetched.push(id);
        return inner.get(id);
      },
    };
    const core = createCore({ mailSource, llm: new RecordedLlmClient(loadRecordings(ids)), repository: new InMemoryRepository() });

    await core.ingest();
    expect(fetched.sort()).toEqual([...ids].sort());

    fetched.length = 0;
    await core.ingest();
    expect(fetched).toEqual([]);
  });

  it("skips an email that disappeared between listing and fetching", async () => {
    const ids = ["cz-confirmation-kosmetika-lipa"];
    const inner = new StaticMailSource(loadEmails(ids));
    const mailSource = { listIds: async () => ["deleted-meanwhile", ...ids], get: (id: string) => inner.get(id) };
    const core = createCore({ mailSource, llm: new RecordedLlmClient(loadRecordings(ids)), repository: new InMemoryRepository() });

    const { orders } = await core.ingest();
    expect(orders.map((o) => o.merchantOrderNumber)).toEqual(["KL-204871"]);
  });
});

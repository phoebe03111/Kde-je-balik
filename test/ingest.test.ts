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
        cancelledByPersonAt: null,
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
  it("fetches only emails it has not stored yet, so a mailbox check does not re-read the whole backfill window", async () => {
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

describe("ingest: limits and failures, for the daily mailbox check", () => {
  const ids = ["cz-confirmation-kosmetika-lipa", "en-confirmation-pinecraft-books", "cz-confirmation-lampy-svit"];

  it("reads at most `limit` new emails; the rest wait and are read on the next run", async () => {
    const repository = new InMemoryRepository();
    const core = createCore({
      mailSource: new StaticMailSource(loadEmails(ids)),
      llm: new RecordedLlmClient(loadRecordings(ids)),
      repository,
    });

    expect(await core.ingest({ limit: 2 })).toMatchObject({ read: 2, failed: 0, waiting: 1 });
    expect(await core.ingest({ limit: 2 })).toMatchObject({ read: 1, failed: 0, waiting: 0 });
    expect(await core.ingest({ limit: 2 })).toMatchObject({ read: 0, failed: 0, waiting: 0 });
    expect(await repository.listFacts()).toHaveLength(3);
  });

  it("with skipFailed, goes on past an email the model fails on and tries it again next run", async () => {
    const recorded = new RecordedLlmClient(loadRecordings(ids));
    let failOn: string | null = "en-confirmation-pinecraft-books";
    const llm = {
      extract: async (message: Parameters<typeof recorded.extract>[0]) => {
        if (message.id === failOn) throw new Error("model overloaded");
        return recorded.extract(message);
      },
    };
    const repository = new InMemoryRepository();
    const core = createCore({ mailSource: new StaticMailSource(loadEmails(ids)), llm, repository });

    expect(await core.ingest({ skipFailed: true })).toMatchObject({ read: 2, failed: 1, waiting: 0 });
    failOn = null;
    expect(await core.ingest({ skipFailed: true })).toMatchObject({ read: 1, failed: 0, waiting: 0 });
    expect((await repository.listFacts()).map((f) => f.source.messageId).sort()).toEqual([...ids].sort());
  });

  it("without skipFailed, a model failure stops the run, keeping what was already stored", async () => {
    const recorded = new RecordedLlmClient(loadRecordings(ids));
    const llm = {
      extract: async (message: Parameters<typeof recorded.extract>[0]) => {
        if (message.id === ids[1]) throw new Error("model overloaded");
        return recorded.extract(message);
      },
    };
    const repository = new InMemoryRepository();
    const core = createCore({ mailSource: new StaticMailSource(loadEmails(ids)), llm, repository });

    await expect(core.ingest()).rejects.toThrow("model overloaded");
    expect((await repository.listFacts()).map((f) => f.source.messageId)).toEqual([ids[0]]);
  });
});

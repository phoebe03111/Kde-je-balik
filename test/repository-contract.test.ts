import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InMemoryRepository } from "../src/adapters/in-memory-repository";
import { PostgresRepository, type SqlRunner } from "../src/adapters/postgres-repository";
import { RecordedLlmClient } from "../src/adapters/recorded-llm-client";
import { repositoryFromEnv } from "../src/adapters/repository-from-env";
import { StaticMailSource } from "../src/adapters/static-mail-source";
import { NO_CHOICES, VisitorChoicesRepository } from "../src/adapters/visitor-choices-repository";
import { createCore, type Extraction, type Fact, type Repository } from "../src/core/index";
import { loadEmails, loadRecordings } from "./fixtures/load";

/**
 * One contract, every Repository adapter. The in-memory and the Postgres
 * adapter must behave the same, so the core can run on either.
 *
 * Postgres runs on PGlite (Postgres compiled to WebAssembly, in process), so
 * these tests need no server. Set TEST_DATABASE_URL to also run them against
 * a real Postgres; each run gets its own schema, dropped afterwards.
 */

const MIGRATIONS = join(import.meta.dirname, "..", "supabase", "migrations");
const migrations = () =>
  readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(join(MIGRATIONS, f), "utf8"));

const TABLES = ["facts", "collected", "review_decisions", "ignore_list"];

interface Harness {
  /** A repository with nothing stored. */
  fresh(): Promise<Repository>;
  /** Every column the migrations created, as "table.column". Null for in-memory. */
  columns?(): Promise<string[]>;
  close?(): Promise<void>;
}

function postgresHarness(db: SqlRunner, close: () => Promise<void>): Harness {
  return {
    async fresh() {
      await db.query(`truncate ${TABLES.join(", ")} restart identity`);
      return new PostgresRepository(db);
    },
    async columns() {
      const rows = await db.query<{ table_name: string; column_name: string }>(
        `select table_name, column_name from information_schema.columns
         where table_schema = current_schema() order by table_name, column_name`,
      );
      return rows.map((r) => `${r.table_name}.${r.column_name}`);
    },
    close,
  };
}

async function pgliteHarness(): Promise<Harness> {
  const pg = await PGlite.create();
  for (const sql of migrations()) await pg.exec(sql);
  const db: SqlRunner = { query: async (text, params) => (await pg.query(text, params)).rows as never[] };
  return postgresHarness(db, () => pg.close());
}

async function realPostgresHarness(url: string): Promise<Harness> {
  const schema = `contract_${process.pid}_${Date.now()}`;
  const admin = postgres(url, { prepare: false, onnotice: () => {} });
  await admin.unsafe(`create schema ${schema}`);
  const sql = postgres(url, { prepare: false, onnotice: () => {}, connection: { search_path: schema } });
  for (const migration of migrations()) await sql.unsafe(migration);
  const db: SqlRunner = { query: async (text, params = []) => (await sql.unsafe(text, params as never[])) as never[] };
  return postgresHarness(db, async () => {
    await sql.end();
    await admin.unsafe(`drop schema ${schema} cascade`);
    await admin.end();
  });
}

const ADAPTERS: [string, () => Promise<Harness>][] = [
  ["in memory", async () => ({ fresh: async () => new InMemoryRepository() })],
  [
    "Demo visitor's choices over shared facts",
    async () => ({ fresh: () => VisitorChoicesRepository.open(new InMemoryRepository(), NO_CHOICES, () => {}) }),
  ],
  ["Postgres (PGlite)", pgliteHarness],
];
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (testDatabaseUrl) ADAPTERS.push(["Postgres (TEST_DATABASE_URL)", () => realPostgresHarness(testDatabaseUrl)]);

const extraction = (overrides: Partial<Extraction> = {}): Extraction => ({
  kind: "order_confirmation",
  purchaseType: "physical_goods",
  merchantName: "Kosmetika Lípa",
  merchantOrderNumber: "KL-204871",
  orderedAt: "2026-11-18",
  items: [{ name: "Regenerační maska na vlasy", nameEnglish: "Regenerating hair mask", quantity: 2 }],
  parcels: [],
  eventAt: "2026-11-18T10:15:00+01:00",
  unsure: false,
  ...overrides,
});

const fact = (messageId: string, overrides: Partial<Extraction> = {}): Fact => ({
  source: { messageId },
  receivedAt: "2026-11-18T10:16:02+01:00",
  extraction: extraction(overrides),
});

const byId = (facts: Fact[]) => [...facts].sort((a, b) => a.source.messageId.localeCompare(b.source.messageId));

describe.each(ADAPTERS)("Repository contract: %s", (name, makeHarness) => {
  let harness: Harness;
  let repo: Repository;
  beforeAll(async () => {
    harness = await makeHarness();
  });
  afterAll(async () => {
    await harness.close?.();
  });
  const fresh = async () => {
    repo = await harness.fresh();
    return repo;
  };

  describe("facts", () => {
    it("is empty when nothing is stored", async () => {
      expect(await (await fresh()).listFacts()).toEqual([]);
    });

    it("returns a fact exactly as it was saved, times and Czech text included", async () => {
      await fresh();
      const saved = fact("msg-1", {
        parcels: [
          {
            carrier: "Zásilkovna",
            trackingNumber: "Z 123-456",
            status: "Ready for pickup",
            estimatedDelivery: null,
            pickupDeadline: "2026-11-27",
          },
        ],
      });
      await repo.saveFact(saved);

      expect(await repo.listFacts()).toEqual([saved]);
    });

    it("replaces the fact when the same message id is saved again", async () => {
      await fresh();
      await repo.saveFact(fact("msg-1"));
      await repo.saveFact(fact("msg-2"));
      await repo.saveFact(fact("msg-1", { merchantName: "Lampy Svit" }));

      const facts = byId(await repo.listFacts());
      expect(facts).toHaveLength(2);
      expect(facts[0]!.extraction.merchantName).toBe("Lampy Svit");
    });

    it("hands out copies: changing a returned fact changes nothing stored", async () => {
      await fresh();
      await repo.saveFact(fact("msg-1"));
      (await repo.listFacts())[0]!.extraction.merchantName = "Changed";

      expect((await repo.listFacts())[0]!.extraction.merchantName).toBe("Kosmetika Lípa");
    });
  });

  describe("Collected", () => {
    it("stores a tick, replaces it, and removes it with at: null", async () => {
      await fresh();
      await repo.setCollected({ merchantOrderNumber: "KL-204871", at: "2026-11-25T09:30:00.000Z" });
      await repo.setCollected({ merchantOrderNumber: "LS-88", at: "2026-11-25T09:31:00.000Z" });
      await repo.setCollected({ merchantOrderNumber: "KL-204871", at: "2026-11-26T08:00:00.000Z" });
      await repo.setCollected({ merchantOrderNumber: "LS-88", at: null });

      expect(await repo.listCollected()).toEqual([
        { merchantOrderNumber: "KL-204871", at: "2026-11-26T08:00:00.000Z", kind: "collected" },
      ]);
    });

    it("keeps one mark per Order: a cancellation replaces a Collected tick, and the other way round", async () => {
      await fresh();
      await repo.setCollected({ merchantOrderNumber: "KL-204871", at: "t1" });
      await repo.setCollected({ merchantOrderNumber: "KL-204871", at: "t2", kind: "cancelled" });
      await repo.setCollected({ merchantOrderNumber: "LS-88", at: "t3", kind: "cancelled" });
      await repo.setCollected({ merchantOrderNumber: "LS-88", at: "t4", kind: "collected" });

      expect(await repo.listCollected()).toEqual([
        { merchantOrderNumber: "KL-204871", at: "t2", kind: "cancelled" },
        { merchantOrderNumber: "LS-88", at: "t4", kind: "collected" },
      ]);
    });

    it("removing a tick that is not there changes nothing", async () => {
      await fresh();
      await repo.setCollected({ merchantOrderNumber: "KL-204871", at: null });

      expect(await repo.listCollected()).toEqual([]);
    });
  });

  describe("Review queue decisions", () => {
    it("stores each kind of decision, and a new decision on an item replaces the old", async () => {
      await fresh();
      await repo.saveDecision({ itemId: "parcel:Z123456", action: "attach", merchantOrderNumber: "KL-204871", at: "t1" });
      await repo.saveDecision({ itemId: "order:LS-88:cancelled", action: "track", at: "t2" });
      await repo.saveDecision({ itemId: "email:msg-9", action: "remove", at: "t3" });
      await repo.saveDecision({ itemId: "order:FH-1:refunded", action: "partial", at: "t5" });
      await repo.saveDecision({ itemId: "order:LS-88:cancelled", action: "remove", at: "t4" });

      const decisions = [...(await repo.listDecisions())].sort((a, b) => a.itemId.localeCompare(b.itemId));
      expect(decisions).toEqual([
        { itemId: "email:msg-9", action: "remove", at: "t3" },
        { itemId: "order:FH-1:refunded", action: "partial", at: "t5" },
        { itemId: "order:LS-88:cancelled", action: "remove", at: "t4" },
        { itemId: "parcel:Z123456", action: "attach", merchantOrderNumber: "KL-204871", at: "t1" },
      ]);
    });

    it("an attach replaced by a remove keeps no Order number", async () => {
      await fresh();
      await repo.saveDecision({ itemId: "parcel:Z123456", action: "attach", merchantOrderNumber: "KL-204871", at: "t1" });
      await repo.saveDecision({ itemId: "parcel:Z123456", action: "remove", at: "t2" });

      expect(await repo.listDecisions()).toEqual([{ itemId: "parcel:Z123456", action: "remove", at: "t2" }]);
    });

    it("keeps the reason of a remove, and drops it when the decision is replaced", async () => {
      await fresh();
      await repo.saveDecision({ itemId: "email:msg-9", action: "remove", reason: "not_an_order", at: "t1" });
      await repo.saveDecision({ itemId: "email:msg-8", action: "remove", reason: "after_sales", at: "t5" });
      await repo.saveDecision({ itemId: "email:msg-5", action: "remove", reason: "not_mine", at: "t7" });
      await repo.saveDecision({ itemId: "email:msg-6", action: "remove", reason: "misclassified", at: "t6" });
      await repo.saveDecision({ itemId: "email:msg-7", action: "remove", reason: "ignored_sender", at: "t2" });
      await repo.saveDecision({ itemId: "order:LS-88:cancelled", action: "remove", reason: "duplicate", at: "t3" });
      await repo.saveDecision({ itemId: "order:LS-88:cancelled", action: "track", at: "t4" });

      const decisions = [...(await repo.listDecisions())].sort((a, b) => a.itemId.localeCompare(b.itemId));
      expect(decisions).toEqual([
        { itemId: "email:msg-5", action: "remove", reason: "not_mine", at: "t7" },
        { itemId: "email:msg-6", action: "remove", reason: "misclassified", at: "t6" },
        { itemId: "email:msg-7", action: "remove", reason: "ignored_sender", at: "t2" },
        { itemId: "email:msg-8", action: "remove", reason: "after_sales", at: "t5" },
        { itemId: "email:msg-9", action: "remove", reason: "not_an_order", at: "t1" },
        { itemId: "order:LS-88:cancelled", action: "track", at: "t4" },
      ]);
    });
  });

  describe("Ignore list", () => {
    it("lists entries in the order they were added, each once", async () => {
      await fresh();
      await repo.addIgnored({ kind: "merchant", value: "Zelený trh" });
      await repo.addIgnored({ kind: "sender", value: "news@kosmetika-lipa.example" });
      await repo.addIgnored({ kind: "merchant", value: "Zelený trh" });

      expect(await repo.listIgnored()).toEqual([
        { kind: "merchant", value: "Zelený trh" },
        { kind: "sender", value: "news@kosmetika-lipa.example" },
      ]);
    });

    it("keeps a sender and a merchant with the same value apart", async () => {
      await fresh();
      await repo.addIgnored({ kind: "merchant", value: "forkly" });
      await repo.addIgnored({ kind: "sender", value: "forkly" });

      expect(await repo.listIgnored()).toHaveLength(2);
    });
  });

  it("the core tracks the same Orders on it as on the in-memory repository", async () => {
    const ids = [
      "cz-confirmation-kosmetika-lipa",
      "cz-handoff-kosmetika-lipa-1",
      "cz-zasilkovna-in-transit-1",
      "cz-zasilkovna-ready-1",
      "cz-zasilkovna-unmatched",
      "cz-cancelled-lampy-svit",
    ];
    const coreOn = (repository: Repository) =>
      createCore({
        mailSource: new StaticMailSource(loadEmails(ids)),
        llm: new RecordedLlmClient(loadRecordings(ids)),
        repository,
        now: () => new Date("2026-11-25T09:30:00Z"),
      });
    const core = coreOn(await fresh());
    const reference = coreOn(new InMemoryRepository());
    for (const c of [core, reference]) {
      await c.ingest();
      await c.setCollected("KL-204871", true);
      const [first] = await c.reviewQueue();
      await c.resolveReview(first!.id, { action: "remove" });
    }

    // Read back through a second core, as after a restart.
    const restarted = coreOn(repo);
    expect(await restarted.orders()).toEqual(await reference.orders());
    expect(await restarted.reviewQueue()).toEqual(await reference.reviewQueue());
  });

  it.runIf(name.startsWith("Postgres"))("stores no email body, sender, subject or secret", async () => {
    expect(await harness.columns!()).toEqual([
      "collected.at",
      "collected.kind",
      "collected.merchant_order_number",
      "facts.extraction",
      "facts.message_id",
      "facts.received_at",
      "facts.seq",
      "ignore_list.kind",
      "ignore_list.seq",
      "ignore_list.value",
      // Demo mode's Q&A limits (ticket 11): no question, answer or IP address.
      "mailbox_checks.cost_usd",
      "mailbox_checks.error",
      "mailbox_checks.failed",
      "mailbox_checks.finished_at",
      "mailbox_checks.id",
      "mailbox_checks.outcome",
      "mailbox_checks.read",
      "mailbox_checks.started_at",
      "mailbox_checks.trigger",
      "mailbox_checks.waiting",
      "qa_usage.asked_at",
      "qa_usage.cost_usd",
      "qa_usage.day",
      "qa_usage.id",
      "qa_usage.input_tokens",
      "qa_usage.month",
      "qa_usage.output_tokens",
      "qa_usage.settled",
      "qa_usage.visitor",
      "review_decisions.action",
      "review_decisions.at",
      "review_decisions.item_id",
      "review_decisions.merchant_order_number",
      "review_decisions.reason",
    ]);
  });
});

describe("choosing the repository by configuration", () => {
  it("is in memory by default", () => {
    expect(repositoryFromEnv({})).toBeInstanceOf(InMemoryRepository);
  });

  it("is Postgres when asked, and needs a database URL", () => {
    expect(repositoryFromEnv({ REPOSITORY: "postgres", DATABASE_URL: "postgres://u:p@localhost:5432/db" })).toBeInstanceOf(
      PostgresRepository,
    );
    expect(() => repositoryFromEnv({ REPOSITORY: "postgres" })).toThrow(/DATABASE_URL/);
  });

  it("rejects an unknown repository", () => {
    expect(() => repositoryFromEnv({ REPOSITORY: "sqlite" })).toThrow(/Unknown REPOSITORY/);
  });
});

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { costUsd } from "../src/adapters/anthropic-prices";
import { PostgresRepository, type SqlRunner } from "../src/adapters/postgres-repository";
import { clearDemoChoices, isAuthorizedCron } from "../lib/demo-reset";
import {
  InMemoryQaUsageStore,
  PostgresQaUsageStore,
  QaBudget,
  qaLimitsFromEnv,
  visitorId,
  type QaLimits,
  type QaUsageStore,
} from "../lib/qa-budget";

const MIGRATIONS = join(import.meta.dirname, "..", "supabase", "migrations");

async function migratedPglite(): Promise<{ pg: PGlite; db: SqlRunner }> {
  const pg = await PGlite.create();
  for (const f of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    await pg.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
  }
  return { pg, db: { query: async (text, params) => (await pg.query(text, params)).rows as never[] } };
}

const LIMITS: QaLimits = { perVisitorPerDay: 3, monthlyBudgetUsd: 1, reserveUsd: 0.05 };
/** About $0.02 on Sonnet 5.5, like one real question. */
const ONE_QUESTION = { inputTokens: 8500, outputTokens: 300, servedBy: ["claude-sonnet-5-5"] };

let pglite: Awaited<ReturnType<typeof migratedPglite>>;
beforeAll(async () => {
  pglite = await migratedPglite();
});
afterAll(async () => {
  await pglite.pg.close();
});

const STORES: [string, () => Promise<QaUsageStore>][] = [
  ["in memory", async () => new InMemoryQaUsageStore()],
  [
    "Postgres (PGlite)",
    async () => {
      await pglite.db.query("truncate qa_usage restart identity");
      return new PostgresQaUsageStore(pglite.db);
    },
  ],
];

describe.each(STORES)("Q&A limits: %s", (_name, makeStore) => {
  let at = new Date("2026-12-03T10:00:00+01:00");
  const budget = async (limits = LIMITS) => new QaBudget(await makeStore(), limits, () => at);

  it("lets a visitor ask up to the daily limit, then refuses", async () => {
    at = new Date("2026-12-03T10:00:00+01:00");
    const b = await budget();
    for (let i = 0; i < 3; i++) {
      const admission = await b.admit("visitor-a");
      expect(admission.ok).toBe(true);
      if (admission.ok) await b.settle(admission.ticket, ONE_QUESTION);
    }

    expect(await b.admit("visitor-a")).toEqual({ ok: false, reason: "visitor_limit" });
    expect(await b.status("visitor-a")).toEqual({ open: false, reason: "visitor_limit" });
    expect((await b.admit("visitor-b")).ok).toBe(true);
  });

  it("counts a question as soon as it is let through, before it finishes", async () => {
    at = new Date("2026-12-03T10:00:00+01:00");
    const b = await budget();
    await Promise.all([b.admit("visitor-a"), b.admit("visitor-a"), b.admit("visitor-a")]);

    expect(await b.status("visitor-a")).toEqual({ open: false, reason: "visitor_limit" });
  });

  it("opens again on the next day in Prague, not in UTC", async () => {
    at = new Date("2026-12-03T10:00:00+01:00");
    const b = await budget();
    for (let i = 0; i < 3; i++) await b.admit("visitor-a");

    at = new Date("2026-12-03T23:30:00Z"); // already 4 December in Prague
    expect(await b.status("visitor-a")).toEqual({ open: true, questionsLeftToday: 3 });
  });

  it("stops everyone when the month's budget is spent, and says so", async () => {
    at = new Date("2026-12-03T10:00:00+01:00");
    const b = await budget({ perVisitorPerDay: 100, monthlyBudgetUsd: 0.1, reserveUsd: 0.05 });
    const first = await b.admit("visitor-a");
    const second = await b.admit("visitor-b");
    expect(first.ok && second.ok).toBe(true);

    // Two reserved estimates fill the budget, even before either question finishes.
    expect(await b.admit("visitor-c")).toEqual({ ok: false, reason: "budget_spent" });
    expect(await b.status("visitor-c")).toEqual({ open: false, reason: "budget_spent" });
  });

  it("charges the actual cost once a question finishes, which frees the rest of the reserve", async () => {
    at = new Date("2026-12-03T10:00:00+01:00");
    const b = await budget({ perVisitorPerDay: 100, monthlyBudgetUsd: 0.1, reserveUsd: 0.05 });
    for (const visitor of ["a", "b"]) {
      const admission = await b.admit(visitor);
      if (admission.ok) await b.settle(admission.ticket, ONE_QUESTION);
    }

    // Two questions at about $0.02 leave room for another reserve of $0.05.
    expect((await b.admit("c")).ok).toBe(true);
  });

  it("starts a new budget each month", async () => {
    at = new Date("2026-11-30T10:00:00+01:00");
    const b = await budget({ perVisitorPerDay: 100, monthlyBudgetUsd: 0.05, reserveUsd: 0.05 });
    await b.admit("visitor-a");
    expect(await b.status("visitor-b")).toEqual({ open: false, reason: "budget_spent" });

    at = new Date("2026-12-01T00:30:00+01:00");
    expect((await b.status("visitor-b")).open).toBe(true);
  });
});

describe("Q&A usage storage", () => {
  it("stores no question, answer or IP address", async () => {
    const rows = await pglite.db.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_name = 'qa_usage' order by column_name`,
    );
    expect(rows.map((r) => r.column_name)).toEqual([
      "asked_at",
      "cost_usd",
      "day",
      "id",
      "input_tokens",
      "month",
      "output_tokens",
      "settled",
      "visitor",
    ]);
  });
});

describe("visitor ids", () => {
  const morning = new Date("2026-12-03T09:00:00+01:00");

  it("are the same for one address on one day, and do not contain the address", () => {
    const id = visitorId("203.0.113.7", "secret", morning);
    expect(visitorId("203.0.113.7", "secret", new Date("2026-12-03T21:00:00+01:00"))).toBe(id);
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(id).not.toContain("203.0.113.7");
  });

  it("change with the day, the address and the secret", () => {
    const id = visitorId("203.0.113.7", "secret", morning);
    expect(visitorId("203.0.113.7", "secret", new Date("2026-12-04T09:00:00+01:00"))).not.toBe(id);
    expect(visitorId("203.0.113.8", "secret", morning)).not.toBe(id);
    expect(visitorId("203.0.113.7", "other-secret", morning)).not.toBe(id);
  });
});

describe("limits from the environment", () => {
  it("default to 10 questions per visitor per day and $5 a month", () => {
    expect(qaLimitsFromEnv({})).toMatchObject({ perVisitorPerDay: 10, monthlyBudgetUsd: 5 });
  });

  it("can be changed, and reject nonsense", () => {
    expect(qaLimitsFromEnv({ QA_VISITOR_DAILY_LIMIT: "3", QA_MONTHLY_BUDGET_USD: "2.5" })).toMatchObject({
      perVisitorPerDay: 3,
      monthlyBudgetUsd: 2.5,
    });
    expect(() => qaLimitsFromEnv({ QA_MONTHLY_BUDGET_USD: "lots" })).toThrow(/QA_MONTHLY_BUDGET_USD/);
  });
});

describe("cost of a question", () => {
  it("uses the model's rate", () => {
    expect(costUsd(["claude-sonnet-5-5"], 1_000_000, 100_000)).toBeCloseTo(2 + 1);
  });

  it("charges the dearest model when a fallback served part of it, and the top rate for an unknown model", () => {
    expect(costUsd(["claude-haiku-5-5", "claude-sonnet-5-5"], 1_000_000, 0)).toBeCloseTo(2);
    expect(costUsd(["some-future-model"], 1_000_000, 0)).toBeCloseTo(4);
  });
});

describe("resetting Demo mode", () => {
  it("clears ticks, decisions and the Ignore list, and keeps facts and Q&A usage", async () => {
    const { db } = pglite;
    await db.query("truncate facts, collected, review_decisions, ignore_list, qa_usage restart identity");
    const repo = new PostgresRepository(db);
    await repo.saveFact({
      source: { messageId: "msg-1" },
      receivedAt: "2026-11-18T10:16:02+01:00",
      extraction: {
        kind: "other",
        purchaseType: null,
        merchantName: null,
        merchantOrderNumber: null,
        orderedAt: null,
        items: [],
        parcels: [],
        eventAt: null,
        unsure: false,
      },
    });
    await repo.setCollected({ merchantOrderNumber: "KL-204871", at: "2026-12-03T09:00:00.000Z" });
    await repo.saveDecision({ itemId: "email:msg-1", action: "remove", at: "2026-12-03T09:00:00.000Z" });
    await repo.addIgnored({ kind: "merchant", value: "Zelený trh" });
    await new QaBudget(new PostgresQaUsageStore(db), LIMITS).admit("visitor-a");

    await clearDemoChoices(db);

    expect(await repo.listFacts()).toHaveLength(1);
    expect(await repo.listCollected()).toEqual([]);
    expect(await repo.listDecisions()).toEqual([]);
    expect(await repo.listIgnored()).toEqual([]);
    expect(await db.query("select id from qa_usage")).toHaveLength(1);
  });

  it("runs only for a request with the cron secret", () => {
    expect(isAuthorizedCron("Bearer s3cret", "s3cret")).toBe(true);
    expect(isAuthorizedCron("Bearer wrong", "s3cret")).toBe(false);
    expect(isAuthorizedCron(null, "s3cret")).toBe(false);
    // With no secret configured, nobody can trigger it, not even with "Bearer undefined".
    expect(isAuthorizedCron("Bearer undefined", undefined)).toBe(false);
    expect(isAuthorizedCron("Bearer ", "")).toBe(false);
  });
});

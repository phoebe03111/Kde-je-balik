import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InMemoryMailboxCheckLog, PostgresMailboxCheckLog } from "../src/adapters/mailbox-check-logs";
import type { SqlRunner } from "../src/adapters/postgres-repository";
import type { IngestOptions, IngestResult } from "../src/core/index";
import {
  checkWindowDays,
  runMailboxCheck,
  type CheckResult,
  type MailboxCheckLog,
} from "../src/core/mailbox-check";

const NOW = new Date("2026-12-04T07:30:00Z");

describe("which days a check reads", () => {
  it("reads the whole backfill window when no check has succeeded yet", () => {
    expect(checkWindowDays(null, NOW, 90)).toBe(90);
  });

  it("reads since the last ok check plus two days, at least three", () => {
    expect(checkWindowDays("2026-12-03T07:30:00Z", NOW, 90)).toBe(3);
    expect(checkWindowDays("2026-11-27T07:30:00Z", NOW, 90)).toBe(9);
  });

  it("never reads further back than the backfill window", () => {
    expect(checkWindowDays("2026-06-01T07:30:00Z", NOW, 90)).toBe(90);
  });
});

/** An ingest that reports a fixed result, or throws, and remembers what it was asked. */
function fakeIngest(result: Omit<IngestResult, "orders"> | Error) {
  const calls: { days: number; options: IngestOptions }[] = [];
  return {
    calls,
    ingestFor: (days: number) => ({
      ingest: async (options: IngestOptions): Promise<IngestResult> => {
        calls.push({ days, options });
        if (result instanceof Error) throw result;
        return { orders: [], ...result };
      },
      costUsd: () => 0.04,
    }),
  };
}

describe("running a mailbox check", () => {
  const run = (log: MailboxCheckLog, ingest: ReturnType<typeof fakeIngest>, now = NOW) =>
    runMailboxCheck({ log, trigger: "scheduled", now: () => now, backfillDays: 90, limit: 50, ...ingest });

  it("records an ok check, and the next check reads only since then", async () => {
    const log = new InMemoryMailboxCheckLog();
    const first = fakeIngest({ read: 3, failed: 0, waiting: 0 });
    expect(await run(log, first)).toMatchObject({ outcome: "ok", read: 3, days: 90, costUsd: 0.04 });
    expect(first.calls[0]!.options).toEqual({ limit: 50, skipFailed: true });

    const second = fakeIngest({ read: 0, failed: 0, waiting: 0 });
    await run(log, second, new Date("2026-12-05T07:30:00Z"));
    expect(second.calls[0]!.days).toBe(3);
    expect(await log.latest()).toMatchObject({ outcome: "ok", trigger: "scheduled", finishedAt: "2026-12-05T07:30:00.000Z" });
  });

  it("names partial and over-limit checks, which do not move the window forward", async () => {
    const log = new InMemoryMailboxCheckLog();
    await run(log, fakeIngest({ read: 1, failed: 0, waiting: 0 }), new Date("2026-12-01T07:30:00Z"));
    expect(await run(log, fakeIngest({ read: 4, failed: 2, waiting: 0 }), new Date("2026-12-02T07:30:00Z"))).toMatchObject({
      outcome: "partial",
    });
    expect(await run(log, fakeIngest({ read: 50, failed: 0, waiting: 70 }), new Date("2026-12-03T07:30:00Z"))).toMatchObject({
      outcome: "over_limit",
      waiting: 70,
    });
    const next = fakeIngest({ read: 0, failed: 0, waiting: 0 });
    await run(log, next);
    expect(next.calls[0]!.days).toBe(5);
  });

  it("records a failed run with a short error line instead of throwing", async () => {
    const log = new InMemoryMailboxCheckLog();
    const result = await run(log, fakeIngest(new Error("Gmail answered 401\n  invalid_grant")));
    expect(result).toMatchObject({ outcome: "failed", error: "Error: Gmail answered 401 invalid_grant" });
    expect(await log.latest()).toMatchObject({ outcome: "failed", error: "Error: Gmail answered 401 invalid_grant" });
    expect(await log.lastOkAt()).toBeNull();
  });

  it("records a failure to even set up the run, such as a missing Gmail login", async () => {
    const log = new InMemoryMailboxCheckLog();
    const result = await runMailboxCheck({
      log,
      trigger: "scheduled",
      now: () => NOW,
      backfillDays: 90,
      ingestFor: () => {
        throw new Error("Not logged in to Gmail yet: run pnpm gmail:login");
      },
    });
    expect(result).toMatchObject({ outcome: "failed", costUsd: null, error: "Error: Not logged in to Gmail yet: run pnpm gmail:login" });
    expect(await log.latest()).toMatchObject({ outcome: "failed" });
  });

  it("reads the whole backfill window for a manual catch-up", async () => {
    const log = new InMemoryMailboxCheckLog();
    await run(log, fakeIngest({ read: 0, failed: 0, waiting: 0 }), new Date("2026-12-03T07:30:00Z"));
    const manual = fakeIngest({ read: 0, failed: 0, waiting: 0 });
    await runMailboxCheck({ log, trigger: "manual", now: () => NOW, backfillDays: 90, fullWindow: true, ...manual });
    expect(manual.calls[0]).toEqual({ days: 90, options: { limit: undefined, skipFailed: true } });
  });

  it("does not run while another check is running, unless that one is over two hours old", async () => {
    const log = new InMemoryMailboxCheckLog();
    await log.start("manual", "2026-12-04T07:00:00Z");
    const blocked = fakeIngest({ read: 0, failed: 0, waiting: 0 });
    expect(await run(log, blocked)).toBeNull();
    expect(blocked.calls).toEqual([]);

    expect(await run(log, fakeIngest({ read: 0, failed: 0, waiting: 0 }), new Date("2026-12-04T09:30:00Z"))).toMatchObject({
      outcome: "ok",
    });
  });
});

describe("mailbox check log on Postgres (PGlite)", () => {
  let pg: PGlite;
  let log: PostgresMailboxCheckLog;
  beforeAll(async () => {
    pg = await PGlite.create();
    const dir = join(import.meta.dirname, "..", "supabase", "migrations");
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await pg.exec(readFileSync(join(dir, f), "utf8"));
    const db: SqlRunner = { query: async (text, params) => (await pg.query(text, params)).rows as never[] };
    log = new PostgresMailboxCheckLog(db);
  });
  afterAll(() => pg.close());

  it("starts, blocks a second start, finishes, and reports the latest and last ok check", async () => {
    expect(await log.latest()).toBeNull();
    const id = await log.start("scheduled", "2026-12-04T07:30:00.000Z");
    expect(id).not.toBeNull();
    expect(await log.start("manual", "2026-12-04T07:31:00.000Z")).toBeNull();
    expect(await log.latest()).toMatchObject({ startedAt: "2026-12-04T07:30:00.000Z", finishedAt: null, outcome: null });

    const ok: CheckResult = { outcome: "ok", read: 2, failed: 0, waiting: 0, costUsd: 0.03, error: null };
    await log.finish(id!, "2026-12-04T07:32:00.000Z", ok);
    expect(await log.latest()).toEqual({
      trigger: "scheduled",
      startedAt: "2026-12-04T07:30:00.000Z",
      finishedAt: "2026-12-04T07:32:00.000Z",
      ...ok,
    });

    const failedId = await log.start("manual", "2026-12-05T07:30:00.000Z");
    await log.finish(failedId!, "2026-12-05T07:30:05.000Z", { ...ok, outcome: "failed", read: 0, error: "boom" });
    expect(await log.latest()).toMatchObject({ outcome: "failed", error: "boom" });
    expect(await log.lastOkAt()).toBe("2026-12-04T07:30:00.000Z");
  });

  it("lets a new check start once an unfinished one is over two hours old", async () => {
    await pg.exec("truncate mailbox_checks");
    await log.start("scheduled", "2026-12-06T07:30:00.000Z");
    expect(await log.start("manual", "2026-12-06T09:31:00.000Z")).not.toBeNull();
  });
});

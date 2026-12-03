import { createHmac } from "node:crypto";
import type { SqlRunner } from "../src/adapters/postgres-repository";
import { costUsd } from "../src/adapters/anthropic-prices";

/**
 * Demo mode's limits on Q&A, so the public cannot exhaust the API budget:
 * a number of questions per visitor per day, and a spend cap per month.
 * Days and months are in Prague time.
 */
export interface QaLimits {
  perVisitorPerDay: number;
  monthlyBudgetUsd: number;
  /** Reserved per question while it runs, so parallel questions cannot overshoot the cap. */
  reserveUsd: number;
}

/** The reserve is above the most a Demo question was seen to cost (about $0.07 on Sonnet 5.5). */
export const DEFAULT_QA_LIMITS: QaLimits = { perVisitorPerDay: 10, monthlyBudgetUsd: 5, reserveUsd: 0.1 };

const TIME_ZONE = "Europe/Prague";

/** Where usage is counted: Postgres in a deploy, memory when running locally without a database. */
export interface QaUsageStore {
  counts(visitor: string, day: string, month: string): Promise<{ visitorToday: number; spentThisMonth: number }>;
  /**
   * Record a question with a reserved cost, only if the visitor is under the
   * daily limit and the month stays within budget. Returns its id, or null.
   */
  reserve(visitor: string, day: string, month: string, limits: QaLimits): Promise<string | null>;
  /** Replace the reserved cost with what the question actually cost. */
  settle(id: string, cost: number, inputTokens: number, outputTokens: number): Promise<void>;
}

export type QaStatus =
  | { open: true; questionsLeftToday: number }
  | { open: false; reason: "visitor_limit" | "budget_spent" };

export interface QaUsage {
  inputTokens: number;
  outputTokens: number;
  servedBy: Iterable<string>;
}

export class QaBudget {
  constructor(
    private readonly store: QaUsageStore,
    private readonly limits: QaLimits = DEFAULT_QA_LIMITS,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private period() {
    const day = this.now().toLocaleDateString("en-CA", { timeZone: TIME_ZONE });
    return { day, month: day.slice(0, 7) };
  }

  /** Whether this visitor may ask now, without recording anything. */
  async status(visitor: string): Promise<QaStatus> {
    const { day, month } = this.period();
    const { visitorToday, spentThisMonth } = await this.store.counts(visitor, day, month);
    if (spentThisMonth + this.limits.reserveUsd > this.limits.monthlyBudgetUsd) {
      return { open: false, reason: "budget_spent" };
    }
    if (visitorToday >= this.limits.perVisitorPerDay) return { open: false, reason: "visitor_limit" };
    return { open: true, questionsLeftToday: this.limits.perVisitorPerDay - visitorToday };
  }

  /** Let a question through and count it, or say why not. */
  async admit(visitor: string): Promise<{ ok: true; ticket: string } | { ok: false; reason: "visitor_limit" | "budget_spent" }> {
    const { day, month } = this.period();
    const ticket = await this.store.reserve(visitor, day, month, this.limits);
    if (ticket) return { ok: true, ticket };
    const status = await this.status(visitor);
    // Refused but now open: a parallel question took the last slot. Report the cap it hit.
    return { ok: false, reason: status.open ? "visitor_limit" : status.reason };
  }

  /** Charge what the question really cost, whether it answered or failed. */
  async settle(ticket: string, usage: QaUsage): Promise<void> {
    await this.store.settle(
      ticket,
      costUsd(usage.servedBy, usage.inputTokens, usage.outputTokens),
      usage.inputTokens,
      usage.outputTokens,
    );
  }
}

/**
 * A visitor, as the limits see them: an HMAC of the day and their IP address.
 * The address itself is never stored, and the same visitor gets a new id each
 * day, so usage rows cannot be linked across days.
 */
export function visitorId(ip: string, secret: string, now: Date = new Date()): string {
  const day = now.toLocaleDateString("en-CA", { timeZone: TIME_ZONE });
  return createHmac("sha256", secret).update(`${day}|${ip}`).digest("hex");
}

export class PostgresQaUsageStore implements QaUsageStore {
  constructor(private readonly db: SqlRunner) {}

  async counts(visitor: string, day: string, month: string) {
    const [row] = await this.db.query<{ visitor_today: number; spent: number }>(
      `select (select count(*) from qa_usage where visitor = $1 and day = $2)::int as visitor_today,
              (select coalesce(sum(cost_usd), 0) from qa_usage where month = $3)::float8 as spent`,
      [visitor, day, month],
    );
    return { visitorToday: row!.visitor_today, spentThisMonth: row!.spent };
  }

  async reserve(visitor: string, day: string, month: string, limits: QaLimits): Promise<string | null> {
    // One statement checks both limits and inserts, so the check and the count cannot drift apart.
    const rows = await this.db.query<{ id: string }>(
      `insert into qa_usage (visitor, day, month, cost_usd)
       select $1, $2, $3, $4::float8
       where (select count(*) from qa_usage where visitor = $1 and day = $2) < $5::int
         and (select coalesce(sum(cost_usd), 0) from qa_usage where month = $3) + $4::float8 <= $6::float8
       returning id::text`,
      [visitor, day, month, limits.reserveUsd, limits.perVisitorPerDay, limits.monthlyBudgetUsd],
    );
    return rows[0]?.id ?? null;
  }

  async settle(id: string, cost: number, inputTokens: number, outputTokens: number): Promise<void> {
    await this.db.query(
      `update qa_usage set cost_usd = $2::float8, input_tokens = $3::int, output_tokens = $4::int, settled = true
       where id = $1::bigint`,
      [id, cost, inputTokens, outputTokens],
    );
  }
}

export class InMemoryQaUsageStore implements QaUsageStore {
  private rows: { id: string; visitor: string; day: string; month: string; cost: number }[] = [];

  async counts(visitor: string, day: string, month: string) {
    return {
      visitorToday: this.rows.filter((r) => r.visitor === visitor && r.day === day).length,
      spentThisMonth: this.rows.filter((r) => r.month === month).reduce((sum, r) => sum + r.cost, 0),
    };
  }

  async reserve(visitor: string, day: string, month: string, limits: QaLimits): Promise<string | null> {
    const { visitorToday, spentThisMonth } = await this.counts(visitor, day, month);
    if (visitorToday >= limits.perVisitorPerDay) return null;
    if (spentThisMonth + limits.reserveUsd > limits.monthlyBudgetUsd) return null;
    const id = String(this.rows.length + 1);
    this.rows.push({ id, visitor, day, month, cost: limits.reserveUsd });
    return id;
  }

  async settle(id: string, cost: number): Promise<void> {
    const row = this.rows.find((r) => r.id === id);
    if (row) row.cost = cost;
  }
}

/** Limits from the environment, each falling back to the default. */
export function qaLimitsFromEnv(env: Record<string, string | undefined> = process.env): QaLimits {
  const number = (name: string, fallback: number) => {
    const raw = env[name];
    if (raw === undefined || raw === "") return fallback;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a non-negative number`);
    return value;
  };
  return {
    perVisitorPerDay: number("QA_VISITOR_DAILY_LIMIT", DEFAULT_QA_LIMITS.perVisitorPerDay),
    monthlyBudgetUsd: number("QA_MONTHLY_BUDGET_USD", DEFAULT_QA_LIMITS.monthlyBudgetUsd),
    reserveUsd: DEFAULT_QA_LIMITS.reserveUsd,
  };
}

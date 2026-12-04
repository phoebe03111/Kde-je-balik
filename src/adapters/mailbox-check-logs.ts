import type { CheckResult, CheckTrigger, MailboxCheck, MailboxCheckLog } from "../core/mailbox-check";
import type { SqlRunner } from "./postgres-repository";

/** A check that has not finished after this long is taken as dead, so it no longer blocks new ones. */
export const STALE_CHECK_MS = 2 * 60 * 60 * 1000;

/** Mailbox checks in memory, for tests. */
export class InMemoryMailboxCheckLog implements MailboxCheckLog {
  readonly checks: MailboxCheck[] = [];

  async start(trigger: CheckTrigger, at: string): Promise<number | null> {
    const running = this.checks.some(
      (c) => c.finishedAt === null && Date.parse(at) - Date.parse(c.startedAt) < STALE_CHECK_MS,
    );
    if (running) return null;
    this.checks.push({
      trigger,
      startedAt: at,
      finishedAt: null,
      outcome: null,
      read: 0,
      failed: 0,
      waiting: 0,
      costUsd: null,
      error: null,
    });
    return this.checks.length - 1;
  }

  async finish(id: number, at: string, result: CheckResult): Promise<void> {
    Object.assign(this.checks[id]!, { finishedAt: at, ...result });
  }

  async latest(): Promise<MailboxCheck | null> {
    return this.checks.at(-1) ?? null;
  }

  async lastOkAt(): Promise<string | null> {
    return this.checks.findLast((c) => c.outcome === "ok")?.startedAt ?? null;
  }
}

interface Row {
  trigger: CheckTrigger;
  started_at: Date | string;
  finished_at: Date | string | null;
  outcome: MailboxCheck["outcome"];
  read: number;
  failed: number;
  waiting: number;
  cost_usd: number | null;
  error: string | null;
}

const iso = (value: Date | string) => new Date(value).toISOString();

/** Mailbox checks in Personal mode's database (`mailbox_checks`). */
export class PostgresMailboxCheckLog implements MailboxCheckLog {
  constructor(private readonly db: SqlRunner) {}

  async start(trigger: CheckTrigger, at: string): Promise<number | null> {
    // One statement, so two checks starting together cannot both see "nothing running".
    const rows = await this.db.query<{ id: string | number }>(
      `insert into mailbox_checks (trigger, started_at)
       select $1, $2::timestamptz
       where not exists (
         select 1 from mailbox_checks
         where finished_at is null and started_at > $2::timestamptz - make_interval(secs => $3)
       )
       returning id`,
      [trigger, at, STALE_CHECK_MS / 1000],
    );
    return rows[0] ? Number(rows[0].id) : null;
  }

  async finish(id: number, at: string, result: CheckResult): Promise<void> {
    await this.db.query(
      `update mailbox_checks
       set finished_at = $2, outcome = $3, read = $4, failed = $5, waiting = $6, cost_usd = $7, error = $8
       where id = $1`,
      [id, at, result.outcome, result.read, result.failed, result.waiting, result.costUsd, result.error],
    );
  }

  async latest(): Promise<MailboxCheck | null> {
    const [row] = await this.db.query<Row>(
      `select trigger, started_at, finished_at, outcome, read, failed, waiting, cost_usd, error
       from mailbox_checks order by started_at desc, id desc limit 1`,
    );
    if (!row) return null;
    return {
      trigger: row.trigger,
      startedAt: iso(row.started_at),
      finishedAt: row.finished_at === null ? null : iso(row.finished_at),
      outcome: row.outcome,
      read: row.read,
      failed: row.failed,
      waiting: row.waiting,
      costUsd: row.cost_usd,
      error: row.error,
    };
  }

  async lastOkAt(): Promise<string | null> {
    const [row] = await this.db.query<{ started_at: Date | string }>(
      "select started_at from mailbox_checks where outcome = 'ok' order by started_at desc limit 1",
    );
    return row ? iso(row.started_at) : null;
  }
}

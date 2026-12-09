/**
 * The mailbox check (tickets 13 and 28): one ingest run in Personal mode, from
 * the page's "Check for new mail" button or by hand, and the record of how it went. The record holds counts, an
 * error message and times only: never a subject, sender or body.
 */
import type { IngestOptions, IngestResult } from "./index";

/** `scheduled` only on old records: the daily job was replaced by the button (ticket 28). */
export type CheckTrigger = "button" | "manual" | "scheduled";

/**
 * - `ok`: every new email was read.
 * - `partial`: some emails failed and are tried again next run.
 * - `over_limit`: more new emails than the limit; the rest wait for the next run.
 * - `failed`: the run stopped (Gmail, the database or the login failed).
 */
export type CheckOutcome = "ok" | "partial" | "over_limit" | "failed";

export interface MailboxCheck {
  trigger: CheckTrigger;
  startedAt: string;
  /** Null while the check runs (or if the process died mid-run). */
  finishedAt: string | null;
  outcome: CheckOutcome | null;
  read: number;
  failed: number;
  waiting: number;
  costUsd: number | null;
  error: string | null;
}

export interface CheckResult {
  outcome: CheckOutcome;
  read: number;
  failed: number;
  waiting: number;
  costUsd: number | null;
  error: string | null;
}

/** Where checks are recorded. Personal mode keeps them in its own database. */
export interface MailboxCheckLog {
  /**
   * Record that a check starts and return its id, or null when another check
   * started within the last two hours has not finished: then this one must not run.
   */
  start(trigger: CheckTrigger, at: string): Promise<number | null>;
  finish(id: number, at: string, result: CheckResult): Promise<void>;
  /** The most recent check, finished or not. */
  latest(): Promise<MailboxCheck | null>;
  /** When the last `ok` check started: everything received before then was read. */
  lastOkAt(): Promise<string | null>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How many days back a check reads: since the last `ok` check, plus two days
 * of margin for late-arriving mail and clock skew, at least 3 and at most the
 * backfill window. A missed, failed, partial or over-limit check does not move
 * the start, so the next one covers its days too. Emails already stored are
 * skipped by ingest, so the overlap costs nothing.
 */
export function checkWindowDays(lastOkAt: string | null, now: Date, backfillDays: number): number {
  if (!lastOkAt) return backfillDays;
  const since = Math.ceil((now.getTime() - Date.parse(lastOkAt)) / DAY_MS);
  return Math.min(backfillDays, Math.max(3, since + 2));
}

function outcomeOf(result: Pick<IngestResult, "failed" | "waiting">): CheckOutcome {
  if (result.waiting > 0) return "over_limit";
  if (result.failed > 0) return "partial";
  return "ok";
}

/** An error as a short line for the record. */
function describe(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text.replace(/\s+/g, " ").slice(0, 300);
}

export interface RunCheckDeps {
  log: MailboxCheckLog;
  trigger: CheckTrigger;
  now: () => Date;
  backfillDays: number;
  /** Builds an ingest over the given window, and how much the model cost so far. */
  ingestFor(days: number): {
    ingest(options: IngestOptions): Promise<IngestResult>;
    costUsd(): number | null;
  };
  limit?: number;
  /** Read the whole backfill window, whatever the last ok check (a manual catch-up). */
  fullWindow?: boolean;
}

/**
 * Run one check and record it. Returns null when another check is running.
 * Never throws for a failed run: the failure is recorded and returned.
 */
export async function runMailboxCheck(deps: RunCheckDeps): Promise<(CheckResult & { days: number }) | null> {
  const started = deps.now();
  const id = await deps.log.start(deps.trigger, started.toISOString());
  if (id === null) return null;
  const days = deps.fullWindow ? deps.backfillDays : checkWindowDays(await deps.log.lastOkAt(), started, deps.backfillDays);
  let run: ReturnType<RunCheckDeps["ingestFor"]> | null = null;
  let result: CheckResult;
  try {
    // Inside the try: a missing Gmail login fails here, and is recorded like any other failure.
    run = deps.ingestFor(days);
    const ingested = await run.ingest({ limit: deps.limit, skipFailed: true });
    result = {
      outcome: outcomeOf(ingested),
      read: ingested.read,
      failed: ingested.failed,
      waiting: ingested.waiting,
      costUsd: run.costUsd(),
      error: null,
    };
  } catch (error) {
    result = { outcome: "failed", read: 0, failed: 0, waiting: 0, costUsd: run?.costUsd() ?? null, error: describe(error) };
  }
  await deps.log.finish(id, deps.now().toISOString(), result);
  return { ...result, days };
}

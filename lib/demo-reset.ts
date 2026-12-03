import type { SqlRunner } from "../src/adapters/postgres-repository";

/**
 * Puts Demo mode back to the seeded corpus: clears what visitors changed
 * (Collected ticks, Review queue decisions, the Ignore list). Facts stay,
 * since they are the seeded corpus, and so does Q&A usage, which the spend cap
 * counts.
 */
export async function clearDemoChoices(db: SqlRunner): Promise<void> {
  await db.query("delete from collected");
  await db.query("delete from review_decisions");
  await db.query("delete from ignore_list");
}

/** Whether a request may run the nightly reset: Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`. */
export function isAuthorizedCron(authorization: string | null, secret: string | undefined): boolean {
  return Boolean(secret) && authorization === `Bearer ${secret}`;
}

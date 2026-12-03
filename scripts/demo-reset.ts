/**
 * Put Demo mode back to the seeded corpus by hand, the same as the nightly
 * Vercel Cron job: clears Collected ticks, Review decisions and the Ignore list.
 *
 *   pnpm demo:reset     (reads REPOSITORY and DATABASE_URL from .env.local)
 */
import { sqlFromEnv } from "../src/adapters/repository-from-env";
import { clearDemoChoices } from "../lib/demo-reset";

const db = sqlFromEnv();
if (!db) {
  console.log("REPOSITORY is memory: Demo mode resets itself on every restart. Nothing to do.");
} else {
  await clearDemoChoices(db);
  console.log("Demo data reset: Collected ticks, Review decisions and the Ignore list are cleared.");
  await db.end();
}

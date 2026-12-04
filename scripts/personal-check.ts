/**
 * Personal mode: the daily mailbox check (ticket 13).
 *
 *   pnpm personal:check
 *
 * Reads the Gmail mail received since the last ok check (plus two days of
 * margin), at most MAILBOX_CHECK_LIMIT new emails (50 by default, about $0.70),
 * and records the outcome so the app can show it. Run by the launchd job that
 * scripts/mailbox-check-launchd.sh installs; can be run by hand too.
 *
 * Prints times, counts and cost only.
 */
import { personalMailboxCheck } from "../lib/personal-check";

const result = await personalMailboxCheck("scheduled");
const stamp = new Date().toISOString();
if (!result) {
  console.log(`${stamp} skipped: another mailbox check is still running`);
} else {
  const { outcome, read, failed, waiting, costUsd, error, days } = result;
  const cost = costUsd === null ? "" : `, about $${costUsd.toFixed(2)}`;
  console.log(`${stamp} ${outcome}: last ${days} days, ${read} read, ${failed} failed, ${waiting} waiting${cost}`);
  if (error) console.log(`  ${error}`);
}
process.exit(result?.outcome === "failed" ? 1 : 0);

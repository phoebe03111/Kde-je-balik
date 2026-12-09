/**
 * Personal mode: read new mail from Gmail (read-only) and track its Orders.
 *
 *   pnpm personal:ingest            read and extract new matching mail
 *   pnpm personal:ingest --dry-run  count and price the mail that would be read, and
 *                                   show which sender domains it comes from; no model calls
 *
 * Each new email costs one extraction, so run --dry-run first. Emails already
 * stored are never read again.
 *
 * The dry run prints domains and counts only: never a subject, body, snippet,
 * display name or full address. It writes nothing anywhere.
 */
import { GmailMailSource } from "../src/adapters/gmail-mail-source";
import { topDomains } from "../src/adapters/gmail-senders";
import { createCore } from "../src/core/index";
import { personalMailboxCheck } from "../lib/personal-check";
import { personalDeps } from "../lib/personal-deps";

/**
 * What one extraction costs on Sonnet 5.5: about $0.007 for a short email
 * (measured on the synthetic corpus, evals/history.md), up to about $0.02 for a
 * long HTML email cut at MAX_BODY_CHARS (about 8.5k input and 400 output tokens).
 */
const USD_PER_EMAIL = { low: 0.007, high: 0.02 };

const estimate = (emails: number) =>
  `about $${(emails * USD_PER_EMAIL.low).toFixed(2)}-${(emails * USD_PER_EMAIL.high).toFixed(2)}`;

const deps = personalDeps();
const mail = deps.mailSource as GmailMailSource;
const stored = new Set((await deps.repository.listFacts()).map((f) => f.source.messageId));
const ids = await mail.listIds();
const fresh = ids.filter((id) => !stored.has(id));
console.log(`Gmail search: ${mail.query()}\n`);

if (process.argv.includes("--dry-run")) {
  const excluding = mail.query() !== mail.withExclude([]).query();
  if (excluding) {
    const before = (await mail.withExclude([]).listIds()).filter((id) => !stored.has(id)).length;
    console.log(`Without GMAIL_EXCLUDE: ${before} new emails, ${estimate(before)}.`);
  }
  console.log(`${excluding ? "With GMAIL_EXCLUDE: " : ""}${ids.length} matching emails, ${fresh.length} not read yet.`);
  console.log(`Estimated extraction cost for ${fresh.length} emails: ${estimate(fresh.length)}.\n`);

  process.stderr.write(`Looking up the sender domain of ${ids.length} emails (From header only)…\n`);
  const { top, others } = topDomains(await mail.senderDomains(ids));
  const width = Math.max(...top.map((d) => d.domain.length), 6);
  console.log("Top sender domains of the matching emails:");
  for (const { domain, count } of top) console.log(`  ${domain.padEnd(width)}  ${count}`);
  if (others > 0) console.log(`  ${"others".padEnd(width)}  ${others}`);
  console.log("\nNothing was read or stored. To leave domains out, list them in GMAIL_EXCLUDE (comma-separated).");
} else {
  console.log(`${ids.length} matching emails, ${fresh.length} not read yet.`);
  // Recorded as a manual mailbox check, so the app shows it like a button check.
  const result = await personalMailboxCheck("manual");
  if (!result) {
    console.log("Another mailbox check is running (from the page?). Try again when it has finished.");
  } else {
    const orders = await createCore(deps).orders();
    console.log(`${result.outcome}: ${result.read} read, ${result.failed} failed. Tracking ${orders.length} orders.`);
    if (result.costUsd !== null) console.log(`About $${result.costUsd.toFixed(2)}`);
    if (result.error) console.log(result.error);
  }
}
process.exit(0);

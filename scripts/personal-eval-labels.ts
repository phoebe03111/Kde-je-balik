/**
 * Personal mode: draft labels for the private real-mail eval (ticket 31).
 *
 *   pnpm personal:eval-labels            pick, fetch and draft
 *   pnpm personal:eval-labels --dry-run  only count what would be added; reads the database, not Gmail
 *
 * Picks the emails to label (see evals/private-labels.ts), fetches each new
 * one from Gmail once and saves it to .private/real-eval/emails/, and adds a
 * draft label for it to .private/real-eval/labels.json with `reviewed: false`.
 * Labels already in the file are left as they are, so it is safe to run again
 * after more mail has been read.
 *
 * Free: reads the Personal database and Gmail (read-only), calls no model.
 * Prints counts only. Then check each label against its email, fix it, and
 * set `reviewed: true`; only reviewed labels are scored by
 * `pnpm eval --corpus private`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { assertPrivatePath, privateEvalDir, privatePaths, readLabels, readSnapshot, STRATA } from "../evals/private-corpus";
import { planLabels, toLabel } from "../evals/private-labels";
import { personalDeps } from "../lib/personal-deps";

const dir = privateEvalDir();
const paths = privatePaths(dir);
for (const path of [dir, paths.emails, paths.labels]) assertPrivatePath(path);

const { repository, mailSource } = personalDeps();
const existing = readLabels(dir);
const planned = planLabels({
  facts: await repository.listFacts(),
  decisions: await repository.listDecisions(),
  ignored: await repository.listIgnored(),
  existing,
});

if (process.argv.includes("--dry-run")) {
  for (const stratum of STRATA) {
    const n = planned.filter((p) => p.stratum === stratum).length;
    console.log(`  ${stratum.padEnd(10)} ${n} to add, ${existing.filter((l) => l.stratum === stratum).length} already there`);
  }
  console.log("\nNothing was fetched or written.");
  process.exit(0);
}

mkdirSync(paths.emails, { recursive: true });
const added = [];
let gone = 0;
for (const [i, plan] of planned.entries()) {
  process.stderr.write(`\rfetching ${i + 1}/${planned.length}`);
  let message = readSnapshot(dir, plan.messageId);
  if (!message) {
    // Deleted or moved to Spam or Trash since it was read: nothing to label.
    message = await mailSource.get(plan.messageId);
    if (!message) {
      gone++;
      continue;
    }
    writeFileSync(paths.email(plan.messageId), JSON.stringify(message, null, 2) + "\n");
  }
  added.push(toLabel(plan, message));
}
if (planned.length > 0) process.stderr.write("\n");

const labels = [...existing, ...added];
writeFileSync(paths.labels, JSON.stringify({ labels }, null, 2) + "\n");

console.log(`Labels: ${added.length} added, ${existing.length} already there.`);
for (const stratum of STRATA) {
  const all = labels.filter((l) => l.stratum === stratum);
  console.log(`  ${stratum.padEnd(10)} ${all.length} labelled, ${all.filter((l) => l.reviewed).length} reviewed`);
}
if (gone > 0) console.log(`Skipped ${gone} email(s) no longer in Gmail.`);
console.log(`\nReview each label in ${paths.labels} against its email, then set "reviewed": true.`);
process.exit(0);

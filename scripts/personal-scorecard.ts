/**
 * Personal mode: what the person's Review queue decisions say about the agent
 * on their real mailbox (ticket 17).
 *
 *   pnpm personal:scorecard
 *
 * Read-only and free: reads the Personal database only. No model call, no
 * Gmail call, nothing written. Prints counts only: never a subject, body,
 * merchant name, order or tracking number.
 */
import { createCore } from "../src/core/index";
import { formatScorecard, reviewScorecard } from "../evals/review-scorecard";
import { personalDeps } from "../lib/personal-deps";

const deps = personalDeps();
const { repository } = deps;
const card = reviewScorecard({
  facts: await repository.listFacts(),
  decisions: await repository.listDecisions(),
  queue: await createCore(deps).reviewQueue(),
  ignored: await repository.listIgnored(),
});
console.log(formatScorecard(card).join("\n"));
process.exit(0);

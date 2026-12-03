/**
 * Personal mode: read new mail from Gmail (read-only) and track its Orders.
 *
 *   pnpm personal:ingest            read and extract new matching mail
 *   pnpm personal:ingest --dry-run  only count the mail that would be read; no model calls
 *
 * Each new email costs one extraction, so run --dry-run first to see how many
 * there are. Emails already stored are never read again.
 */
import { AnthropicLlmClient } from "../src/adapters/anthropic-llm-client";
import { costUsd } from "../src/adapters/anthropic-prices";
import { GmailMailSource } from "../src/adapters/gmail-mail-source";
import { createCore } from "../src/core/index";
import { personalDeps } from "../lib/personal-deps";

/**
 * What one extraction costs on Sonnet 5.5: about $0.007 for a short email
 * (measured on the synthetic corpus, evals/history.md), up to about $0.02 for a
 * long HTML email cut at MAX_BODY_CHARS (about 8.5k input and 400 output tokens).
 */
const USD_PER_EMAIL = { low: 0.007, high: 0.02 };

const deps = personalDeps();
const mail = deps.mailSource as GmailMailSource;
const stored = new Set((await deps.repository.listFacts()).map((f) => f.source.messageId));
const ids = await mail.listIds();
const fresh = ids.filter((id) => !stored.has(id));
console.log(`Gmail search: ${mail.query()}`);
console.log(`${ids.length} matching emails, ${fresh.length} not read yet.`);

if (process.argv.includes("--dry-run")) {
  const low = (fresh.length * USD_PER_EMAIL.low).toFixed(2);
  const high = (fresh.length * USD_PER_EMAIL.high).toFixed(2);
  console.log(`Estimated extraction cost for ${fresh.length} emails: about $${low}-${high}. Nothing was read.`);
} else {
  const llm = deps.llm as AnthropicLlmClient;
  const { orders } = await createCore(deps).ingest();
  const { inputTokens, outputTokens, servedBy } = llm.usage;
  console.log(`Done. Tracking ${orders.length} orders.`);
  console.log(`Tokens: ${inputTokens} in, ${outputTokens} out, about $${costUsd(servedBy, inputTokens, outputTokens).toFixed(2)}`);
}
process.exit(0);

/**
 * Re-record the deterministic-test recordings from the live LLM client.
 * Run after a prompt or model change, then run `pnpm test`.
 *
 *   pnpm record                      every email in test/fixtures/emails/
 *   pnpm record <id> [<id> ...]      only these emails
 *
 * Writes test/fixtures/recorded/<id>.json, the raw extraction as the model
 * returned it (before the core sanitises it). If a test then fails, fix the
 * test or the core, not the recording.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AnthropicLlmClient } from "../src/adapters/anthropic-llm-client.js";
import type { MailMessage } from "../src/core/index.js";
import { mapWithConcurrency } from "../evals/concurrency.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "test", "fixtures");
const requested = process.argv.slice(2);
const ids = requested.length > 0
  ? requested
  : readdirSync(join(fixtures, "emails")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();

const llm = new AnthropicLlmClient();
console.log(`Recording ${ids.length} extractions with ${llm.model}`);

await mapWithConcurrency(ids, 4, async (id) => {
  const message = JSON.parse(readFileSync(join(fixtures, "emails", `${id}.json`), "utf8")) as MailMessage;
  const extraction = await llm.extract(message);
  writeFileSync(join(fixtures, "recorded", `${id}.json`), JSON.stringify(extraction, null, 2) + "\n");
  console.log(`  ${id}`);
});
console.log("Done. Now run: pnpm test");

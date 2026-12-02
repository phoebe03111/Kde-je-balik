/**
 * Re-record the deterministic-test recordings from the live LLM clients.
 * Run after a prompt or model change, then run `pnpm test`.
 *
 *   pnpm record                      every email and every question
 *   pnpm record <id> [<id> ...]      only these email or question ids
 *
 * Writes test/fixtures/recorded/<email id>.json, the raw extraction as the
 * model returned it (before the core sanitises it), then
 * test/fixtures/recorded-qa/<question id>.json, the tool calls and the answer
 * of a live Q&A run over the whole fixture mailbox (ingested from the
 * extraction recordings, with the planted Item from test/fixtures/load.ts). If a test then fails, fix the test or the core, not
 * the recording.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AnthropicLlmClient } from "../src/adapters/anthropic-llm-client.js";
import { AnthropicQaAgent } from "../src/adapters/anthropic-qa-agent.js";
import { InMemoryRepository } from "../src/adapters/in-memory-repository.js";
import { RecordedLlmClient } from "../src/adapters/recorded-llm-client.js";
import type { QaRecording } from "../src/adapters/recorded-qa-agent.js";
import { StaticMailSource } from "../src/adapters/static-mail-source.js";
import { createCore, type MailMessage, type QaAgent, type QaRequest } from "../src/core/index.js";
import { mapWithConcurrency } from "../evals/concurrency.js";
import { loadMailboxRecordings } from "../test/fixtures/load.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "test", "fixtures");
const readJson = (path: string) => JSON.parse(readFileSync(join(fixtures, path), "utf8"));
const requested = process.argv.slice(2);
const wanted = (id: string) => requested.length === 0 || requested.includes(id);

const allEmailIds = readdirSync(join(fixtures, "emails"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -5))
  .sort();
const { now, questions } = readJson("questions.json") as { now: string; questions: { id: string; question: string }[] };

// 1. Extractions.
const emailIds = allEmailIds.filter(wanted);
const llm = new AnthropicLlmClient();
console.log(`Recording ${emailIds.length} extractions with ${llm.model}`);
await mapWithConcurrency(emailIds, 4, async (id) => {
  const message = readJson(join("emails", `${id}.json`)) as MailMessage;
  const extraction = await llm.extract(message);
  writeFileSync(join(fixtures, "recorded", `${id}.json`), JSON.stringify(extraction, null, 2) + "\n");
  console.log(`  ${id}`);
});

// 2. Q&A runs, over the whole fixture mailbox as the recordings describe it.
const toRecord = questions.filter((q) => wanted(q.id));
const live = new AnthropicQaAgent();
console.log(`Recording ${toRecord.length} Q&A runs with ${live.model}`);
await mapWithConcurrency(toRecord, 4, async ({ id, question }) => {
  let recording: QaRecording | undefined;
  const capturing: QaAgent = {
    async answer(request: QaRequest) {
      const result = await live.answer(request);
      recording = { question, toolCalls: result.toolCalls, answer: result.draft };
      return result;
    },
  };
  const core = createCore({
    mailSource: new StaticMailSource(allEmailIds.map((e) => readJson(join("emails", `${e}.json`)) as MailMessage)),
    llm: new RecordedLlmClient(loadMailboxRecordings(allEmailIds)),
    repository: new InMemoryRepository(),
    qa: capturing,
    now: () => new Date(now),
  });
  await core.ingest();
  await core.ask(question);
  writeFileSync(join(fixtures, "recorded-qa", `${id}.json`), JSON.stringify(recording, null, 2) + "\n");
  console.log(`  ${id}`);
});
console.log("Done. Now run: pnpm test");

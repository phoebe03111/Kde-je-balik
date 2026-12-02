/**
 * Ingestion eval: ingest the synthetic corpus with the live model and print a
 * score per category.
 *
 *   pnpm eval            live model (needs ANTHROPIC_API_KEY, e.g. in .env)
 *   pnpm eval --model claude-sonnet-5-5   another model
 *   pnpm eval --oracle   no API calls: replays the corpus labels as if the model
 *                        were perfect; checks the corpus and the harness agree
 *
 * A live run writes its scores, failed checks and raw extractions to evals/runs/.
 */
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AnthropicLlmClient, DEFAULT_MODEL, ExtractionFailedError } from "../src/adapters/anthropic-llm-client.js";
import { InMemoryRepository } from "../src/adapters/in-memory-repository.js";
import { StaticMailSource } from "../src/adapters/static-mail-source.js";
import { createCore, type Extraction, type LlmClient, type MailMessage } from "../src/core/index.js";
import { mapWithConcurrency } from "./concurrency.js";
import { loadCorpus, toMailMessage, type CorpusEmail } from "./corpus.js";
import { CATEGORIES, languageBreakdown, scoreIngest, summarise, type Category, type CategoryScore } from "./score.js";

const CONCURRENCY = 4;
const oracle = process.argv.includes("--oracle");
const modelArg = process.argv.indexOf("--model");
const model = modelArg === -1 ? DEFAULT_MODEL : process.argv[modelArg + 1]!;

/** USD per million tokens (input, output), standard API rates, to show what a run cost. */
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

const EMPTY: Extraction = {
  kind: "other",
  purchaseType: null,
  merchantName: null,
  merchantOrderNumber: null,
  orderedAt: null,
  items: [],
  parcels: [],
  eventAt: null,
};

/** A perfect model: the email's labels, null everywhere else. */
function oracleExtraction(email: CorpusEmail): Extraction {
  const { parcels = [], ...rest } = email.expect;
  return {
    ...EMPTY,
    ...rest,
    parcels: parcels.map(({ carrier, ...p }) => ({
      trackingNumber: null,
      status: null,
      estimatedDelivery: null,
      pickupDeadline: null,
      ...p,
      carrier: Array.isArray(carrier) ? carrier[0]! : (carrier ?? null),
    })),
  };
}

/** Hands the core extractions already made, so the core's sequential ingest makes no API calls. */
class ReplayLlmClient implements LlmClient {
  constructor(private readonly extractions: Map<string, Extraction>) {}
  async extract(message: MailMessage): Promise<Extraction> {
    return this.extractions.get(message.id)!;
  }
}

function pct({ passed, total }: CategoryScore): number {
  return total === 0 ? NaN : passed / total;
}

function fmt(score: CategoryScore): string {
  return `${(pct(score) * 100).toFixed(0).padStart(3)}%  ${String(score.passed).padStart(3)}/${score.total}`;
}

async function main() {
  const corpus = loadCorpus();
  const live = oracle ? null : new AnthropicLlmClient(model);
  const startedAt = new Date().toISOString();

  // 1. Extract every email up front, a few at a time. Errors are kept, not thrown:
  // the email then scores as an extraction that found nothing.
  const errors: Record<string, string> = {};
  let done = 0;
  const raw = await mapWithConcurrency(corpus.emails, oracle ? 1 : CONCURRENCY, async (email) => {
    if (!live) return oracleExtraction(email);
    try {
      return await live.extract(toMailMessage(email));
    } catch (error) {
      // A refusal or an off-schema answer is the model's own result: keep it and score it.
      // Anything else (no credentials, network, API errors the SDK already retried) makes the run meaningless.
      if (!(error instanceof ExtractionFailedError)) throw error;
      errors[email.id] = error.message;
      return EMPTY;
    } finally {
      done += 1;
      process.stderr.write(`\rextracting ${done}/${corpus.emails.length}`);
    }
  });
  if (!oracle) process.stderr.write("\n");
  const extractions = new Map(corpus.emails.map((email, i) => [email.id, raw[i]!]));

  // 2. Ingest through the core's public interface, exactly as the app does.
  const repository = new InMemoryRepository();
  const core = createCore({
    mailSource: new StaticMailSource(corpus.emails.map(toMailMessage)),
    llm: new ReplayLlmClient(extractions),
    repository,
  });
  const { orders } = await core.ingest();
  const facts = await repository.listFacts();

  // 3. Score.
  const checks = scoreIngest(corpus, facts, orders);
  const scores = summarise(checks);
  const languages = languageBreakdown(checks);
  // The language category means every language is understood equally well: rank it by the weakest one.
  const rankScore = (c: Category) =>
    c === "language" ? Math.min(...Object.values(languages).map(pct)) : pct(scores[c]);
  // The two lowest-scoring categories, counting only those below 100%: a tie at 100% names nothing.
  const weakest = (Object.keys(CATEGORIES) as Category[])
    .filter((c) => rankScore(c) < 1)
    .sort((a, b) => rankScore(a) - rankScore(b))
    .slice(0, 2);

  const mode = oracle ? "oracle (corpus labels, no API calls)" : model;
  console.log(`\nIngestion eval · ${corpus.emails.length} emails · ${mode}\n`);
  for (const [key, label] of Object.entries(CATEGORIES) as [Category, string][]) {
    const extra =
      key === "language"
        ? `   ${Object.entries(languages).map(([lang, score]) => `${lang} ${fmt(score).trim()}`).join(" · ")}`
        : "";
    console.log(`  ${label.padEnd(54)} ${fmt(scores[key])}${extra}`);
  }
  console.log(`\nWeakest: ${weakest.length > 0 ? weakest.map((c) => CATEGORIES[c]).join("; ") : "none, every category scored 100%"}`);

  const failures = checks.filter((c) => !c.passed);
  if (failures.length > 0) {
    console.log(`\nFailed checks (${failures.length}):`);
    for (const f of failures) {
      console.log(`  ${f.subject} · ${f.name}: expected ${JSON.stringify(f.expected)}, got ${JSON.stringify(f.actual)}`);
    }
  }
  if (Object.keys(errors).length > 0) {
    console.log(`\nExtraction errors (${Object.keys(errors).length}):`);
    for (const [id, message] of Object.entries(errors)) console.log(`  ${id}: ${message}`);
  }

  if (!live) {
    // A perfect model still fails where the core cannot represent the outcome; anything else is a labelling error.
    const gaps = corpus.mailbox.orders.filter((o) => o.knownGap);
    const unexplained = failures.filter(
      (f) => !gaps.some((o) => f.subject === "mailbox" && f.name.startsWith(`Order ${o.merchantOrderNumber} `)),
    );
    if (gaps.length > 0) {
      console.log(`\nKnown gaps (expected to fail even here):`);
      for (const o of gaps) console.log(`  ${o.merchantOrderNumber}: ${o.knownGap}`);
    }
    if (unexplained.length > 0) process.exitCode = 1;
    return;
  }

  const { inputTokens, outputTokens } = live.usage;
  const servedBy = [...live.usage.servedBy];
  const price = PRICES[model];
  const costUsd = price ? (inputTokens * price[0] + outputTokens * price[1]) / 1e6 : null;
  console.log(
    `\nTokens: ${inputTokens} in, ${outputTokens} out` +
      (costUsd === null ? "" : ` · about $${costUsd.toFixed(2)}`) +
      ` · served by ${servedBy.join(", ")}`,
  );

  const commit = execSync("git rev-parse --short HEAD").toString().trim();
  const dirty = execSync("git status --porcelain").toString().trim() !== "";
  const runsDir = join(dirname(fileURLToPath(import.meta.url)), "runs");
  mkdirSync(runsDir, { recursive: true });
  const file = join(runsDir, `${startedAt.slice(0, 16).replace(":", "")}-${model}.json`);
  writeFileSync(
    file,
    JSON.stringify(
      {
        startedAt,
        model,
        servedBy,
        usage: { inputTokens, outputTokens, costUsd },
        commit: dirty ? `${commit}+dirty` : commit,
        emails: corpus.emails.length,
        scores,
        languages,
        weakest,
        failures,
        errors,
        extractions: Object.fromEntries(extractions),
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`\nRun saved to ${file}`);
}

try {
  await main();
} catch (error) {
  process.stderr.write(`\nEval stopped, no run saved: ${error instanceof Error ? error.message : String(error)}\n`);
  process.stderr.write("A live run needs ANTHROPIC_API_KEY (copy .env.example to .env and fill it in).\n");
  process.exitCode = 1;
}

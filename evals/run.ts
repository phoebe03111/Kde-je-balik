/**
 * Evals: ingestion (ingest the synthetic corpus with the live model) and Q&A
 * (ask questions of the tracked corpus mailbox). Each prints a score per category.
 *
 *   pnpm eval                  both suites, live model (needs ANTHROPIC_API_KEY, e.g. in .env)
 *   pnpm eval --suite ingest   one suite: ingest or qa
 *   pnpm eval --model claude-haiku-5-5   another model
 *   pnpm eval --oracle         no API calls: checks the corpus, the questions and
 *                              the harness agree, as if the model were perfect
 *   pnpm eval --suite qa --tools mcp    Q&A with the tools served by the MCP server
 *   pnpm eval --suite qa --tools both   Q&A with in-process tools, then MCP tools, scores side by side
 *   pnpm eval --suite ingest --replay evals/runs/<file>.json
 *                              no API calls: scores a saved run's extractions
 *                              through the current core, e.g. after a core change
 *   pnpm eval --corpus private  ingestion on the person's own labelled real mail
 *                              (ticket 31, see private-corpus.ts). Prints scores and
 *                              counts only; add --show-failures to see real values.
 *                              A live run stops before any call if its estimated
 *                              cost is above $1, unless --max-cost raises it.
 *
 * A live run writes its scores, failed checks and raw model output to evals/runs/,
 * or for the private corpus to its git-ignored runs/ folder.
 */
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PRICES } from "../src/adapters/anthropic-prices";
import { AnthropicLlmClient, DEFAULT_MODEL, ExtractionFailedError } from "../src/adapters/anthropic-llm-client";
import { InMemoryRepository } from "../src/adapters/in-memory-repository";
import { StaticMailSource } from "../src/adapters/static-mail-source";
import { AnthropicQaAgent, QaFailedError } from "../src/adapters/anthropic-qa-agent";
import { answeringWith, connectMcpHttp, mcpQaTools } from "../src/adapters/mcp-client-tools";
import { serveMcpOverHttp } from "../src/adapters/mcp-server";
import {
  createCore,
  isOpen,
  type Answer,
  type Extraction,
  type LlmClient,
  type MailMessage,
  type QaAgent,
  type QaRequest,
  type QaResult,
  type QaTool,
  type QaToolCall,
} from "../src/core/index";
import { mapWithConcurrency } from "./concurrency";
import { EMPTY_EXTRACTION, loadCorpus, oracleExtraction, toMailMessage, type Corpus } from "./corpus";
import {
  assertPrivatePath,
  DEFAULT_MAX_COST_USD,
  estimateUsd,
  loadPrivateCorpus,
  privateEvalDir,
  privatePaths,
  STRATA,
  type PrivateCorpus,
} from "./private-corpus";
import {
  checkSuite,
  expectedOrders,
  loadQaSuite,
  QA_CATEGORIES,
  scoreAnswer,
  summariseQa,
  trackedMailbox,
  type QaCategory,
  type QaQuestion,
} from "./qa";
import { CATEGORIES, languageBreakdown, scoreIngest, summarise, type Category, type CategoryScore } from "./score";

const CONCURRENCY = 4;
const oracle = process.argv.includes("--oracle");
const replayArg = process.argv.indexOf("--replay");
/** A saved ingestion run whose extractions are scored again, with no API calls. */
const replay =
  replayArg === -1
    ? null
    : (JSON.parse(readFileSync(process.argv[replayArg + 1]!, "utf8")) as { model: string; extractions?: Record<string, Extraction> });
if (replay && !replay.extractions) throw new Error("--replay needs an ingestion run file, with its extractions");
if (replay && oracle) throw new Error("--replay and --oracle do not go together");
const modelArg = process.argv.indexOf("--model");
const model = replay ? replay.model : modelArg === -1 ? DEFAULT_MODEL : process.argv[modelArg + 1]!;
const corpusArg = process.argv.indexOf("--corpus");
const corpusChoice = corpusArg === -1 ? "synthetic" : process.argv[corpusArg + 1]!;
if (!["synthetic", "private"].includes(corpusChoice)) throw new Error("--corpus is synthetic or private");
/** The person's own labelled real mail: scores and counts are printed, real values only on request. */
const isPrivate = corpusChoice === "private";
const showFailures = !isPrivate || process.argv.includes("--show-failures");
const maxCostArg = process.argv.indexOf("--max-cost");
const maxCostUsd = maxCostArg === -1 ? DEFAULT_MAX_COST_USD : Number(process.argv[maxCostArg + 1]);
if (!(maxCostUsd > 0)) throw new Error("--max-cost is a number of dollars, e.g. --max-cost 2");
const suiteArg = process.argv.indexOf("--suite");
const suites = suiteArg === -1 ? (isPrivate ? ["ingest"] : ["ingest", "qa"]) : [process.argv[suiteArg + 1]!];
if (isPrivate && suites.join() !== "ingest") throw new Error("--corpus private has an ingestion suite only");
if (replay && suites.join() !== "ingest") throw new Error("--replay scores ingestion only: add --suite ingest");
if (!suites.every((s) => s === "ingest" || s === "qa")) throw new Error("--suite is ingest or qa");
type ToolSource = "in-process" | "mcp";
const toolsArg = process.argv.indexOf("--tools");
const toolsChoice = toolsArg === -1 ? "in-process" : process.argv[toolsArg + 1]!;
if (!["in-process", "mcp", "both"].includes(toolsChoice)) throw new Error("--tools is in-process, mcp or both");
const toolSources: ToolSource[] = toolsChoice === "both" ? ["in-process", "mcp"] : [toolsChoice as ToolSource];

/** The private corpus's cost cap stopped a live run before any call. */
class OverCostCapError extends Error {}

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
  // The private corpus has no checks in some categories (e.g. no injection emails).
  if (score.total === 0) return " n/a    0/0";
  return `${(pct(score) * 100).toFixed(0).padStart(3)}%  ${String(score.passed).padStart(3)}/${score.total}`;
}

async function runIngestion() {
  const privateDir = isPrivate ? privateEvalDir() : null;
  const loaded: PrivateCorpus | null = privateDir ? loadPrivateCorpus(privateDir) : null;
  const corpus: Corpus = loaded ? loaded.corpus : loadCorpus();
  if (corpus.emails.length === 0) throw new Error("No reviewed labels to score: run pnpm personal:eval-labels and review some");
  const live = oracle || replay ? null : new AnthropicLlmClient(model);
  if (live && isPrivate) {
    // Real mail costs real money per email: say what this run costs before the first call.
    const estimate = estimateUsd(corpus.emails.length, model);
    console.log(`Estimated cost: about $${estimate.toFixed(2)} for ${corpus.emails.length} emails on ${model}.`);
    if (estimate > maxCostUsd) {
      throw new OverCostCapError(`The estimate is above the $${maxCostUsd} cap; pass --max-cost to raise it`);
    }
  }
  const startedAt = new Date().toISOString();
  const missing = replay ? corpus.emails.filter((e) => !replay.extractions![e.id]).map((e) => e.id) : [];
  if (missing.length > 0) throw new Error(`The run file has no extraction for ${missing.join(", ")}: it predates these emails`);

  // 1. Extract every email up front, a few at a time. Errors are kept, not thrown:
  // the email then scores as an extraction that found nothing.
  const errors: Record<string, string> = {};
  let done = 0;
  const raw = await mapWithConcurrency(corpus.emails, oracle ? 1 : CONCURRENCY, async (email) => {
    if (replay) return replay.extractions![email.id]!;
    if (!live) return oracleExtraction(email);
    try {
      return await live.extract(toMailMessage(email));
    } catch (error) {
      // A refusal or an off-schema answer is the model's own result: keep it and score it.
      // Anything else (no credentials, network, API errors the SDK already retried) makes the run meaningless.
      if (!(error instanceof ExtractionFailedError)) throw error;
      errors[email.id] = error.message;
      return EMPTY_EXTRACTION;
    } finally {
      done += 1;
      process.stderr.write(`\rextracting ${done}/${corpus.emails.length}`);
    }
  });
  if (live) process.stderr.write("\n");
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
    c === "language" ? Math.min(...Object.values(languages).filter((s) => s.total > 0).map(pct)) : pct(scores[c]);
  // The two lowest-scoring categories, counting only those below 100%: a tie at 100% names nothing.
  const weakest = (Object.keys(CATEGORIES) as Category[])
    .filter((c) => rankScore(c) < 1)
    .sort((a, b) => rankScore(a) - rankScore(b))
    .slice(0, 2);

  const mode = oracle
    ? `oracle (${isPrivate ? "private" : "corpus"} labels, no API calls)`
    : replay
      ? `${model}, replayed from ${process.argv[replayArg + 1]} (no API calls)`
      : model;
  console.log(`\nIngestion eval${isPrivate ? " (private real mail)" : ""} · ${corpus.emails.length} emails · ${mode}\n`);
  if (loaded) {
    const strata = STRATA.map((s) => `${s} ${loaded.strata[s].reviewed}/${loaded.strata[s].labelled}`).join(" · ");
    console.log(`  Reviewed of labelled: ${strata}`);
    if (loaded.missingSnapshots > 0) console.log(`  Skipped: ${loaded.missingSnapshots} reviewed label(s) with no saved email`);
    console.log("");
  }
  for (const [key, label] of Object.entries(CATEGORIES) as [Category, string][]) {
    const extra =
      key === "language"
        ? `   ${Object.entries(languages).filter(([, score]) => score.total > 0).map(([lang, score]) => `${lang} ${fmt(score).trim()}`).join(" · ")}`
        : "";
    console.log(`  ${label.padEnd(54)} ${fmt(scores[key])}${extra}`);
  }
  console.log(`\nWeakest: ${weakest.length > 0 ? weakest.map((c) => CATEGORIES[c]).join("; ") : "none, every category scored 100%"}`);

  const failures = checks.filter((c) => !c.passed);
  // A failed check on real mail names real values (order numbers, merchants, secrets): only on request.
  if (failures.length > 0 && !showFailures) {
    console.log(`\nFailed checks: ${failures.length} (add --show-failures to list them; they show real values)`);
  } else if (failures.length > 0) {
    console.log(`\nFailed checks (${failures.length}):`);
    for (const f of failures) {
      console.log(`  ${f.subject} · ${f.name}: expected ${JSON.stringify(f.expected)}, got ${JSON.stringify(f.actual)}`);
    }
  }
  if (Object.keys(errors).length > 0 && !showFailures) {
    console.log(`\nExtraction errors: ${Object.keys(errors).length}`);
  } else if (Object.keys(errors).length > 0) {
    console.log(`\nExtraction errors (${Object.keys(errors).length}):`);
    for (const [id, message] of Object.entries(errors)) console.log(`  ${id}: ${message}`);
  }

  if (replay) return; // Scores only: the run file already holds this run's raw output.
  if (!live) {
    // A perfect model still fails where the core cannot represent the outcome; anything else is a labelling error.
    const gaps = corpus.mailbox?.orders.filter((o) => o.knownGap) ?? [];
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

  saveRun(
    "",
    live.usage,
    {
      emails: corpus.emails.length,
      scores,
      languages,
      weakest,
      failures,
      errors,
      extractions: Object.fromEntries(extractions),
      ...(loaded ? { strata: loaded.strata, missingSnapshots: loaded.missingSnapshots } : {}),
    },
    startedAt,
    privateDir ? privatePaths(privateDir).runs : undefined,
  );
}

/** Writes a live run to evals/runs/ with its usage, cost and commit, and prints tokens and cost. */
function saveRun(
  suffix: string,
  usage: { inputTokens: number; outputTokens: number; servedBy: Set<string> },
  body: Record<string, unknown>,
  startedAt: string,
  runsDir: string = join(dirname(fileURLToPath(import.meta.url)), "runs"),
) {
  const { inputTokens, outputTokens } = usage;
  const servedBy = [...usage.servedBy];
  const price = PRICES[model];
  const costUsd = price ? (inputTokens * price[0] + outputTokens * price[1]) / 1e6 : null;
  console.log(
    `\nTokens: ${inputTokens} in, ${outputTokens} out` +
      (costUsd === null ? "" : ` · about $${costUsd.toFixed(2)}`) +
      ` · served by ${servedBy.join(", ")}`,
  );

  const commit = execSync("git rev-parse --short HEAD").toString().trim();
  const dirty = execSync("git status --porcelain").toString().trim() !== "";
  if (isPrivate) assertPrivatePath(runsDir);
  mkdirSync(runsDir, { recursive: true });
  const file = join(runsDir, `${startedAt.slice(0, 16).replace(":", "")}-${model}${suffix}.json`);
  writeFileSync(
    file,
    JSON.stringify(
      {
        startedAt,
        model,
        servedBy,
        usage: { inputTokens, outputTokens, costUsd },
        commit: dirty ? `${commit}+dirty` : commit,
        ...body,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`\nRun saved to ${file}`);
}

/**
 * A perfect Q&A agent for `--oracle`: answers each question with what the
 * question expects. It reads the tools first and cites only Orders they return,
 * so a tool path that loses or garbles data (an MCP server, say) fails here too.
 */
class OracleQaAgent implements QaAgent {
  constructor(private readonly drafts: Map<string, QaResult["draft"]>) {}
  async answer({ question, tools }: QaRequest): Promise<QaResult> {
    const draft = this.drafts.get(question)!;
    const run = (name: string, input: unknown) => tools.find((t) => t.name === name)!.run(input);
    const listed = (await run("list_orders", { which: "all" })) as { merchantOrderNumber: string }[];
    const found = await Promise.all(
      draft.orderNumbers.map(async (n) => {
        const order = (await run("get_order", { merchantOrderNumber: n })) as { merchantOrderNumber?: string };
        return order.merchantOrderNumber === n && listed.some((o) => o.merchantOrderNumber === n);
      }),
    );
    const toolCalls: QaToolCall[] = [
      { name: "list_orders", input: { which: "all" } },
      ...draft.orderNumbers.map((n) => ({ name: "get_order", input: { merchantOrderNumber: n } })),
    ];
    return { draft: { ...draft, orderNumbers: draft.orderNumbers.filter((_, i) => found[i]) }, toolCalls };
  }
}

/**
 * The tracked corpus mailbox's read-only tools, served over Streamable HTTP on
 * localhost and read back through an MCP client: what any MCP client would get.
 */
async function servedOverMcp(now: string): Promise<{ tools: QaTool[]; close(): Promise<void> }> {
  const noAgent: QaAgent = {
    answer: () => Promise.reject(new Error("The MCP server's core answers no questions")),
  };
  const { core } = await trackedMailbox(noAgent, now);
  const server = await serveMcpOverHttp(core.qaTools());
  const client = await connectMcpHttp(server.url);
  return {
    tools: await mcpQaTools(client),
    async close() {
      await client.close();
      await server.close();
    },
  };
}

interface QaRun {
  source: ToolSource;
  scores: Record<QaCategory, CategoryScore>;
  usage: AnthropicQaAgent["usage"] | null;
}

async function runQa(source: ToolSource): Promise<QaRun> {
  const suite = loadQaSuite();
  const startedAt = new Date().toISOString();
  const live = oracle ? null : new AnthropicQaAgent(model);
  const oracleAgent = new OracleQaAgent(
    new Map(
      suite.questions.map((q) => [
        q.question,
        {
          kind: q.expect.kind,
          message: "",
          orderNumbers: expectedOrders(suite, q) ?? q.expect.ordersInclude ?? [],
        },
      ]),
    ),
  );
  // In-process: each core hands its agent its own tools. MCP: every agent gets
  // the tools of one MCP server over the same tracked state, which only reads.
  const mcp = source === "mcp" ? await servedOverMcp(suite.now) : null;

  // Every question gets its own core over the same tracked state, so questions run in parallel.
  const errors: Record<string, string> = {};
  const runs: Record<string, { answer: Answer | null; toolCalls: QaToolCall[] }> = {};
  let done = 0;
  try {
    await mapWithConcurrency(suite.questions, oracle ? 1 : CONCURRENCY, async (q: QaQuestion) => {
      let toolCalls: QaToolCall[] = [];
      const base: QaAgent = live ?? oracleAgent;
      const recording: QaAgent = {
        async answer(request) {
          const result = await base.answer(request);
          toolCalls = result.toolCalls;
          return result;
        },
      };
      const { core } = await trackedMailbox(mcp ? answeringWith(recording, mcp.tools) : recording, suite.now);
      let answer: Answer | null = null;
      try {
        answer = await core.ask(q.question);
      } catch (error) {
        // A refusal, an off-schema answer or a runaway loop is the agent's own result; anything else stops the run.
        if (!(error instanceof QaFailedError)) throw error;
        errors[q.id] = error.message;
      } finally {
        done += 1;
        if (live) process.stderr.write(`\rasking ${done}/${suite.questions.length} (${source} tools)`);
      }
      runs[q.id] = { answer, toolCalls };
    });
  } finally {
    await mcp?.close();
  }
  if (live) process.stderr.write("\n");

  // In oracle mode the messages are empty, so text checks cannot pass; leave them out there.
  const checks = suite.questions
    .flatMap((q) => scoreAnswer(suite, q, runs[q.id]!.answer))
    .filter((c) => live || !c.name.startsWith("message "));
  const scores = summariseQa(checks);
  const weakest = (Object.keys(QA_CATEGORIES) as QaCategory[])
    .filter((c) => pct(scores[c]) < 1)
    .sort((a, b) => pct(scores[a]) - pct(scores[b]))
    .slice(0, 2);

  const mode = oracle ? "oracle (expected answers, no API calls; message checks skipped)" : model;
  console.log(`\nQ&A eval · ${suite.questions.length} questions · ${mode} · ${source} tools\n`);
  for (const [key, label] of Object.entries(QA_CATEGORIES) as [QaCategory, string][]) {
    console.log(`  ${label.padEnd(54)} ${fmt(scores[key])}`);
  }
  console.log(`\nWeakest: ${weakest.length > 0 ? weakest.map((c) => QA_CATEGORIES[c]).join("; ") : "none, every category scored 100%"}`);

  const failures = checks.filter((c) => !c.passed);
  if (failures.length > 0) {
    console.log(`\nFailed checks (${failures.length}):`);
    for (const f of failures) {
      console.log(`  ${f.subject} · ${f.name}: expected ${JSON.stringify(f.expected)}, got ${JSON.stringify(f.actual)}`);
    }
  }
  if (Object.keys(errors).length > 0) {
    console.log(`\nQ&A errors (${Object.keys(errors).length}):`);
    for (const [id, message] of Object.entries(errors)) console.log(`  ${id}: ${message}`);
  }

  if (!live) {
    const { orders } = await trackedMailbox(oracleAgent, suite.now);
    const problems = checkSuite(suite, orders, isOpen);
    if (problems.length > 0) {
      console.log(`\nQuestion file problems:`);
      for (const p of problems) console.log(`  ${p}`);
    }
    if (failures.length > 0 || problems.length > 0) process.exitCode = 1;
    return { source, scores, usage: null };
  }

  saveRun(
    source === "mcp" ? "-qa-mcp" : "-qa",
    live.usage,
    { tools: source, questions: suite.questions.length, scores, weakest, failures, errors, runs },
    startedAt,
  );
  return { source, scores, usage: live.usage };
}

/** In-process and MCP scores side by side, with the tokens each used. */
function printComparison(runs: QaRun[]) {
  const head = runs.map((r) => r.source.padStart(14)).join("  ");
  console.log(`\nQ&A eval · tools compared\n`);
  console.log(`  ${"".padEnd(54)} ${head}`);
  for (const [key, label] of Object.entries(QA_CATEGORIES) as [QaCategory, string][]) {
    console.log(`  ${label.padEnd(54)} ${runs.map((r) => fmt(r.scores[key]).padEnd(12).padStart(14)).join("  ")}`);
  }
  if (runs.every((r) => r.usage)) {
    const tokens = runs.map((r) => `${Math.round(r.usage!.inputTokens / 1000)}k in / ${(r.usage!.outputTokens / 1000).toFixed(1)}k out`);
    console.log(`  ${"Tokens".padEnd(54)} ${tokens.map((t) => t.padStart(14)).join("  ")}`);
  }
}

try {
  if (suites.includes("ingest")) await runIngestion();
  if (suites.includes("qa")) {
    const runs: QaRun[] = [];
    for (const source of toolSources) runs.push(await runQa(source));
    if (runs.length > 1) printComparison(runs);
  }
} catch (error) {
  process.stderr.write(`\nEval stopped, no run saved: ${error instanceof Error ? error.message : String(error)}\n`);
  if (!oracle && !replay && !(error instanceof OverCostCapError)) process.stderr.write("A live run needs ANTHROPIC_API_KEY (copy .env.example to .env and fill it in).\n");
  process.exitCode = 1;
}

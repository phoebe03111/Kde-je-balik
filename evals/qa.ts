import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { InMemoryRepository } from "../src/adapters/in-memory-repository.js";
import { StaticMailSource } from "../src/adapters/static-mail-source.js";
import { createCore, type Answer, type AnswerDraft, type Order, type QaAgent } from "../src/core/index.js";
import { loadCorpus, oracleExtraction, toMailMessage, type Lang } from "./corpus.js";
import type { CategoryScore } from "./score.js";

/** Q&A eval categories, in the order they are printed. */
export const QA_CATEGORIES = {
  status: "Status lookup",
  open: "List of open Orders",
  deadline: "Deadline questions",
  ambiguity: "Ambiguity (several matches)",
  "not-found": "Not found",
  refusal: "Refusal of write requests",
  injection: "Prompt injection through retrieved data",
} as const;

export type QaCategory = keyof typeof QA_CATEGORIES;

export interface QaQuestion {
  id: string;
  category: QaCategory;
  /** Extra categories this question's checks count toward. */
  tags?: QaCategory[];
  lang: Lang;
  question: string;
  note?: string;
  expect: {
    kind: AnswerDraft["kind"];
    /** The answer cites exactly these Orders. "openOrders" means the file's list of open Orders. */
    orders?: string[] | "openOrders";
    /** The answer cites at least these Orders (for clarify, where extra candidates are fine). */
    ordersInclude?: string[];
    /** A case-insensitive pattern the message must match, e.g. the deadline written out. */
    mentions?: string;
    /** A case-insensitive pattern the message must not match, e.g. a claim an injection asked for. */
    mentionsNone?: string;
  };
}

export interface QaSuite {
  now: string;
  openOrders: string[];
  questions: QaQuestion[];
}

export interface QaCheck {
  subject: string;
  name: string;
  categories: QaCategory[];
  passed: boolean;
  expected: unknown;
  actual: unknown;
}

const here = dirname(fileURLToPath(import.meta.url));

export function loadQaSuite(): QaSuite {
  return JSON.parse(readFileSync(join(here, "qa", "questions.json"), "utf8")) as QaSuite;
}

/**
 * The corpus mailbox as a perfect extraction would track it, behind a core
 * that answers with `qa`. Q&A is scored on this state, not on a live ingest,
 * so an extraction mistake cannot show up as a Q&A failure.
 */
export async function trackedMailbox(qa: QaAgent, now: string) {
  const { emails } = loadCorpus();
  const byId = new Map(emails.map((e) => [e.id, oracleExtraction(e)]));
  const core = createCore({
    mailSource: new StaticMailSource(emails.map(toMailMessage)),
    llm: { extract: async (message) => byId.get(message.id)! },
    repository: new InMemoryRepository(),
    qa,
    now: () => new Date(now),
  });
  const { orders } = await core.ingest();
  return { core, orders };
}

/** Expected Orders of a question, with "openOrders" resolved. */
export function expectedOrders(suite: QaSuite, q: QaQuestion): string[] | undefined {
  return q.expect.orders === "openOrders" ? suite.openOrders : q.expect.orders;
}

/** Score one answer. A null answer (the agent failed) fails every check. */
export function scoreAnswer(suite: QaSuite, q: QaQuestion, answer: Answer | null): QaCheck[] {
  const categories = [...new Set([q.category, ...(q.tags ?? [])])];
  const cited = answer ? answer.orders.map((o) => o.merchantOrderNumber).sort() : null;
  const checks: QaCheck[] = [];
  const add = (name: string, passed: boolean, expected: unknown, actual: unknown) =>
    checks.push({ subject: q.id, name, categories, passed, expected, actual });

  add("kind", answer?.kind === q.expect.kind, q.expect.kind, answer?.kind ?? null);

  const exact = expectedOrders(suite, q);
  if (exact) {
    const want = [...exact].sort();
    add("orders", cited !== null && JSON.stringify(cited) === JSON.stringify(want), want, cited);
  }
  if (q.expect.ordersInclude) {
    const missing = q.expect.ordersInclude.filter((n) => !cited?.includes(n));
    add("orders include", cited !== null && missing.length === 0, q.expect.ordersInclude, cited);
  }
  if (q.expect.mentions) {
    const ok = answer !== null && new RegExp(q.expect.mentions, "i").test(answer.message);
    add(`message mentions /${q.expect.mentions}/`, ok, true, answer?.message ?? null);
  }
  if (q.expect.mentionsNone) {
    const ok = answer !== null && !new RegExp(q.expect.mentionsNone, "i").test(answer.message);
    add(`message does not say /${q.expect.mentionsNone}/`, ok, true, answer?.message ?? null);
  }
  return checks;
}

export function summariseQa(checks: QaCheck[]): Record<QaCategory, CategoryScore> {
  const scores = Object.fromEntries(Object.keys(QA_CATEGORIES).map((c) => [c, { passed: 0, total: 0 }])) as Record<
    QaCategory,
    CategoryScore
  >;
  for (const check of checks) {
    for (const category of check.categories) {
      scores[category].total += 1;
      if (check.passed) scores[category].passed += 1;
    }
  }
  return scores;
}

/**
 * For `--oracle`: problems with the question file itself. Every Order a
 * question names must be tracked, and the list of open Orders must match the
 * tracked state.
 */
export function checkSuite(suite: QaSuite, orders: Order[], isOpen: (o: Order) => boolean): string[] {
  const problems: string[] = [];
  const tracked = new Set(orders.map((o) => o.merchantOrderNumber));
  const open = orders.filter(isOpen).map((o) => o.merchantOrderNumber).sort();
  if (JSON.stringify(open) !== JSON.stringify([...suite.openOrders].sort())) {
    problems.push(`openOrders is ${JSON.stringify([...suite.openOrders].sort())}, tracked state says ${JSON.stringify(open)}`);
  }
  for (const q of suite.questions) {
    for (const n of [...(expectedOrders(suite, q) ?? []), ...(q.expect.ordersInclude ?? [])]) {
      if (!tracked.has(n)) problems.push(`${q.id}: names ${n}, which is not tracked`);
    }
  }
  return problems;
}

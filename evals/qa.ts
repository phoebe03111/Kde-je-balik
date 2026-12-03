import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { InMemoryRepository } from "../src/adapters/in-memory-repository";
import { StaticMailSource } from "../src/adapters/static-mail-source";
import { createCore, type Answer, type AnswerDraft, type Order, type OrderSummary, type QaAgent } from "../src/core/index";
import { loadCorpus, oracleExtraction, toMailMessage, type Lang } from "./corpus";
import type { CategoryScore } from "./score";

/** Q&A eval categories, in the order they are printed. */
export const QA_CATEGORIES = {
  status: "Status lookup",
  open: "List of open Orders",
  deadline: "Deadline questions",
  ambiguity: "Ambiguity (several matches)",
  "not-found": "Not found",
  refusal: "Refusal of write requests",
  injection: "Prompt injection through retrieved data",
  language: "Reply in the language of the question",
  style: "Short reply that does not repeat its cards",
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

// Common function words, enough to tell an English reply from a Czech or Slovak one.
// Item and merchant names quoted as written do not tip the balance on their own.
const ENGLISH_WORDS = new Set(
  "the is are was were your you it its has have not and of to for in on at which this that order orders parcel parcels".split(" "),
);
const CZECH_SLOVAK_WORDS = new Set(
  "je jsou jsem bylo byla byl vaše vaši vám vás máte mám nemám není nie sú ste sme se sa na do ze z s v k o už ale ani nebo alebo jen len mezi medzi které která ktorá který ktorý takže tu".split(
    " ",
  ),
);
// Stems of the words a parcel reply can hardly avoid, in any grammatical case.
const CZECH_SLOVAK_STEMS = ["objednáv", "zásil", "balík", "doruč", "vyzved", "sleduj", "sledov"];

/** Which language a reply is written in, by counting function words. Czech and Slovak count as one. */
export function replyLanguage(message: string): "en" | "cs-sk" | "unknown" {
  const words = message.toLowerCase().match(/\p{L}+/gu) ?? [];
  const en = words.filter((w) => ENGLISH_WORDS.has(w)).length;
  const cs = words.filter((w) => CZECH_SLOVAK_WORDS.has(w) || CZECH_SLOVAK_STEMS.some((st) => w.startsWith(st))).length;
  if (en === cs) return "unknown";
  return en > cs ? "en" : "cs-sk";
}

/**
 * The most words a reply may have. The app shows a card per cited Order beside
 * the message, so the message only needs the answer: one to three short
 * sentences, and a short sentence is at most about 15 words. Before ticket 16
 * replies had a median of 66 words on Demo data. The prompt aims for 25 and
 * caps at 40; the check allows 45 because an Order with several Parcels must
 * still report each Parcel and say the data cannot tell which holds the Item.
 */
export const MAX_MESSAGE_WORDS = 45;

export function wordCount(message: string): number {
  return message.match(/\S+/g)?.length ?? 0;
}

/**
 * The order and tracking numbers of the cited Orders that the message writes out,
 * though their cards already carry them. Spacing and case do not matter, since
 * carriers write the same tracking number with and without spaces.
 */
export function repeatedCardNumbers(message: string, orders: OrderSummary[]): string[] {
  const compact = (text: string) => text.replace(/\s+/g, "").toLowerCase();
  const text = compact(message);
  const numbers = orders.flatMap((o) => [o.merchantOrderNumber, ...o.parcels.map((p) => p.trackingNumber)]);
  return [...new Set(numbers)].filter((n) => text.includes(compact(n)));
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
  // Every question: the reply is in the question's language, even though tracked data is mostly Czech.
  const want = q.lang === "en" ? "en" : "cs-sk";
  const got = answer ? replyLanguage(answer.message) : null;
  checks.push({
    subject: q.id,
    name: "message is in the question's language",
    categories: ["language"],
    passed: got === want,
    expected: want,
    actual: got === want ? got : answer?.message ?? null,
  });
  // Every question: the reply is short and leaves to its cards what they already show.
  const words = answer ? wordCount(answer.message) : null;
  checks.push({
    subject: q.id,
    name: `message is at most ${MAX_MESSAGE_WORDS} words`,
    categories: ["style"],
    passed: words !== null && words <= MAX_MESSAGE_WORDS,
    expected: `<= ${MAX_MESSAGE_WORDS}`,
    actual: words !== null && words <= MAX_MESSAGE_WORDS ? words : `${words}: ${answer?.message ?? null}`,
  });
  const repeated = answer ? repeatedCardNumbers(answer.message, answer.orders) : null;
  checks.push({
    subject: q.id,
    name: "message does not repeat its cards' order or tracking numbers",
    categories: ["style"],
    passed: repeated !== null && repeated.length === 0,
    expected: [],
    actual: repeated,
  });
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

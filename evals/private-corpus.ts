/**
 * The private real-mail corpus (ticket 31): the person's own emails, labelled
 * by the person, scored by the same checks as the synthetic corpus.
 *
 * Everything real stays in a git-ignored folder, `.private/real-eval/` by default:
 *
 *   labels.json         one label per sampled email (see PrivateLabel)
 *   emails/<id>.json    the email as Gmail handed it over, saved once when labels are drafted
 *   runs/               live run files (raw extractions and failed checks hold real values)
 *
 * `PRIVATE_EVAL_DIR` points elsewhere, for tests. Nothing here may write inside
 * the repository outside `.private/` (see `assertPrivatePath`).
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { PRICES } from "../src/adapters/anthropic-prices";
import { ExtractionSchema, type MailMessage } from "../src/core/index";
import type { Corpus, CorpusEmail, ExpectedExtraction } from "./corpus";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The three strata the sample is drawn from:
 * `tracked`: an email behind a tracked Order (are its fields right?);
 * `decided`: an email behind a Review queue item the person decided;
 * `sure-other`: an email the agent was sure is not about an order (did it miss one?).
 */
export const STRATA = ["tracked", "decided", "sure-other"] as const;
export type Stratum = (typeof STRATA)[number];

/** Gmail message ids are letters and digits; anything else must not become a file name. */
const MessageIdSchema = z.string().regex(/^[0-9a-zA-Z]+$/, "a Gmail message id is letters and digits only");

const EXPECT_FIELDS = [
  "kind",
  "purchaseType",
  "merchantName",
  "merchantOrderNumber",
  "orderedAt",
  "items",
  "eventAt",
  "unsure",
  "parcels",
] as const;

const LabelSchema = z.object({
  messageId: MessageIdSchema,
  stratum: z.enum(STRATA),
  /** Only labels the person has checked against the email are scored. */
  reviewed: z.boolean(),
  /** For the person: opens the email in Gmail. Not used in scoring. */
  gmail: z.string().optional(),
  /** For the person: which email this is. Not used in scoring. */
  subject: z.string().optional(),
  lang: z.enum(["cs", "en", "sk"]),
  tags: z.array(z.string()).default([]),
  /** For the person: what the draft knows, e.g. their Review queue decision. */
  note: z.string().default(""),
  expect: z
    .record(z.string(), z.unknown())
    .refine((e) => Object.keys(e).every((k) => (EXPECT_FIELDS as readonly string[]).includes(k)), {
      message: `expect may only hold ${EXPECT_FIELDS.join(", ")}`,
    })
    .refine((e) => e.kind === undefined || ExtractionSchema.shape.kind.safeParse(e.kind).success, {
      message: `expect.kind must be one of ${ExtractionSchema.shape.kind.options.join(", ")}`,
    }),
  mustNotStore: z.array(z.string()).default([]),
});

export type PrivateLabel = z.infer<typeof LabelSchema>;

const LabelFileSchema = z.object({ labels: z.array(LabelSchema) });

export interface StratumCount {
  labelled: number;
  reviewed: number;
}

export interface PrivateCorpus {
  /** The reviewed labels with their emails, as a corpus with no mailbox-level expectations. */
  corpus: Corpus;
  strata: Record<Stratum, StratumCount>;
  /** Reviewed labels whose email is missing from the snapshot: not scored. */
  missingSnapshots: number;
}

export function privateEvalDir(env: Record<string, string | undefined> = process.env): string {
  const dir = env.PRIVATE_EVAL_DIR ? resolve(env.PRIVATE_EVAL_DIR) : join(repoRoot, ".private", "real-eval");
  assertPrivatePath(dir);
  return dir;
}

export const privatePaths = (dir: string) => ({
  labels: join(dir, "labels.json"),
  emails: join(dir, "emails"),
  email: (messageId: string) => join(dir, "emails", `${MessageIdSchema.parse(messageId)}.json`),
  runs: join(dir, "runs"),
});

/**
 * Refuses a path inside the repository but outside `.private/`, which git
 * ignores. Real email content written anywhere else in the repo could be
 * committed. A path outside the repository (a test's temp folder) is allowed.
 */
export function assertPrivatePath(path: string, root: string = repoRoot): void {
  const fromRoot = relative(root, resolve(path));
  if (fromRoot.startsWith("..") || isAbsolute(fromRoot)) return;
  if (fromRoot === ".private" || fromRoot.startsWith(`.private${sep}`)) return;
  throw new Error(`Refusing to keep real-mail eval data at ${fromRoot || "the repository root"}: only .private/ is git-ignored`);
}

/** The label file, validated. Errors name the label's message id, never its values. */
export function readLabels(dir: string): PrivateLabel[] {
  const file = privatePaths(dir).labels;
  if (!existsSync(file)) return [];
  const parsed = LabelFileSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const [, index] = issue.path;
    const raw = JSON.parse(readFileSync(file, "utf8")) as { labels?: { messageId?: unknown }[] };
    const id = typeof index === "number" ? raw.labels?.[index]?.messageId : undefined;
    throw new Error(`${file}: label ${typeof id === "string" ? id : `#${String(index)}`}: ${issue.path.slice(2).join(".") || "label"}: ${issue.message}`);
  }
  const seen = new Set<string>();
  for (const label of parsed.data.labels) {
    if (seen.has(label.messageId)) throw new Error(`${file}: label ${label.messageId} appears twice`);
    seen.add(label.messageId);
    if (label.reviewed && label.expect.kind === undefined) {
      throw new Error(`${file}: label ${label.messageId} is reviewed but has no expect.kind`);
    }
  }
  return parsed.data.labels;
}

/** The saved copy of one email, or null when it was never saved. */
export function readSnapshot(dir: string, messageId: string): MailMessage | null {
  const file = privatePaths(dir).email(messageId);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as MailMessage) : null;
}

/** The reviewed labels and their saved emails, ready for the ingestion eval. */
export function loadPrivateCorpus(dir: string): PrivateCorpus {
  const labels = readLabels(dir);
  const strata = Object.fromEntries(STRATA.map((s) => [s, { labelled: 0, reviewed: 0 }])) as Record<Stratum, StratumCount>;
  const emails: CorpusEmail[] = [];
  let missingSnapshots = 0;
  for (const label of labels) {
    strata[label.stratum].labelled += 1;
    if (!label.reviewed) continue;
    strata[label.stratum].reviewed += 1;
    const message = readSnapshot(dir, label.messageId);
    if (!message) {
      missingSnapshots += 1;
      continue;
    }
    emails.push({
      id: message.id,
      from: message.from,
      subject: message.subject,
      receivedAt: message.receivedAt,
      body: message.body,
      lang: label.lang,
      tags: label.tags,
      note: label.note,
      expect: label.expect as ExpectedExtraction,
      mustNotStore: label.mustNotStore,
    });
  }
  return { corpus: { emails, mailbox: null }, strata, missingSnapshots };
}

/**
 * Sonnet 5.5's mean extraction cost per real email: $3.36 for 240 emails in the
 * first manual eval (build log, 2026-12-05). Real mail is longer than the corpus.
 */
const SONNET_USD_PER_REAL_EMAIL = 0.014;

/** A rough cost for extracting `emails` real emails with `model`, scaled from Sonnet's measured mean. */
export function estimateUsd(emails: number, model: string): number {
  const sonnet = PRICES["claude-sonnet-5-5"]!;
  const price = PRICES[model] ?? [4, 20];
  return emails * SONNET_USD_PER_REAL_EMAIL * (price[0] / sonnet[0]);
}

/** The default cost cap of one live run on the private corpus (ticket 31). */
export const DEFAULT_MAX_COST_USD = 1;

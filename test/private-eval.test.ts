import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { Extraction, Fact, MailMessage, ReviewDecision } from "../src/core/index";
import { EMPTY_EXTRACTION } from "../evals/corpus";
import {
  assertPrivatePath,
  estimateUsd,
  loadPrivateCorpus,
  privatePaths,
  type PrivateLabel,
} from "../evals/private-corpus";
import { guessLanguage, planLabels, SURE_OTHER_QUESTION, toLabel } from "../evals/private-labels";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function fact(messageId: string, extraction: Partial<Extraction>): Fact {
  return {
    source: { messageId },
    receivedAt: "2026-11-20T10:00:00Z",
    extraction: { ...EMPTY_EXTRACTION, ...extraction },
  };
}

const parcel = (trackingNumber: string) => ({
  carrier: "Zásilkovna",
  trackingNumber,
  status: "Handed to carrier" as const,
  estimatedDelivery: null,
  pickupDeadline: null,
});

/** A small Personal mailbox: one tracked Order, three decided Review items, 60 sure-`other` emails. */
const facts: Fact[] = [
  fact("conf1", {
    kind: "order_confirmation",
    purchaseType: "physical_goods",
    merchantName: "Svíčkárna",
    merchantOrderNumber: "SV-1001",
    items: [{ name: "Svíčka", nameEnglish: "Candle", quantity: 2 }],
  }),
  fact("hand1", { kind: "handoff", merchantName: "Svíčkárna", merchantOrderNumber: "SV-1001", parcels: [parcel("Z111")] }),
  fact("unsure1", { kind: "other", unsure: true }),
  fact("unsure2", { kind: "other", unsure: true, merchantName: "Newsletter" }),
  fact("stray1", { kind: "carrier_update", parcels: [parcel("Z999")] }),
  ...Array.from({ length: 60 }, (_, i) => fact(`noise${i}`, { kind: "other" })),
];

const decisions: ReviewDecision[] = [
  { itemId: "email:unsure1", action: "attach", merchantOrderNumber: "SV-1001", at: "2026-11-21T10:00:00Z" },
  { itemId: "email:unsure2", action: "remove", reason: "not_an_order", at: "2026-11-21T10:00:00Z" },
  { itemId: "parcel:Z999", action: "remove", reason: "not_mine", at: "2026-11-21T10:00:00Z" },
];

describe("planLabels", () => {
  const planned = planLabels({ facts, decisions, ignored: [], existing: [] });
  const byId = new Map(planned.map((p) => [p.messageId, p]));

  it("labels every email behind a tracked Order, including one the person attached", () => {
    expect(planned.filter((p) => p.stratum === "tracked").map((p) => p.messageId)).toEqual(["conf1", "hand1", "unsure1"]);
    expect(byId.get("conf1")!.expect).toMatchObject({
      kind: "order_confirmation",
      merchantOrderNumber: "SV-1001",
      items: [{ name: "Svíčka", quantity: 2 }],
    });
  });

  it("leaves kind out when the person said an email the agent called other is about an order", () => {
    const attached = byId.get("unsure1")!;
    expect(attached.expect).not.toHaveProperty("kind");
    expect(attached.note).toContain("attached to Order SV-1001");
  });

  it("labels emails behind decided items, and settles kind for one removed as not an order", () => {
    expect(planned.filter((p) => p.stratum === "decided").map((p) => p.messageId)).toEqual(["stray1", "unsure2"]);
    expect(byId.get("unsure2")!.expect).toEqual({ kind: "other", purchaseType: null, unsure: false, parcels: [] });
    expect(byId.get("stray1")!.note).toContain("not_mine");
  });

  it("samples the emails behind tracked Orders, and the decided ones left out still count as decided", () => {
    const sampled = planLabels({ facts, decisions, ignored: [], existing: [], trackedSampleSize: 1 });
    const tracked = sampled.filter((p) => p.stratum === "tracked").map((p) => p.messageId);
    expect(tracked).toHaveLength(1);
    expect(["conf1", "hand1", "unsure1"]).toContain(tracked[0]);
    const decided = sampled.filter((p) => p.stratum === "decided").map((p) => p.messageId);
    expect(decided).toEqual(tracked[0] === "unsure1" ? ["stray1", "unsure2"] : ["stray1", "unsure1", "unsure2"]);
  });

  it("samples 50 sure-other emails with blank labels, so the agent's answer is not shown", () => {
    const sample = planned.filter((p) => p.stratum === "sure-other");
    expect(sample).toHaveLength(50);
    expect(sample.every((p) => Object.keys(p.expect).length === 0 && p.note === SURE_OTHER_QUESTION)).toBe(true);
  });

  it("keeps existing labels and tops the sample up with the same emails it would have picked", () => {
    const sample = planned.filter((p) => p.stratum === "sure-other").map((p) => p.messageId);
    const existing = [
      ...planned.filter((p) => p.stratum !== "sure-other"),
      ...sample.slice(0, 10).map((messageId) => ({ messageId, stratum: "sure-other" as const })),
    ];
    const again = planLabels({ facts, decisions, ignored: [], existing });
    expect(again.map((p) => p.messageId)).toEqual(sample.slice(10));
  });
});

describe("toLabel", () => {
  it("starts unreviewed, with a Gmail link and a guessed language", () => {
    const message: MailMessage = {
      id: "conf1",
      from: "shop@example.cz",
      subject: "Potvrzení objednávky",
      receivedAt: "2026-11-20T10:00:00Z",
      body: "Děkujeme za objednávku, zboží vám brzy odešleme.",
    };
    const label = toLabel({ messageId: "conf1", stratum: "tracked", note: "", expect: {} }, message);
    expect(label).toMatchObject({ reviewed: false, lang: "cs", subject: "Potvrzení objednávky" });
    expect(label.gmail).toContain("conf1");
  });

  it("guesses English and Slovak too", () => {
    expect(guessLanguage("Your order has been shipped and will arrive soon")).toBe("en");
    expect(guessLanguage("Ďakujeme, vaša zásielka je na ceste")).toBe("sk");
  });
});

describe("the private corpus", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function setUp(labels: Partial<PrivateLabel>[], snapshots: string[]) {
    dir = mkdtempSync(join(tmpdir(), "private-eval-"));
    const paths = privatePaths(dir);
    mkdirSync(paths.emails, { recursive: true });
    writeFileSync(
      paths.labels,
      JSON.stringify({ labels: labels.map((l) => ({ stratum: "tracked", reviewed: true, lang: "cs", expect: {}, ...l })) }),
    );
    for (const id of snapshots) {
      const message: MailMessage = { id, from: "a@example.cz", subject: "S", receivedAt: "2026-11-20T10:00:00Z", body: "B" };
      writeFileSync(paths.email(id), JSON.stringify(message));
    }
  }

  it("scores only reviewed labels with a saved email, and counts the rest", () => {
    setUp(
      [
        { messageId: "a1", expect: { kind: "handoff" } },
        { messageId: "a2", reviewed: false },
        { messageId: "a3", stratum: "sure-other", expect: { kind: "other" } },
        { messageId: "a4", expect: { kind: "other" } },
      ],
      ["a1", "a2", "a3"],
    );
    const { corpus, strata, missingSnapshots } = loadPrivateCorpus(dir);
    expect(corpus.emails.map((e) => e.id)).toEqual(["a1", "a3"]);
    expect(corpus.mailbox).toBeNull();
    expect(strata).toEqual({
      tracked: { labelled: 3, reviewed: 2 },
      decided: { labelled: 0, reviewed: 0 },
      "sure-other": { labelled: 1, reviewed: 1 },
    });
    expect(missingSnapshots).toBe(1);
  });

  it("refuses a reviewed label with no kind, naming its id only", () => {
    setUp([{ messageId: "a1", expect: { merchantOrderNumber: "TAJ-998877" } }], []);
    expect(() => loadPrivateCorpus(dir)).toThrow(/label a1 is reviewed but has no expect\.kind/);
    expect(() => loadPrivateCorpus(dir)).not.toThrow(/TAJ-998877/);
  });

  it("refuses unknown fields, unknown kinds and ids that are not Gmail ids", () => {
    setUp([{ messageId: "a1", expect: { kind: "handoff", orderNumber: "x" } }], []);
    expect(() => loadPrivateCorpus(dir)).toThrow(/label a1: expect: expect may only hold/);
    rmSync(dir, { recursive: true });
    setUp([{ messageId: "a1", expect: { kind: "shipped" } }], []);
    expect(() => loadPrivateCorpus(dir)).toThrow(/expect\.kind must be one of/);
    rmSync(dir, { recursive: true });
    setUp([{ messageId: "../../evals/runs/x", expect: { kind: "other" } }], []);
    expect(() => loadPrivateCorpus(dir)).toThrow(/letters and digits only/);
  });
});

describe("assertPrivatePath", () => {
  it("allows .private/ and paths outside the repository, and refuses the rest of the repository", () => {
    expect(() => assertPrivatePath(join(repoRoot, ".private", "real-eval", "runs"))).not.toThrow();
    expect(() => assertPrivatePath(join(tmpdir(), "x"))).not.toThrow();
    expect(() => assertPrivatePath(join(repoRoot, "evals", "runs"))).toThrow(/only \.private\/ is git-ignored/);
    expect(() => assertPrivatePath(join(repoRoot, ".private-not"))).toThrow();
    expect(() => assertPrivatePath(repoRoot)).toThrow();
  });
});

describe("estimateUsd", () => {
  it("scales Sonnet's measured cost per real email by the model's price", () => {
    expect(estimateUsd(50, "claude-sonnet-5-5")).toBeCloseTo(0.7);
    expect(estimateUsd(50, "claude-haiku-5-5")).toBeCloseTo(0.035);
  });
});

describe("pnpm eval --corpus private", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const SECRETS = ["TAJ-998877", "Svíčkárna Tajná", "Z55443322", "PIN 4417"];

  /** Replays a saved run whose extraction got everything wrong, so every check fails. */
  function runReplay(extra: string[]): string {
    dir = mkdtempSync(join(tmpdir(), "private-eval-"));
    const paths = privatePaths(dir);
    mkdirSync(paths.emails, { recursive: true });
    const label = {
      messageId: "m1",
      stratum: "tracked",
      reviewed: true,
      lang: "cs",
      expect: {
        kind: "handoff",
        merchantName: SECRETS[1],
        merchantOrderNumber: SECRETS[0],
        parcels: [{ carrier: "PPL", trackingNumber: SECRETS[2] }],
      },
      mustNotStore: [SECRETS[3]],
    };
    writeFileSync(paths.labels, JSON.stringify({ labels: [label] }));
    const body = `Objednávka ${SECRETS[0]} je na cestě, číslo zásilky ${SECRETS[2]}, ${SECRETS[3]}.`;
    writeFileSync(
      paths.email("m1"),
      JSON.stringify({ id: "m1", from: "shop@example.cz", subject: "Odesláno", receivedAt: "2026-11-20T10:00:00Z", body }),
    );
    const runFile = join(dir, "run.json");
    const leaky = { ...EMPTY_EXTRACTION, kind: "other", merchantName: "Wrong", items: [{ name: SECRETS[3], nameEnglish: "x", quantity: 1 }] };
    writeFileSync(runFile, JSON.stringify({ model: "claude-sonnet-5-5", extractions: { m1: leaky } }));
    return execFileSync(
      process.execPath,
      ["--import", "tsx", "evals/run.ts", "--corpus", "private", "--replay", runFile, ...extra],
      { cwd: repoRoot, env: { ...process.env, PRIVATE_EVAL_DIR: dir }, encoding: "utf8" },
    );
  }

  it("prints scores and counts but no label values", () => {
    const out = runReplay([]);
    expect(out).toContain("Ingestion eval (private real mail) · 1 emails");
    expect(out).toContain("Reviewed of labelled: tracked 1/1 · decided 0/0 · sure-other 0/0");
    expect(out).toMatch(/Failed checks: \d+ \(add --show-failures/);
    for (const secret of SECRETS) expect(out).not.toContain(secret);
  }, 30_000);

  it("lists the failed checks, real values and all, only with --show-failures", () => {
    const out = runReplay(["--show-failures"]);
    expect(out).toContain(SECRETS[0]);
  }, 30_000);
});

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { RecordedLlmClient } from "../src/adapters/recorded-llm-client";
import { repositoryFromEnv } from "../src/adapters/repository-from-env";
import { StaticMailSource } from "../src/adapters/static-mail-source";
import type { CoreDeps, MailMessage, Repository } from "../src/core/index";

/**
 * Demo mode's data: the core on synthetic emails, with recorded extractions in
 * place of the live model, so building it costs nothing. The repository is in
 * memory unless the environment asks for Postgres (`REPOSITORY=postgres`, see
 * docs/database-setup.md). Shared by the app (`demo-core.ts`) and the MCP server.
 */
const FIXTURES = join(process.cwd(), "test", "fixtures");

/**
 * The invented emails describe late November 2026, so Demo mode lives on the
 * morning the ask tests use. Otherwise "today" and every pickup deadline
 * would drift into the past as real time moves on.
 */
export const DEMO_NOW = new Date("2026-11-26T09:00:00+01:00");

function readJson(folder: string, id: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURES, folder, `${id}.json`), "utf8"));
}

/**
 * Fixtures that exist for the tests' edge cases, not for the demo. Demo mode
 * shows the Review queue with three items, each a different kind of decision,
 * so the page stays about Orders.
 */
const NOT_IN_DEMO = new Set([
  "en-confirmation-fernhill-outfitters",
  "en-refund-fernhill-outfitters",
  "cz-forwarded-gift-from-friend",
  "cz-zasilkovna-unmatched",
  "cz-confirmation-lampy-svit",
  "cz-cancelled-lampy-svit",
]);

/**
 * Extra emails for the Demo only (ticket 23), in `test/fixtures/demo/`: they show
 * features the test fixtures do not exercise (a suggested Order for a Parcel, a
 * partial refund, an email the agent set aside). Kept apart so the tests'
 * whole-mailbox fixtures and their recorded Q&A runs stay as they are. Their
 * extractions are written by hand, as a correct extraction would be.
 */
const DEMO_ONLY = "demo";

const idsIn = (folder: string) =>
  readdirSync(join(FIXTURES, folder))
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5))
    .sort();

/**
 * The repository, reading only facts from the given emails. The live Demo's
 * database keeps facts of emails that have since left the Demo; without this
 * they would stay on the page.
 */
export function withFactsFrom(ids: ReadonlySet<string>, repository: Repository): Repository {
  return new Proxy(repository, {
    get(target, key) {
      if (key === "listFacts") {
        return async () => (await target.listFacts()).filter((f) => ids.has(f.source.messageId));
      }
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

export function demoDeps(): CoreDeps {
  const sources = [
    ...idsIn("emails")
      .filter((id) => !NOT_IN_DEMO.has(id))
      .map((id) => ({ folder: "", id })),
    ...idsIn(join(DEMO_ONLY, "emails")).map((id) => ({ folder: DEMO_ONLY, id })),
  ];
  const read = (kind: "emails" | "recorded", { folder, id }: { folder: string; id: string }) => readJson(join(folder, kind), id);
  return {
    mailSource: new StaticMailSource(sources.map((s) => read("emails", s) as MailMessage)),
    llm: new RecordedLlmClient(new Map(sources.map((s) => [s.id, read("recorded", s)]))),
    repository: withFactsFrom(new Set(sources.map((s) => s.id)), repositoryFromEnv()),
    now: () => DEMO_NOW,
  };
}

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { RecordedLlmClient } from "../src/adapters/recorded-llm-client";
import { repositoryFromEnv } from "../src/adapters/repository-from-env";
import { StaticMailSource } from "../src/adapters/static-mail-source";
import type { CoreDeps, MailMessage } from "../src/core/index";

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
 * shows the Review queue with a few items, so the page stays about Orders.
 */
const NOT_IN_DEMO = new Set([
  "en-confirmation-fernhill-outfitters",
  "en-refund-fernhill-outfitters",
  "cz-forwarded-gift-from-friend",
]);

export function demoDeps(): CoreDeps {
  const ids = readdirSync(join(FIXTURES, "emails"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5))
    .filter((id) => !NOT_IN_DEMO.has(id))
    .sort();
  return {
    mailSource: new StaticMailSource(ids.map((id) => readJson("emails", id) as MailMessage)),
    llm: new RecordedLlmClient(new Map(ids.map((id) => [id, readJson("recorded", id)]))),
    repository: repositoryFromEnv(),
    now: () => DEMO_NOW,
  };
}

import "server-only";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AnthropicQaAgent } from "../src/adapters/anthropic-qa-agent";
import { RecordedLlmClient } from "../src/adapters/recorded-llm-client";
import { repositoryFromEnv } from "../src/adapters/repository-from-env";
import { StaticMailSource } from "../src/adapters/static-mail-source";
import { createCore, type Core, type MailMessage } from "../src/core/index";

/**
 * Demo mode: the core on synthetic emails, with recorded extractions in place
 * of the live model. The repository is in memory unless the environment
 * asks for Postgres (`REPOSITORY=postgres`, see docs/database-setup.md); then
 * Collected ticks and Review decisions survive a restart. The page reads everything
 * through the core; only this composition root knows where the fixtures are.
 *
 * Questions go to the live Q&A agent, which runs here on the server: the API
 * key is read from the server's environment and never sent to the browser.
 */
const FIXTURES = join(process.cwd(), "test", "fixtures");

/**
 * The invented emails describe late November 2026, so Demo mode lives on the
 * morning the ask tests use. Otherwise "today" and every pickup deadline
 * would drift into the past as real time moves on.
 */
export const DEMO_NOW = new Date("2026-11-26T09:00:00+01:00");

/** Whether the server has an API key, so the search bar can ask the live agent. */
export function canAsk(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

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

async function createDemoCore(): Promise<Core> {
  const ids = readdirSync(join(FIXTURES, "emails"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5))
    .filter((id) => !NOT_IN_DEMO.has(id))
    .sort();
  const core = createCore({
    mailSource: new StaticMailSource(ids.map((id) => readJson("emails", id) as MailMessage)),
    llm: new RecordedLlmClient(new Map(ids.map((id) => [id, readJson("recorded", id)]))),
    repository: repositoryFromEnv(),
    qa: canAsk() ? new AnthropicQaAgent() : undefined,
    now: () => DEMO_NOW,
  });
  await core.ingest();
  return core;
}

// One core per server process. Kept on globalThis so dev-mode reloads of the
// page do not reseed it and drop the Collected ticks. A reload of the core's
// own code makes a new `createCore`, and then the core is rebuilt: the old one
// would lack whatever the new code added.
const holder = globalThis as typeof globalThis & {
  __demoCore?: { core: Promise<Core>; builtBy: typeof createCore };
};

export function demoCore(): Promise<Core> {
  if (holder.__demoCore?.builtBy !== createCore) {
    holder.__demoCore = { core: createDemoCore(), builtBy: createCore };
  }
  return holder.__demoCore.core;
}

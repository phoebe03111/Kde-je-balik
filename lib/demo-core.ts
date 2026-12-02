import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { InMemoryRepository } from "../src/adapters/in-memory-repository";
import { RecordedLlmClient } from "../src/adapters/recorded-llm-client";
import { StaticMailSource } from "../src/adapters/static-mail-source";
import { createCore, type Core, type MailMessage } from "../src/core/index";

/**
 * Demo mode: the core on synthetic emails, with recorded extractions in place
 * of the live model and an in-memory repository. The page reads everything
 * through the core; only this composition root knows where the fixtures are.
 */
const FIXTURES = join(process.cwd(), "test", "fixtures");

function readJson(folder: string, id: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURES, folder, `${id}.json`), "utf8"));
}

async function createDemoCore(): Promise<Core> {
  const ids = readdirSync(join(FIXTURES, "emails"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5))
    .sort();
  const core = createCore({
    mailSource: new StaticMailSource(ids.map((id) => readJson("emails", id) as MailMessage)),
    llm: new RecordedLlmClient(new Map(ids.map((id) => [id, readJson("recorded", id)]))),
    repository: new InMemoryRepository(),
  });
  await core.ingest();
  return core;
}

// One core per server process. Kept on globalThis so dev-mode reloads do not
// reseed it and drop the Collected ticks.
const holder = globalThis as typeof globalThis & { __demoCore?: Promise<Core> };

export function demoCore(): Promise<Core> {
  holder.__demoCore ??= createDemoCore();
  return holder.__demoCore;
}

import "server-only";
import { cookies } from "next/headers";
import { AnthropicQaAgent } from "../src/adapters/anthropic-qa-agent";
import { sqlFromEnv } from "../src/adapters/repository-from-env";
import { decodeChoices, encodeChoices, VisitorChoicesRepository } from "../src/adapters/visitor-choices-repository";
import { createCore, type Answer, type Core, type CoreDeps } from "../src/core/index";
import { closedMessage, type AskAvailability } from "./ask-result";
import { demoDeps } from "./demo-deps";
import { InMemoryQaUsageStore, PostgresQaUsageStore, QaBudget, qaLimitsFromEnv, visitorId, type QaUsage } from "./qa-budget";

export { DEMO_NOW } from "./demo-deps";

/**
 * Demo mode: the core on synthetic emails (see `demo-deps.ts`). The page reads
 * everything through the core; only this composition root and `demo-deps.ts`
 * know where the fixtures are.
 *
 * Each visitor's choices (Collected and cancelled marks, Review queue
 * decisions, the Ignore list) live in a cookie in their own browser (ticket
 * 30). The shared repository holds the facts only, so every visitor starts
 * from the full Demo and never sees another visitor's choices.
 *
 * Questions go to the live Q&A agent, which runs here on the server: the API
 * key is read from the server's environment and never sent to the browser.
 */

/** The cookie holding one visitor's choices. */
export const CHOICES_COOKIE = "demo-choices";

/** How long a visitor's choices last: a day, then they start from the full Demo again. */
const CHOICES_MAX_AGE_SECONDS = 24 * 60 * 60;

/** Whether the server has an API key, so the search bar can ask the live agent. */
export function canAsk(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

interface DemoState {
  deps: CoreDeps;
  core: Promise<Core>;
  builtBy: typeof createCore;
}

// One ingested Demo per server process, shared by every visitor. Kept on
// globalThis so dev-mode reloads of the page do not ingest it again. A reload
// of the core's own code makes a new `createCore`, and then the Demo is
// rebuilt: the old one would lack whatever the new code added.
const holder = globalThis as typeof globalThis & {
  __demoCore?: DemoState;
  __demoQaUsage?: InMemoryQaUsageStore;
};

function demoState(): DemoState {
  if (holder.__demoCore?.builtBy !== createCore) {
    const deps = demoDeps();
    const core = createCore(deps);
    holder.__demoCore = { deps, core: core.ingest().then(() => core), builtBy: createCore };
  }
  return holder.__demoCore;
}

/**
 * The current visitor's repository: the shared facts, with this visitor's
 * choices from their cookie. A change is written back to the cookie, which only
 * a server action or route handler can do; page rendering only reads.
 */
async function visitorRepository(): Promise<VisitorChoicesRepository> {
  const state = demoState();
  await state.core;
  const jar = await cookies();
  return VisitorChoicesRepository.open(state.deps.repository, decodeChoices(jar.get(CHOICES_COOKIE)?.value), (choices) => {
    jar.set(CHOICES_COOKIE, encodeChoices(choices), {
      httpOnly: true,
      sameSite: "lax",
      secure: Boolean(process.env.VERCEL),
      maxAge: CHOICES_MAX_AGE_SECONDS,
      path: "/",
    });
  });
}

/** The Demo-mode core as the current visitor sees it. Questions go through `askDemo`. */
export async function demoCore(): Promise<Core> {
  return createCore({ ...demoState().deps, repository: await visitorRepository() });
}

/**
 * Answer one question with a Q&A agent of its own, so the tokens it used are
 * this question's alone, even when visitors ask at the same time. The usage is
 * returned whether the agent answered or failed, so the spend cap counts both.
 */
export async function askDemo(question: string): Promise<{ answer?: Answer; error?: unknown; usage: QaUsage }> {
  const repository = await visitorRepository();
  const agent = new AnthropicQaAgent();
  try {
    // The agent sees the asking visitor's choices: an Order they ticked Collected is not open.
    const answer = await createCore({ ...demoState().deps, repository, qa: agent }).ask(question);
    return { answer, usage: agent.usage };
  } catch (error) {
    return { error, usage: agent.usage };
  }
}

/** Demo mode's Q&A limits, counted in the same database as the tracked data. */
export function demoBudget(): QaBudget {
  const db = sqlFromEnv();
  const store = db ? new PostgresQaUsageStore(db) : (holder.__demoQaUsage ??= new InMemoryQaUsageStore());
  return new QaBudget(store, qaLimitsFromEnv());
}

/**
 * Who is asking, as the limits see it. On Vercel the client's address is in
 * `x-real-ip` (set by Vercel, not by the browser). With a database, the hashing
 * secret must be set, or every serverless instance would count separately.
 */
export function demoVisitor(headers: Headers): string {
  const ip = headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  let secret = process.env.VISITOR_HASH_SECRET;
  if (!secret) {
    if (sqlFromEnv()) throw new Error("VISITOR_HASH_SECRET must be set when Demo mode uses a database");
    secret = "local-development";
  }
  return visitorId(ip, secret);
}

/** What the search bar shows for this visitor: open (and how many questions are left today), or why not. */
export async function askAvailability(headers: Headers): Promise<AskAvailability> {
  if (!canAsk()) return { enabled: false, message: "Search is switched off: the server has no API key." };
  const status = await demoBudget().status(demoVisitor(headers));
  return status.open
    ? { enabled: true, questionsLeftToday: status.questionsLeftToday }
    : { enabled: false, message: closedMessage(status.reason) };
}

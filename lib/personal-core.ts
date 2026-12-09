import "server-only";
import { AnthropicQaAgent } from "../src/adapters/anthropic-qa-agent";
import { createCore, type Answer, type Core, type CoreDeps } from "../src/core/index";
import type { MailboxCheck } from "../src/core/mailbox-check";
import { personalCheckLog, personalDeps } from "./personal-deps";

const holder = globalThis as typeof globalThis & {
  __personal?: { deps: CoreDeps; core: Core; builtBy: typeof createCore };
};

function personalState() {
  if (holder.__personal?.builtBy !== createCore) {
    const deps = personalDeps();
    holder.__personal = { deps, core: createCore(deps), builtBy: createCore };
  }
  return holder.__personal;
}

/** The Personal-mode core. Reading it never fetches or extracts mail. */
export async function personalCore(): Promise<Core> {
  return personalState().core;
}

/** The latest mailbox check (from the button or by hand), for the page header. */
export async function latestMailboxCheck(): Promise<MailboxCheck | null> {
  return personalCheckLog().latest();
}

/** One question, with an agent of its own so its token use is its own. */
export async function askPersonal(question: string): Promise<{ answer?: Answer; error?: unknown; closed?: string }> {
  const state = personalState();
  try {
    return { answer: await createCore({ ...state.deps, qa: new AnthropicQaAgent() }).ask(question) };
  } catch (error) {
    return { error };
  }
}

import "server-only";
import { AnthropicQaAgent } from "../src/adapters/anthropic-qa-agent";
import { createCore, type Answer, type Core, type CoreDeps } from "../src/core/index";
import { personalDeps } from "./personal-deps";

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

/** One question, with an agent of its own so its token use is its own. */
export async function askPersonal(question: string): Promise<{ answer?: Answer; error?: unknown; closed?: string }> {
  const state = personalState();
  try {
    return { answer: await createCore({ ...state.deps, qa: new AnthropicQaAgent() }).ask(question) };
  } catch (error) {
    return { error };
  }
}

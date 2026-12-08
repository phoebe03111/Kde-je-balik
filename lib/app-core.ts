import "server-only";
import type { Core } from "../src/core/index";
import { gmailUrl } from "../src/adapters/gmail-mail-source";
import { askAvailability as demoAvailability, DEMO_NOW, demoCore } from "./demo-core";
import type { AskAvailability } from "./ask-result";
import { checkStatus, type CheckStatus } from "./mailbox-check-status";
import { latestMailboxCheck, personalCore } from "./personal-core";

export type AppMode = "demo" | "personal";

/** Which version runs: `APP_MODE=personal` on the person's own machine, Demo otherwise. */
export function appMode(): AppMode {
  const mode = process.env.APP_MODE ?? "demo";
  if (mode !== "demo" && mode !== "personal") throw new Error(`Unknown APP_MODE "${mode}": use "demo" or "personal"`);
  return mode;
}

/** The core the page reads, for the running mode. */
export function appCore(): Promise<Core> {
  return appMode() === "personal" ? personalCore() : demoCore();
}

/** What the page calls "now": Demo mode lives on a fixed morning; Personal mode on the real clock. */
export function appNow(): Date {
  return appMode() === "personal" ? new Date() : DEMO_NOW;
}

/** Where a Source opens: the in-app viewer in Demo mode, the original email in Gmail in Personal mode. */
export function sourceHref(messageId: string): string {
  return appMode() === "personal" ? gmailUrl(messageId) : `/source/${encodeURIComponent(messageId)}`;
}

/** Personal mode: one line on the latest mailbox check, none if it failed. Demo mode has no mailbox, so none. */
export async function mailboxCheckStatus(): Promise<CheckStatus | null> {
  if (appMode() !== "personal") return null;
  return checkStatus(await latestMailboxCheck(), new Date());
}

/** Personal mode runs on the person's own key with no visitor limits. */
export async function askAvailability(headers: Headers): Promise<AskAvailability> {
  if (appMode() === "demo") return demoAvailability(headers);
  return process.env.ANTHROPIC_API_KEY
    ? { enabled: true, questionsLeftToday: null }
    : { enabled: false, message: "Search is switched off: no API key is set." };
}

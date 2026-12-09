import type { AnthropicLlmClient } from "../src/adapters/anthropic-llm-client";
import { costUsd } from "../src/adapters/anthropic-prices";
import type { GmailMailSource } from "../src/adapters/gmail-mail-source";
import { createCore } from "../src/core/index";
import { runMailboxCheck, type CheckTrigger } from "../src/core/mailbox-check";
import { backfillDays, checkLimit, personalCheckLog, personalDeps } from "./personal-deps";

/**
 * One Personal-mode mailbox check, recorded in `mailbox_checks`.
 *
 * - button (the page's "Check for new mail"): reads the days since the last ok
 *   check, at most MAILBOX_CHECK_LIMIT new emails.
 * - manual (`pnpm personal:ingest`): reads the whole backfill window, no limit.
 */
export function personalMailboxCheck(trigger: Exclude<CheckTrigger, "scheduled">) {
  return runMailboxCheck({
    log: personalCheckLog(),
    trigger,
    now: () => new Date(),
    backfillDays: backfillDays(),
    limit: trigger === "button" ? checkLimit() : undefined,
    fullWindow: trigger === "manual",
    ingestFor(days) {
      const deps = personalDeps();
      const llm = deps.llm as AnthropicLlmClient;
      const core = createCore({ ...deps, mailSource: (deps.mailSource as GmailMailSource).withDays(days) });
      return {
        ingest: (options) => core.ingest(options),
        costUsd: () => costUsd(llm.usage.servedBy, llm.usage.inputTokens, llm.usage.outputTokens),
      };
    },
  });
}

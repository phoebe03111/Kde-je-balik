import { AnthropicLlmClient } from "../src/adapters/anthropic-llm-client";
import { GmailMailSource } from "../src/adapters/gmail-mail-source";
import { parseExcludedDomains } from "../src/adapters/gmail-senders";
import { GoogleAccessTokens, loadRefreshToken, oauthClientFromEnv, tokenFilePath } from "../src/adapters/google-oauth";
import { connectPostgres, PostgresRepository } from "../src/adapters/postgres-repository";
import type { CoreDeps } from "../src/core/index";

type Env = Record<string, string | undefined>;

/**
 * Personal mode: the core on the person's own Gmail, read-only, with the live
 * extraction model, storing facts in Personal mode's own database.
 *
 * Its database URL is `PERSONAL_DATABASE_URL`, never `DATABASE_URL`, so a
 * leftover Demo setting can never send personal data to the public Demo
 * database. There is no in-memory option: every restart would extract the
 * whole backfill again, at the model's price.
 *
 * Opening the page never reads mail. Ingest runs only when asked
 * (`pnpm personal:ingest`), because each new email costs an extraction.
 */
export function personalDeps(env: Env = process.env): CoreDeps {
  if (env.VERCEL) throw new Error("Personal mode runs only on the person's own machine, never on Vercel");
  const url = env.PERSONAL_DATABASE_URL;
  if (!url) throw new Error("Personal mode needs PERSONAL_DATABASE_URL: its own database, not Demo's");
  if (env.DATABASE_URL && env.DATABASE_URL === url) {
    throw new Error("PERSONAL_DATABASE_URL must not be the Demo database (DATABASE_URL)");
  }
  const exclude = parseExcludedDomains(env.GMAIL_EXCLUDE);
  const refreshToken = loadRefreshToken(tokenFilePath(env));
  if (!refreshToken) throw new Error("Not logged in to Gmail yet: run pnpm gmail:login");
  const tokens = new GoogleAccessTokens(oauthClientFromEnv(env), refreshToken);
  return {
    mailSource: new GmailMailSource({
      accessToken: () => tokens.get(),
      days: backfillDays(env),
      filter: env.GMAIL_QUERY || undefined,
      exclude,
    }),
    llm: new AnthropicLlmClient(),
    repository: new PostgresRepository(personalDb(url)),
  };
}

/** The backfill window in days: `GMAIL_BACKFILL_DAYS`, 90 by default. */
export function backfillDays(env: Env = process.env): number {
  const days = Number(env.GMAIL_BACKFILL_DAYS ?? 90);
  if (!Number.isInteger(days) || days < 1) throw new Error("GMAIL_BACKFILL_DAYS must be a whole number of days");
  return days;
}

const pools = globalThis as typeof globalThis & { __personalDb?: ReturnType<typeof connectPostgres> };

/** One pool per process, kept on globalThis so dev-mode reloads do not open more. */
function personalDb(url: string) {
  return (pools.__personalDb ??= connectPostgres(url));
}

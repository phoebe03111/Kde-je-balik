import { describe, expect, it } from "vitest";
import { homedir } from "node:os";
import { join } from "node:path";
import { backfillDays, checkLimit, personalCheckLog, personalDeps } from "../lib/personal-deps";
import { tokenFilePath } from "../src/adapters/google-oauth";

describe("Personal mode setup guards", () => {
  it("never runs on Vercel", () => {
    expect(() => personalDeps({ VERCEL: "1", PERSONAL_DATABASE_URL: "postgres://personal" })).toThrow(/never on Vercel/);
  });

  it("needs its own database, and never the Demo one", () => {
    expect(() => personalDeps({})).toThrow(/PERSONAL_DATABASE_URL/);
    expect(() => personalDeps({ PERSONAL_DATABASE_URL: "postgres://demo", DATABASE_URL: "postgres://demo" })).toThrow(
      /must not be the Demo database/,
    );
  });

  it("needs a Gmail login before it reads anything", () => {
    expect(() =>
      personalDeps({ PERSONAL_DATABASE_URL: "postgres://personal", GMAIL_TOKEN_FILE: "/nonexistent/gmail-token.json" }),
    ).toThrow(/pnpm gmail:login/);
  });

  it("reads 90 days back unless told otherwise", () => {
    expect(backfillDays({})).toBe(90);
    expect(backfillDays({ GMAIL_BACKFILL_DAYS: "30" })).toBe(30);
    expect(() => backfillDays({ GMAIL_BACKFILL_DAYS: "-1" })).toThrow();
    expect(() => backfillDays({ GMAIL_BACKFILL_DAYS: "lots" })).toThrow();
  });

  it("records mailbox checks only in Personal mode's own database", () => {
    expect(() => personalCheckLog({ VERCEL: "1", PERSONAL_DATABASE_URL: "postgres://personal" })).toThrow(/never on Vercel/);
    expect(() => personalCheckLog({ PERSONAL_DATABASE_URL: "postgres://demo", DATABASE_URL: "postgres://demo" })).toThrow(
      /must not be the Demo database/,
    );
  });

  it("reads at most 50 new emails per check unless MAILBOX_CHECK_LIMIT says otherwise", () => {
    expect(checkLimit({})).toBe(50);
    expect(checkLimit({ MAILBOX_CHECK_LIMIT: "20" })).toBe(20);
    expect(() => checkLimit({ MAILBOX_CHECK_LIMIT: "0" })).toThrow(/MAILBOX_CHECK_LIMIT/);
  });

  // `cp .env.example .env` leaves these set but empty: that means the default (ticket 29).
  it("treats an empty optional setting as unset", () => {
    expect(backfillDays({ GMAIL_BACKFILL_DAYS: "" })).toBe(90);
    expect(checkLimit({ MAILBOX_CHECK_LIMIT: "" })).toBe(50);
    expect(tokenFilePath({ GMAIL_TOKEN_FILE: "" })).toBe(join(homedir(), ".config", "kde-je-balik", "gmail-token.json"));
  });
});

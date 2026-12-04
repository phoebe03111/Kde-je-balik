import { describe, expect, it } from "vitest";
import { checkStatus } from "../lib/mailbox-check-status";
import type { MailboxCheck } from "../src/core/mailbox-check";

const check = (overrides: Partial<MailboxCheck>): MailboxCheck => ({
  trigger: "scheduled",
  startedAt: "2026-12-04T06:30:00Z",
  finishedAt: "2026-12-04T06:31:00Z",
  outcome: "ok",
  read: 3,
  failed: 0,
  waiting: 0,
  costUsd: 0.04,
  error: null,
  ...overrides,
});

const NOW = new Date("2026-12-04T12:00:00Z");

describe("the Personal-mode mailbox check line", () => {
  it("says when the mailbox was last checked and how many new emails it read", () => {
    expect(checkStatus(check({}), NOW)).toEqual({ text: "Mailbox checked Fri 4 Dec, 07:30: 3 new emails.", attention: false });
    expect(checkStatus(check({ read: 1 }), NOW).text).toContain("1 new email.");
  });

  it("asks for attention when there is no check, a failure, or mail over the limit", () => {
    expect(checkStatus(null, NOW)).toMatchObject({ attention: true, text: expect.stringContaining("pnpm personal:ingest") });
    expect(checkStatus(check({ outcome: "failed", read: 0, error: "Error: invalid_grant" }), NOW)).toEqual({
      text: "The mailbox check Fri 4 Dec, 07:30 failed: Error: invalid_grant",
      attention: true,
    });
    expect(checkStatus(check({ outcome: "over_limit", read: 50, waiting: 70 }), NOW)).toMatchObject({
      attention: true,
      text: expect.stringContaining("70 more waiting"),
    });
  });

  it("mentions emails that will be tried again, without alarm", () => {
    expect(checkStatus(check({ outcome: "partial", failed: 2 }), NOW)).toMatchObject({
      attention: false,
      text: expect.stringContaining("2 could not be read and will be tried again"),
    });
  });

  it("flags a check over 36 hours old, and one that never finished", () => {
    const later = new Date("2026-12-06T12:00:00Z");
    expect(checkStatus(check({}), later)).toMatchObject({ attention: true, text: expect.stringContaining("daily job installed") });
    expect(checkStatus(check({ finishedAt: null, outcome: null }), NOW)).toMatchObject({ attention: false });
    expect(checkStatus(check({ finishedAt: null, outcome: null }), later)).toMatchObject({
      attention: true,
      text: expect.stringContaining("never finished"),
    });
  });
});

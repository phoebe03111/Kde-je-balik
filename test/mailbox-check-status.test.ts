import { describe, expect, it } from "vitest";
import { checkStatus } from "../lib/mailbox-check-status";
import type { MailboxCheck } from "../src/core/mailbox-check";

const check = (overrides: Partial<MailboxCheck>): MailboxCheck => ({
  trigger: "button",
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
    expect(checkStatus(check({ read: 1 }), NOW)?.text).toContain("1 new email.");
  });

  it("says when the mailbox was never checked, without alarm", () => {
    expect(checkStatus(null, NOW)).toEqual({ text: "The mailbox has not been checked yet.", attention: false });
  });

  it("asks for attention when mail is over the per-check limit", () => {
    expect(checkStatus(check({ outcome: "over_limit", read: 50, waiting: 70 }), NOW)).toMatchObject({
      attention: true,
      text: expect.stringContaining("70 more waiting"),
    });
  });

  it("shows nothing for a failed check, so no technical error reaches the page", () => {
    expect(checkStatus(check({ outcome: "failed", read: 0, error: "Error: write CONNECTION_CLOSED" }), NOW)).toBeNull();
  });

  it("mentions emails that will be tried again, without alarm", () => {
    expect(checkStatus(check({ outcome: "partial", failed: 2 }), NOW)).toMatchObject({
      attention: false,
      text: expect.stringContaining("2 could not be read and will be tried again"),
    });
  });

  it("does not warn about an old check: there is no schedule to miss", () => {
    const weekLater = new Date("2026-12-11T12:00:00Z");
    expect(checkStatus(check({}), weekLater)).toEqual({ text: "Mailbox checked Fri 4 Dec, 07:30: 3 new emails.", attention: false });
  });

  it("shows a running check, and nothing once its process has surely died", () => {
    const running = check({ finishedAt: null, outcome: null });
    expect(checkStatus(running, new Date("2026-12-04T06:35:00Z"))?.text).toBe("Checking the mailbox (started Fri 4 Dec, 07:30)…");
    expect(checkStatus(running, NOW)).toBeNull();
  });
});

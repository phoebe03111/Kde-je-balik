import type { MailboxCheck } from "../src/core/mailbox-check";
import { formatDateTime } from "./format";

/** Past this, the page says the daily check seems not to be running. */
const OVERDUE_MS = 36 * 60 * 60 * 1000;

export interface CheckStatus {
  text: string;
  /** Something for the person to act on: an over-limit check, or no recent check. */
  attention: boolean;
}

const emails = (n: number) => `${n} new email${n === 1 ? "" : "s"}`;

/**
 * One line about the latest mailbox check, for the Personal-mode header. None
 * for a failed check: its error is technical, and the next check reads the same
 * days again. The error stays in `mailbox_checks` and the job's log.
 */
export function checkStatus(latest: MailboxCheck | null, now: Date): CheckStatus | null {
  if (!latest) {
    return { text: "The mailbox has not been checked yet: run pnpm personal:ingest.", attention: true };
  }
  const when = formatDateTime(latest.startedAt);
  const overdue = now.getTime() - Date.parse(latest.startedAt) > OVERDUE_MS;
  const stale = overdue ? " No check since then: is the daily job installed and the Mac awake?" : "";

  switch (latest.outcome) {
    case null:
      return overdue
        ? { text: `A mailbox check started ${when} and never finished.${stale}`, attention: true }
        : { text: `Checking the mailbox (started ${when})…`, attention: false };
    case "ok":
      return { text: `Mailbox checked ${when}: ${emails(latest.read)}.${stale}`, attention: overdue };
    case "partial":
      return {
        text: `Mailbox checked ${when}: ${emails(latest.read)}; ${latest.failed} could not be read and will be tried again.${stale}`,
        attention: overdue,
      };
    case "over_limit":
      return {
        text: `Mailbox checked ${when}: read ${latest.read}, ${latest.waiting} more waiting (over the per-check limit). Run pnpm personal:ingest --dry-run to see why.`,
        attention: true,
      };
    case "failed":
      return null;
  }
}

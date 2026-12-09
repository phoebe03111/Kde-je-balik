import { STALE_CHECK_MS } from "../src/adapters/mailbox-check-logs";
import type { MailboxCheck } from "../src/core/mailbox-check";
import { formatDateTime } from "./format";

export interface CheckStatus {
  text: string;
  /** Something for the person to act on: mail over the per-check limit. */
  attention: boolean;
}

const emails = (n: number) => `${n} new email${n === 1 ? "" : "s"}`;

/**
 * One line about the latest mailbox check, for the Personal-mode header. None
 * for a failed check, or one whose process died: its error is technical, and the
 * next check reads the same days again. The error stays in `mailbox_checks`.
 */
export function checkStatus(latest: MailboxCheck | null, now: Date): CheckStatus | null {
  if (!latest) return { text: "The mailbox has not been checked yet.", attention: false };
  const when = formatDateTime(latest.startedAt);

  switch (latest.outcome) {
    case null:
      return now.getTime() - Date.parse(latest.startedAt) > STALE_CHECK_MS
        ? null
        : { text: `Checking the mailbox (started ${when})…`, attention: false };
    case "ok":
      return { text: `Mailbox checked ${when}: ${emails(latest.read)}.`, attention: false };
    case "partial":
      return {
        text: `Mailbox checked ${when}: ${emails(latest.read)}; ${latest.failed} could not be read and will be tried again.`,
        attention: false,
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

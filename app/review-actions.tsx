"use client";

import { useId, useState, useTransition } from "react";
import { REMOVE_REASONS } from "../src/core/types";
import { ignore, resolveReview } from "./actions";

/** The reasons the person can give for a remove. Optional, and only for counting (ticket 17). */
const REMOVE_REASON_LABELS: Record<(typeof REMOVE_REASONS)[number], string> = {
  not_an_order: "Not an order",
  not_mine: "Someone else's order (forwarded, a gift…)",
  after_sales: "After-sales (support, complaint)",
  duplicate: "Duplicate",
  not_interested: "My order, but no need to track it",
};

export interface AttachTarget {
  merchantOrderNumber: string;
  label: string;
}

/**
 * What the person can do with one Review queue item. Each choice is theirs;
 * nothing here is decided for them.
 */
export function ReviewActions({
  itemId,
  canTrack,
  attachTargets,
  canMarkMissed,
  orderNews,
  suggested,
  merchantName,
  sender,
}: {
  itemId: string;
  canTrack: boolean;
  /** Tracked Orders the item can be attached to (an Unmatched parcel, or an email the agent set aside); null otherwise. */
  attachTargets: AttachTarget[] | null;
  /** An email the agent set aside: the person can say it is about an order that is not on the list. */
  canMarkMissed: boolean;
  /** For a cancelled or refunded Order: which news the merchant sent. Removing it removes the whole Order. */
  orderNews: "cancelled" | "refunded" | null;
  /** The tracked Order the core suggests attaching to (ticket 22), preselected; null when it has none. */
  suggested: { merchantOrderNumber: string; why: string[] } | null;
  /** The merchant the person can ignore; null when the item names none. */
  merchantName: string | null;
  /** The sender of the item's first email, as the mail source gives it. */
  sender: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const suggestion = suggested ? attachTargets?.find((t) => t.merchantOrderNumber === suggested.merchantOrderNumber) : undefined;
  const [target, setTarget] = useState(suggestion?.merchantOrderNumber ?? attachTargets?.[0]?.merchantOrderNumber ?? "");
  const [reason, setReason] = useState<(typeof REMOVE_REASONS)[number] | "">("");
  const selectId = useId();
  const reasonId = useId();

  const run = (action: () => Promise<void>) =>
    startTransition(async () => {
      setError(null);
      try {
        await action();
      } catch {
        setError("That did not work. Reload the page and try again.");
      }
    });

  return (
    <div className="review-actions">
      {orderNews ? (
        <div className="review-buttons">
          <button type="button" className="button button-small" disabled={pending} onClick={() => run(() => resolveReview(itemId, { action: "partial" }))}>
            Only part of it: keep tracking
          </button>
          <button type="button" className="button button-small button-quiet" disabled={pending} onClick={() => run(() => resolveReview(itemId, { action: "track" }))}>
            {orderNews === "refunded" ? "Fully refunded" : "Fully cancelled"}
          </button>
        </div>
      ) : (
        canTrack && (
          <div className="review-buttons">
            <button type="button" className="button button-small" disabled={pending} onClick={() => run(() => resolveReview(itemId, { action: "track" }))}>
              Track
            </button>
          </div>
        )
      )}
      <div className="remove-row">
        <label htmlFor={reasonId} className="small">
          Why remove? (optional)
        </label>
        <select id={reasonId} value={reason} disabled={pending} onChange={(e) => setReason(e.target.value as (typeof REMOVE_REASONS)[number] | "")}>
          <option value="">No reason</option>
          {REMOVE_REASONS.map((r) => (
            <option key={r} value={r}>
              {REMOVE_REASON_LABELS[r]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="button button-small button-quiet"
          disabled={pending}
          onClick={() => {
            // An Order's item removes the whole Order for good: ask first.
            if (orderNews && !window.confirm("Remove this whole order from the list for good? Later emails will not bring it back.")) return;
            run(() => resolveReview(itemId, reason ? { action: "remove", reason } : { action: "remove" }));
          }}
        >
          {orderNews ? "Remove this order" : "Remove"}
        </button>
      </div>
      {suggestion && suggested && (
        <p className="small suggestion">
          Suggested: <strong>{suggestion.label}</strong> ({suggested.why.join(", ")})
        </p>
      )}
      {attachTargets && attachTargets.length > 0 && (
        <div className="attach-row">
          <label htmlFor={selectId} className="small">
            Attach to order
          </label>
          <select id={selectId} value={target} disabled={pending} onChange={(e) => setTarget(e.target.value)}>
            {attachTargets.map((t) => (
              <option key={t.merchantOrderNumber} value={t.merchantOrderNumber}>
                {t.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="button button-small button-quiet"
            disabled={pending || !target}
            onClick={() => run(() => resolveReview(itemId, { action: "attach", merchantOrderNumber: target }))}
          >
            Attach
          </button>
        </div>
      )}
      {canMarkMissed && (
        <div className="review-buttons">
          <button
            type="button"
            className="button button-small button-quiet"
            disabled={pending}
            title="The agent was wrong: this email is about an order, but that order is not on the list."
            onClick={() => run(() => resolveReview(itemId, { action: "remove", reason: "misclassified" }))}
          >
            About an order not on the list
          </button>
        </div>
      )}
      <div className="review-buttons">
        {sender && (
          <button type="button" className="link-button small" disabled={pending} onClick={() => run(() => ignore(itemId, "sender"))}>
            Ignore all email from {sender}
          </button>
        )}
        {merchantName && (
          <button type="button" className="link-button small" disabled={pending} onClick={() => run(() => ignore(itemId, "merchant"))}>
            Ignore {merchantName}
          </button>
        )}
      </div>
      {error && (
        <p className="small review-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

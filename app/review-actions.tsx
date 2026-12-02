"use client";

import { useId, useState, useTransition } from "react";
import { ignore, resolveReview } from "./actions";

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
  merchantName,
  sender,
}: {
  itemId: string;
  canTrack: boolean;
  /** Tracked Orders an Unmatched parcel can be attached to; null for other items. */
  attachTargets: AttachTarget[] | null;
  /** The merchant the person can ignore; null when the item names none. */
  merchantName: string | null;
  /** The sender of the item's first email, as the mail source gives it. */
  sender: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState(attachTargets?.[0]?.merchantOrderNumber ?? "");
  const selectId = useId();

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
      <div className="review-buttons">
        {canTrack && (
          <button type="button" className="button button-small" disabled={pending} onClick={() => run(() => resolveReview(itemId, { action: "track" }))}>
            Track
          </button>
        )}
        <button type="button" className="button button-small button-quiet" disabled={pending} onClick={() => run(() => resolveReview(itemId, { action: "remove" }))}>
          Remove
        </button>
      </div>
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

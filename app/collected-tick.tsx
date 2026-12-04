"use client";

import { useOptimistic, useState, useTransition } from "react";
import { setCancelled, setCollected } from "./actions";

/**
 * The person's own mark on an Order: Collected (the only way an Order becomes
 * Collected; the page calls it "received"), or, with kind "cancelled",
 * cancelled by them (ticket 20).
 */
export function CollectedTick({
  orderNumber,
  collected,
  label,
  kind = "collected",
  describedBy,
}: {
  orderNumber: string;
  collected: boolean;
  label: string;
  kind?: "collected" | "cancelled";
  /** The id of the Order's title, so a screen reader says which Order the tick is for. */
  describedBy?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [checked, setChecked] = useOptimistic(collected);
  // The optimistic tick falls back on its own when saving fails; this says why.
  const [failed, setFailed] = useState(false);

  return (
    <span className="tick-wrap">
      <label className="tick">
        <input
          type="checkbox"
          checked={checked}
          aria-describedby={describedBy}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.checked;
            startTransition(async () => {
              setFailed(false);
              setChecked(next);
              try {
                await (kind === "cancelled" ? setCancelled : setCollected)(orderNumber, next);
              } catch {
                setFailed(true);
              }
            });
          }}
        />
        {label}
      </label>
      {failed && (
        <span className="tick-error" role="alert">
          Not saved. Try again.
        </span>
      )}
    </span>
  );
}

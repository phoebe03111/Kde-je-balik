"use client";

import { useOptimistic, useTransition } from "react";
import { setCancelled, setCollected } from "./actions";

/**
 * The person's own mark on an Order: Collected (the only way an Order becomes
 * Collected; the label says "collected" or "received" to fit the Order), or,
 * with kind "cancelled", cancelled by them (ticket 20).
 */
export function CollectedTick({
  orderNumber,
  collected,
  label,
  kind = "collected",
}: {
  orderNumber: string;
  collected: boolean;
  label: string;
  kind?: "collected" | "cancelled";
}) {
  const [pending, startTransition] = useTransition();
  const [checked, setChecked] = useOptimistic(collected);

  return (
    <label className="tick">
      <input
        type="checkbox"
        checked={checked}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked;
          startTransition(async () => {
            setChecked(next);
            await (kind === "cancelled" ? setCancelled : setCollected)(orderNumber, next);
          });
        }}
      />
      {label}
    </label>
  );
}

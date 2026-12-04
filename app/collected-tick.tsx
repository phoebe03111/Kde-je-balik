"use client";

import { useOptimistic, useTransition } from "react";
import { setCollected } from "./actions";

/**
 * The person's Collected tick: the only way an Order becomes Collected. The
 * label says "collected" or "received" to fit the Order.
 */
export function CollectedTick({ orderNumber, collected, label }: { orderNumber: string; collected: boolean; label: string }) {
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
            await setCollected(orderNumber, next);
          });
        }}
      />
      {label}
    </label>
  );
}

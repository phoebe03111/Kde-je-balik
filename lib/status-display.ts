/**
 * How a status looks on the page: its label and its colour tone. Shared by the
 * order list and the Q&A answer cards, so both call a status the same thing.
 */

/** Collected (the person's tick) and Delivered (the carrier's report) both mean the person has it. */
export function displayStatus(status: string): string {
  return status === "Collected" || status === "Delivered" ? "Received" : status;
}

export type StatusTone = "idle" | "moving" | "today" | "pickup" | "problem" | "done" | "closed";

const TONES: Record<string, StatusTone> = {
  Placed: "idle",
  "Handed to carrier": "moving",
  "In transit": "moving",
  "Out for delivery": "today",
  "Ready for pickup": "pickup",
  Exception: "problem",
  Collected: "done",
  Delivered: "done",
  Cancelled: "closed",
  Refunded: "closed",
};

export function statusTone(status: string): StatusTone {
  return TONES[status] ?? "idle";
}

/** The four stops on an Order's route, as the progress line labels them. */
export const ROUTE_STOPS = ["Ordered", "Shipped", "On its way", "With you"] as const;

const PROGRESS: Record<string, number> = {
  Placed: 0,
  "Handed to carrier": 1 / 3,
  "In transit": 0.52,
  Exception: 0.52,
  "Out for delivery": 0.82,
  "Ready for pickup": 0.82,
  Collected: 1,
  Delivered: 1,
};

/** How far along the route the parcel is, 0 to 1; null for a cancelled or refunded Order, which has no route. */
export function routeProgress(status: string): number | null {
  return PROGRESS[status] ?? null;
}

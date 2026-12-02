import { isOpen, summarise } from "./qa";
import type { Order } from "./types";

/** When an Order is flagged. Both thresholds are whole calendar days. */
export interface FollowUpThresholds {
  /** Flag a Ready for pickup Order when this many days or fewer are left before its pickup deadline. */
  deadlineDays: number;
  /** Flag a Parcel when this many days have passed since its estimated delivery and since its last Event. */
  stuckDays: number;
}

export const DEFAULT_FOLLOW_UP_THRESHOLDS: FollowUpThresholds = { deadlineDays: 2, stuckDays: 3 };

/** Why an Order needs the person's attention. */
export type FollowUpReason =
  | {
      kind: "deadline_soon";
      /** The earliest pickup deadline, YYYY-MM-DD. */
      deadline: string;
      /** Calendar days from today to the deadline: 0 is today, negative means it has passed. */
      daysLeft: number;
    }
  | {
      kind: "stuck";
      trackingNumber: string;
      carrier: string | null;
      /** YYYY-MM-DD. */
      estimatedDelivery: string;
      /** The last Event's timestamp, ISO 8601. */
      lastEventAt: string | null;
      /** Calendar days since the later of the estimated delivery and the last Event. */
      daysQuiet: number;
    };

export interface FollowUp {
  merchantOrderNumber: string;
  reasons: FollowUpReason[];
}

const DAY_MS = 86_400_000;

/** Day number of a YYYY-MM-DD date, so two dates subtract to whole days. */
function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / DAY_MS;
}

/** The calendar date of an instant where the person lives, YYYY-MM-DD. */
export function localDate(instant: Date, timeZone: string): string {
  // en-CA formats a date as YYYY-MM-DD.
  return instant.toLocaleDateString("en-CA", { timeZone });
}

/**
 * Why one Order needs attention, if it does. Pure: "today" is the person's
 * local date, passed in. Collected and finished Orders are never flagged.
 */
export function followUpReasons(
  order: Order,
  today: string,
  timeZone: string,
  thresholds: FollowUpThresholds = DEFAULT_FOLLOW_UP_THRESHOLDS,
): FollowUpReason[] {
  if (!isOpen(order)) return [];
  const reasons: FollowUpReason[] = [];
  const todayN = dayNumber(today);

  // A Parcel waiting at a pickup point goes back to the sender after its deadline.
  const { deadline } = summarise(order);
  if (deadline) {
    const daysLeft = dayNumber(deadline) - todayN;
    if (daysLeft <= thresholds.deadlineDays) reasons.push({ kind: "deadline_soon", deadline, daysLeft });
  }

  // A Parcel past its estimated delivery that has gone quiet. One waiting at a
  // pickup point is not stuck (the deadline rule covers it), nor is one Delivered.
  for (const parcel of order.parcels) {
    if (parcel.status === "Delivered" || parcel.status === "Ready for pickup") continue;
    if (!parcel.estimatedDelivery) continue;
    const lastEventAt = parcel.events.at(-1)?.at ?? null;
    const lastEventDay = lastEventAt ? dayNumber(localDate(new Date(lastEventAt), timeZone)) : -Infinity;
    const quietSince = Math.max(dayNumber(parcel.estimatedDelivery), lastEventDay);
    const daysQuiet = todayN - quietSince;
    if (daysQuiet >= thresholds.stuckDays) {
      reasons.push({
        kind: "stuck",
        trackingNumber: parcel.trackingNumber,
        carrier: parcel.carrier,
        estimatedDelivery: parcel.estimatedDelivery,
        lastEventAt,
        daysQuiet,
      });
    }
  }

  return reasons;
}

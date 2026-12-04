const TIME_ZONE = "Europe/Prague";

const dateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

const dateOnly = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "short",
});

const pragueDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Midnight UTC of the Prague calendar day a moment falls on. */
function dayOf(moment: Date): number {
  return Date.parse(`${pragueDay.format(moment)}T00:00:00Z`);
}

/**
 * How long ago, in Prague calendar days: "today", "yesterday", "3 days ago",
 * then the date itself ("Sun 22 Nov") from a week on.
 */
export function formatAgo(iso: string, now: Date): string {
  const then = dayOf(new Date(iso));
  const days = Math.round((dayOf(now) - then) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return dateOnly.format(new Date(then));
}

/** "Sun 22 Nov": the Prague calendar day of an ISO timestamp. */
export function formatDay(iso: string): string {
  return dateOnly.format(new Date(dayOf(new Date(iso))));
}

/** "Sat 21 Nov, 11:45" in Prague time, from an ISO timestamp. */
export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

/** "Sat 28 Nov" from a YYYY-MM-DD date (a calendar day, so no time zone shift). */
export function formatDate(day: string): string {
  return dateOnly.format(new Date(`${day}T00:00:00Z`));
}

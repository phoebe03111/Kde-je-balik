import { describe, expect, it } from "vitest";
import { formatAgo, formatDay } from "../lib/format";
import { displayStatus, routeProgress, statusTone } from "../lib/status-display";

describe("formatAgo", () => {
  const now = new Date("2026-11-26T09:00:00+01:00");

  it("counts Prague calendar days, not 24-hour spans", () => {
    expect(formatAgo("2026-11-26T00:30:00+01:00", now)).toBe("today");
    // 23:30 UTC on the 25th is already the 26th in Prague.
    expect(formatAgo("2026-11-25T23:30:00Z", now)).toBe("today");
    expect(formatAgo("2026-11-25T22:00:00+01:00", now)).toBe("yesterday");
    expect(formatAgo("2026-11-22T08:00:00+01:00", now)).toBe("4 days ago");
  });

  it("takes a date-only placedAt", () => {
    expect(formatAgo("2026-11-24", now)).toBe("2 days ago");
  });

  it("gives the date from a week on", () => {
    expect(formatAgo("2026-11-19T10:00:00+01:00", now)).toBe("Thu 19 Nov");
  });
});

describe("formatDay", () => {
  it("gives the Prague calendar day", () => {
    // 23:30 UTC on the 21st is already the 22nd in Prague.
    expect(formatDay("2026-11-21T23:30:00Z")).toBe("Sun 22 Nov");
  });
});

describe("status display", () => {
  it("shows Collected and Delivered alike as Received", () => {
    expect(displayStatus("Collected")).toBe("Received");
    expect(displayStatus("Delivered")).toBe("Received");
    expect(displayStatus("In transit")).toBe("In transit");
    expect(statusTone("Collected")).toBe(statusTone("Delivered"));
  });
});

describe("route progress", () => {
  it("runs from the order to the person, with no route for a closed Order", () => {
    expect(routeProgress("Placed")).toBe(0);
    expect(routeProgress("Ready for pickup")!).toBeGreaterThan(routeProgress("In transit")!);
    expect(routeProgress("Delivered")).toBe(1);
    expect(routeProgress("Cancelled")).toBeNull();
  });
});

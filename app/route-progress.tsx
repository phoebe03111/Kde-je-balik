import type { CSSProperties } from "react";
import { ROUTE_STOPS, routeProgress, statusTone } from "../lib/status-display";

/**
 * The route from order to the person: four stops, and a small parcel at the
 * point the Order has reached. It slides there when the page loads.
 */
export function RouteProgress({ status, label, large = false }: { status: string; label: string; large?: boolean }) {
  const progress = routeProgress(status);
  if (progress === null) return null;
  const reached = ROUTE_STOPS.filter((_, i) => i / (ROUTE_STOPS.length - 1) <= progress + 0.001).length;

  return (
    <div
      className={`route route-${statusTone(status)}${large ? " route-large" : ""}`}
      role="img"
      aria-label={`${label}: stop ${reached} of ${ROUTE_STOPS.length}, ${ROUTE_STOPS[reached - 1]}`}
      style={{ "--progress": progress } as CSSProperties}
    >
      <div className="route-track">
        <div className="route-fill" />
        {ROUTE_STOPS.map((stop, i) => (
          <span
            key={stop}
            className={i < reached ? "route-stop reached" : "route-stop"}
            style={{ "--at": i / (ROUTE_STOPS.length - 1) } as CSSProperties}
          />
        ))}
        <span className="route-parcel">
          <svg viewBox="0 0 20 20" focusable="false">
            <rect x="3" y="7" width="14" height="10" rx="2" />
            <rect x="2" y="4" width="16" height="4" rx="1.5" />
            <path d="M10 4v4" />
          </svg>
        </span>
      </div>
      {large && (
        <ol className="route-labels" aria-hidden="true">
          {ROUTE_STOPS.map((stop, i) => (
            <li key={stop} className={i < reached ? "reached" : undefined}>
              {stop}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

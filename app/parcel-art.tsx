/**
 * The little cardboard parcel beside each Order. One drawing, one stroke
 * weight; its pose and face follow the status. Decorative: the status is
 * always also written out, so the drawing is hidden from screen readers.
 */

type Pose = "packing" | "labelled" | "moving" | "today" | "pickup" | "problem" | "home" | "closed";

const POSES: Record<string, Pose> = {
  Placed: "packing",
  "Handed to carrier": "labelled",
  "In transit": "moving",
  "Out for delivery": "today",
  "Ready for pickup": "pickup",
  Exception: "problem",
  Collected: "home",
  Delivered: "home",
  Cancelled: "closed",
  Refunded: "closed",
};

export function ParcelArt({ status, size = 56 }: { status: string; size?: number }) {
  const pose = POSES[status] ?? "labelled";
  const open = pose === "packing" || pose === "home";

  return (
    <svg
      className={`parcel-art pose-${pose}`}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      {/* Speed lines behind a parcel on the move. */}
      {(pose === "moving" || pose === "today") && (
        <g className="art-speed">
          <path d="M3 33h7M1 40h9M5 47h5" />
        </g>
      )}

      <g className="art-body">
        {/* Box */}
        <rect className="art-box" x="14" y="27" width="36" height="25" rx="4" />
        {open ? (
          <>
            <path className="art-flap" d="M14.5 28 L7 19.5 h13 L27 28" />
            <path className="art-flap" d="M49.5 28 L57 19.5 h-13 L37 28" />
          </>
        ) : (
          <>
            <rect className="art-lid" x="12" y="20" width="40" height="9" rx="3" />
            <rect className="art-tape" x="28" y="20" width="8" height="9" />
          </>
        )}

        {/* Face */}
        {pose === "home" || pose === "packing" ? (
          <g className="art-face">
            <path d="M23.5 40 q2-2.4 4 0M36.5 40 q2-2.4 4 0" />
            <path d="M29 44.5 q3 2.6 6 0" />
          </g>
        ) : pose === "closed" ? (
          <g className="art-face">
            <path d="M23.5 40h4M36.5 40h4" />
            <path d="M29.5 45h5" />
          </g>
        ) : pose === "problem" ? (
          <g className="art-face">
            <circle className="art-eye" cx="25.5" cy="40.5" r="1.7" />
            <circle className="art-eye" cx="38.5" cy="40.5" r="1.7" />
            <path d="M23 36.5l4 1.5M41 36.5l-4 1.5" />
            <path d="M29 46.5 q3-2.4 6 0" />
          </g>
        ) : (
          <g className="art-face">
            <circle className="art-eye" cx="25.5" cy="40" r="1.7" />
            <circle className="art-eye" cx="38.5" cy="40" r="1.7" />
            <path d="M29 44 q3 2.6 6 0" />
          </g>
        )}

        {/* Wheels: out for delivery today. */}
        {pose === "today" && (
          <g className="art-wheels">
            <circle cx="22" cy="55" r="3.5" />
            <circle cx="42" cy="55" r="3.5" />
          </g>
        )}
      </g>

      {/* Extras that say where the parcel is. */}
      {pose === "labelled" && (
        <g className="art-tag">
          <path className="art-string" d="M50 31 q4 1 6 5" />
          <rect x="51" y="35" width="10" height="13" rx="2" transform="rotate(12 56 41)" />
        </g>
      )}
      {pose === "pickup" && (
        <g className="art-pin">
          <path d="M32 2.5 c-5 0-8.5 3.6-8.5 8.2 0 5.6 8.5 12.3 8.5 12.3 s8.5-6.7 8.5-12.3 c0-4.6-3.5-8.2-8.5-8.2z" />
          <circle cx="32" cy="10.8" r="2.8" />
        </g>
      )}
      {pose === "problem" && (
        <g className="art-alert">
          <circle cx="53" cy="13" r="8" />
          <path d="M53 8.5v5M53 17v.4" />
        </g>
      )}
      {pose === "home" && (
        <g className="art-heart">
          <path d="M32 18 c-1.2-2.6-6.5-3.2-6.5 1.2 0 3.4 6.5 7 6.5 7 s6.5-3.6 6.5-7 c0-4.4-5.3-3.8-6.5-1.2z" />
        </g>
      )}
      {pose === "packing" && (
        <g className="art-sparkle">
          <path d="M32 7v7M28.5 10.5h7" />
        </g>
      )}
    </svg>
  );
}

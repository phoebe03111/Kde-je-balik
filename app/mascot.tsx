/**
 * Balík, the little parcel who answers questions. Same drawing as the parcels
 * in the order list; the face and a small extra show the mood of the reply.
 * Decorative: every reply is also written out.
 */

export type Mood = "hello" | "thinking" | "happy" | "curious" | "sorry" | "polite" | "sleeping" | "dizzy";

export function Mascot({ mood, size = 44 }: { mood: Mood; size?: number }) {
  return (
    <svg className={`parcel-art mascot mood-${mood}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <g className="mascot-body">
        <rect className="art-box" x="14" y="27" width="36" height="25" rx="4" />
        <rect className="art-lid" x="12" y="20" width="40" height="9" rx="3" />
        <rect className="art-tape" x="28" y="20" width="8" height="9" />
        <Face mood={mood} />
        {mood === "hello" && <path className="mascot-arm mascot-wave" d="M50 38 q6-2 8-9" />}
        {mood === "thinking" && (
          <g className="mascot-glass">
            <path className="mascot-arm" d="M50 42 q4 0 6-3" />
            <circle cx="57.5" cy="34" r="5" />
            <path d="M54.2 37.8 l-3 3.4" />
          </g>
        )}
      </g>

      {mood === "happy" && (
        <g className="art-sparkle">
          <path d="M9 12v7M5.5 15.5h7M55 6v6M52 9h6" />
        </g>
      )}
      {mood === "curious" && (
        <text className="mascot-mark" x="50" y="17">
          ?
        </text>
      )}
      {mood === "sorry" && <path className="mascot-drop" d="M51 22 c0 0-3.5 4.2-3.5 6.3 a3.5 3.5 0 0 0 7 0 c0-2.1-3.5-6.3-3.5-6.3z" />}
      {mood === "sleeping" && (
        <text className="mascot-mark mascot-z" x="48" y="17">
          z
        </text>
      )}
    </svg>
  );
}

function Face({ mood }: { mood: Mood }) {
  switch (mood) {
    case "happy":
    case "hello":
      return (
        <g className="art-face">
          <path d="M23.5 40 q2-2.4 4 0M36.5 40 q2-2.4 4 0" />
          <path d="M28.5 44 q3.5 3.4 7 0" />
        </g>
      );
    case "thinking":
      return (
        <g className="art-face">
          <circle className="art-eye" cx="27" cy="38.5" r="1.7" />
          <circle className="art-eye" cx="40" cy="38.5" r="1.7" />
          <path d="M30 45h4" />
        </g>
      );
    case "curious":
      return (
        <g className="art-face">
          <circle className="art-eye" cx="25.5" cy="40" r="1.7" />
          <circle className="art-eye" cx="38.5" cy="40" r="2.2" />
          <path d="M36 35.5l5-1" />
          <path d="M29.5 45.5 q2.5-1.6 5 0" />
        </g>
      );
    case "sorry":
      return (
        <g className="art-face">
          <circle className="art-eye" cx="25.5" cy="40.5" r="1.7" />
          <circle className="art-eye" cx="38.5" cy="40.5" r="1.7" />
          <path d="M22.5 37l4-1.2M41.5 37l-4-1.2" />
          <path d="M29 46.5 q3-2.4 6 0" />
        </g>
      );
    case "polite":
      return (
        <g className="art-face">
          <path d="M23.5 40 q2-2.4 4 0M36.5 40 q2-2.4 4 0" />
          <path d="M29.5 45h5" />
        </g>
      );
    case "sleeping":
      return (
        <g className="art-face">
          <path d="M23.5 40 q2 2.2 4 0M36.5 40 q2 2.2 4 0" />
          <circle className="art-eye" cx="32" cy="45.5" r="1.4" />
        </g>
      );
    case "dizzy":
      return (
        <g className="art-face">
          <path d="M23.5 38l4 4M27.5 38l-4 4M36.5 38l4 4M40.5 38l-4 4" />
          <path d="M28.5 46.5 q1.75-1.5 3.5 0 t3.5 0" />
        </g>
      );
  }
}

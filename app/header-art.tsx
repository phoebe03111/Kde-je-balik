/**
 * The masthead's little pile of parcels: one dozing, one pleased, and one on
 * top wondering where it is. Same drawing as the parcels in the list.
 */
export function HeaderArt() {
  return (
    <svg className="parcel-art header-art" viewBox="0 0 180 140" aria-hidden="true" focusable="false">
      <ellipse className="header-shadow" cx="92" cy="134" rx="78" ry="5" />

      {/* Bottom: a big box, dozing. */}
      <g>
        <rect className="art-box" x="20" y="86" width="80" height="46" rx="6" />
        <rect className="art-lid" x="16" y="74" width="88" height="14" rx="4" />
        <rect className="art-tape" x="52" y="74" width="16" height="14" />
        <g className="art-face">
          <path d="M44 106 q4 3 8 0M68 106 q4 3 8 0" />
          <path d="M56 116 q4 3 8 0" />
        </g>
      </g>

      {/* Right: a small box, pleased. */}
      <g className="header-hop">
        <rect className="art-box" x="104" y="102" width="56" height="30" rx="5" />
        <rect className="art-lid" x="101" y="93" width="62" height="11" rx="3" />
        <rect className="art-tape" x="126" y="93" width="10" height="11" />
        <g className="art-face">
          <path d="M121 116 q3-2.6 6 0M137 116 q3-2.6 6 0" />
          <path d="M128 121 q4 3.5 8 0" />
        </g>
      </g>

      {/* Top: tilted, wondering. */}
      <g className="header-wonder">
        <g transform="rotate(-9 75 58)">
          <rect className="art-box" x="50" y="46" width="50" height="30" rx="5" />
          <rect className="art-lid" x="47" y="37" width="56" height="11" rx="3" />
          <rect className="art-tape" x="70" y="37" width="10" height="11" />
          <g className="art-face">
            <circle className="art-eye" cx="67" cy="60" r="2" />
            <circle className="art-eye" cx="83" cy="60" r="2.6" />
            <path d="M80 54.5l6-1.2" />
            <path d="M72 68 q3-2 6 0" />
          </g>
        </g>
      </g>
      <text className="header-question" x="108" y="34">
        ?
      </text>
      <g className="art-sparkle">
        <path d="M158 62v8M154 66h8M14 54v6M11 57h6" />
      </g>
    </svg>
  );
}

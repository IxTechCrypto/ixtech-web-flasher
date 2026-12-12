import type { CSSProperties } from "react";

export type HardwareStatus =
  | "idle"
  | "scanning"
  | "verifying"
  | "flashing"
  | "complete"
  | "blocked"
  | "error";

interface ArtProps {
  size?: number;
  status?: HardwareStatus;
  className?: string;
  style?: CSSProperties;
}

export function MujinaEmblem({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M8 17h48l-4.5 7.5h-39L8 17Z" fill="var(--accent)" />
      <rect x="14" y="28" width="36" height="5" rx="1.5" fill="currentColor" opacity="0.9" />
      <rect x="20" y="33" width="6" height="20" rx="1.5" fill="currentColor" />
      <rect x="38" y="33" width="6" height="20" rx="1.5" fill="currentColor" />
      <rect x="28" y="23" width="8" height="6" rx="1" fill="var(--accent)" />
    </svg>
  );
}

export function NerdQxSvg({ size = 128, status = "idle" }: ArtProps) {
  const activeColor =
    status === "complete"
      ? "#34d399"
      : status === "error" || status === "blocked"
      ? "#ef4444"
      : "#ff2e97";
  return (
    <svg width={size} height={size * 0.72} viewBox="0 0 180 130" fill="none" aria-hidden="true">
      <rect x="12" y="14" width="156" height="102" rx="10" fill="#0b1220" stroke="#334155" strokeWidth="2" />
      <rect x="24" y="26" width="58" height="78" rx="6" fill="#05070c" stroke={activeColor} strokeWidth="1.5" />
      <rect x="30" y="34" width="46" height="32" rx="3" fill={activeColor} fillOpacity="0.18" className="svg-pulse" />
      <path d="M36 52h34M36 59h22" stroke={activeColor} strokeWidth="2" strokeLinecap="round" />
      <rect x="94" y="28" width="24" height="24" rx="3" fill="#1e293b" stroke="#475569" />
      <rect x="128" y="28" width="24" height="24" rx="3" fill="#1e293b" stroke="#475569" />
      <rect x="94" y="62" width="24" height="24" rx="3" fill="#1e293b" stroke="#475569" />
      <rect x="128" y="62" width="24" height="24" rx="3" fill="#1e293b" stroke="#475569" />
      <rect x="110" y="100" width="26" height="10" rx="2" fill="#475569" />
      <circle cx="154" cy="100" r="4" fill={activeColor} />
    </svg>
  );
}

export function BitaxeSvg({ size = 128, status = "idle" }: ArtProps) {
  const activeColor =
    status === "complete"
      ? "#34d399"
      : status === "error" || status === "blocked"
      ? "#ef4444"
      : "#ffb000";
  const height = size <= 44 ? size : Math.round(size * 1.15);
  const width = Math.round(height * (130 / 170));
  return (
    <svg width={width} height={height} viewBox="0 0 130 170" fill="none" aria-hidden="true">
      <rect x="16" y="10" width="98" height="150" rx="10" fill="#0b1220" stroke="#334155" strokeWidth="2" />
      <rect x="28" y="20" width="74" height="24" rx="4" fill="#05070c" stroke="#475569" />
      <path d="M36 29h50M36 36h34" stroke={activeColor} strokeWidth="2" strokeLinecap="round" className="svg-pulse" />
      <circle cx="65" cy="92" r="34" fill="#05070c" stroke={activeColor} strokeWidth="2" />
      <g className={status === "flashing" ? "svg-spin-fast" : "svg-spin-slow"} style={{ transformBox: "fill-box" }}>
        <circle cx="65" cy="92" r="10" fill="#1e293b" stroke={activeColor} strokeWidth="1.5" />
        <path d="M65 62v16M65 106v16M35 92h16M79 92h16" stroke="#64748b" strokeWidth="3" strokeLinecap="round" />
      </g>
      <rect x="52" y="142" width="26" height="10" rx="2" fill="#475569" />
      <circle cx="96" cy="147" r="4" fill={activeColor} />
    </svg>
  );
}

export function Nano3sSvg({ size = 128, status = "idle" }: ArtProps) {
  const activeColor =
    status === "complete"
      ? "#34d399"
      : status === "error" || status === "blocked"
      ? "#ef4444"
      : "#00ff88";
  const isThumb = size <= 44;
  const width = isThumb ? size + 4 : Math.round(size * 1.18);
  const height = Math.round(width * (114 / 212));

  return (
    <svg width={width} height={height} viewBox="0 0 212 114" fill="none" aria-hidden="true">
      {/* Right-edge physical side button protrusion */}
      <rect x="195" y="67" width="3.5" height="14" rx="1.2" fill="#334155" />

      {/* Wide rounded-rectangle Nano 3S outer chassis */}
      <rect
        x="12"
        y="11"
        width="184"
        height="92"
        rx="12"
        fill="#0b1220"
        stroke="#334155"
        strokeWidth="2"
      />
      {/* Molded front-bezel inner rim */}
      <rect
        x="17.5"
        y="16.5"
        width="173"
        height="81"
        rx="8.5"
        fill="#0d1526"
        stroke="#1e293b"
        strokeWidth="1.2"
      />

      {/* Subtle tone-on-tone debossed hex emblem & wordmark on left */}
      <g opacity="0.72" stroke="#334155" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="38,49.5 44.5,53.2 44.5,60.8 38,64.5 31.5,60.8 31.5,53.2" fill="#090e1a" />
        <path d="M38 49.5v4.2M44.5 60.8l-3.6-2.1M31.5 60.8l3.6-2.1" />
        {!isThumb && (
          <g stroke="#293548" strokeWidth="1.8">
            <path d="M54 54.5a3.5 3.5 0 1 0 0 5" />
            <circle cx="61.5" cy="57" r="2.6" />
            <path d="M64.2 54.5v5M68 59.5v-3a2.2 2.2 0 0 1 4.4 0v3" />
            <circle cx="77" cy="57" r="2.6" />
            <circle cx="84.5" cy="57" r="2.6" />
            <path d="M90.5 59.5v-3a2.2 2.2 0 0 1 4.4 0v3" />
          </g>
        )}
      </g>

      {/* Right-side recessed stadium / capsule island */}
      <rect
        x="119"
        y="37"
        width="58"
        height="40"
        rx="20"
        fill="#070b14"
        stroke="#334155"
        strokeWidth="1.75"
      />

      {/* Concentric left circular LCD screen inside the capsule */}
      <circle
        cx="139"
        cy="57"
        r="16.5"
        fill="#04060b"
        stroke={activeColor}
        strokeWidth="2"
      />
      <circle
        cx="139"
        cy="57"
        r="11.5"
        stroke={activeColor}
        strokeOpacity="0.42"
        strokeWidth="1.25"
        strokeDasharray="3.2 3.2"
        className={status === "flashing" ? "svg-spin-fast" : "svg-spin-slow"}
        style={{ transformBox: "fill-box" }}
      />
      {/* Stylized Bitcoin / Mujina core mark on the circular LCD */}
      <path
        d="M139 49.5v15M135.8 52.5h5.2a2.4 2.4 0 0 1 0 4.8h-5.2m0 0h5.6a2.4 2.4 0 0 1 0 4.8h-5.6"
        stroke={activeColor}
        strokeWidth="1.7"
        strokeLinecap="round"
      />

      {/* Capacitive touch bullseye sensor on the right side of the capsule */}
      <circle
        cx="164.5"
        cy="57"
        r="3"
        stroke={activeColor}
        strokeOpacity="0.75"
        strokeWidth="1.1"
        className="svg-pulse"
      />
      <circle cx="164.5" cy="57" r="1" fill={activeColor} />
    </svg>
  );
}

export function Nano3sBleSvg({ size = 128, status = "idle" }: ArtProps) {
  const activeColor =
    status === "complete"
      ? "#34d399"
      : status === "error" || status === "blocked"
      ? "#ef4444"
      : "#00f0ff";
  const isThumb = size <= 44;
  const width = isThumb ? size + 4 : Math.round(size * 1.18);
  const height = Math.round(width * (114 / 212));

  return (
    <svg width={width} height={height} viewBox="0 0 212 114" fill="none" aria-hidden="true">
      {/* Right-edge physical side button protrusion */}
      <rect x="183" y="66" width="3.2" height="13" rx="1.2" fill="#334155" />

      {/* Wide rounded-rectangle Nano 3S outer chassis */}
      <rect
        x="8"
        y="13"
        width="175"
        height="88"
        rx="11.5"
        fill="#0b1220"
        stroke="#334155"
        strokeWidth="2"
      />
      <rect
        x="13.5"
        y="18.5"
        width="164"
        height="77"
        rx="8"
        fill="#0d1526"
        stroke="#1e293b"
        strokeWidth="1.2"
      />

      {/* Subtle tone-on-tone debossed hex emblem & wordmark on left */}
      <g opacity="0.72" stroke="#334155" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="33,50 39,53.5 39,60.5 33,64 27,60.5 27,53.5" fill="#090e1a" />
        <path d="M33 50v4M39 60.5l-3.4-2M27 60.5l3.4-2" />
        {!isThumb && (
          <g stroke="#293548" strokeWidth="1.7">
            <path d="M48 54.6a3.3 3.3 0 1 0 0 4.8" />
            <circle cx="55" cy="57" r="2.4" />
            <path d="M57.5 54.6v4.8M61 59.4v-2.8a2.1 2.1 0 0 1 4.2 0v2.8" />
            <circle cx="69.5" cy="57" r="2.4" />
            <circle cx="76.5" cy="57" r="2.4" />
            <path d="M82 59.4v-2.8a2.1 2.1 0 0 1 4.2 0v2.8" />
          </g>
        )}
      </g>

      {/* Right-side recessed stadium / capsule island */}
      <rect
        x="110"
        y="38"
        width="55"
        height="38"
        rx="19"
        fill="#070b14"
        stroke="#334155"
        strokeWidth="1.75"
      />

      {/* Concentric left circular LCD screen with Bluetooth rune */}
      <circle
        cx="129"
        cy="57"
        r="15.5"
        fill="#04060b"
        stroke={activeColor}
        strokeWidth="2"
      />
      <path
        d="M126 50.5l6.5 5.2-6.5 5.2V45.5l6.5 5.2-6.5 5.2"
        stroke={activeColor}
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Capacitive touch bullseye sensor on the right side of the capsule */}
      <circle
        cx="153.5"
        cy="57"
        r="2.8"
        stroke={activeColor}
        strokeOpacity="0.75"
        strokeWidth="1.1"
      />
      <circle cx="153.5" cy="57" r="0.95" fill={activeColor} />

      {/* Bluetooth RF waves radiating off the right */}
      <path
        d="M192 43c6 8.5 6 19.5 0 28"
        stroke={activeColor}
        strokeWidth="2"
        strokeLinecap="round"
        className="svg-rf-1"
      />
      <path
        d="M200 36c9 12.5 9 29.5 0 42"
        stroke={activeColor}
        strokeWidth="2"
        strokeLinecap="round"
        className="svg-rf-2"
      />
    </svg>
  );
}

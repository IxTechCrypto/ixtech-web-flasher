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
      : "#f7931a";
  return (
    <svg width={size} height={size * 0.72} viewBox="0 0 180 130" fill="none" aria-hidden="true">
      <rect x="24" y="12" width="132" height="106" rx="14" fill="#0b1220" stroke="#334155" strokeWidth="2" />
      <circle cx="90" cy="60" r="34" fill="#05070c" stroke={activeColor} strokeWidth="3" />
      <circle cx="90" cy="60" r="24" stroke={activeColor} strokeOpacity="0.4" strokeWidth="1.5" strokeDasharray="4 4" className={status === "flashing" ? "svg-spin-fast" : "svg-spin-slow"} style={{ transformBox: "fill-box" }} />
      <path d="M90 46v28M84 52h10a5 5 0 0 1 0 10H84m0 0h11a5 5 0 0 1 0 10H84" stroke={activeColor} strokeWidth="2.5" strokeLinecap="round" />
      <rect x="46" y="102" width="88" height="5" rx="2.5" fill={activeColor} className="svg-pulse" />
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
  return (
    <svg width={size} height={size * 0.72} viewBox="0 0 180 130" fill="none" aria-hidden="true">
      <rect x="28" y="18" width="96" height="94" rx="12" fill="#0b1220" stroke="#334155" strokeWidth="2" />
      <circle cx="76" cy="65" r="26" fill="#05070c" stroke={activeColor} strokeWidth="2.5" />
      <path d="M72 52l12 10-12 10V42l12 10-12 10" stroke={activeColor} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M134 45c8 12 8 28 0 40" stroke={activeColor} strokeWidth="2.2" strokeLinecap="round" className="svg-rf-1" />
      <path d="M145 36c12 18 12 40 0 58" stroke={activeColor} strokeWidth="2.2" strokeLinecap="round" className="svg-rf-2" />
    </svg>
  );
}

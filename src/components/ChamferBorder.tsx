import { useEffect, useRef, useState } from "react";

interface ChamferBorderProps {
  large?: number;
  small?: number;
  stroke?: string;
  innerStroke?: string;
  strokeWidth?: number;
}

function buildOctagonPoints(w: number, h: number, cl: number, cs: number, inset: number): string {
  const L = Math.max(cl, inset);
  const S = Math.max(cs, inset);
  return [
    `${L},${inset}`,
    `${w - S},${inset}`,
    `${w - inset},${S}`,
    `${w - inset},${h - L}`,
    `${w - L},${h - inset}`,
    `${S},${h - inset}`,
    `${inset},${h - S}`,
    `${inset},${L}`,
  ].join(" ");
}

/**
 * 8-point asymmetric chamfered octagon border matching Nexus CyberpunkCardBg:
 * large bevel at top-left & bottom-right, small bevel at top-right & bottom-left.
 */
export function ChamferBorder({
  large = 18,
  small = 9,
  stroke = "var(--accent-border)",
  innerStroke = "rgba(255, 255, 255, 0.08)",
  strokeWidth = 1.5,
}: ChamferBorderProps) {
  const hostRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const parent = hostRef.current?.parentElement;
    if (!parent) return;

    const update = () => {
      const rect = parent.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  const { width: w, height: h } = size;
  if (w === 0 || h === 0) {
    return (
      <svg
        ref={hostRef}
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
          zIndex: 2,
        }}
      />
    );
  }

  const outerPts = buildOctagonPoints(w, h, large, small, strokeWidth / 2);
  const innerPts = buildOctagonPoints(w, h, Math.max(2, large - 2), Math.max(2, small - 2), 3);

  return (
    <svg
      ref={hostRef}
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 2,
      }}
    >
      <polygon
        points={outerPts}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        vectorEffect="non-scaling-stroke"
      />
      <polygon
        points={innerPts}
        fill="none"
        stroke={innerStroke}
        strokeWidth={0.75}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

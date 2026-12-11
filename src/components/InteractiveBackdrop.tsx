import { useEffect, useRef } from "react";

export function InteractiveBackdrop() {
  const outerRef = useRef<HTMLDivElement>(null);
  const coreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const root = document.documentElement;

    let targetX = window.innerWidth * 0.5;
    let targetY = window.innerHeight * 0.35;
    let currentX = targetX;
    let currentY = targetY;
    let flare = 1;
    let rafId = 0;

    const applyPosition = (x: number, y: number, scale: number) => {
      root.style.setProperty("--mx", `${x.toFixed(1)}px`);
      root.style.setProperty("--my", `${y.toFixed(1)}px`);
      if (outerRef.current) {
        outerRef.current.style.transform = `translate3d(${(x - 310).toFixed(1)}px, ${(y - 310).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
      }
      if (coreRef.current) {
        coreRef.current.style.transform = `translate3d(${(x - 130).toFixed(1)}px, ${(y - 130).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
      }
    };

    applyPosition(currentX, currentY, 1);
    if (reduced) return;

    const onPointerMove = (e: PointerEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;
    };

    const onPointerDown = () => {
      flare = 1.22;
    };

    const tick = () => {
      currentX += (targetX - currentX) * 0.14;
      currentY += (targetY - currentY) * 0.14;
      flare += (1 - flare) * 0.12;
      applyPosition(currentX, currentY, flare);
      rafId = requestAnimationFrame(tick);
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  return (
    <div className="interactive-backdrop" aria-hidden="true">
      <div className="ambient-nebula" />
      <div ref={outerRef} className="cursor-halo-outer" />
      <div ref={coreRef} className="cursor-halo-core" />
      <div className="pcb-reveal-grid" />
    </div>
  );
}

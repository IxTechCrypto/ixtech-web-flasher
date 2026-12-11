import { useEffect, useRef } from "react";

export function InteractiveBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    let targetX = width * 0.5;
    let targetY = height * 0.38;
    let currentX = targetX;
    let currentY = targetY;
    let flare = 1;
    let ringRadius = 0;
    let ringAlpha = 0;
    let rafId = 0;
    let running = false;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    };

    const draw = () => {
      ctx.clearRect(0, 0, width, height);

      // 1. Outer purple plasma bloom
      const outerR = 380 * flare;
      const outerGrad = ctx.createRadialGradient(currentX, currentY, 0, currentX, currentY, outerR);
      outerGrad.addColorStop(0, "rgba(147, 51, 234, 0.34)");
      outerGrad.addColorStop(0.38, "rgba(124, 58, 237, 0.16)");
      outerGrad.addColorStop(0.68, "rgba(88, 28, 135, 0.05)");
      outerGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = outerGrad;
      ctx.beginPath();
      ctx.arc(currentX, currentY, outerR, 0, Math.PI * 2);
      ctx.fill();

      // 2. Inner bright violet-magenta core
      const coreR = 150 * flare;
      const coreGrad = ctx.createRadialGradient(currentX, currentY, 0, currentX, currentY, coreR);
      coreGrad.addColorStop(0, "rgba(216, 180, 254, 0.38)");
      coreGrad.addColorStop(0.45, "rgba(192, 132, 252, 0.22)");
      coreGrad.addColorStop(1, "rgba(168, 85, 247, 0)");
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(currentX, currentY, coreR, 0, Math.PI * 2);
      ctx.fill();

      // 3. Illuminated PCB grid & pad nodes strictly within 280px of cursor
      const gridStep = 44;
      const maxDist = 280;
      const minX = Math.max(0, Math.floor((currentX - maxDist) / gridStep) * gridStep);
      const maxX = Math.min(width, Math.ceil((currentX + maxDist) / gridStep) * gridStep);
      const minY = Math.max(0, Math.floor((currentY - maxDist) / gridStep) * gridStep);
      const maxY = Math.min(height, Math.ceil((currentY + maxDist) / gridStep) * gridStep);

      ctx.lineWidth = 1;
      for (let gx = minX; gx <= maxX; gx += gridStep) {
        for (let gy = minY; gy <= maxY; gy += gridStep) {
          const dx = gx - currentX;
          const dy = gy - currentY;
          const dist = Math.hypot(dx, dy);
          if (dist > maxDist) continue;
          const falloff = Math.pow(1 - dist / maxDist, 2);
          const lineAlpha = falloff * 0.42;

          ctx.strokeStyle = `rgba(192, 132, 252, ${lineAlpha.toFixed(3)})`;
          if (gx + gridStep <= maxX) {
            ctx.beginPath();
            ctx.moveTo(gx, gy);
            ctx.lineTo(gx + gridStep, gy);
            ctx.stroke();
          }
          if (gy + gridStep <= maxY) {
            ctx.beginPath();
            ctx.moveTo(gx, gy);
            ctx.lineTo(gx, gy + gridStep);
            ctx.stroke();
          }

          ctx.fillStyle = `rgba(216, 180, 254, ${(falloff * 0.65).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(gx, gy, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 4. Click shockwave ring
      if (ringAlpha > 0.01) {
        ctx.strokeStyle = `rgba(216, 180, 254, ${ringAlpha.toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(currentX, currentY, ringRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
    };

    const tick = () => {
      currentX += (targetX - currentX) * 0.16;
      currentY += (targetY - currentY) * 0.16;
      flare += (1 - flare) * 0.12;

      if (ringAlpha > 0.01) {
        ringRadius += (240 - ringRadius) * 0.12;
        ringAlpha *= 0.9;
      } else {
        ringAlpha = 0;
      }

      draw();

      const settled =
        Math.abs(targetX - currentX) < 0.3 &&
        Math.abs(targetY - currentY) < 0.3 &&
        Math.abs(flare - 1) < 0.005 &&
        ringAlpha === 0;

      if (settled) {
        running = false;
        rafId = 0;
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    const startLoop = () => {
      if (reduced || running) return;
      running = true;
      rafId = requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;
      startLoop();
    };

    const onPointerDown = (e: PointerEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;
      flare = 1.2;
      ringRadius = 12;
      ringAlpha = 0.55;
      startLoop();
    };

    resize();
    if (!reduced) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener("pointerdown", onPointerDown, { passive: true });
    }
    window.addEventListener("resize", resize, { passive: true });

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="interactive-canvas" aria-hidden="true" />;
}

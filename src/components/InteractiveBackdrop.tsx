import { useEffect, useRef } from "react";
import type { FlasherTab } from "../App";

const THEME_RGB: Record<FlasherTab, { main: string; soft: string }> = {
  nerdqx: { main: "255, 46, 151", soft: "244, 114, 182" },
  bitaxe: { main: "255, 176, 0", soft: "253, 224, 71" },
  "nano3s-flash": { main: "0, 255, 136", soft: "110, 255, 185" },
  "nano3s-ble": { main: "0, 240, 255", soft: "103, 232, 249" },
  stock: { main: "168, 85, 247", soft: "192, 132, 252" },
};

export function InteractiveBackdrop({ theme }: { theme: FlasherTab }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const themeRef = useRef(THEME_RGB[theme]);
  const redrawRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    themeRef.current = THEME_RGB[theme];
    redrawRef.current?.();
  }, [theme]);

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

    const drawPerspectivePlanes = (main: string, soft: string) => {
      const nx = width > 0 ? (currentX / width - 0.5) : 0;
      const ny = height > 0 ? (currentY / height - 0.5) : 0;
      const vx = width * 0.5 - nx * 42;
      const vy = height * 0.44 - ny * 26;

      // Subtle horizon glow seam
      const seam = ctx.createLinearGradient(0, vy - 28, 0, vy + 28);
      seam.addColorStop(0, "rgba(0, 0, 0, 0)");
      seam.addColorStop(0.5, `rgba(${main}, 0.08)`);
      seam.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = seam;
      ctx.fillRect(0, vy - 28, width, 56);

      ctx.lineWidth = 1;
      // Converging 3D floor & ceiling depth rails
      const railCount = 14;
      for (let i = -railCount; i <= railCount; i++) {
        const spread = i / railCount;
        const floorX = vx + spread * width * 1.15;
        const ceilX = vx + spread * width * 1.05;
        const alpha = 0.045 + (1 - Math.abs(spread)) * 0.055;

        ctx.strokeStyle = `rgba(${main}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(vx, vy);
        ctx.lineTo(floorX, height);
        ctx.stroke();

        ctx.strokeStyle = `rgba(${main}, ${(alpha * 0.65).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(vx, vy);
        ctx.lineTo(ceilX, 0);
        ctx.stroke();
      }

      // Exponentially spaced horizontal depth lines
      const steps = 8;
      for (let s = 1; s <= steps; s++) {
        const t = Math.pow(s / steps, 2.2);
        const yFloor = vy + t * (height - vy);
        const yCeil = vy - t * vy;
        const alpha = 0.03 + t * 0.08;

        ctx.strokeStyle = `rgba(${soft}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(0, yFloor);
        ctx.lineTo(width, yFloor);
        ctx.stroke();

        ctx.strokeStyle = `rgba(${soft}, ${(alpha * 0.55).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(0, yCeil);
        ctx.lineTo(width, yCeil);
        ctx.stroke();
      }
    };

    const draw = () => {
      const { main, soft } = themeRef.current;
      ctx.clearRect(0, 0, width, height);

      // 0. 3D Vanishing-Point Floor & Ceiling Wireframe
      drawPerspectivePlanes(main, soft);

      // 1. Subtle outer halo matching active hardware color
      const outerR = 230 * flare;
      const outerGrad = ctx.createRadialGradient(currentX, currentY, 0, currentX, currentY, outerR);
      outerGrad.addColorStop(0, `rgba(${main}, 0.18)`);
      outerGrad.addColorStop(0.42, `rgba(${main}, 0.08)`);
      outerGrad.addColorStop(0.75, `rgba(${main}, 0.02)`);
      outerGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = outerGrad;
      ctx.beginPath();
      ctx.arc(currentX, currentY, outerR, 0, Math.PI * 2);
      ctx.fill();

      // 2. Compact inner core
      const coreR = 90 * flare;
      const coreGrad = ctx.createRadialGradient(currentX, currentY, 0, currentX, currentY, coreR);
      coreGrad.addColorStop(0, `rgba(${soft}, 0.20)`);
      coreGrad.addColorStop(0.5, `rgba(${main}, 0.10)`);
      coreGrad.addColorStop(1, `rgba(${main}, 0)`);
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(currentX, currentY, coreR, 0, Math.PI * 2);
      ctx.fill();

      // 3. Illuminated PCB grid & pad nodes strictly within 175px of cursor
      const gridStep = 44;
      const maxDist = 175;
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
          const lineAlpha = falloff * 0.22;

          ctx.strokeStyle = `rgba(${main}, ${lineAlpha.toFixed(3)})`;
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

          ctx.fillStyle = `rgba(${soft}, ${(falloff * 0.36).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(gx, gy, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 4. Subtle click shockwave ring
      if (ringAlpha > 0.01) {
        ctx.strokeStyle = `rgba(${soft}, ${ringAlpha.toFixed(3)})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(currentX, currentY, ringRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
    };

    redrawRef.current = draw;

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

    const tick = () => {
      currentX += (targetX - currentX) * 0.16;
      currentY += (targetY - currentY) * 0.16;
      flare += (1 - flare) * 0.12;

      if (ringAlpha > 0.01) {
        ringRadius += (150 - ringRadius) * 0.14;
        ringAlpha *= 0.88;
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
      flare = 1.15;
      ringRadius = 10;
      ringAlpha = 0.32;
      startLoop();
    };

    resize();
    if (!reduced) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener("pointerdown", onPointerDown, { passive: true });
    }
    window.addEventListener("resize", resize, { passive: true });

    return () => {
      redrawRef.current = null;
      cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="interactive-canvas" aria-hidden="true" />;
}

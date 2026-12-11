import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { ChamferBorder } from "./ChamferBorder";

export type StepState = "pending" | "active" | "done" | "error";

interface StepCardProps {
  step: string;
  title: string;
  subtitle?: string;
  state: StepState;
  badge?: ReactNode;
  children: ReactNode;
}

export function StepCard({ step, title, subtitle, state, badge, children }: StepCardProps) {
  const stroke =
    state === "done"
      ? "rgba(52, 211, 153, 0.72)"
      : state === "error"
      ? "rgba(239, 68, 68, 0.82)"
      : state === "active"
      ? "var(--accent)"
      : "rgba(148, 163, 184, 0.35)";

  return (
    <section className={`step-card ${state}`}>
      <ChamferBorder large={18} small={9} stroke={stroke} />
      <div className="step-head">
        <div className="step-head-left">
          <div className="step-num" aria-hidden="true">
            {state === "done" ? <Check size={16} strokeWidth={2.5} /> : step}
          </div>
          <div>
            <h2 className="step-title">{title}</h2>
            {subtitle && <div className="step-sub">{subtitle}</div>}
          </div>
        </div>
        {badge}
      </div>
      {children}
    </section>
  );
}

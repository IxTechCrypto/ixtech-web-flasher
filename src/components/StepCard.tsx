import { Check } from "lucide-react";
import type { ReactNode } from "react";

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
  return (
    <section className={`step-card ${state}`}>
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

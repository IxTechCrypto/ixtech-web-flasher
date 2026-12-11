import { Check, Copy, Terminal, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChamferBorder } from "./ChamferBorder";
import type { HardwareStatus } from "./HardwareArt";

interface ConsolePanelProps {
  boardName: string;
  status: HardwareStatus;
  statusLabel: string;
  artwork: ReactNode;
  specs: Array<{ label: string; value: string }>;
  logs: string[];
  onClearLogs: () => void;
}

export function ConsolePanel({
  boardName,
  status,
  statusLabel,
  artwork,
  specs,
  logs,
  onClearLogs,
}: ConsolePanelProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  const handleStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!tiltRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    tiltRef.current.style.transform = `rotateX(${(-ny * 12).toFixed(2)}deg) rotateY(${(nx * 14).toFixed(2)}deg)`;
  };

  const handleStageLeave = () => {
    if (tiltRef.current) {
      tiltRef.current.style.transform = "rotateX(0deg) rotateY(0deg)";
    }
  };

  useEffect(() => {
    if (boxRef.current) {
      boxRef.current.scrollTop = boxRef.current.scrollHeight;
    }
  }, [logs]);

  const copyLogs = async () => {
    await navigator.clipboard.writeText(logs.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const badgeClass =
    status === "complete"
      ? "success"
      : status === "error" || status === "blocked"
      ? "error"
      : status === "flashing" || status === "verifying" || status === "scanning"
      ? "accent"
      : "";

  return (
    <aside className="workbench-rail">
      <div className="rail-card">
        <ChamferBorder large={18} small={9} stroke="var(--accent-border)" />
        <div className="row-wrap" style={{ justifyContent: "space-between" }}>
          <strong style={{ fontFamily: "var(--font-display)", fontSize: 15 }}>{boardName}</strong>
          <span className={`badge ${badgeClass}`}>{statusLabel}</span>
        </div>

        <div
          className="hw-stage"
          onPointerMove={handleStageMove}
          onPointerLeave={handleStageLeave}
        >
          <span className="reticle tl" />
          <span className="reticle tr" />
          <span className="reticle bl" />
          <span className="reticle br" />
          <div ref={tiltRef} className="hw-tilt-inner">
            {artwork}
          </div>
        </div>

        <div className="spec-grid">
          {specs.map((s) => (
            <div key={s.label} className="spec-item">
              <div className="spec-label">{s.label}</div>
              <div className="spec-val">{s.value}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="rail-card">
        <ChamferBorder large={18} small={9} stroke="var(--accent-border)" />
        <div className="terminal-head">
          <div className="row-wrap" style={{ gap: 6 }}>
            <Terminal size={14} color="var(--accent)" />
            <span>ACTIVITY LOG ({logs.length})</span>
          </div>
          <div className="row-wrap" style={{ gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={copyLogs}
              disabled={logs.length === 0}
              aria-label="Copy activity logs"
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onClearLogs}
              disabled={logs.length === 0}
              aria-label="Clear activity logs"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>
        <div ref={boxRef} className="terminal-box">
          {logs.length > 0 ? logs.join("\n") : "Awaiting hardware action..."}
        </div>
      </div>
    </aside>
  );
}

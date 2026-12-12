import { AlertTriangle, ExternalLink, Info, X } from "lucide-react";
import type { TranslatedDiagnostic } from "../lib/diagnostics/errorTranslator";

interface DiagnosticCardProps {
  diagnostic: TranslatedDiagnostic;
  onDismiss?: () => void;
}

export function DiagnosticCard({ diagnostic, onDismiss }: DiagnosticCardProps) {
  const { severity, title, summary, steps, actionLink, rawMessage } = diagnostic;
  const Icon = severity === "info" ? Info : AlertTriangle;

  return (
    <div
      className={`alert ${severity}`}
      role={severity === "error" ? "alert" : "status"}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "10px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: "10px",
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", gap: "8px" }}>
          <Icon size={17} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
          <div>
            <div style={{ fontWeight: 700, fontSize: "13.5px" }}>{title}</div>
            <div style={{ marginTop: "2px", opacity: 0.92 }}>{summary}</div>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={onDismiss}
            aria-label="Dismiss diagnostic"
            style={{ padding: "4px 6px", minHeight: "28px" }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      {steps.length > 0 && (
        <ul
          style={{
            margin: 0,
            paddingLeft: "20px",
            display: "flex",
            flexDirection: "column",
            gap: "4px",
            lineHeight: 1.45,
          }}
        >
          {steps.map((step, idx) => (
            <li key={idx}>{step}</li>
          ))}
        </ul>
      )}

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
        }}
      >
        {actionLink && (
          <a
            href={actionLink.url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm"
          >
            <span>{actionLink.label}</span>
            <ExternalLink size={13} aria-hidden="true" />
          </a>
        )}
        {rawMessage && (
          <code className="code-inline" style={{ wordBreak: "break-word" }}>
            {rawMessage}
          </code>
        )}
      </div>
    </div>
  );
}

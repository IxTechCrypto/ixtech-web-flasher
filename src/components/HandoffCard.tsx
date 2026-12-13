import { useMemo, useState } from "react";
import { Check, Copy, ExternalLink, Smartphone, Terminal } from "lucide-react";
import { encodeQrMatrix, renderQrSvgPath } from "../lib/qr/qrCode";

export interface HandoffCardProps {
  mode?: "network" | "usb-passthrough";
  title?: string;
  subtitle?: string;
  primaryLabel?: string;
  ip?: string;
  softApUrl?: string;
  secondaryUrl?: string;
  secondaryLabel?: string;
  nexusDeepLink?: string;
  command?: string;
  apiUrl?: string;
}

function normalizeHttpUrl(value: string): string {
  if (/^https?:\/\//i.test(value)) {
    return value;
  }
  return `http://${value}`;
}

export function HandoffCard({
  mode = "network",
  title,
  subtitle,
  primaryLabel = "Open Mujina Dashboard",
  ip,
  softApUrl,
  secondaryUrl,
  secondaryLabel = "Open Stock Web UI (:8088)",
  nexusDeepLink,
  command = "mujina-minerd --api-listen 127.0.0.1:7785",
  apiUrl = "http://localhost:7785",
}: HandoffCardProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const primaryUrl = useMemo(() => {
    if (softApUrl) {
      return normalizeHttpUrl(softApUrl);
    }
    if (ip) {
      return normalizeHttpUrl(ip);
    }
    return "";
  }, [ip, softApUrl]);

  const resolvedNexusLink = useMemo(() => {
    if (nexusDeepLink) {
      return nexusDeepLink;
    }
    if (ip) {
      return `nexus://add-miner?ip=${encodeURIComponent(ip)}`;
    }
    return "";
  }, [ip, nexusDeepLink]);

  const qrSvg = useMemo(() => {
    if (mode !== "network" || !primaryUrl) {
      return null;
    }
    const matrix = encodeQrMatrix(primaryUrl);
    return renderQrSvgPath(matrix, 2);
  }, [mode, primaryUrl]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
    } catch {
      // Clipboard API may be blocked in restricted contexts; ignore silently.
    }
  };

  if (mode === "usb-passthrough") {
    return (
      <div
        className="alert success"
        style={{ display: "flex", flexDirection: "column", gap: "12px" }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Terminal size={17} aria-hidden="true" />
          <div>
            <div style={{ fontWeight: 700, fontSize: "14px" }}>
              {title ?? "Hosted Mode Firmware Ready — Start mujina-minerd"}
            </div>
            <div style={{ fontSize: "12.5px", opacity: 0.9 }}>
              {subtitle ??
                "Keep this USB hashboard plugged into your host running mujina-minerd to begin hashing."}
            </div>
          </div>
        </div>

        <div style={{ fontSize: "12.5px", lineHeight: 1.5 }}>
          <div>
            <strong>Protocol note:</strong> Modern builds enumerate as{" "}
            <code className="code-inline">rhapd</code> (
            <code className="code-inline">0x1209:0x6102</code>, 256foundation standard);
            legacy builds use <code className="code-inline">bitaxe-raw</code> (
            <code className="code-inline">0xc0de:0xcafe</code> /{" "}
            <code className="code-inline">0xcaf1</code> /{" "}
            <code className="code-inline">0xcaf2</code>).
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <code className="code-inline" style={{ padding: "6px 10px" }}>
            {command}
          </code>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void copyText("cmd", command)}
          >
            {copiedKey === "cmd" ? (
              <>
                <Check size={13} aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy size={13} aria-hidden="true" />
                <span>Copy Command</span>
              </>
            )}
          </button>
          <a
            href={apiUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-accent"
          >
            <span>Check Host API ({apiUrl})</span>
            <ExternalLink size={13} aria-hidden="true" />
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="alert success handoff-card">
      <div className="handoff-card-body">
        <div>
          <div style={{ fontWeight: 700, fontSize: "14px" }}>
            {title ?? "Miner Online & Ready"}
          </div>
          <div style={{ fontSize: "12.5px", opacity: 0.9, marginTop: "2px" }}>
            {subtitle ??
              "Scan the QR code with your phone camera or Nexus app, or open the dashboard directly."}
          </div>
        </div>

        <div className="handoff-card-actions">
          {primaryUrl && (
            <a
              href={primaryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm btn-success"
            >
              <span>{primaryLabel} ({primaryUrl})</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          )}

          {secondaryUrl && (
            <a
              href={normalizeHttpUrl(secondaryUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm"
            >
              <span>{secondaryLabel}</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          )}

          {resolvedNexusLink && (
            <a href={resolvedNexusLink} className="btn btn-sm">
              <Smartphone size={13} aria-hidden="true" />
              <span>Open in Nexus</span>
            </a>
          )}

          {(ip || primaryUrl) && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void copyText("ip", ip ?? primaryUrl)}
            >
              {copiedKey === "ip" ? (
                <>
                  <Check size={13} aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy size={13} aria-hidden="true" />
                  <span>Copy {ip ? "IP" : "URL"}</span>
                </>
              )}
            </button>
          )}
        </div>

        <div className="handoff-eco">
          Powered by{" "}
          <a
            href="https://ixtech.xyz/?utm_source=flasher&utm_medium=handoff"
            target="_blank"
            rel="noopener noreferrer"
          >
            IxTech
          </a>{" "}
          • Mine on{" "}
          <a
            href="https://ixtech-pool.xyz/?utm_source=flasher&utm_medium=handoff"
            target="_blank"
            rel="noopener noreferrer"
          >
            Ix Tech Pool
          </a>{" "}
          • Track &amp; tune with Nexus Miner App
        </div>
      </div>

      {qrSvg && (
        <div className="handoff-qr">
          <svg
            width={92}
            height={92}
            viewBox={`0 0 ${qrSvg.viewBoxSize} ${qrSvg.viewBoxSize}`}
            shapeRendering="crispEdges"
            role="img"
            aria-label={`QR code for ${primaryUrl}`}
          >
            <rect
              width={qrSvg.viewBoxSize}
              height={qrSvg.viewBoxSize}
              fill="#ffffff"
            />
            <path d={qrSvg.pathD} fill="#05070c" />
          </svg>
          <span
            style={{
              fontSize: "9.5px",
              color: "#0f172a",
              fontFamily: "var(--font-mono)",
              fontWeight: 700,
              letterSpacing: "0.04em",
            }}
          >
            SCAN TO OPEN
          </span>
        </div>
      )}
    </div>
  );
}

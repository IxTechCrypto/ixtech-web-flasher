import { ChevronDown, HelpCircle } from "lucide-react";
import { useState } from "react";

export type BootGuideMode = "nano3s" | "esp32" | "nerdnos";

export function BootModeGuide({ mode }: { mode: BootGuideMode }) {
  const [open, setOpen] = useState(false);

  const label =
    mode === "nano3s"
      ? "How to enter Nano 3S USB boot mode?"
      : mode === "nerdnos"
      ? "How to enter NerdNOS LilyGO boot mode?"
      : "Device not connecting? (BOOT + RESET guide)";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <button
        type="button"
        className="btn btn-sm"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{ alignSelf: "flex-start" }}
      >
        <HelpCircle size={13} />
        <span>{label}</span>
        <ChevronDown size={13} className={`chevron-rot ${open ? "open" : ""}`} />
      </button>

      {open && (
        <div
          style={{
            padding: "10px 12px",
            borderRadius: 8,
            border: "1px solid var(--border)",
            background: "rgba(10, 14, 26, 0.7)",
            fontSize: 12,
            color: "var(--text-secondary)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          {mode === "nano3s" && (
            <>
              <svg
                viewBox="0 0 320 76"
                width="100%"
                style={{ maxWidth: 320, display: "block" }}
                aria-hidden="true"
              >
                <rect x="6" y="10" width="144" height="56" rx="10" fill="#0d1322" stroke="#00ff88" strokeWidth="1.4" />
                <circle cx="98" cy="38" r="13" fill="#05070c" stroke="#00ff88" strokeWidth="1.2" />
                <circle cx="128" cy="38" r="3" fill="none" stroke="#94a3b8" strokeWidth="1.2" />
                <line x1="150" y1="38" x2="205" y2="38" stroke="#00ff88" strokeWidth="2" strokeDasharray="4 3" />
                <rect x="205" y="29" width="38" height="18" rx="3" fill="#111827" stroke="#00ff88" strokeWidth="1.2" />
                <text x="224" y="41" textAnchor="middle" fill="#00ff88" fontSize="8" fontFamily="monospace">
                  USB-A
                </text>
                <text x="150" y="72" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="sans-serif">
                  1. Remove Wi-Fi dongle • 2. Plug USB-A • 3. Hold pinhole + power on
                </text>
              </svg>
              <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.55 }}>
                <li>Power off the Nano 3S and remove the Wi-Fi dongle.</li>
                <li>Plug a <strong>USB-A to USB-A</strong> data cable into the dongle port and your PC.</li>
                <li>Hold the recessed pinhole button beside the port while plugging in power.</li>
              </ol>
            </>
          )}

          {mode === "esp32" && (
            <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.55 }}>
              <li>Make sure you are using a <strong>USB-C data cable</strong> (not charge-only).</li>
              <li>If auto-reset fails: hold <strong>BOOT</strong>, tap and release <strong>RESET</strong>, then release <strong>BOOT</strong>.</li>
              <li>Close any other serial monitor or Miner Dashboard tab holding the COM port.</li>
            </ol>
          )}

          {mode === "nerdnos" && (
            <ol style={{ margin: 0, paddingLeft: 18, lineHeight: 1.55 }}>
              <li>Unplug the USB-C cable from the LilyGO T-Display-S3.</li>
              <li>Hold the <strong>lower-right button</strong> on the board.</li>
              <li>Reconnect USB-C while holding the button, then release.</li>
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

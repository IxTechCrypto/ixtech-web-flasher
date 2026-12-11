import { Bluetooth, CheckCircle2, ChevronDown, Cpu, Usb, AlertTriangle } from "lucide-react";
import { useState } from "react";
import { ChamferBorder } from "./components/ChamferBorder";
import {
  BitaxeSvg,
  MujinaEmblem,
  Nano3sBleSvg,
  Nano3sSvg,
  NerdQxSvg,
} from "./components/HardwareArt";
import { InteractiveBackdrop } from "./components/InteractiveBackdrop";
import { NerdQxPanel } from "./components/NerdQxPanel";
import { BitaxePanel } from "./components/BitaxePanel";
import { Nano3sFlashPanel } from "./components/Nano3sFlashPanel";
import { Nano3sBlePanel } from "./components/Nano3sBlePanel";

export type FlasherTab = "nerdqx" | "bitaxe" | "nano3s-flash" | "nano3s-ble";

export default function App() {
  const [tab, setTab] = useState<FlasherTab>("nerdqx");
  const [showCaps, setShowCaps] = useState(false);

  const hasSerial = typeof navigator !== "undefined" && "serial" in navigator;
  const hasUsb = typeof navigator !== "undefined" && "usb" in navigator;
  const hasBle = typeof navigator !== "undefined" && "bluetooth" in navigator;
  const isSecure = typeof window !== "undefined" && window.isSecureContext;
  const allReady = isSecure && hasSerial && hasUsb && hasBle;

  const handleShellPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      ".step-card, .rail-card, .hw-tab"
    );
    if (!target) return;
    const rect = target.getBoundingClientRect();
    target.style.setProperty("--card-x", `${e.clientX - rect.left}px`);
    target.style.setProperty("--card-y", `${e.clientY - rect.top}px`);
  };

  return (
    <div className="app-shell" data-theme={tab} onPointerMove={handleShellPointerMove}>
      <InteractiveBackdrop theme={tab} />
      <div className="ambient-aura" />

      <div className="visor-scene">
        <div className="app-container">
        <header className="topbar">
          <div className="brand">
            <div className="brand-mark">
              <MujinaEmblem size={24} />
            </div>
            <div>
              <div className="brand-eyebrow">IxTech // Silicon Provisioning</div>
              <h1 className="brand-title">Mujina Web Flasher</h1>
            </div>
          </div>

          <div className="status-popover-wrap">
            <button
              type="button"
              className="status-pill-btn"
              onClick={() => setShowCaps((s) => !s)}
              aria-expanded={showCaps}
            >
              <span className={`status-dot ${allReady ? "" : "warn"}`} />
              <span>{allReady ? "Browser Ready" : "Limited Browser APIs"}</span>
              <ChevronDown size={14} />
            </button>

            {showCaps && (
              <div className="status-popover">
                <div className="status-row">
                  <span>Secure Context</span>
                  <span style={{ color: isSecure ? "var(--green-bright)" : "var(--red)" }}>
                    {isSecure ? "OK" : "Missing"}
                  </span>
                </div>
                <div className="status-row">
                  <span>Web Serial (ESP32)</span>
                  <span style={{ color: hasSerial ? "var(--green-bright)" : "var(--red)" }}>
                    {hasSerial ? "OK" : "Missing"}
                  </span>
                </div>
                <div className="status-row">
                  <span>WebUSB (Nano 3S)</span>
                  <span style={{ color: hasUsb ? "var(--green-bright)" : "var(--red)" }}>
                    {hasUsb ? "OK" : "Missing"}
                  </span>
                </div>
                <div className="status-row">
                  <span>Web Bluetooth (Wi-Fi)</span>
                  <span style={{ color: hasBle ? "var(--green-bright)" : "var(--red)" }}>
                    {hasBle ? "OK" : "Missing"}
                  </span>
                </div>
              </div>
            )}
          </div>
        </header>

        {!allReady && (
          <div className="alert warn">
            <div className="row-wrap" style={{ gap: 8 }}>
              <AlertTriangle size={16} />
              <span>
                Some browser hardware APIs are unavailable. Use{" "}
                <strong>Google Chrome</strong>, <strong>Microsoft Edge</strong>, or{" "}
                <strong>Brave</strong> over <span className="code-inline">https://</span> or{" "}
                <span className="code-inline">http://localhost</span>.
              </span>
            </div>
          </div>
        )}

        <nav className="hw-tabs" role="tablist" aria-label="Hardware target">
          <button
            role="tab"
            aria-selected={tab === "nerdqx"}
            className={`hw-tab ${tab === "nerdqx" ? "active" : ""}`}
            onClick={() => setTab("nerdqx")}
          >
            <ChamferBorder
              large={12}
              small={6}
              stroke={tab === "nerdqx" ? "var(--accent)" : "rgba(148, 163, 184, 0.34)"}
              strokeWidth={tab === "nerdqx" ? 1.75 : 1.25}
            />
            <div className="hw-tab-thumb">
              <NerdQxSvg size={36} />
            </div>
            <div className="hw-tab-body">
              <div className="hw-tab-title">NerdQX</div>
              <div className="hw-tab-sub">mujina-esp32 firmware</div>
              <div className="hw-tab-pill">
                <Usb size={11} /> USB-C Serial
              </div>
            </div>
          </button>

          <button
            role="tab"
            aria-selected={tab === "bitaxe"}
            className={`hw-tab ${tab === "bitaxe" ? "active" : ""}`}
            onClick={() => setTab("bitaxe")}
          >
            <ChamferBorder
              large={12}
              small={6}
              stroke={tab === "bitaxe" ? "var(--accent)" : "rgba(148, 163, 184, 0.34)"}
              strokeWidth={tab === "bitaxe" ? 1.75 : 1.25}
            />
            <div className="hw-tab-thumb">
              <BitaxeSvg size={36} />
            </div>
            <div className="hw-tab-body">
              <div className="hw-tab-title">Bitaxe / NerdQAxe++</div>
              <div className="hw-tab-sub">Pass-through firmware</div>
              <div className="hw-tab-pill">
                <Cpu size={11} /> USB-C Serial
              </div>
            </div>
          </button>

          <button
            role="tab"
            aria-selected={tab === "nano3s-flash"}
            className={`hw-tab ${tab === "nano3s-flash" ? "active" : ""}`}
            onClick={() => setTab("nano3s-flash")}
          >
            <ChamferBorder
              large={12}
              small={6}
              stroke={tab === "nano3s-flash" ? "var(--accent)" : "rgba(148, 163, 184, 0.34)"}
              strokeWidth={tab === "nano3s-flash" ? 1.75 : 1.25}
            />
            <div className="hw-tab-thumb">
              <Nano3sSvg size={36} />
            </div>
            <div className="hw-tab-body">
              <div className="hw-tab-title">Nano 3S Flash</div>
              <div className="hw-tab-sub">Mujina &amp; Stock .kdimg</div>
              <div className="hw-tab-pill">
                <Usb size={11} /> WebUSB Burn
              </div>
            </div>
          </button>

          <button
            role="tab"
            aria-selected={tab === "nano3s-ble"}
            className={`hw-tab ${tab === "nano3s-ble" ? "active" : ""}`}
            onClick={() => setTab("nano3s-ble")}
          >
            <ChamferBorder
              large={12}
              small={6}
              stroke={tab === "nano3s-ble" ? "var(--accent)" : "rgba(148, 163, 184, 0.34)"}
              strokeWidth={tab === "nano3s-ble" ? 1.75 : 1.25}
            />
            <div className="hw-tab-thumb">
              <Nano3sBleSvg size={36} />
            </div>
            <div className="hw-tab-body">
              <div className="hw-tab-title">Nano 3S Wi-Fi</div>
              <div className="hw-tab-sub">Stock &amp; Mujina setup</div>
              <div className="hw-tab-pill">
                <Bluetooth size={11} /> Web Bluetooth
              </div>
            </div>
          </button>
        </nav>

        <main key={tab} className="optic-switch">
          {tab === "nerdqx" && <NerdQxPanel />}
          {tab === "bitaxe" && <BitaxePanel />}
          {tab === "nano3s-flash" && (
            <Nano3sFlashPanel onOpenBle={() => setTab("nano3s-ble")} />
          )}
          {tab === "nano3s-ble" && <Nano3sBlePanel />}
        </main>

        <footer className="footer">
          <CheckCircle2 size={12} style={{ verticalAlign: "middle", marginRight: 6 }} />
          Runs 100% locally in your browser • No firmware uploaded to any server • Mujina Open-Source Ecosystem
        </footer>
        </div>
      </div>
    </div>
  );
}

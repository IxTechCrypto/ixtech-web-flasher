import { useState } from "react";
import { NerdQxPanel } from "./components/NerdQxPanel";
import { BitaxePanel } from "./components/BitaxePanel";
import { Nano3sFlashPanel } from "./components/Nano3sFlashPanel";
import { Nano3sBlePanel } from "./components/Nano3sBlePanel";

export type FlasherTab = "nerdqx" | "bitaxe" | "nano3s-flash" | "nano3s-ble";

export default function App() {
  const [tab, setTab] = useState<FlasherTab>("nerdqx");

  const hasSerial = typeof navigator !== "undefined" && "serial" in navigator;
  const hasUsb = typeof navigator !== "undefined" && "usb" in navigator;
  const hasBle = typeof navigator !== "undefined" && "bluetooth" in navigator;
  const isSecure = typeof window !== "undefined" && window.isSecureContext;

  return (
    <div className="app-shell">
      <header className="header">
        <div>
          <span className="brand-badge">IxTech // Zero-Install Hardware Provisioner</span>
          <h1>
            MUJINA <span>WEB FLASHER</span>
          </h1>
        </div>
        <div className="cap-bar">
          <span className={`cap-pill ${isSecure ? "ok" : "missing"}`}>
            {isSecure ? "HTTPS / Localhost OK" : "Insecure Context"}
          </span>
          <span className={`cap-pill ${hasSerial ? "ok" : "missing"}`}>
            Web Serial {hasSerial ? "OK" : "Missing"}
          </span>
          <span className={`cap-pill ${hasUsb ? "ok" : "missing"}`}>
            WebUSB {hasUsb ? "OK" : "Missing"}
          </span>
          <span className={`cap-pill ${hasBle ? "ok" : "missing"}`}>
            Web Bluetooth {hasBle ? "OK" : "Missing"}
          </span>
        </div>
      </header>

      {(!isSecure || !hasSerial || !hasUsb || !hasBle) && (
        <div className="alert warn">
          Some browser hardware APIs are unavailable. Use <strong>Google Chrome</strong>,{" "}
          <strong>Microsoft Edge</strong>, or <strong>Brave</strong> over{" "}
          <span className="code-inline">https://</span> or{" "}
          <span className="code-inline">http://localhost</span>.
        </div>
      )}

      <nav className="tabs">
        <button
          className={`tab-btn nerdqx ${tab === "nerdqx" ? "active" : ""}`}
          onClick={() => setTab("nerdqx")}
        >
          <span className="tab-title">1. NerdQX (Standalone)</span>
          <span className="tab-sub">mujina-esp32 • Web Serial</span>
        </button>
        <button
          className={`tab-btn bitaxe ${tab === "bitaxe" ? "active" : ""}`}
          onClick={() => setTab("bitaxe")}
        >
          <span className="tab-title">2. Bitaxe / NerdQAxe++</span>
          <span className="tab-sub">bitaxe-raw / rhapd • Web Serial</span>
        </button>
        <button
          className={`tab-btn nano3s ${tab === "nano3s-flash" ? "active" : ""}`}
          onClick={() => setTab("nano3s-flash")}
        >
          <span className="tab-title">3. Nano 3S Flash</span>
          <span className="tab-sub">Mujina &amp; Stock .kdimg • WebUSB</span>
        </button>
        <button
          className={`tab-btn ${tab === "nano3s-ble" ? "active" : ""}`}
          onClick={() => setTab("nano3s-ble")}
        >
          <span className="tab-title">4. Nano 3S Wi-Fi (BLE)</span>
          <span className="tab-sub">Stock &amp; Mujina • Web Bluetooth</span>
        </button>
      </nav>

      {tab === "nerdqx" && <NerdQxPanel />}
      {tab === "bitaxe" && <BitaxePanel />}
      {tab === "nano3s-flash" && (
        <Nano3sFlashPanel onOpenBle={() => setTab("nano3s-ble")} />
      )}
      {tab === "nano3s-ble" && <Nano3sBlePanel />}
    </div>
  );
}

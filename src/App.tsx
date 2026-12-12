import {
  AlertTriangle,
  Bluetooth,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  Download,
  Info,
  Usb,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { BitaxePanel } from "./components/BitaxePanel";
import { ChamferBorder } from "./components/ChamferBorder";
import {
  BitaxeSvg,
  MujinaEmblem,
  Nano3sBleSvg,
  Nano3sSvg,
  NerdQxSvg,
} from "./components/HardwareArt";
import { InteractiveBackdrop } from "./components/InteractiveBackdrop";
import { Nano3sBlePanel } from "./components/Nano3sBlePanel";
import { Nano3sFlashPanel } from "./components/Nano3sFlashPanel";
import { NerdQxPanel } from "./components/NerdQxPanel";
import { analyzePlatform } from "./lib/diagnostics/platform";
import {
  registerPwaServiceWorker,
  subscribeInstallPrompt,
  type PwaStatus,
} from "./lib/pwa/registerSw";

export type FlasherTab = "nerdqx" | "bitaxe" | "nano3s-flash" | "nano3s-ble";

export default function App() {
  const platform = useMemo(() => analyzePlatform(), []);
  const [tab, setTab] = useState<FlasherTab>(platform.recommendedTab);
  const [showCaps, setShowCaps] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [canInstall, setCanInstall] = useState(false);
  const [pwaStatus, setPwaStatus] = useState<PwaStatus>({
    offlineReady: false,
    updateAvailable: false,
    isInstalledPwa: false,
  });
  const triggerInstallRef = useRef<(() => Promise<boolean>) | null>(null);

  useEffect(() => {
    registerPwaServiceWorker((next) => {
      setPwaStatus(next);
    });
    triggerInstallRef.current = subscribeInstallPrompt((available) => {
      setCanInstall(available);
    });
  }, []);

  const allReady = platform.allDesktopApisReady;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard API may be blocked in non-secure contexts
    }
  };

  const handleInstallClick = async () => {
    if (!triggerInstallRef.current) return;
    await triggerInstallRef.current();
  };

  const handleShellPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      ".step-card, .rail-card, .hw-tab"
    );
    if (!target) return;
    const rect = target.getBoundingClientRect();
    target.style.setProperty("--card-x", `${e.clientX - rect.left}px`);
    target.style.setProperty("--card-y", `${e.clientY - rect.top}px`);
  };

  const showAndroidReadyBanner =
    platform.os === "android" &&
    platform.isSecure &&
    (platform.canAndroidBle || platform.canAndroidUsbOtg);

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

            <div className="topbar-actions">
              {canInstall && !pwaStatus.isInstalledPwa && (
                <button
                  type="button"
                  className="status-pill-btn install-pill-btn"
                  onClick={handleInstallClick}
                >
                  <Download size={14} />
                  <span>Install Offline App</span>
                </button>
              )}

              <div className="status-popover-wrap">
                <button
                  type="button"
                  className="status-pill-btn"
                  onClick={() => setShowCaps((s) => !s)}
                  aria-expanded={showCaps}
                >
                  <span className={`status-dot ${allReady || showAndroidReadyBanner ? "" : "warn"}`} />
                  <span>
                    {allReady
                      ? "Browser Ready"
                      : showAndroidReadyBanner
                      ? "Android Ready"
                      : "Limited Browser APIs"}
                  </span>
                  <ChevronDown size={14} />
                </button>

                {showCaps && (
                  <div className="status-popover">
                    <div className="status-row">
                      <span>OS Detected</span>
                      <span style={{ color: "var(--text)" }}>{platform.os}</span>
                    </div>
                    <div className="status-row">
                      <span>Secure Context</span>
                      <span style={{ color: platform.isSecure ? "var(--green-bright)" : "var(--red)" }}>
                        {platform.isSecure ? "OK" : "Missing"}
                      </span>
                    </div>
                    <div className="status-row">
                      <span>Web Serial (ESP32)</span>
                      <span style={{ color: platform.hasSerial ? "var(--green-bright)" : "var(--red)" }}>
                        {platform.hasSerial ? "OK" : "Missing"}
                      </span>
                    </div>
                    <div className="status-row">
                      <span>WebUSB (Nano 3S)</span>
                      <span style={{ color: platform.hasUsb ? "var(--green-bright)" : "var(--red)" }}>
                        {platform.hasUsb ? "OK" : "Missing"}
                      </span>
                    </div>
                    <div className="status-row">
                      <span>Web Bluetooth (Wi-Fi)</span>
                      <span style={{ color: platform.hasBle ? "var(--green-bright)" : "var(--red)" }}>
                        {platform.hasBle ? "OK" : "Missing"}
                      </span>
                    </div>
                    <div className="status-row">
                      <span>PWA Offline Ready</span>
                      <span
                        style={{
                          color: pwaStatus.offlineReady
                            ? "var(--green-bright)"
                            : pwaStatus.updateAvailable
                            ? "var(--amber)"
                            : "var(--text-secondary)",
                        }}
                      >
                        {pwaStatus.updateAvailable
                          ? "Update Ready"
                          : pwaStatus.offlineReady
                          ? pwaStatus.isInstalledPwa
                            ? "Installed"
                            : "Cached"
                          : "Online Only"}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>

          {!allReady &&
            (showAndroidReadyBanner ? (
              <div className="alert info">
                <div className="row-wrap" style={{ gap: 8 }}>
                  <Info size={16} />
                  <span>
                    Android Chrome supports <strong>Nano 3S Bluetooth Wi-Fi</strong> and{" "}
                    <strong>USB-C OTG Flashing</strong> natively.
                  </span>
                </div>
              </div>
            ) : (
              <div className="alert warn">
                <div
                  className="row-wrap"
                  style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}
                >
                  <div className="row-wrap" style={{ gap: 8, flex: 1, minWidth: 0 }}>
                    <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <div style={{ fontWeight: 700, marginBottom: 2 }}>{platform.headline}</div>
                      <div style={{ fontSize: 12.5, opacity: 0.92 }}>{platform.guidance}</div>
                    </div>
                  </div>
                  {(platform.showCopyDesktopLink || !platform.isSecure) && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={handleCopyLink}
                      style={{ flexShrink: 0 }}
                    >
                      {copiedLink ? <Check size={13} /> : <Copy size={13} />}
                      {copiedLink ? "Copied!" : "Copy Desktop / HTTPS Link"}
                    </button>
                  )}
                </div>
              </div>
            ))}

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

import {
  Check,
  ChevronDown,
  Copy,
  Play,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { redactSerialInput, SerialMonitorSession } from "../lib/esp32/serialMonitor";
import { ChamferBorder } from "./ChamferBorder";
import type { HardwareStatus } from "./HardwareArt";
import { ModeInfoBadge, type DeviceOperatingMode } from "./ModeInfoBadge";

export interface CommandDeckProps {
  title: string;
  subtitle: string;
  operatingMode?: DeviceOperatingMode;
  boardName: string;
  status: HardwareStatus;
  statusLabel: string;
  artwork: ReactNode;
  specLine: string;
  footerMeta?: ReactNode;
  toolsLabel?: string;
  toolsContent?: ReactNode;
  defaultOpenDrawer?: "none" | "console" | "tools";
  logs: string[];
  onClearLogs: () => void;
  serialPort?: SerialPort | null;
  serialBusy?: boolean;
  stopMonitorRef?: { current: (() => Promise<void>) | null };
  onMonitorActiveChange?: (active: boolean) => void;
  onDetectedIp?: (ip: string) => void;
  children: ReactNode;
}

const IP_LINE_RE =
  /(?:ip|sta ip|address|http:\/\/)\s*[:=]?\s*((?:192\.168|10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3})/i;
const MAX_UART_LINES = 500;

export function CommandDeck({
  title,
  subtitle,
  operatingMode,
  boardName,
  status,
  statusLabel,
  artwork,
  specLine,
  footerMeta,
  toolsLabel = "Backup & Advanced",
  toolsContent,
  defaultOpenDrawer = "none",
  logs,
  onClearLogs,
  serialPort,
  serialBusy = false,
  stopMonitorRef,
  onMonitorActiveChange,
  onDetectedIp,
  children,
}: CommandDeckProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<SerialMonitorSession>(new SerialMonitorSession());
  const onDetectedIpRef = useRef(onDetectedIp);
  const onMonitorActiveChangeRef = useRef(onMonitorActiveChange);

  const [drawer, setDrawer] = useState<"none" | "console" | "tools">(defaultOpenDrawer);
  const [copied, setCopied] = useState(false);
  const [copiedDiag, setCopiedDiag] = useState(false);
  const [consoleTab, setConsoleTab] = useState<"log" | "uart">("log");
  const [monitorRunning, setMonitorRunning] = useState(false);
  const [uartLines, setUartLines] = useState<string[]>([]);
  const [txCommand, setTxCommand] = useState("");
  const [uartError, setUartError] = useState<string | null>(null);

  onDetectedIpRef.current = onDetectedIp;
  onMonitorActiveChangeRef.current = onMonitorActiveChange;

  const hasSerialSupport = serialPort !== undefined;

  const appendUartLine = useCallback((line: string) => {
    setUartLines((prev) => {
      const next = [...prev, line];
      return next.length > MAX_UART_LINES ? next.slice(next.length - MAX_UART_LINES) : next;
    });
    const match = IP_LINE_RE.exec(line);
    if (match?.[1]) {
      onDetectedIpRef.current?.(match[1]);
    }
  }, []);

  const stopMonitor = useCallback(async () => {
    await sessionRef.current.stop();
    setMonitorRunning(false);
    onMonitorActiveChangeRef.current?.(false);
  }, []);

  useEffect(() => {
    if (!stopMonitorRef) return;
    stopMonitorRef.current = stopMonitor;
    return () => {
      if (stopMonitorRef.current === stopMonitor) {
        stopMonitorRef.current = null;
      }
    };
  }, [stopMonitorRef, stopMonitor]);

  useEffect(() => {
    if (serialBusy && monitorRunning) {
      void stopMonitor();
    }
  }, [serialBusy, monitorRunning, stopMonitor]);

  useEffect(() => {
    return () => {
      void sessionRef.current.stop();
    };
  }, []);

  const startMonitor = async () => {
    if (!serialPort || serialBusy) return;
    setUartError(null);
    setDrawer("console");
    setConsoleTab("uart");
    try {
      await sessionRef.current.start(serialPort, {
        baudRate: 115200,
        onLine: appendUartLine,
        onError: (err) => setUartError(err.message),
        onDisconnect: () => {
          setMonitorRunning(false);
          onMonitorActiveChangeRef.current?.(false);
        },
      });
      setMonitorRunning(true);
      onMonitorActiveChangeRef.current?.(true);
    } catch (err) {
      setUartError(err instanceof Error ? err.message : String(err));
      setMonitorRunning(false);
      onMonitorActiveChangeRef.current?.(false);
    }
  };

  const handleResetMcu = async () => {
    if (!serialPort || serialBusy) return;
    setUartError(null);
    try {
      await sessionRef.current.pulseReset(serialPort);
      appendUartLine("[host] Pulsed DTR/RTS hardware reset");
    } catch (err) {
      setUartError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSendTx = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cmd = txCommand.trim();
    if (!cmd || !monitorRunning) return;
    setUartError(null);
    try {
      await sessionRef.current.send(cmd, { appendCrLf: true, redactInLog: true });
      appendUartLine(`> ${redactSerialInput(cmd)}`);
      setTxCommand("");
    } catch (err) {
      setUartError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!tiltRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    tiltRef.current.style.transform = `rotateX(${(-ny * 11).toFixed(2)}deg) rotateY(${(nx * 13).toFixed(2)}deg)`;
  };

  const handleStageLeave = () => {
    if (tiltRef.current) {
      tiltRef.current.style.transform = "rotateX(0deg) rotateY(0deg)";
    }
  };

  const activeLines = consoleTab === "uart" && hasSerialSupport ? uartLines : logs;

  useEffect(() => {
    if (drawer === "console" && boxRef.current) {
      boxRef.current.scrollTop = boxRef.current.scrollHeight;
    }
  }, [activeLines, consoleTab, drawer]);

  const copyLogs = async () => {
    await navigator.clipboard.writeText(activeLines.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const copyRedactedDiagnostics = async () => {
    const scrub = (line: string) =>
      redactSerialInput(line).replace(
        /(wifi[_-]?pass(?:word)?|pool[_-]?pass(?:word)?|password|pass)\s*[:=]\s*\S+/gi,
        "$1=***"
      );
    const nav = typeof navigator !== "undefined" ? navigator : undefined;
    const report = [
      `=== Mujina Web Flasher Diagnostics ===`,
      `Target: ${boardName} (${title})`,
      `Secure Context: ${typeof window !== "undefined" ? String(window.isSecureContext) : "unknown"}`,
      `WebSerial: ${nav && "serial" in nav ? "yes" : "no"} | WebUSB: ${nav && "usb" in nav ? "yes" : "no"} | WebBLE: ${nav && "bluetooth" in nav ? "yes" : "no"}`,
      `--- Logs (${logs.length}) ---`,
      ...logs.slice(-60).map(scrub),
    ].join("\n");
    await navigator.clipboard.writeText(report);
    setCopiedDiag(true);
    setTimeout(() => setCopiedDiag(false), 1600);
  };

  const handleClear = () => {
    if (consoleTab === "uart" && hasSerialSupport) {
      setUartLines([]);
      setUartError(null);
    } else {
      onClearLogs();
    }
  };

  const badgeClass =
    status === "complete"
      ? "success"
      : status === "error" || status === "blocked"
      ? "error"
      : status === "flashing" || status === "verifying" || status === "scanning"
      ? "accent"
      : "";

  const toggleDrawer = (target: "console" | "tools") => {
    setDrawer((prev) => (prev === target ? "none" : target));
  };

  return (
    <section className="command-deck">
      <ChamferBorder large={20} small={10} stroke="var(--accent-border)" strokeWidth={1.6} />

      <div className="deck-grid">
        {/* Left Visual Hero Stage */}
        <div className="deck-visual">
          <div className="deck-visual-head">
            <span className="deck-board-tag">{boardName}</span>
            <span className={`badge ${badgeClass}`}>{statusLabel}</span>
          </div>

          <div
            className="hw-stage deck-stage"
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

          <div className="deck-spec-line">{specLine}</div>
        </div>

        {/* Right Guided Provisioning Flow */}
        <div className="deck-flow">
          <header className="deck-flow-head">
            <div className="deck-title-row">
              <h2 className="deck-title">{title}</h2>
              {operatingMode && <ModeInfoBadge mode={operatingMode} />}
            </div>
            <p className="deck-subtitle">{subtitle}</p>
          </header>

          <div className="deck-controls">{children}</div>
        </div>
      </div>

      {/* Quiet Progressive-Disclosure Footer Bar */}
      <div className="deck-footer">
        <div className="deck-footer-left">
          {toolsContent && (
            <button
              type="button"
              className={`deck-drawer-btn ${drawer === "tools" ? "active" : ""}`}
              onClick={() => toggleDrawer("tools")}
              aria-expanded={drawer === "tools"}
            >
              <SlidersHorizontal size={13} />
              <span>{toolsLabel}</span>
              <ChevronDown
                size={13}
                className={`chevron-rot ${drawer === "tools" ? "open" : ""}`}
              />
            </button>
          )}

          <button
            type="button"
            className={`deck-drawer-btn ${drawer === "console" ? "active" : ""}`}
            onClick={() => toggleDrawer("console")}
            aria-expanded={drawer === "console"}
          >
            <Terminal size={13} />
            <span>{hasSerialSupport ? "Console & Live UART" : "Activity Log"}</span>
            {monitorRunning ? (
              <span className="status-dot" style={{ width: 6, height: 6 }} />
            ) : logs.length > 0 ? (
              <span className="drawer-count">{logs.length}</span>
            ) : null}
            <ChevronDown
              size={13}
              className={`chevron-rot ${drawer === "console" ? "open" : ""}`}
            />
          </button>
        </div>

        {footerMeta && <div className="deck-footer-meta">{footerMeta}</div>}
      </div>

      {/* Expandable Bench Tools Drawer */}
      {drawer === "tools" && toolsContent && (
        <div className="deck-drawer-panel">{toolsContent}</div>
      )}

      {/* Expandable Console & Live UART Drawer */}
      {drawer === "console" && (
        <div className="deck-drawer-panel">
          <div className="terminal-head">
            {hasSerialSupport ? (
              <div className="serial-mode-tabs" role="tablist" aria-label="Console view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={consoleTab === "log"}
                  className={`serial-mode-btn ${consoleTab === "log" ? "active" : ""}`}
                  onClick={() => setConsoleTab("log")}
                >
                  <Terminal size={12} />
                  Activity Log ({logs.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={consoleTab === "uart"}
                  className={`serial-mode-btn ${consoleTab === "uart" ? "active" : ""}`}
                  onClick={() => setConsoleTab("uart")}
                >
                  <span
                    className={`status-dot ${monitorRunning ? "" : "warn"}`}
                    style={{ width: 6, height: 6 }}
                  />
                  Live UART (115200)
                </button>
              </div>
            ) : (
              <div className="row-wrap" style={{ gap: 6 }}>
                <Terminal size={13} color="var(--accent)" />
                <span>ACTIVITY LOG ({logs.length})</span>
              </div>
            )}

            <div className="row-wrap" style={{ gap: 6 }}>
              {hasSerialSupport && consoleTab === "uart" && (
                <>
                  {monitorRunning ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void stopMonitor()}
                    >
                      <Square size={12} /> Stop
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm btn-accent"
                      onClick={() => void startMonitor()}
                      disabled={!serialPort || serialBusy}
                    >
                      <Play size={12} /> Start Monitor
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void handleResetMcu()}
                    disabled={!serialPort || serialBusy}
                  >
                    <RotateCcw size={12} /> Reset MCU
                  </button>
                </>
              )}

              <button
                type="button"
                className="btn btn-sm"
                onClick={copyRedactedDiagnostics}
                aria-label="Copy redacted diagnostics"
              >
                {copiedDiag ? <Check size={13} /> : <Copy size={13} />}
                {copiedDiag ? "Copied Diag" : "Diagnostics"}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={copyLogs}
                disabled={activeLines.length === 0}
                aria-label="Copy console output"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleClear}
                disabled={activeLines.length === 0}
                aria-label="Clear console output"
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>

          {uartError && consoleTab === "uart" && (
            <div className="alert error" style={{ padding: "8px 10px", fontSize: 11.5 }}>
              {uartError}
            </div>
          )}

          <div ref={boxRef} className="terminal-box" style={{ height: 190 }}>
            {activeLines.length > 0
              ? activeLines.join("\n")
              : consoleTab === "uart" && hasSerialSupport
              ? serialPort
                ? "Click Start Monitor to stream 115200 baud UART console..."
                : "Connect USB-C port first to open Live UART monitor."
              : "No activity yet. Hardware actions will log here."}
          </div>

          {hasSerialSupport && consoleTab === "uart" && (
            <form className="serial-input-row" onSubmit={(e) => void handleSendTx(e)}>
              <input
                type="text"
                className="input"
                placeholder={
                  monitorRunning
                    ? "Send UART command (Enter)..."
                    : "Start monitor to send TX..."
                }
                value={txCommand}
                onChange={(e) => setTxCommand(e.target.value)}
                disabled={!monitorRunning || serialBusy}
                aria-label="UART TX command"
              />
              <button
                type="submit"
                className="btn btn-sm btn-accent"
                disabled={!monitorRunning || serialBusy || !txCommand.trim()}
              >
                <Send size={12} /> Send
              </button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}

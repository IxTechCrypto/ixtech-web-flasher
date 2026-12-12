import { Check, Copy, Play, RotateCcw, Send, Square, Terminal, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { redactSerialInput, SerialMonitorSession } from "../lib/esp32/serialMonitor";
import { ChamferBorder } from "./ChamferBorder";
import type { HardwareStatus } from "./HardwareArt";

export interface ConsolePanelProps {
  boardName: string;
  status: HardwareStatus;
  statusLabel: string;
  artwork: ReactNode;
  specs: Array<{ label: string; value: string }>;
  logs: string[];
  onClearLogs: () => void;
  serialPort?: SerialPort | null;
  serialBusy?: boolean;
  stopMonitorRef?: { current: (() => Promise<void>) | null };
  onMonitorActiveChange?: (active: boolean) => void;
  onDetectedIp?: (ip: string) => void;
}

const IP_LINE_RE =
  /(?:ip|sta ip|address|http:\/\/)\s*[:=]?\s*((?:192\.168|10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3})/i;
const MAX_UART_LINES = 500;

export function ConsolePanel({
  boardName,
  status,
  statusLabel,
  artwork,
  specs,
  logs,
  onClearLogs,
  serialPort,
  serialBusy = false,
  stopMonitorRef,
  onMonitorActiveChange,
  onDetectedIp,
}: ConsolePanelProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<SerialMonitorSession>(new SerialMonitorSession());
  const onDetectedIpRef = useRef(onDetectedIp);
  const onMonitorActiveChangeRef = useRef(onMonitorActiveChange);

  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<"log" | "uart">("log");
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
    setMode("uart");
    try {
      await sessionRef.current.start(serialPort, {
        baudRate: 115200,
        onLine: appendUartLine,
        onError: (err) => {
          setUartError(err.message);
        },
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
    tiltRef.current.style.transform = `rotateX(${(-ny * 12).toFixed(2)}deg) rotateY(${(nx * 14).toFixed(2)}deg)`;
  };

  const handleStageLeave = () => {
    if (tiltRef.current) {
      tiltRef.current.style.transform = "rotateX(0deg) rotateY(0deg)";
    }
  };

  const activeLines = mode === "uart" && hasSerialSupport ? uartLines : logs;

  useEffect(() => {
    if (boxRef.current) {
      boxRef.current.scrollTop = boxRef.current.scrollHeight;
    }
  }, [activeLines, mode]);

  const copyLogs = async () => {
    await navigator.clipboard.writeText(activeLines.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleClear = () => {
    if (mode === "uart" && hasSerialSupport) {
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
          {hasSerialSupport ? (
            <div className="serial-mode-tabs" role="tablist" aria-label="Console view">
              <button
                type="button"
                role="tab"
                aria-selected={mode === "log"}
                className={`serial-mode-btn ${mode === "log" ? "active" : ""}`}
                onClick={() => setMode("log")}
              >
                <Terminal size={12} />
                Activity Log ({logs.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "uart"}
                className={`serial-mode-btn ${mode === "uart" ? "active" : ""}`}
                onClick={() => setMode("uart")}
              >
                <span className={`status-dot ${monitorRunning ? "" : "warn"}`} style={{ width: 6, height: 6 }} />
                Live UART (115200)
              </button>
            </div>
          ) : (
            <div className="row-wrap" style={{ gap: 6 }}>
              <Terminal size={14} color="var(--accent)" />
              <span>ACTIVITY LOG ({logs.length})</span>
            </div>
          )}

          <div className="row-wrap" style={{ gap: 6 }}>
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

        {hasSerialSupport && mode === "uart" && (
          <div className="serial-controls-row">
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
            {!serialPort && (
              <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                Connect USB-C port first
              </span>
            )}
          </div>
        )}

        {uartError && mode === "uart" && (
          <div className="alert error" style={{ padding: "8px 10px", fontSize: 11.5 }}>
            {uartError}
          </div>
        )}

        <div ref={boxRef} className="terminal-box">
          {activeLines.length > 0
            ? activeLines.join("\n")
            : mode === "uart" && hasSerialSupport
            ? "Click Start Monitor to stream 115200 baud UART console..."
            : "Awaiting hardware action..."}
        </div>

        {hasSerialSupport && mode === "uart" && (
          <form className="serial-input-row" onSubmit={(e) => void handleSendTx(e)}>
            <input
              type="text"
              className="input"
              placeholder={monitorRunning ? "Send UART command (Enter)..." : "Start monitor to send TX..."}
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
    </aside>
  );
}

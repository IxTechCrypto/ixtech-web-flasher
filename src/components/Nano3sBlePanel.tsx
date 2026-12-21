import { Bluetooth, Eye, EyeOff, Wifi } from "lucide-react";
import { useRef, useState } from "react";
import {
  AvalonBleClient,
  buildSetSsidCommand,
  type WifiNetwork,
} from "../lib/ble/avalonBle";
import {
  translateHardwareError,
  type TranslatedDiagnostic,
} from "../lib/diagnostics/errorTranslator";
import { trackEvent } from "../lib/telemetry/counter";
import { CommandDeck } from "./CommandDeck";
import { DiagnosticCard } from "./DiagnosticCard";
import { Nano3sBleSvg, type HardwareStatus } from "./HardwareArt";
import { HandoffCard } from "./HandoffCard";

export function Nano3sBlePanel() {
  const clientRef = useRef<AvalonBleClient>(new AvalonBleClient());
  const [connectedName, setConnectedName] = useState<string | null>(null);
  const [acceptAll, setAcceptAll] = useState(false);
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [auth, setAuth] = useState(7);
  const [showAuthSelect, setShowAuthSelect] = useState(false);

  const [statusDetail, setStatusDetail] = useState<string | null>(null);
  const [networks, setNetworks] = useState<WifiNetwork[]>([]);
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [assignedIp, setAssignedIp] = useState<string | null>(null);
  const [diag, setDiag] = useState<TranslatedDiagnostic | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);

  const appendLog = (msg: string, level = "info") => {
    setLogs((prev) => [
      ...prev.slice(-200),
      `[${new Date().toLocaleTimeString()}] [${level.toUpperCase()}] ${msg}`,
    ]);
  };

  const connect = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setDiag(null);
    setAssignedIp(null);
    setStatusDetail("Select your Avalon Nano (nan3s_XXXX) in the Bluetooth picker...");
    try {
      const name = await clientRef.current.connect(acceptAll, appendLog, () => {
        setConnectedName(null);
        setStatusDetail("Disconnected from Bluetooth.");
        appendLog("BLE connection terminated", "warn");
      });
      setConnectedName(name);
      setStatusDetail(null);
      const initial = await clientRef.current.readStatus();
      if (initial?.ip && initial.ip !== "0.0.0.0") {
        setAssignedIp(initial.ip);
      }
    } catch (err) {
      setStatusDetail(null);
      setDiag(translateHardwareError(err, "nano3s-ble"));
      appendLog((err as Error).message, "error");
    } finally {
      setIsBusy(false);
    }
  };

  const disconnect = () => {
    clientRef.current.disconnect();
    setConnectedName(null);
    setNetworks([]);
    setScanMsg(null);
    setStatusDetail(null);
  };

  const scanChannels = async () => {
    if (!clientRef.current.isConnected || isBusy) return;
    setIsBusy(true);
    setDiag(null);
    setNetworks([]);
    try {
      const found = await clientRef.current.scanNetworks(setScanMsg, appendLog);
      setNetworks(found);
      setScanMsg(
        found.length > 0
          ? `Select a network below (${found.length} found):`
          : "No networks returned — type your SSID below."
      );
    } catch (err) {
      setScanMsg(null);
      setDiag(translateHardwareError(err, "nano3s-ble"));
      appendLog((err as Error).message, "error");
    } finally {
      setIsBusy(false);
    }
  };

  const applyWifi = async () => {
    const cleanSsid = ssid.trim();
    if (!cleanSsid || !clientRef.current.isConnected || isBusy) return;
    setIsBusy(true);
    setDiag(null);
    setAssignedIp(null);
    setStatusDetail(`Sending credentials for "${cleanSsid}"...`);

    try {
      const cmd = buildSetSsidCommand(cleanSsid, password, auth);
      await clientRef.current.writeCommand(cmd, appendLog);
      appendLog(`Credentials sent for "${cleanSsid}". Waiting for miner to apply...`, "success");

      // Give stock/Mujina wpa_supplicant time to clear any prior conn_state=3 before polling
      await new Promise((r) => setTimeout(r, 1500));

      let sawConnecting = false;
      let sawConnectedNoIp = false;
      let staleFailCount = 0;
      let loggedStaleSsid = false;

      for (let attempt = 1; attempt <= 45; attempt++) {
        if (!clientRef.current.isConnected) {
          if (sawConnectedNoIp || sawConnecting || attempt >= 3) {
            setStatusDetail(
              `Bluetooth turned off while joining "${cleanSsid}" — Nano 3S automatically shuts down BLE once Wi-Fi connects. Check the miner's round LCD screen (or your router DHCP list) for its new IP address.`
            );
            appendLog(
              "BLE disconnected after credentials were applied (expected when Nano 3S finishes joining Wi-Fi).",
              "info"
            );
            return;
          }
          break;
        }
        const st = await clientRef.current.readStatus();
        if (st) {
          if (st.conn_state === 0 || st.conn_state === 1) {
            sawConnecting = true;
            staleFailCount = 0;
          }
          if (st.conn_state === 2) {
            if (st.ip && st.ip !== "0.0.0.0") {
              setAssignedIp(st.ip);
              setStatusDetail(null);
              appendLog(`Wi-Fi connected! Assigned IP: ${st.ip}`, "success");
              trackEvent("ble_wifi_complete", { target: "nano3s-ble" });
              return;
            }
            sawConnectedNoIp = true;
          }
          if (st.conn_state === 3) {
            if (st.ssid && st.ssid !== cleanSsid) {
              if (!loggedStaleSsid) {
                loggedStaleSsid = true;
                appendLog(`Ignoring stale conn_state=3 from previous SSID "${st.ssid}"...`, "info");
              }
            } else if (sawConnecting || (attempt >= 8 && ++staleFailCount >= 2)) {
              setStatusDetail(
                "Connection rejected by router — double-check your 2.4 GHz Wi-Fi password and security type (5 GHz / WPA3-only networks are not supported)."
              );
              appendLog("Miner reported conn_state=3 (Failed)", "error");
              return;
            }
          }
          setStatusDetail(
            sawConnectedNoIp
              ? `Associated with "${cleanSsid}", waiting for DHCP IP (${Math.round(attempt * 0.8)}s)...`
              : `Joining "${cleanSsid}" (${Math.round(attempt * 0.8)}s)...`
          );
        }
        await new Promise((r) => setTimeout(r, 800));
      }
      setStatusDetail(
        sawConnectedNoIp
          ? `Connected to "${cleanSsid}"! Check the miner's LCD screen or router DHCP list for its IP address.`
          : "Timed out waiting for IP. Check the miner screen or your router DHCP list."
      );
    } catch (err) {
      setStatusDetail(null);
      setDiag(translateHardwareError(err, "nano3s-ble"));
      appendLog((err as Error).message, "error");
    } finally {
      setIsBusy(false);
    }
  };

  const hwStatus: HardwareStatus = assignedIp
    ? "complete"
    : diag?.severity === "error"
    ? "error"
    : isBusy
    ? "scanning"
    : "idle";

  const statusLabel = assignedIp
    ? "ONLINE"
    : isBusy
    ? "PAIRING"
    : connectedName
    ? "LINKED"
    : "READY";

  const bleTools = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <label className="checkbox-line" style={{ fontSize: 12.5 }}>
        <input
          type="checkbox"
          checked={acceptAll}
          onChange={(e) => setAcceptAll(e.target.checked)}
          disabled={isBusy}
        />
        Show all nearby Bluetooth devices in picker (use if nan3s_XXXX is hidden)
      </label>
      <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
        If pairing fails after reflashing, clear cached Bluetooth permissions at{" "}
        <span className="code-inline">chrome://settings/content/bluetoothDevices</span>.
      </div>
    </div>
  );

  return (
    <CommandDeck
      title="Nano 3S Bluetooth Wi-Fi"
      subtitle="Connect an ixOS (Mujina) or Stock Canaan Nano 3S to 2.4 GHz Wi-Fi without a mobile app."
      operatingMode="embedded"
      boardName="Nano 3S BLE"
      status={hwStatus}
      statusLabel={statusLabel}
      artwork={<Nano3sBleSvg size={148} status={hwStatus} />}
      specLine="GATT 0xFFFF • 2.4 GHz Wi-Fi • Stock & ixOS"
      footerMeta={
        connectedName ? <span>Paired: {connectedName}</span> : <span>Web Bluetooth</span>
      }
      toolsLabel="Bluetooth Troubleshooting"
      toolsContent={bleTools}
      logs={logs}
      onClearLogs={() => setLogs([])}
    >
      {/* Progressive Disclosure: Show ONLY Pairing CTA until paired! */}
      {!connectedName ? (
        <>
          <div className="inline-steps">
            <span>
              <span className="inline-step-num">1</span>Power-cycle miner (stock BLE turns off after
              90s)
            </span>
            <span style={{ opacity: 0.4 }}>→</span>
            <span>
              <span className="inline-step-num">2</span>Select <strong>nan3s_XXXX</strong> in picker
            </span>
          </div>

          <button
            type="button"
            className="btn btn-accent btn-hero"
            onClick={() => void connect()}
            disabled={isBusy}
          >
            <Bluetooth size={17} />
            <span>{isBusy ? "Scanning for Avalon Nano..." : "Pair Avalon Nano via Bluetooth"}</span>
          </button>
        </>
      ) : (
        <>
          {/* Paired Header Strip */}
          <div
            className="clean-toggle-row"
            style={{ cursor: "default", borderColor: "rgba(16, 185, 129, 0.35)" }}
          >
            <span className="row-wrap" style={{ gap: 8, fontSize: 13 }}>
              <span className="status-dot" />
              <span>
                Linked to <strong>{connectedName}</strong>
              </span>
            </span>
            <div className="row-wrap" style={{ gap: 10 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void scanChannels()}
                disabled={isBusy}
              >
                <Wifi size={13} />
                Scan Wi-Fi
              </button>
              <button
                type="button"
                className="text-link-btn"
                onClick={disconnect}
                disabled={isBusy}
              >
                Disconnect
              </button>
            </div>
          </div>

          {scanMsg && (
            <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>{scanMsg}</div>
          )}

          {networks.length > 0 && (
            <div className="row-wrap" style={{ gap: 6 }}>
              {networks.map((net) => (
                <button
                  key={net.ssid}
                  type="button"
                  className={`btn btn-sm ${ssid === net.ssid ? "btn-accent" : ""}`}
                  onClick={() => {
                    setSsid(net.ssid);
                    setAuth(net.auth);
                  }}
                >
                  {net.ssid} ({net.rssi} dBm)
                </button>
              ))}
            </div>
          )}

          {/* Clean 2-Field Wi-Fi Form */}
          <div className="grid-2">
            <div className="field">
              <label htmlFor="ble-ssid">2.4 GHz Wi-Fi Name (SSID)</label>
              <input
                id="ble-ssid"
                type="text"
                value={ssid}
                onChange={(e) => setSsid(e.target.value)}
                placeholder="MyHomeNetwork"
                disabled={isBusy}
              />
            </div>

            <div className="field">
              <label htmlFor="ble-pw">Wi-Fi Password</label>
              <div className="row-wrap" style={{ flexWrap: "nowrap", gap: 6 }}>
                <input
                  id="ble-pw"
                  style={{ flex: 1, minWidth: 0 }}
                  type={showPw ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={auth === 1 ? "No password (Open)" : "Enter password"}
                  disabled={isBusy || auth === 1}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowPw((s) => !s)}
                  aria-label={showPw ? "Hide password" : "Show password"}
                >
                  {showPw ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
          </div>

          {showAuthSelect ? (
            <div className="field" style={{ maxWidth: 260 }}>
              <label htmlFor="ble-auth">Security Type</label>
              <select
                id="ble-auth"
                value={auth}
                onChange={(e) => setAuth(Number(e.target.value))}
                disabled={isBusy}
              >
                <option value={7}>WPA2-PSK (Standard)</option>
                <option value={5}>WPA-PSK (Legacy)</option>
                <option value={1}>Open Network (No Password)</option>
              </select>
            </div>
          ) : (
            <div>
              <button
                type="button"
                className="text-link-btn"
                onClick={() => setShowAuthSelect(true)}
              >
                Security:{" "}
                {auth === 1
                  ? "Open Network"
                  : auth === 5
                  ? "WPA-PSK"
                  : auth === 7
                  ? "WPA2-PSK"
                  : `Auth ${auth}`}{" "}
                (change)
              </button>
            </div>
          )}

          <button
            type="button"
            className="btn btn-accent btn-hero"
            onClick={() => void applyWifi()}
            disabled={!ssid.trim() || isBusy}
          >
            <Wifi size={17} />
            <span>{isBusy ? statusDetail || "Connecting Miner..." : "Connect Miner to Wi-Fi"}</span>
          </button>
        </>
      )}

      {statusDetail && !isBusy && (
        <div className="alert warn" style={{ fontSize: 12.5 }}>
          {statusDetail}
        </div>
      )}

      {diag && <DiagnosticCard diagnostic={diag} onDismiss={() => setDiag(null)} />}

      {assignedIp && (
        <HandoffCard
          mode="network"
          ip={assignedIp}
          title={`Avalon Nano 3S Online • ${assignedIp}`}
          secondaryUrl={`http://${assignedIp}:8088`}
          secondaryLabel="Open Stock (:8088)"
        />
      )}
    </CommandDeck>
  );
}

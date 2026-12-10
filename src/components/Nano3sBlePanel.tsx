import { Bluetooth, CheckCircle2, ExternalLink, Eye, EyeOff, Wifi } from "lucide-react";
import { useRef, useState } from "react";
import {
  AvalonBleClient,
  buildSetSsidCommand,
  type WifiNetwork,
} from "../lib/ble/avalonBle";
import { ConsolePanel } from "./ConsolePanel";
import { Nano3sBleSvg, type HardwareStatus } from "./HardwareArt";
import { StepCard } from "./StepCard";

export function Nano3sBlePanel() {
  const clientRef = useRef<AvalonBleClient>(new AvalonBleClient());
  const [connectedName, setConnectedName] = useState<string | null>(null);
  const [acceptAll, setAcceptAll] = useState(false);
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [auth, setAuth] = useState(7);

  const [statusTitle, setStatusTitle] = useState("STANDBY");
  const [statusDetail, setStatusDetail] = useState("Awaiting Bluetooth connection.");
  const [networks, setNetworks] = useState<WifiNetwork[]>([]);
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [assignedIp, setAssignedIp] = useState<string | null>(null);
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
    setAssignedIp(null);
    setStatusTitle("SCANNING AIRWAVES");
    setStatusDetail("Select your Avalon Nano (nan3s_XXXX) in Chrome's picker...");
    try {
      const name = await clientRef.current.connect(acceptAll, appendLog, () => {
        setConnectedName(null);
        setStatusTitle("DISCONNECTED");
        setStatusDetail("Device disconnected from Bluetooth.");
        appendLog("BLE connection terminated", "warn");
      });
      setConnectedName(name);
      setStatusTitle("LINK ESTABLISHED");
      setStatusDetail(`Linked to ${name}. Enter your 2.4 GHz Wi-Fi details below.`);
      const initial = await clientRef.current.readStatus();
      if (initial?.ip && initial.ip !== "0.0.0.0") {
        setAssignedIp(initial.ip);
      }
    } catch (err) {
      setStatusTitle("CONNECTION FAILED");
      setStatusDetail((err as Error).message);
      appendLog((err as Error).message, "error");
    } finally {
      setIsBusy(false);
    }
  };

  const disconnect = () => {
    clientRef.current.disconnect();
    setConnectedName(null);
    setStatusTitle("DISCONNECTED");
    setStatusDetail("Disconnected by user.");
  };

  const scanChannels = async () => {
    if (!clientRef.current.isConnected || isBusy) return;
    setIsBusy(true);
    setNetworks([]);
    try {
      const found = await clientRef.current.scanNetworks(setScanMsg, appendLog);
      setNetworks(found);
      setScanMsg(
        found.length > 0
          ? `Found ${found.length} Wi-Fi network(s). Click one to fill SSID.`
          : "No networks returned. Enter SSID manually."
      );
    } catch (err) {
      setScanMsg(`Scan error: ${(err as Error).message}`);
      appendLog((err as Error).message, "error");
    } finally {
      setIsBusy(false);
    }
  };

  const applyWifi = async () => {
    const cleanSsid = ssid.trim();
    if (!cleanSsid || !clientRef.current.isConnected || isBusy) return;
    setIsBusy(true);
    setAssignedIp(null);
    setStatusTitle("APPLYING CONFIGURATION");
    setStatusDetail(`Pushing credentials for "${cleanSsid}" to miner...`);

    try {
      const cmd = buildSetSsidCommand(cleanSsid, password, auth);
      await clientRef.current.writeCommand(cmd, appendLog);
      appendLog(`Credentials sent for "${cleanSsid}". Polling connection status...`, "success");

      for (let attempt = 1; attempt <= 35; attempt++) {
        if (!clientRef.current.isConnected) break;
        const st = await clientRef.current.readStatus();
        if (st) {
          if (st.conn_state === 2 && st.ip && st.ip !== "0.0.0.0") {
            setAssignedIp(st.ip);
            setStatusTitle("CONNECTED SUCCESSFULLY");
            setStatusDetail(`Miner joined "${cleanSsid}" with IP ${st.ip}`);
            appendLog(`Wi-Fi connected! Assigned IP: ${st.ip}`, "success");
            return;
          }
          if (st.conn_state === 3) {
            setStatusTitle("CONNECTION FAILED");
            setStatusDetail("Device reported conn_state=3. Verify your Wi-Fi password.");
            appendLog("Miner reported conn_state=3 (Failed)", "error");
            return;
          }
          setStatusDetail(`Associating with "${cleanSsid}" (${(attempt * 1.5).toFixed(1)}s)...`);
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      setStatusTitle("POLL TIMEOUT");
      setStatusDetail("No IP confirmed within 50s. Check miner LCD or router DHCP list.");
    } catch (err) {
      setStatusTitle("ERROR");
      setStatusDetail((err as Error).message);
      appendLog((err as Error).message, "error");
    } finally {
      setIsBusy(false);
    }
  };

  const hwStatus: HardwareStatus = assignedIp
    ? "complete"
    : isBusy
    ? "scanning"
    : "idle";

  return (
    <div className="workbench">
      <div className="workbench-main">
        <StepCard
          step="01"
          title="Pair Miner via Bluetooth"
          subtitle="Power-cycle for 5s (stock firmware shuts off BLE after 90s), then highlight nan3s_XXXX"
          state={connectedName ? "done" : "active"}
          badge={
            connectedName ? (
              <span className="badge success">{connectedName}</span>
            ) : undefined
          }
        >
          <div className="row-wrap">
            {!connectedName ? (
              <button
                type="button"
                className="btn btn-accent"
                onClick={connect}
                disabled={isBusy}
              >
                <Bluetooth size={16} />
                Scan &amp; Connect Avalon Nano
              </button>
            ) : (
              <button type="button" className="btn" onClick={disconnect} disabled={isBusy}>
                Disconnect Peripheral
              </button>
            )}
          </div>

          <details className="disclosure">
            <summary>Troubleshooting &amp; All Bluetooth Devices</summary>
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
              <label className="checkbox-line">
                <input
                  type="checkbox"
                  checked={acceptAll}
                  onChange={(e) => setAcceptAll(e.target.checked)}
                  disabled={isBusy}
                />
                Show all Bluetooth devices in OS picker (wildcard match)
              </label>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                If pairing fails after reflashing, clear cached devices at{" "}
                <span className="code-inline">chrome://settings/content/bluetoothDevices</span>.
              </div>
            </div>
          </details>
        </StepCard>

        <StepCard
          step="02"
          title="Select 2.4 GHz Wi-Fi"
          subtitle="Scan nearby networks or enter your SSID and password manually"
          state={ssid.trim() ? "done" : connectedName ? "active" : "pending"}
        >
          <div className="row-wrap">
            <button
              type="button"
              className="btn"
              onClick={scanChannels}
              disabled={!connectedName || isBusy}
            >
              <Wifi size={15} />
              Scan Nearby Networks
            </button>
            {scanMsg && (
              <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>{scanMsg}</span>
            )}
          </div>

          {networks.length > 0 && (
            <div className="grid-3">
              {networks.map((net) => (
                <button
                  key={net.ssid}
                  type="button"
                  className={`select-card ${ssid === net.ssid ? "selected" : ""}`}
                  onClick={() => {
                    setSsid(net.ssid);
                    setAuth(net.auth === 1 ? 1 : 7);
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{net.ssid}</div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                    {net.auth === 1 ? "Open" : "WPA2"} • {net.rssi} dBm
                  </div>
                </button>
              ))}
            </div>
          )}

          <div className="grid-2">
            <div className="field">
              <label>Network SSID (2.4 GHz)</label>
              <input
                type="text"
                value={ssid}
                onChange={(e) => setSsid(e.target.value)}
                placeholder="e.g. MyHomeNetwork"
                disabled={!connectedName || isBusy}
              />
            </div>

            <div className="field">
              <label>WPA2 Password</label>
              <div className="row-wrap">
                <input
                  style={{ flex: 1 }}
                  type={showPw ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter Wi-Fi password"
                  disabled={!connectedName || isBusy}
                />
                <button
                  type="button"
                  className="btn"
                  onClick={() => setShowPw((s) => !s)}
                  disabled={!connectedName}
                  aria-label={showPw ? "Hide password" : "Show password"}
                >
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
          </div>

          <div className="field" style={{ maxWidth: 260 }}>
            <label>Authentication Suite</label>
            <select
              value={auth}
              onChange={(e) => setAuth(Number(e.target.value))}
              disabled={!connectedName || isBusy}
            >
              <option value={7}>WPA2-PSK (Recommended)</option>
              <option value={5}>WPA-PSK (Legacy)</option>
              <option value={1}>Open (No Security)</option>
            </select>
          </div>
        </StepCard>

        <StepCard
          step="03"
          title="Connect &amp; Open Dashboard"
          subtitle="Transmit credentials over GATT and wait for DHCP lease"
          state={assignedIp ? "done" : connectedName && ssid.trim() ? "active" : "pending"}
        >
          <button
            type="button"
            className="btn btn-accent"
            onClick={applyWifi}
            disabled={!connectedName || !ssid.trim() || isBusy}
          >
            <Wifi size={16} />
            {isBusy ? "Sending & Waiting for IP..." : "Send Wi-Fi to Miner"}
          </button>

          <div className="alert info">
            <div>
              <strong>{statusTitle}:</strong> {statusDetail}
            </div>
          </div>

          {assignedIp && (
            <div className="alert success">
              <div className="row-wrap" style={{ gap: 8 }}>
                <CheckCircle2 size={16} />
                <strong>Miner Online • IP: {assignedIp}</strong>
              </div>
              <div className="row-wrap" style={{ marginTop: 6 }}>
                <a
                  className="btn btn-success"
                  href={`http://${assignedIp}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={15} />
                  Open Mujina Dashboard (Port 80)
                </a>
                <a
                  className="btn"
                  href={`http://${assignedIp}:8088`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={15} />
                  Open Stock (:8088)
                </a>
              </div>
            </div>
          )}
        </StepCard>
      </div>

      <ConsolePanel
        boardName="Nano 3S Wi-Fi (BLE)"
        status={hwStatus}
        statusLabel={assignedIp ? "ONLINE" : connectedName ? "LINKED" : "STANDBY"}
        artwork={<Nano3sBleSvg size={156} status={hwStatus} />}
        specs={[
          { label: "Service", value: "GATT 0xFFFF" },
          { label: "Firmware", value: "Stock & Mujina" },
          { label: "Band", value: "2.4 GHz Wi-Fi" },
          { label: "Transport", value: "Web Bluetooth" },
        ]}
        logs={logs}
        onClearLogs={() => setLogs([])}
      />
    </div>
  );
}

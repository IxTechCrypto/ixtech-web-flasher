import { useRef, useState } from "react";
import {
  AvalonBleClient,
  buildSetSsidCommand,
  type WifiNetwork,
} from "../lib/ble/avalonBle";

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
    setStatusDetail("Select your Avalon Nano (nan3s_XXXX) in the browser popup...");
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

  return (
    <div className="card">
      <div className="card-header">
        <span>Avalon Nano 3 / 3S Wi-Fi Provisioner (Web Bluetooth)</span>
        <span className={`cap-pill ${connectedName ? "ok" : ""}`}>
          {connectedName ?? "OFFLINE"}
        </span>
      </div>

      <div className="alert info">
        <strong>Quick Onboarding:</strong> Power-cycle the Nano 3S for 5 seconds (stock Canaan
        firmware shuts off BLE after 90s), then click <strong>Scan &amp; Connect</strong> and
        highlight <span className="code-inline">nan3s_XXXX</span> in Chrome&apos;s picker.
      </div>

      <div className="row-actions">
        {!connectedName ? (
          <button className="btn btn-primary" onClick={connect} disabled={isBusy}>
            Scan &amp; Connect Avalon Nano
          </button>
        ) : (
          <button className="btn" onClick={disconnect} disabled={isBusy}>
            Disconnect Peripheral
          </button>
        )}
        <label className="checkbox-line">
          <input
            type="checkbox"
            checked={acceptAll}
            onChange={(e) => setAcceptAll(e.target.checked)}
            disabled={isBusy}
          />
          Show all Bluetooth devices
        </label>
      </div>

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
          <div className="row-actions">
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
            >
              {showPw ? "Hide" : "Show"}
            </button>
          </div>
        </div>
      </div>

      <div className="row-actions">
        <div className="field" style={{ minWidth: 220 }}>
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

        <button
          className="btn btn-orange"
          onClick={applyWifi}
          disabled={!connectedName || !ssid.trim() || isBusy}
        >
          Transmit Wi-Fi to Miner
        </button>

        <button
          className="btn"
          onClick={scanChannels}
          disabled={!connectedName || isBusy}
        >
          Scan 2.4 GHz Channels
        </button>
      </div>

      {scanMsg && <div className="alert info">{scanMsg}</div>}

      {networks.length > 0 && (
        <div className="grid-3">
          {networks.map((net) => (
            <button
              key={net.ssid}
              className="model-card"
              onClick={() => {
                setSsid(net.ssid);
                setAuth(net.auth === 1 ? 1 : 7);
              }}
            >
              <div style={{ fontWeight: 700 }}>{net.ssid}</div>
              <div style={{ fontSize: 11, color: "var(--muted)" }}>
                {net.auth === 1 ? "Open" : "WPA2"} • {net.rssi} dBm
              </div>
            </button>
          ))}
        </div>
      )}

      <div className="alert info">
        <strong>{statusTitle}:</strong> {statusDetail}
      </div>

      {assignedIp && (
        <div className="alert success">
          <div>
            <strong>Wi-Fi Associated • IP: {assignedIp}</strong>
          </div>
          <div className="row-actions" style={{ marginTop: 8 }}>
            <a
              className="btn btn-green"
              href={`http://${assignedIp}`}
              target="_blank"
              rel="noreferrer"
            >
              Open Mujina Dashboard (Port 80)
            </a>
            <a
              className="btn btn-primary"
              href={`http://${assignedIp}:8088`}
              target="_blank"
              rel="noreferrer"
            >
              Open Dashboard (:8088)
            </a>
          </div>
        </div>
      )}

      <div className="log-box">{logs.join("\n") || "Ready."}</div>
    </div>
  );
}

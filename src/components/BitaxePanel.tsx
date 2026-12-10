import { useState, type ChangeEvent } from "react";
import {
  classifyUsbIdentity,
  detectAsic,
  ESP32_USB_FILTERS,
  isElfBinary,
  type AsicIdentity,
  type BitaxeHardwareModel,
  type UsbIdentity,
} from "../lib/esp32/asic";
import { flashEsp32Segments, peekSerialConsole } from "../lib/esp32/flasher";

const MODEL_CARDS: Array<{
  id: BitaxeHardwareModel;
  name: string;
  desc: string;
  pid: string;
}> = [
  { id: "gamma", name: "Bitaxe Gamma", desc: "BM1370 • 1-chip", pid: "0xcafe" },
  { id: "nerdqaxe-pp", name: "NerdQAxe++", desc: "BM1370 • 4-chip", pid: "0xcaf1" },
  { id: "nerdqx", name: "NerdQX (Pass-Through)", desc: "BM1370 • 4-chip", pid: "0xcaf2" },
];

export function BitaxePanel() {
  const [model, setModel] = useState<BitaxeHardwareModel>("gamma");
  const [binFile, setBinFile] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [port, setPort] = useState<SerialPort | null>(null);
  const [usbId, setUsbId] = useState<UsbIdentity | null>(null);
  const [asic, setAsic] = useState<AsicIdentity | null>(null);
  const [peekDone, setPeekDone] = useState(false);
  const [confirmQuiet, setConfirmQuiet] = useState(false);

  const [elfError, setElfError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [logs, setLogs] = useState<string[]>([]);
  const [flashDone, setFlashDone] = useState(false);

  const appendLog = (line: string) => {
    setLogs((prev) => [...prev.slice(-200), `[${new Date().toLocaleTimeString()}] ${line}`]);
  };

  const onFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setElfError(null);
    const data = new Uint8Array(await file.arrayBuffer());
    if (isElfBinary(data)) {
      setBinFile(null);
      setElfError(
        `"${file.name}" is a raw ELF binary. Convert it first: espflash save-image --chip esp32s3 --merge "${file.name}" "${file.name}.bin"`
      );
      return;
    }
    setBinFile({ name: file.name, data });
    appendLog(`Loaded ${file.name} (${(data.length / 1024).toFixed(1)} KiB)`);
  };

  const connectAndPeek = async () => {
    if (!navigator.serial || isBusy) return;
    try {
      const selected = await navigator.serial.requestPort({ filters: ESP32_USB_FILTERS });
      const info = selected.getInfo();
      const id = classifyUsbIdentity(info.usbVendorId, info.usbProductId);
      setPort(selected);
      setUsbId(id);
      setFlashDone(false);
      setPeekDone(false);
      setConfirmQuiet(false);
      appendLog(`Connected ${id.vidHex}:${id.pidHex} (${id.product}). Running 3s UART safety peek...`);

      setIsBusy(true);
      const text = await peekSerialConsole(selected, 3000);
      const detected = detectAsic(text);
      setAsic(detected);
      setPeekDone(true);

      if (detected) {
        appendLog(`ASIC detected: ${detected.model} (${detected.chip}) — supported=${detected.supported}`);
        if (detected.hardwareModel) {
          setModel(detected.hardwareModel);
        }
      } else {
        appendLog("UART peek returned no ASIC identifier (quiet or already in bootloader).");
      }
    } catch (err) {
      appendLog(`Connect/peek failed: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const isBlocked = asic !== null && !asic.supported;
  const needsQuietConfirm = peekDone && asic === null;
  const canFlash =
    Boolean(port) &&
    Boolean(binFile) &&
    !isBusy &&
    !isBlocked &&
    (!needsQuietConfirm || confirmQuiet);

  const startFlash = async () => {
    if (!port || !binFile || !canFlash) return;
    setIsBusy(true);
    setFlashDone(false);
    setProgress(0);
    try {
      await flashEsp32Segments(
        port,
        [{ address: 0x0, data: binFile.data, name: binFile.name }],
        {
          onLog: appendLog,
          onProgress: (pct) => setProgress(pct),
        }
      );
      setProgress(100);
      setFlashDone(true);
    } catch (err) {
      appendLog(`ERROR: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="card-header">
        <span>Bitaxe / NerdQAxe++ Pass-Through (bitaxe-raw / rhapd)</span>
        <span className="code-inline">BM1370 Only</span>
      </div>

      <div className="grid-3">
        {MODEL_CARDS.map((c) => (
          <button
            key={c.id}
            className={`model-card ${model === c.id ? "selected" : ""}`}
            onClick={() => setModel(c.id)}
            disabled={isBusy}
          >
            <div style={{ fontWeight: 700 }}>{c.name}</div>
            <div style={{ fontSize: 11, color: "var(--muted)" }}>
              {c.desc} • PID {c.pid}
            </div>
          </button>
        ))}
      </div>

      {elfError && <div className="alert error">{elfError}</div>}

      <div className="grid-2">
        <div className="field">
          <label>1. Connect &amp; Verify Board (Web Serial)</label>
          <button className="btn btn-primary" onClick={connectAndPeek} disabled={isBusy}>
            {port ? "Re-scan / Change Board" : "Connect Board & Run 3s Safety Peek"}
          </button>
        </div>

        <div className="field">
          <label>2. Select Merged Firmware (.bin @ 0x0)</label>
          <input type="file" accept=".bin" onChange={onFileChange} disabled={isBusy} />
        </div>
      </div>

      {usbId && (
        <div className={`alert ${isBlocked ? "error" : "info"}`}>
          <strong>Detected USB:</strong> {usbId.product} ({usbId.vidHex}:{usbId.pidHex})
          {asic && (
            <div>
              <strong>UART Fingerprint:</strong> {asic.model} ({asic.chip}) —{" "}
              {asic.supported
                ? "Supported by mujina-minerd."
                : "BLOCKED: mujina-minerd only supports BM1370. Refusing to overwrite AxeOS."}
            </div>
          )}
        </div>
      )}

      {needsQuietConfirm && (
        <label className="checkbox-line">
          <input
            type="checkbox"
            checked={confirmQuiet}
            onChange={(e) => setConfirmQuiet(e.target.checked)}
          />
          Board was quiet during 3s peek. I confirm this is a BM1370 board (Gamma / NerdQAxe++ / NerdQX).
        </label>
      )}

      <button className="btn btn-primary" onClick={startFlash} disabled={!canFlash}>
        {isBusy ? `Flashing ${progress}%...` : `Flash ${model} Pass-Through Firmware`}
      </button>

      {(isBusy || progress > 0) && (
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${progress}%` }} />
        </div>
      )}

      {flashDone && (
        <div className="alert success">
          <strong>Pass-Through Flash Complete!</strong>
          <ol style={{ margin: "6px 0 0 18px", padding: 0 }}>
            <li>Press the physical RESET button on the board.</li>
            <li>Verify USB re-enumerates as <span className="code-inline">0xc0de:0xcafe</span> / <span className="code-inline">0xcaf1</span> / <span className="code-inline">0xcaf2</span>.</li>
            <li>Start or restart <span className="code-inline">mujina-minerd</span> on your host PC (port <span className="code-inline">7785</span>).</li>
          </ol>
        </div>
      )}

      <div className="log-box">{logs.join("\n") || "Ready."}</div>
    </div>
  );
}

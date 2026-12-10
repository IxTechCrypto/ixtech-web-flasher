import { useState, type ChangeEvent } from "react";
import {
  classifyUsbIdentity,
  detectAsic,
  ESP32_USB_FILTERS,
  isElfBinary,
  type AsicIdentity,
  type UsbIdentity,
} from "../lib/esp32/asic";
import { flashEsp32Segments, peekSerialConsole, type Esp32Segment } from "../lib/esp32/flasher";

type FirmwareMode = "merged" | "multi";

export function NerdQxPanel() {
  const [mode, setMode] = useState<FirmwareMode>("merged");
  const [mergedFile, setMergedFile] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [bootloaderFile, setBootloaderFile] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [partTableFile, setPartTableFile] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [appFile, setAppFile] = useState<{ name: string; data: Uint8Array } | null>(null);

  const [port, setPort] = useState<SerialPort | null>(null);
  const [usbId, setUsbId] = useState<UsbIdentity | null>(null);
  const [peekText, setPeekText] = useState<string>("");
  const [asic, setAsic] = useState<AsicIdentity | null>(null);
  const [eraseAll, setEraseAll] = useState(false);

  const [elfError, setElfError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");
  const [logs, setLogs] = useState<string[]>([]);
  const [flashDone, setFlashDone] = useState(false);

  const appendLog = (line: string) => {
    setLogs((prev) => [...prev.slice(-200), `[${new Date().toLocaleTimeString()}] ${line}`]);
  };

  const readBinFile = async (
    e: ChangeEvent<HTMLInputElement>,
    setter: (val: { name: string; data: Uint8Array } | null) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setElfError(null);
    const data = new Uint8Array(await file.arrayBuffer());
    if (isElfBinary(data)) {
      setter(null);
      setElfError(
        `"${file.name}" is a raw ELF binary. Web Serial requires a merged .bin image. Run: espflash save-image --chip esp32s3 --merge --partition-table partitions.csv --flash-size 16mb "${file.name}" mujina-nerdqx-merged.bin`
      );
      return;
    }
    setter({ name: file.name, data });
    appendLog(`Loaded ${file.name} (${(data.length / 1024).toFixed(1)} KiB)`);
  };

  const connectPort = async () => {
    if (!navigator.serial) {
      appendLog("Web Serial is not supported in this browser.");
      return;
    }
    try {
      const selected = await navigator.serial.requestPort({ filters: ESP32_USB_FILTERS });
      const info = selected.getInfo();
      const id = classifyUsbIdentity(info.usbVendorId, info.usbProductId);
      setPort(selected);
      setUsbId(id);
      setFlashDone(false);
      appendLog(`Selected port ${id.vidHex}:${id.pidHex} (${id.product})`);
    } catch (err) {
      appendLog(`Port selection cancelled or failed: ${(err as Error).message}`);
    }
  };

  const runPeek = async () => {
    if (!port || isBusy) return;
    setIsBusy(true);
    appendLog("Peeking UART console for 3 seconds (115200 baud)...");
    try {
      const text = await peekSerialConsole(port, 3000);
      setPeekText(text);
      const detected = detectAsic(text);
      setAsic(detected);
      appendLog(
        detected
          ? `Console peek detected: ${detected.model} (${detected.chip})`
          : "Console peek finished (no identifiable ASIC string captured)."
      );
    } catch (err) {
      appendLog(`Console peek failed: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const canFlash =
    Boolean(port) &&
    !isBusy &&
    (mode === "merged"
      ? Boolean(mergedFile)
      : Boolean(bootloaderFile && partTableFile && appFile));

  const startFlash = async () => {
    if (!port || !canFlash) return;
    setIsBusy(true);
    setFlashDone(false);
    setProgress(0);

    const segments: Esp32Segment[] =
      mode === "merged" && mergedFile
        ? [{ address: 0x0, data: mergedFile.data, name: mergedFile.name }]
        : [
            { address: 0x0, data: bootloaderFile!.data, name: "bootloader" },
            { address: 0x8000, data: partTableFile!.data, name: "partition-table" },
            { address: 0x10000, data: appFile!.data, name: "mujina-esp32" },
          ];

    try {
      await flashEsp32Segments(port, segments, {
        flashSize: "16MB",
        eraseAll,
        onLog: appendLog,
        onProgress: (pct, name) => {
          setProgress(pct);
          setProgressLabel(`${name} (${pct}%)`);
        },
      });
      setProgress(100);
      setProgressLabel("Complete");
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
        <span>NerdQX Standalone (mujina-esp32 • ESP32-S3R8 • 16 MB Flash)</span>
        <span className="code-inline">No Host PC Needed</span>
      </div>

      <div className="row-actions">
        <button
          className={`btn ${mode === "merged" ? "btn-magenta" : ""}`}
          onClick={() => setMode("merged")}
          disabled={isBusy}
        >
          Single Merged Image (0x0)
        </button>
        <button
          className={`btn ${mode === "multi" ? "btn-magenta" : ""}`}
          onClick={() => setMode("multi")}
          disabled={isBusy}
        >
          Multi-Segment (0x0 / 0x8000 / 0x10000)
        </button>
      </div>

      {elfError && <div className="alert error">{elfError}</div>}

      {mode === "merged" ? (
        <div className="field">
          <label>Merged 16 MB Firmware (.bin @ 0x0)</label>
          <input type="file" accept=".bin" onChange={(e) => readBinFile(e, setMergedFile)} />
          {mergedFile && (
            <span className="code-inline">
              Ready: {mergedFile.name} ({(mergedFile.data.length / 1024).toFixed(1)} KiB)
            </span>
          )}
        </div>
      ) : (
        <div className="grid-3">
          <div className="field">
            <label>Bootloader (0x0)</label>
            <input type="file" accept=".bin" onChange={(e) => readBinFile(e, setBootloaderFile)} />
          </div>
          <div className="field">
            <label>Partition Table (0x8000)</label>
            <input type="file" accept=".bin" onChange={(e) => readBinFile(e, setPartTableFile)} />
          </div>
          <div className="field">
            <label>App Binary (0x10000)</label>
            <input type="file" accept=".bin" onChange={(e) => readBinFile(e, setAppFile)} />
          </div>
        </div>
      )}

      <div className="row-actions">
        <button className="btn btn-primary" onClick={connectPort} disabled={isBusy}>
          {port ? "Change ESP32-S3 Port" : "Connect NerdQX (Web Serial)"}
        </button>
        <button className="btn" onClick={runPeek} disabled={!port || isBusy}>
          Peek UART Console (3s)
        </button>
        <label className="checkbox-line">
          <input
            type="checkbox"
            checked={eraseAll}
            onChange={(e) => setEraseAll(e.target.checked)}
            disabled={isBusy}
          />
          Erase all flash before writing (recommended when switching from stock)
        </label>
      </div>

      {usbId && (
        <div className="alert info">
          <strong>USB:</strong> {usbId.product} ({usbId.vidHex}:{usbId.pidHex})
          {asic && (
            <>
              {" "}
              • <strong>Console:</strong> {asic.model} ({asic.chip})
            </>
          )}
        </div>
      )}

      {peekText && <pre className="log-box">{peekText}</pre>}

      <button className="btn btn-magenta" onClick={startFlash} disabled={!canFlash}>
        {isBusy ? `Flashing ${progressLabel}...` : "Flash mujina-esp32 to NerdQX"}
      </button>

      {(isBusy || progress > 0) && (
        <div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      {flashDone && (
        <div className="alert success">
          <strong>NerdQX Flash Complete!</strong>
          <ol style={{ margin: "6px 0 0 18px", padding: 0 }}>
            <li>Press the physical RESET button if the screen does not reboot automatically.</li>
            <li>Scan the QR code on the LilyGO T-Display-S3 LCD or join Wi-Fi <span className="code-inline">Mujina-NerdQX</span> (<span className="code-inline">192.168.71.1</span>).</li>
            <li>Enter your 2.4 GHz Wi-Fi credentials to open the onboard Mujina dashboard.</li>
          </ol>
        </div>
      )}

      <div className="log-box">{logs.join("\n") || "Ready."}</div>
    </div>
  );
}

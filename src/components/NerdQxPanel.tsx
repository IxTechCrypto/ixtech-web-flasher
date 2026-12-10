import { CheckCircle2, Terminal, Usb, Zap } from "lucide-react";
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
import { ConsolePanel } from "./ConsolePanel";
import { FileDropzone } from "./FileDropzone";
import { NerdQxSvg, type HardwareStatus } from "./HardwareArt";
import { StepCard } from "./StepCard";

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
  const [elfCmd, setElfCmd] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");
  const [logs, setLogs] = useState<string[]>([]);
  const [flashDone, setFlashDone] = useState(false);

  const appendLog = (line: string) => {
    setLogs((prev) => [...prev.slice(-200), `[${new Date().toLocaleTimeString()}] ${line}`]);
  };

  const handleBinFile = async (
    file: File,
    setter: (val: { name: string; data: Uint8Array } | null) => void
  ) => {
    setElfError(null);
    setElfCmd(null);
    const data = new Uint8Array(await file.arrayBuffer());
    if (isElfBinary(data)) {
      setter(null);
      setElfError(`"${file.name}" is a raw ELF binary. Convert it to a merged .bin first:`);
      setElfCmd(
        `espflash save-image --chip esp32s3 --merge --partition-table partitions.csv --flash-size 16mb "${file.name}" mujina-nerdqx-merged.bin`
      );
      return;
    }
    setter({ name: file.name, data });
    appendLog(`Loaded ${file.name} (${(data.length / 1024).toFixed(1)} KiB)`);
  };

  const readMultiFile = async (
    e: ChangeEvent<HTMLInputElement>,
    setter: (val: { name: string; data: Uint8Array } | null) => void
  ) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) await handleBinFile(f, setter);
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

  const hasFirmware =
    mode === "merged"
      ? Boolean(mergedFile)
      : Boolean(bootloaderFile && partTableFile && appFile);

  const canFlash = Boolean(port) && hasFirmware && !isBusy;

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

  const hwStatus: HardwareStatus = flashDone
    ? "complete"
    : isBusy
    ? "flashing"
    : elfError
    ? "error"
    : "idle";

  return (
    <div className="workbench">
      <div className="workbench-main">
        <StepCard
          step="01"
          title="Choose Firmware"
          subtitle="Drop your merged 16 MB mujina-esp32 .bin image"
          state={hasFirmware ? "done" : elfError ? "error" : "active"}
          badge={<span className="badge accent">No Host PC Needed</span>}
        >
          {mode === "merged" ? (
            <FileDropzone
              accept=".bin"
              title="Drop mujina-nerdqx-merged.bin here or click to browse"
              subtitle="Flashes at offset 0x0 (16 MB ESP32-S3R8)"
              fileInfo={
                mergedFile ? { name: mergedFile.name, sizeBytes: mergedFile.data.length } : null
              }
              onFile={(f) => handleBinFile(f, setMergedFile)}
              onClear={() => setMergedFile(null)}
              disabled={isBusy}
              errorText={elfError}
              copyCommand={elfCmd}
            />
          ) : (
            <div className="grid-3">
              <div className="field">
                <label>Bootloader (0x0)</label>
                <input type="file" accept=".bin" onChange={(e) => readMultiFile(e, setBootloaderFile)} />
              </div>
              <div className="field">
                <label>Partition Table (0x8000)</label>
                <input type="file" accept=".bin" onChange={(e) => readMultiFile(e, setPartTableFile)} />
              </div>
              <div className="field">
                <label>App Binary (0x10000)</label>
                <input type="file" accept=".bin" onChange={(e) => readMultiFile(e, setAppFile)} />
              </div>
            </div>
          )}

          <details className="disclosure">
            <summary>Advanced Options (Multi-segment &amp; Full Erase)</summary>
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="segmented">
                <button
                  type="button"
                  className={`segmented-btn ${mode === "merged" ? "active" : ""}`}
                  onClick={() => setMode("merged")}
                  disabled={isBusy}
                >
                  Single Merged (0x0)
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${mode === "multi" ? "active" : ""}`}
                  onClick={() => setMode("multi")}
                  disabled={isBusy}
                >
                  Multi-Segment (0x0 / 0x8000 / 0x10000)
                </button>
              </div>
              <label className="checkbox-line">
                <input
                  type="checkbox"
                  checked={eraseAll}
                  onChange={(e) => setEraseAll(e.target.checked)}
                  disabled={isBusy}
                />
                Erase entire flash before writing (recommended when switching from stock)
              </label>
            </div>
          </details>
        </StepCard>

        <StepCard
          step="02"
          title="Connect NerdQX"
          subtitle="Plug USB-C directly into your PC and select the ESP32-S3 port"
          state={port ? "done" : hasFirmware ? "active" : "pending"}
          badge={
            usbId ? (
              <span className="badge success">
                {usbId.vidHex}:{usbId.pidHex}
              </span>
            ) : undefined
          }
        >
          <div className="row-wrap">
            <button type="button" className="btn btn-accent" onClick={connectPort} disabled={isBusy}>
              <Usb size={16} />
              {port ? "Change ESP32-S3 Port" : "Connect via USB-C"}
            </button>
            <button type="button" className="btn" onClick={runPeek} disabled={!port || isBusy}>
              <Terminal size={15} />
              Peek UART (3s)
            </button>
          </div>

          {usbId && (
            <div className="alert info">
              <div>
                <strong>Detected:</strong> {usbId.product} ({usbId.vidHex}:{usbId.pidHex})
                {asic && (
                  <span>
                    {" "}
                    • <strong>Console:</strong> {asic.model} ({asic.chip})
                  </span>
                )}
              </div>
            </div>
          )}

          {peekText && (
            <details className="disclosure" open>
              <summary>UART Console Output</summary>
              <pre className="terminal-box" style={{ height: 110, marginTop: 8 }}>
                {peekText}
              </pre>
            </details>
          )}
        </StepCard>

        <StepCard
          step="03"
          title="Flash &amp; Onboard"
          subtitle="Write mujina-esp32 and set up Wi-Fi from the LCD QR code"
          state={flashDone ? "done" : canFlash ? "active" : "pending"}
        >
          <button
            type="button"
            className="btn btn-accent"
            onClick={startFlash}
            disabled={!canFlash}
          >
            <Zap size={16} />
            {isBusy ? `Flashing ${progressLabel}...` : "Flash mujina-esp32 to NerdQX"}
          </button>

          {(isBusy || progress > 0) && (
            <div className="progress-wrap">
              <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                <span>{progressLabel || "Flashing..."}</span>
                <span>{progress}%</span>
              </div>
              <div className="progress-track">
                <div
                  className={`progress-fill ${isBusy ? "active" : ""}`}
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {flashDone && (
            <div className="alert success">
              <div className="row-wrap" style={{ gap: 8 }}>
                <CheckCircle2 size={16} />
                <strong>NerdQX Flash Complete!</strong>
              </div>
              <ol style={{ margin: "4px 0 0 18px", padding: 0 }}>
                <li>Press the physical RESET button if the screen does not reboot automatically.</li>
                <li>
                  Scan the QR code on the LilyGO T-Display-S3 LCD or join{" "}
                  <span className="code-inline">Mujina-NerdQX</span> (
                  <span className="code-inline">192.168.71.1</span>).
                </li>
                <li>Enter your 2.4 GHz Wi-Fi credentials to open the onboard Mujina dashboard.</li>
              </ol>
            </div>
          )}
        </StepCard>
      </div>

      <ConsolePanel
        boardName="NerdQX (Standalone)"
        status={hwStatus}
        statusLabel={
          flashDone ? "FLASHED" : isBusy ? "FLASHING" : port ? "CONNECTED" : "STANDBY"
        }
        artwork={<NerdQxSvg size={156} status={hwStatus} />}
        specs={[
          { label: "MCU", value: "ESP32-S3R8" },
          { label: "Flash", value: "16 MB" },
          { label: "ASIC", value: "4x BM1370" },
          { label: "Transport", value: "Web Serial" },
        ]}
        logs={logs}
        onClearLogs={() => setLogs([])}
      />
    </div>
  );
}

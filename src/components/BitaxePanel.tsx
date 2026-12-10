import { CheckCircle2, ShieldAlert, ShieldCheck, Usb, Zap } from "lucide-react";
import { useState } from "react";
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
import { ConsolePanel } from "./ConsolePanel";
import { FileDropzone } from "./FileDropzone";
import { BitaxeSvg, type HardwareStatus } from "./HardwareArt";
import { StepCard } from "./StepCard";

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
  const [elfCmd, setElfCmd] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [logs, setLogs] = useState<string[]>([]);
  const [flashDone, setFlashDone] = useState(false);

  const appendLog = (line: string) => {
    setLogs((prev) => [...prev.slice(-200), `[${new Date().toLocaleTimeString()}] ${line}`]);
  };

  const handleBinFile = async (file: File) => {
    setElfError(null);
    setElfCmd(null);
    const data = new Uint8Array(await file.arrayBuffer());
    if (isElfBinary(data)) {
      setBinFile(null);
      setElfError(`"${file.name}" is a raw ELF binary. Convert it to a merged .bin first:`);
      setElfCmd(`espflash save-image --chip esp32s3 --merge "${file.name}" "${file.name}.bin"`);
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
      appendLog(
        `Connected ${id.vidHex}:${id.pidHex} (${id.product}). Running 3s UART safety peek...`
      );

      setIsBusy(true);
      const text = await peekSerialConsole(selected, 3000);
      const detected = detectAsic(text);
      setAsic(detected);
      setPeekDone(true);

      if (detected) {
        appendLog(
          `ASIC detected: ${detected.model} (${detected.chip}) — supported=${detected.supported}`
        );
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

  const hwStatus: HardwareStatus = isBlocked
    ? "blocked"
    : flashDone
    ? "complete"
    : isBusy
    ? "flashing"
    : "idle";

  return (
    <div className="workbench">
      <div className="workbench-main">
        <StepCard
          step="01"
          title="Pick Your Board"
          subtitle="Select the BM1370 pass-through hardware you are flashing"
          state="done"
          badge={<span className="badge accent">BM1370 Only</span>}
        >
          <div className="grid-3">
            {MODEL_CARDS.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`select-card ${model === c.id ? "selected" : ""}`}
                onClick={() => setModel(c.id)}
                disabled={isBusy}
              >
                <div style={{ fontWeight: 700, fontSize: 14 }}>{c.name}</div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                  {c.desc} • <span className="code-inline">{c.pid}</span>
                </div>
              </button>
            ))}
          </div>
        </StepCard>

        <StepCard
          step="02"
          title="Connect &amp; Auto-Verify ASIC"
          subtitle="Runs a 3-second read-only UART peek to protect unsupported AxeOS boards"
          state={isBlocked ? "error" : peekDone ? "done" : "active"}
          badge={
            asic ? (
              asic.supported ? (
                <span className="badge success">
                  <ShieldCheck size={12} /> Verified {asic.chip}
                </span>
              ) : (
                <span className="badge error">
                  <ShieldAlert size={12} /> Blocked ({asic.chip})
                </span>
              )
            ) : undefined
          }
        >
          <button
            type="button"
            className="btn btn-accent"
            onClick={connectAndPeek}
            disabled={isBusy}
          >
            <Usb size={16} />
            {port ? "Re-scan / Change Board" : "Connect Board & Run 3s Safety Peek"}
          </button>

          {usbId && (
            <div className={`alert ${isBlocked ? "error" : "info"}`}>
              <div>
                <strong>Detected USB:</strong> {usbId.product} ({usbId.vidHex}:{usbId.pidHex})
              </div>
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
        </StepCard>

        <StepCard
          step="03"
          title="Drop Firmware &amp; Flash"
          subtitle="Select your merged bitaxe-raw or rhapd .bin image"
          state={flashDone ? "done" : canFlash ? "active" : "pending"}
        >
          <FileDropzone
            accept=".bin"
            title="Drop merged bitaxe-raw / rhapd .bin here"
            subtitle="Flashes at offset 0x0"
            fileInfo={binFile ? { name: binFile.name, sizeBytes: binFile.data.length } : null}
            onFile={handleBinFile}
            onClear={() => setBinFile(null)}
            disabled={isBusy || isBlocked}
            errorText={elfError}
            copyCommand={elfCmd}
          />

          <button
            type="button"
            className="btn btn-accent"
            onClick={startFlash}
            disabled={!canFlash}
          >
            <Zap size={16} />
            {isBusy
              ? `Flashing ${progress}%...`
              : `Flash ${MODEL_CARDS.find((c) => c.id === model)?.name ?? model} Firmware`}
          </button>

          {(isBusy || progress > 0) && (
            <div className="progress-wrap">
              <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                <span>Writing pass-through firmware...</span>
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
                <strong>Pass-Through Flash Complete!</strong>
              </div>
              <ol style={{ margin: "4px 0 0 18px", padding: 0 }}>
                <li>Press the physical RESET button on the board.</li>
                <li>
                  Verify USB re-enumerates as <span className="code-inline">0xc0de:0xcafe</span> /{" "}
                  <span className="code-inline">0xcaf1</span> /{" "}
                  <span className="code-inline">0xcaf2</span>.
                </li>
                <li>
                  Start or restart <span className="code-inline">mujina-minerd</span> on your host PC
                  (port <span className="code-inline">7785</span>).
                </li>
              </ol>
            </div>
          )}
        </StepCard>
      </div>

      <ConsolePanel
        boardName="Bitaxe / NerdQAxe++"
        status={hwStatus}
        statusLabel={
          isBlocked ? "BLOCKED" : flashDone ? "FLASHED" : isBusy ? "FLASHING" : "STANDBY"
        }
        artwork={<BitaxeSvg size={156} status={hwStatus} />}
        specs={[
          { label: "Target", value: model },
          { label: "ASIC", value: "BM1370 Only" },
          { label: "Daemon", value: "mujina-minerd" },
          { label: "Transport", value: "Web Serial" },
        ]}
        logs={logs}
        onClearLogs={() => setLogs([])}
      />
    </div>
  );
}

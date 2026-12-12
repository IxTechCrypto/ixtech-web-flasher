import {
  Download,
  HardDriveDownload,
  ShieldAlert,
  ShieldCheck,
  Usb,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { translateHardwareError, type TranslatedDiagnostic } from "../lib/diagnostics/errorTranslator";
import {
  classifyUsbIdentity,
  detectAsic,
  ESP32_USB_FILTERS,
  isElfBinary,
  type AsicIdentity,
  type BitaxeHardwareModel,
  type UsbIdentity,
} from "../lib/esp32/asic";
import {
  BACKUP_PRESET_APP_4MB,
  BACKUP_PRESET_FULL_16MB,
  BACKUP_PRESET_NVS_BOOT,
  backupEsp32Flash,
  flashEsp32Segments,
  peekSerialConsole,
  type BackupEsp32Preset,
} from "../lib/esp32/flasher";
import {
  DEFAULT_FIRMWARE_MANIFEST,
  fetchFirmwareBinary,
  FirmwareUnavailableError,
  getEntriesForTarget,
  loadFirmwareManifest,
  type FirmwareChannel,
  type FirmwareManifest,
  type FirmwareManifestEntry,
  type FirmwareTarget,
} from "../lib/firmware/manifest";
import { ConsolePanel } from "./ConsolePanel";
import { DiagnosticCard } from "./DiagnosticCard";
import { FileDropzone } from "./FileDropzone";
import { BitaxeSvg, type HardwareStatus } from "./HardwareArt";
import { HandoffCard } from "./HandoffCard";
import { StepCard } from "./StepCard";

type BitaxeFirmwareSource = "official" | "local";

const MODEL_CARDS: Array<{
  id: BitaxeHardwareModel;
  target: FirmwareTarget;
  name: string;
  desc: string;
  pid: string;
}> = [
  { id: "gamma", target: "bitaxe-gamma", name: "Bitaxe Gamma", desc: "BM1370 • 1-chip", pid: "0xcafe" },
  { id: "nerdqaxe-pp", target: "nerdqaxe-pp", name: "NerdQAxe++", desc: "BM1370 • 4-chip", pid: "0xcaf1" },
  { id: "nerdqx", target: "bitaxe-nerdqx", name: "NerdQX (Pass-Through)", desc: "BM1370 • 4-chip", pid: "0xcaf2" },
];

const MODEL_TO_TARGET: Record<BitaxeHardwareModel, FirmwareTarget> = {
  gamma: "bitaxe-gamma",
  "nerdqaxe-pp": "nerdqaxe-pp",
  nerdqx: "bitaxe-nerdqx",
};

function triggerBlobDownload(data: Uint8Array, filename: string): void {
  const blob = new Blob([data as BlobPart], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BitaxePanel() {
  const [model, setModel] = useState<BitaxeHardwareModel>("gamma");
  const [fwSource, setFwSource] = useState<BitaxeFirmwareSource>("official");
  const [manifest, setManifest] = useState<FirmwareManifest>(DEFAULT_FIRMWARE_MANIFEST);
  const [selectedEntryId, setSelectedEntryId] = useState<string>("bitaxe-gamma-rhapd");
  const [cachedOfficial, setCachedOfficial] = useState<{
    entryId: string;
    name: string;
    data: Uint8Array;
  } | null>(null);
  const [unavailableInfo, setUnavailableInfo] = useState<{
    message: string;
    fallbackUrl?: string;
  } | null>(null);

  const [binFile, setBinFile] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [port, setPort] = useState<SerialPort | null>(null);
  const [usbId, setUsbId] = useState<UsbIdentity | null>(null);
  const [asic, setAsic] = useState<AsicIdentity | null>(null);
  const [peekDone, setPeekDone] = useState(false);
  const [confirmQuiet, setConfirmQuiet] = useState(false);

  const [elfError, setElfError] = useState<string | null>(null);
  const [elfCmd, setElfCmd] = useState<string | null>(null);
  const [diag, setDiag] = useState<TranslatedDiagnostic | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");
  const [logs, setLogs] = useState<string[]>([]);
  const [flashDone, setFlashDone] = useState(false);
  const [monitorActive, setMonitorActive] = useState(false);
  const [detectedIp, setDetectedIp] = useState<string | null>(null);
  const stopMonitorRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    let active = true;
    loadFirmwareManifest()
      .then((loaded) => {
        if (active) setManifest(loaded);
      })
      .catch(() => {
        // Keep DEFAULT_FIRMWARE_MANIFEST when offline
      });
    return () => {
      active = false;
    };
  }, []);

  const target = MODEL_TO_TARGET[model];
  const officialEntries = useMemo(
    () => getEntriesForTarget(manifest, target),
    [manifest, target]
  );

  // Keep selectedEntryId aligned when switching board model
  useEffect(() => {
    if (!officialEntries.some((e) => e.id === selectedEntryId)) {
      const preferred =
        officialEntries.find((e) => e.recommended) ?? officialEntries[0];
      if (preferred) {
        setSelectedEntryId(preferred.id);
      }
      setUnavailableInfo(null);
    }
  }, [officialEntries, selectedEntryId]);

  const selectedEntry: FirmwareManifestEntry | undefined = useMemo(
    () => officialEntries.find((e) => e.id === selectedEntryId) ?? officialEntries[0],
    [officialEntries, selectedEntryId]
  );

  const selectedChannel: FirmwareChannel =
    fwSource === "official" && selectedEntry ? selectedEntry.channel : "rhapd";

  const appendLog = (line: string) => {
    setLogs((prev) => [...prev.slice(-200), `[${new Date().toLocaleTimeString()}] ${line}`]);
  };

  const handleBinFile = async (file: File) => {
    setElfError(null);
    setElfCmd(null);
    setDiag(null);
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

  const preloadOfficialBinary = async (): Promise<{ name: string; data: Uint8Array } | null> => {
    if (!selectedEntry) return null;
    if (cachedOfficial && cachedOfficial.entryId === selectedEntry.id) {
      return { name: cachedOfficial.name, data: cachedOfficial.data };
    }

    setUnavailableInfo(null);
    setDiag(null);
    setProgress(0);
    setProgressLabel(`Downloading ${selectedEntry.label}...`);
    appendLog(`Fetching ${selectedEntry.label} (${selectedEntry.version})...`);

    try {
      const bytes = await fetchFirmwareBinary(selectedEntry, (pct) => {
        setProgress(pct);
        setProgressLabel(`Downloading ${selectedEntry.label} (${pct}%)`);
      });
      const fileName = selectedEntry.url?.split("/").pop() ?? `${selectedEntry.id}.bin`;
      setCachedOfficial({ entryId: selectedEntry.id, name: fileName, data: bytes });
      appendLog(
        `Verified ${fileName} (${(bytes.length / 1024).toFixed(1)} KiB${
          selectedEntry.sha256 ? ", SHA-256 OK" : ""
        }).`
      );
      return { name: fileName, data: bytes };
    } catch (err) {
      if (err instanceof FirmwareUnavailableError) {
        setUnavailableInfo({
          message: err.message,
          fallbackUrl: err.fallbackReleaseUrl,
        });
        appendLog(`Firmware download unavailable: ${err.message}`);
        return null;
      }
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`Firmware fetch failed: ${(err as Error).message}`);
      return null;
    }
  };

  const connectAndPeek = async () => {
    if (!navigator.serial || isBusy) {
      if (!navigator.serial) {
        setDiag(
          translateHardwareError(
            new Error("Web Serial is not supported in this browser."),
            "esp32-serial"
          )
        );
      }
      return;
    }
    setDiag(null);
    try {
      await stopMonitorRef.current?.();
      const selected = await navigator.serial.requestPort({ filters: ESP32_USB_FILTERS });
      const info = selected.getInfo();
      const id = classifyUsbIdentity(info.usbVendorId, info.usbProductId);
      setPort(selected);
      setUsbId(id);
      setFlashDone(false);
      setDetectedIp(null);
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
      const translated = translateHardwareError(err, "esp32-serial");
      setDiag(translated);
      appendLog(`Connect/peek failed: ${translated.summary}`);
    } finally {
      setIsBusy(false);
    }
  };

  const runBackup = async (preset: BackupEsp32Preset) => {
    if (!port || isBusy) return;
    setIsBusy(true);
    setDiag(null);
    setProgress(0);
    setProgressLabel(`Backing up ${preset.label}...`);
    try {
      await stopMonitorRef.current?.();
      const { data } = await backupEsp32Flash(port, preset.address, preset.size, {
        onLog: appendLog,
        onProgress: (pct) => {
          setProgress(pct);
          setProgressLabel(`Reading ${preset.label} (${pct}%)`);
        },
      });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const filename = `${model}-backup-${(preset.size / 1024).toFixed(0)}k-${stamp}.bin`;
      triggerBlobDownload(data, filename);
      appendLog(`Saved backup ${filename}`);
      setProgress(100);
      setProgressLabel("Backup complete");
    } catch (err) {
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`Backup failed: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const isBlocked = asic !== null && !asic.supported && selectedChannel !== "stock";
  const needsQuietConfirm = peekDone && asic === null && selectedChannel !== "stock";
  const hasFirmware = fwSource === "official" ? Boolean(selectedEntry) : Boolean(binFile);
  const canFlash =
    Boolean(port) &&
    hasFirmware &&
    !isBusy &&
    !isBlocked &&
    (!needsQuietConfirm || confirmQuiet);

  const startFlash = async () => {
    if (!port || !canFlash) return;
    setIsBusy(true);
    setFlashDone(false);
    setDetectedIp(null);
    setDiag(null);
    setProgress(0);

    try {
      await stopMonitorRef.current?.();

      let payload: { name: string; data: Uint8Array } | null = null;
      let offset = 0x0;
      if (fwSource === "official") {
        payload = await preloadOfficialBinary();
        offset = selectedEntry?.flashOffset ?? 0x0;
      } else {
        payload = binFile;
      }

      if (!payload) {
        setIsBusy(false);
        return;
      }

      setProgressLabel(`Flashing ${payload.name}...`);
      await flashEsp32Segments(
        port,
        [{ address: offset, data: payload.data, name: payload.name }],
        {
          onLog: appendLog,
          onProgress: (pct, name) => {
            setProgress(pct);
            setProgressLabel(`${name} (${pct}%)`);
          },
        }
      );
      setProgress(100);
      setProgressLabel("Complete");
      setFlashDone(true);
    } catch (err) {
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`ERROR: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const hwStatus: HardwareStatus = isBlocked
    ? "blocked"
    : diag?.severity === "error"
    ? "error"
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
          subtitle="Select the BM1370 hardware you are flashing or restoring"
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
          title="Connect, Verify ASIC &amp; Backup"
          subtitle="Runs a 3-second read-only UART peek and lets you back up stock AxeOS + NVS first"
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

          <div className="backup-bar">
            <span style={{ fontSize: 12, color: "var(--text-secondary)", fontWeight: 600 }}>
              <HardDriveDownload size={14} style={{ verticalAlign: "text-bottom", marginRight: 5 }} />
              Backup Current Flash:
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => runBackup(BACKUP_PRESET_NVS_BOOT)}
              disabled={!port || isBusy}
            >
              64 KiB Boot+NVS
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => runBackup(BACKUP_PRESET_APP_4MB)}
              disabled={!port || isBusy}
            >
              4 MiB Flash
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => runBackup(BACKUP_PRESET_FULL_16MB)}
              disabled={!port || isBusy}
            >
              16 MiB Full
            </button>
          </div>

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
                    : selectedChannel === "stock"
                    ? "Non-BM1370 chip detected; Stock AxeOS restore remains available."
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
          title="Select Firmware &amp; Flash"
          subtitle="Flash rhapd (0x1209:0x6102), bundled bitaxe-raw, or restore Stock AxeOS"
          state={flashDone ? "done" : canFlash ? "active" : "pending"}
        >
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn ${fwSource === "official" ? "active" : ""}`}
              onClick={() => {
                setFwSource("official");
                setUnavailableInfo(null);
              }}
              disabled={isBusy}
            >
              Official Catalog
            </button>
            <button
              type="button"
              className={`segmented-btn ${fwSource === "local" ? "active" : ""}`}
              onClick={() => {
                setFwSource("local");
                setUnavailableInfo(null);
              }}
              disabled={isBusy}
            >
              Custom Local .bin
            </button>
          </div>

          {fwSource === "official" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="grid-3">
                {officialEntries.map((entry) => {
                  const selected = selectedEntry?.id === entry.id;
                  const isCached = cachedOfficial?.entryId === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      className={`select-card ${selected ? "selected" : ""}`}
                      onClick={() => {
                        setSelectedEntryId(entry.id);
                        setUnavailableInfo(null);
                      }}
                      disabled={isBusy}
                    >
                      <div className="row-wrap" style={{ justifyContent: "space-between", gap: 6 }}>
                        <span style={{ fontWeight: 700, fontSize: 13 }}>{entry.label}</span>
                        {entry.recommended && <span className="badge accent">Default</span>}
                      </div>
                      <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 4 }}>
                        {entry.description}
                      </div>
                      <div className="row-wrap" style={{ marginTop: 8, gap: 6 }}>
                        <span className="badge">{entry.version}</span>
                        {entry.sizeBytes && (
                          <span className="badge">{(entry.sizeBytes / 1024).toFixed(0)} KiB</span>
                        )}
                        {entry.sha256 && (
                          <span className="badge success" title={`SHA-256: ${entry.sha256}`}>
                            <ShieldCheck size={11} /> {entry.sha256.slice(0, 8)}…
                          </span>
                        )}
                        {isCached && <span className="badge success">Verified in RAM</span>}
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedEntry && (
                <div className="row-wrap">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={preloadOfficialBinary}
                    disabled={isBusy}
                  >
                    <Download size={14} />
                    {cachedOfficial?.entryId === selectedEntry.id
                      ? "Re-verify Catalog Binary"
                      : "Pre-fetch & Verify Binary"}
                  </button>
                </div>
              )}

              {unavailableInfo && (
                <div className="alert warn">
                  <div>{unavailableInfo.message}</div>
                  <div className="row-wrap" style={{ marginTop: 8 }}>
                    {unavailableInfo.fallbackUrl && (
                      <a
                        href={unavailableInfo.fallbackUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-sm"
                      >
                        Download from Official Releases
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-accent"
                      onClick={() => {
                        setFwSource("local");
                        setUnavailableInfo(null);
                      }}
                    >
                      Switch to Custom Local .bin
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <FileDropzone
              accept=".bin"
              title="Drop merged rhapd, bitaxe-raw, or Stock AxeOS .bin here"
              subtitle="Flashes at offset 0x0"
              fileInfo={binFile ? { name: binFile.name, sizeBytes: binFile.data.length } : null}
              onFile={handleBinFile}
              onClear={() => setBinFile(null)}
              disabled={isBusy || isBlocked}
              errorText={elfError}
              copyCommand={elfCmd}
            />
          )}

          <button
            type="button"
            className="btn btn-accent"
            onClick={startFlash}
            disabled={!canFlash}
          >
            <Zap size={16} />
            {isBusy
              ? progressLabel || `Flashing ${progress}%...`
              : fwSource === "official" && selectedEntry
              ? `Flash ${selectedEntry.label} (${MODEL_CARDS.find((c) => c.id === model)?.name ?? model})`
              : `Flash ${MODEL_CARDS.find((c) => c.id === model)?.name ?? model} Firmware`}
          </button>

          {(isBusy || progress > 0) && (
            <div className="progress-wrap">
              <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                <span>{progressLabel || "Writing firmware..."}</span>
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

          {diag && <DiagnosticCard diagnostic={diag} onDismiss={() => setDiag(null)} />}

          {flashDone && (
            <HandoffCard
              mode={selectedChannel === "stock" ? "network" : "usb-passthrough"}
              ip={selectedChannel === "stock" ? detectedIp ?? undefined : undefined}
              softApUrl={
                selectedChannel === "stock" && !detectedIp ? "192.168.4.1" : undefined
              }
              title={
                selectedChannel === "stock"
                  ? detectedIp
                    ? `Stock AxeOS Online • ${detectedIp}`
                    : "Stock AxeOS Restored — Join Bitaxe SoftAP"
                  : undefined
              }
              subtitle={
                selectedChannel === "stock"
                  ? detectedIp
                    ? "Scan QR or open the stock AxeOS dashboard."
                    : "Join the Bitaxe Wi-Fi AP (192.168.4.1) to reconfigure stock AxeOS."
                  : undefined
              }
            />
          )}
        </StepCard>
      </div>

      <ConsolePanel
        boardName="Bitaxe / NerdQAxe++"
        status={hwStatus}
        statusLabel={
          isBlocked
            ? "BLOCKED"
            : flashDone
            ? "FLASHED"
            : isBusy
            ? "FLASHING"
            : monitorActive
            ? "UART LIVE"
            : port
            ? "CONNECTED"
            : "STANDBY"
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
        serialPort={port}
        serialBusy={isBusy}
        stopMonitorRef={stopMonitorRef}
        onMonitorActiveChange={setMonitorActive}
        onDetectedIp={setDetectedIp}
      />
    </div>
  );
}

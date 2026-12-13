import {
  HardDriveDownload,
  ShieldAlert,
  ShieldCheck,
  Usb,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  translateHardwareError,
  type TranslatedDiagnostic,
} from "../lib/diagnostics/errorTranslator";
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
import { sliceEsp32ImagePreservingNvs } from "../lib/esp32/partitionTable";
import {
  DEFAULT_FIRMWARE_MANIFEST,
  fetchFirmwareBinary,
  FirmwareUnavailableError,
  getEntriesForTarget,
  loadFirmwareManifest,
  refreshLiveNerdQaxeStockEntries,
  SHUFPS_NERDQAXE_REPO_URL,
  SHUFPS_NERDQAXE_WEB_FLASHER_URL,
  type FirmwareChannel,
  type FirmwareManifest,
  type FirmwareManifestEntry,
  type FirmwareTarget,
} from "../lib/firmware/manifest";
import { BootModeGuide } from "./BootModeGuide";
import { CommandDeck } from "./CommandDeck";
import { DiagnosticCard } from "./DiagnosticCard";
import { FileDropzone } from "./FileDropzone";
import { BitaxeSvg, type HardwareStatus } from "./HardwareArt";
import { HandoffCard } from "./HandoffCard";

const CUSTOM_LOCAL_ID = "__custom_local__";

const MODEL_OPTIONS: Array<{
  id: BitaxeHardwareModel;
  target: FirmwareTarget;
  name: string;
  spec: string;
}> = [
  { id: "gamma", target: "bitaxe-gamma", name: "Bitaxe Gamma", spec: "1× BM1370 • Hosted Mode" },
  { id: "nerdqaxe-pp", target: "nerdqaxe-pp", name: "NerdQAxe++", spec: "4× BM1370 • Hosted Mode" },
  { id: "nerdqx", target: "bitaxe-nerdqx", name: "NerdQX", spec: "4× BM1370 • Hosted Mode" },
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

export function BitaxePanel({ onOpenStock }: { onOpenStock?: () => void } = {}) {
  const [model, setModel] = useState<BitaxeHardwareModel>("gamma");
  const [manifest, setManifest] = useState<FirmwareManifest>(DEFAULT_FIRMWARE_MANIFEST);
  const [selection, setSelection] = useState<string>("bitaxe-gamma-rhapd");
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
  const [keepSettings, setKeepSettings] = useState(false);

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
      .then(async (loaded) => {
        if (active) setManifest(loaded);
        const refreshed = await refreshLiveNerdQaxeStockEntries(loaded);
        if (active) setManifest(refreshed);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const target = MODEL_TO_TARGET[model];
  const officialEntries = useMemo(() => getEntriesForTarget(manifest, target), [manifest, target]);
  const isCustomLocal = selection === CUSTOM_LOCAL_ID;

  useEffect(() => {
    if (!isCustomLocal && !officialEntries.some((e) => e.id === selection)) {
      const preferred = officialEntries.find((e) => e.recommended) ?? officialEntries[0];
      if (preferred) setSelection(preferred.id);
      setUnavailableInfo(null);
    }
  }, [isCustomLocal, officialEntries, selection]);

  const selectedEntry: FirmwareManifestEntry | undefined = useMemo(
    () =>
      !isCustomLocal
        ? officialEntries.find((e) => e.id === selection) ?? officialEntries[0]
        : undefined,
    [isCustomLocal, officialEntries, selection]
  );

  const selectedChannel: FirmwareChannel = selectedEntry ? selectedEntry.channel : "rhapd";
  const stockName = model === "gamma" ? "Stock AxeOS" : "Stock ESP-Miner-NerdQAxe+";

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
      setElfCmd(`espflash save-image --chip esp32s3 --merge --skip-padding "${file.name}" "${file.name}.bin"`);
      return;
    }
    setBinFile({ name: file.name, data });
    appendLog(`Loaded ${file.name} (${(data.length / 1024).toFixed(1)} KiB)`);
  };

  const fetchSelectedOfficial = async (): Promise<{ name: string; data: Uint8Array } | null> => {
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
        appendLog(`Firmware unavailable in local mirror: ${err.message}`);
        return null;
      }
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`Firmware fetch failed: ${(err as Error).message}`);
      return null;
    }
  };

  const connectAndPeek = async () => {
    if (isBusy) return;
    if (!navigator.serial) {
      setDiag(
        translateHardwareError(
          new Error("Web Serial is not supported in this browser."),
          "esp32-serial"
        )
      );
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
      appendLog(`Connected ${id.vidHex}:${id.pidHex} (${id.product}). Verifying ASIC (3s)...`);

      setIsBusy(true);
      setProgressLabel("Verifying BM1370 ASIC over UART (3s)...");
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
        appendLog("UART peek returned no ASIC string (quiet or in bootloader).");
      }
    } catch (err) {
      const translated = translateHardwareError(err, "esp32-serial");
      setDiag(translated);
      appendLog(`Connect/peek: ${translated.summary}`);
    } finally {
      setIsBusy(false);
      setProgressLabel("");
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
      setProgressLabel("Backup saved");
    } catch (err) {
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`Backup failed: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const isBlocked = asic !== null && !asic.supported && selectedChannel !== "stock";
  const needsQuietConfirm = peekDone && asic === null && selectedChannel !== "stock";
  const hasFirmware = isCustomLocal ? Boolean(binFile) : Boolean(selectedEntry);
  const canFlash =
    Boolean(port) &&
    peekDone &&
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
      if (!isCustomLocal) {
        payload = await fetchSelectedOfficial();
        offset = selectedEntry?.flashOffset ?? 0x0;
      } else {
        payload = binFile;
      }

      if (!payload) return;

      setProgressLabel(`Flashing ${payload.name}...`);
      const segments =
        keepSettings && offset === 0x0
          ? sliceEsp32ImagePreservingNvs(payload.data, model)
          : [{ address: offset, data: payload.data, name: payload.name }];
      await flashEsp32Segments(
        port,
        segments,
        {
          onLog: appendLog,
          onProgress: (pct, name) => {
            setProgress(pct);
            setProgressLabel(`Flashing ${name} (${pct}%)`);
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

  const activeModelMeta = MODEL_OPTIONS.find((m) => m.id === model) ?? MODEL_OPTIONS[0];

  const hwStatus: HardwareStatus = isBlocked
    ? "blocked"
    : diag?.severity === "error" || elfError
    ? "error"
    : flashDone
    ? "complete"
    : isBusy
    ? "flashing"
    : "idle";

  const statusLabel = isBlocked
    ? "BLOCKED"
    : flashDone
    ? "FLASHED"
    : isBusy
    ? "WORKING"
    : monitorActive
    ? "UART LIVE"
    : peekDone
    ? "VERIFIED"
    : "READY";

  const benchTools = (
    <div className="row-wrap" style={{ justifyContent: "space-between" }}>
      <div className="row-wrap" style={{ gap: 8 }}>
        <span style={{ fontSize: 12, fontFamily: "var(--font-mono)", color: "var(--text-secondary)" }}>
          <HardDriveDownload size={13} style={{ verticalAlign: "text-bottom", marginRight: 5 }} />
          Backup Stock Flash:
        </span>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void runBackup(BACKUP_PRESET_NVS_BOOT)}
          disabled={!port || isBusy}
        >
          64 KiB Config
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void runBackup(BACKUP_PRESET_APP_4MB)}
          disabled={!port || isBusy}
        >
          4 MiB
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void runBackup(BACKUP_PRESET_FULL_16MB)}
          disabled={!port || isBusy}
        >
          16 MiB Full
        </button>
      </div>

      <button type="button" className="btn btn-sm" onClick={() => void connectAndPeek()} disabled={isBusy}>
        <Usb size={13} /> {port ? "Re-scan Board" : "Connect Board"}
      </button>
    </div>
  );

  const benchToolsWithGuide = (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {benchTools}
      <label className="clean-toggle-row" style={{ margin: 0 }}>
        <input
          type="checkbox"
          checked={keepSettings}
          onChange={(e) => setKeepSettings(e.target.checked)}
          disabled={isBusy}
        />
        <span>Keep existing Wi-Fi &amp; pool settings (skip NVS when flashing full 0x0 images)</span>
      </label>
      {onOpenStock && (
        <button type="button" className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={onOpenStock}>
          Looking for Stock AxeOS / Nerd*OS? Open Stock Miners →
        </button>
      )}
      <BootModeGuide mode="esp32" />
    </div>
  );

  return (
    <CommandDeck
      title="Hosted Mode Flash"
      subtitle="Install Hosted Mode USB firmware (rhapd / bitaxe-raw) driven by mujina-minerd on a host PC or Pi."
      operatingMode="hosted"
      boardName={activeModelMeta.name}
      status={hwStatus}
      statusLabel={statusLabel}
      artwork={<BitaxeSvg size={148} status={hwStatus} />}
      specLine={`${activeModelMeta.spec} • Host: mujina-minerd`}
      footerMeta={
        usbId ? (
          <span>
            {usbId.product} ({usbId.vidHex}:{usbId.pidHex})
          </span>
        ) : (
          <span>BM1370 Safety Gate Active</span>
        )
      }
      toolsLabel="Backup & Port"
      toolsContent={benchToolsWithGuide}
      logs={logs}
      onClearLogs={() => setLogs([])}
      serialPort={port}
      serialBusy={isBusy}
      stopMonitorRef={stopMonitorRef}
      onMonitorActiveChange={setMonitorActive}
      onDetectedIp={setDetectedIp}
    >
      {/* 1. Compact Inline Board Pill Selector */}
      <div className="field">
        <label>Board Model</label>
        <div className="segmented" style={{ width: "100%", display: "grid", gridTemplateColumns: "repeat(3, 1fr)" }}>
          {MODEL_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`segmented-btn ${model === opt.id ? "active" : ""}`}
              onClick={() => setModel(opt.id)}
              disabled={isBusy}
            >
              {opt.name}
            </button>
          ))}
        </div>
      </div>

      {/* 2. Clean Single Firmware Select */}
      <div className="field">
        <label htmlFor="bitaxe-fw-select">Firmware</label>
        <select
          id="bitaxe-fw-select"
          value={selection}
          onChange={(e) => {
            setSelection(e.target.value);
            setUnavailableInfo(null);
            setElfError(null);
          }}
          disabled={isBusy}
        >
          {officialEntries.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
              {entry.channel === "bitaxe-raw" ? " (Bundled)" : ""}
              {entry.recommended ? " — Recommended" : ""}
            </option>
          ))}
          <option value={CUSTOM_LOCAL_ID}>Custom local .bin file...</option>
        </select>
        {!isCustomLocal && selectedChannel === "stock" && model !== "gamma" && (
          <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 4 }}>
            Official upstream:{" "}
            <a
              href={selectedEntry?.repoUrl ?? SHUFPS_NERDQAXE_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "var(--accent)" }}
            >
              shufps/ESP-Miner-NerdQAxePlus (Pmaxsd)
            </a>{" "}
            •{" "}
            <a
              href={selectedEntry?.webFlasherUrl ?? SHUFPS_NERDQAXE_WEB_FLASHER_URL}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "var(--accent)" }}
            >
              Nerd*axe Web Flasher
            </a>
          </div>
        )}
      </div>

      {isCustomLocal && (
        <FileDropzone
          accept=".bin"
          title={`Drop merged rhapd, bitaxe-raw, or ${stockName} .bin here`}
          subtitle="Flashes at offset 0x0"
          fileInfo={binFile ? { name: binFile.name, sizeBytes: binFile.data.length } : null}
          onFile={(f) => void handleBinFile(f)}
          onClear={() => setBinFile(null)}
          disabled={isBusy || isBlocked}
          errorText={elfError}
          copyCommand={elfCmd}
        />
      )}

      {unavailableInfo && (
        <div className="alert warn">
          <div>{unavailableInfo.message}</div>
          <div className="row-wrap" style={{ marginTop: 6 }}>
            {unavailableInfo.fallbackUrl && (
              <a
                href={unavailableInfo.fallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
              >
                Download Official Release
              </a>
            )}
            {officialEntries.some((e) => e.channel === "bitaxe-raw") && (
              <button
                type="button"
                className="btn btn-sm btn-accent"
                onClick={() => {
                  const bundled = officialEntries.find((e) => e.channel === "bitaxe-raw");
                  if (bundled) setSelection(bundled.id);
                  setUnavailableInfo(null);
                }}
              >
                Use Bundled bitaxe-raw Instead
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setSelection(CUSTOM_LOCAL_ID);
                setUnavailableInfo(null);
              }}
            >
              Upload Local .bin
            </button>
          </div>
        </div>
      )}

      {/* Safety Peek Status Banner (only shown once connected) */}
      {peekDone && asic && (
        <div className={`alert ${isBlocked ? "error" : "info"}`} style={{ padding: "10px 12px" }}>
          <div className="row-wrap" style={{ gap: 8 }}>
            {isBlocked ? <ShieldAlert size={16} /> : <ShieldCheck size={16} />}
            <span>
              <strong>{asic.model} ({asic.chip}):</strong>{" "}
              {asic.supported
                ? "Verified compatible with mujina-minerd."
                : selectedChannel === "stock"
                ? `Non-BM1370 board detected — ${stockName} restore allowed.`
                : `Blocked! mujina-minerd only supports BM1370. Refusing to overwrite ${stockName}.`}
            </span>
          </div>
        </div>
      )}

      {needsQuietConfirm && (
        <label className="checkbox-line">
          <input
            type="checkbox"
            checked={confirmQuiet}
            onChange={(e) => setConfirmQuiet(e.target.checked)}
          />
          Board was quiet during 3s check — I confirm this is a BM1370 board.
        </label>
      )}

      {/* 3. Single Primary Hero CTA (Connect & Verify -> Flash) */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {!port || !peekDone ? (
          <button
            type="button"
            className="btn btn-accent btn-hero"
            onClick={() => void connectAndPeek()}
            disabled={isBusy}
          >
            <Usb size={17} />
            <span>{isBusy ? progressLabel || "Verifying ASIC (3s)..." : "Connect & Verify Board"}</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-accent btn-hero"
              onClick={() => void startFlash()}
              disabled={!canFlash}
            >
              <Zap size={17} />
              <span>
                {isBusy
                  ? progressLabel || `Flashing ${progress}%...`
                  : `Flash ${selectedEntry ? selectedEntry.label : activeModelMeta.name}`}
              </span>
            </button>
            {!isBusy && (
              <div style={{ textAlign: "center" }}>
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={() => void connectAndPeek()}
                >
                  Connected to {usbId?.vidHex}:{usbId?.pidHex} — switch or re-scan board
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {(isBusy || (progress > 0 && progress < 100)) && (
        <div className="progress-wrap">
          <div className="row-wrap" style={{ justifyContent: "space-between" }}>
            <span>{progressLabel || "Working..."}</span>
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
          softApUrl={selectedChannel === "stock" && !detectedIp ? "192.168.4.1" : undefined}
          title={
            selectedChannel === "stock"
              ? detectedIp
                ? `${stockName} Online • ${detectedIp}`
                : `${stockName} Restored — Join Miner Wi-Fi`
              : undefined
          }
          subtitle={
            selectedChannel === "stock"
              ? detectedIp
                ? `Scan QR or open the ${stockName} dashboard.`
                : `Connect to the miner SoftAP (192.168.4.1) to reconfigure ${stockName}.`
              : undefined
          }
        />
      )}
    </CommandDeck>
  );
}

import {
  Eye,
  EyeOff,
  HardDriveDownload,
  RefreshCw,
  Terminal,
  Usb,
  Wifi,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  translateHardwareError,
  type TranslatedDiagnostic,
} from "../lib/diagnostics/errorTranslator";
import { trackEvent } from "../lib/telemetry/counter";
import {
  classifyUsbIdentity,
  detectAsic,
  ESP32_USB_FILTERS,
  isElfBinary,
  type AsicIdentity,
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
  type Esp32Segment,
} from "../lib/esp32/flasher";
import {
  buildMujinaNvsPartition,
  MUJINA_NVS_OFFSET,
  parseMujinaNvsPartition,
  patchMergedImageWithNvs,
  summarizeNvsConfigRedacted,
  type MujinaNvsConfig,
  type MujinaTunerProfile,
  type MujinaUiTheme,
} from "../lib/esp32/nvs";
import {
  DEFAULT_POOL_PRESET,
  matchPoolPresetId,
  POOL_PRESETS,
} from "../lib/esp32/poolPresets";
import {
  DEFAULT_FIRMWARE_MANIFEST,
  fetchFirmwareBinary,
  FirmwareUnavailableError,
  getEntriesForTarget,
  loadFirmwareManifest,
  type FirmwareManifest,
  type FirmwareManifestEntry,
} from "../lib/firmware/manifest";
import { sliceEsp32ImagePreservingNvs } from "../lib/esp32/partitionTable";
import { BootModeGuide } from "./BootModeGuide";
import { CommandDeck } from "./CommandDeck";
import { DiagnosticCard } from "./DiagnosticCard";
import { FileDropzone } from "./FileDropzone";
import { NerdQxSvg, type HardwareStatus } from "./HardwareArt";
import { HandoffCard } from "./HandoffCard";

const CUSTOM_LOCAL_ID = "__custom_local__";
const MULTI_SEG_ID = "__multi_segment__";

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

export function NerdQxPanel({
  onOpenStock,
  includePrereleases = false,
}: {
  onOpenStock?: () => void;
  includePrereleases?: boolean;
} = {}) {
  const [manifest, setManifest] = useState<FirmwareManifest>(DEFAULT_FIRMWARE_MANIFEST);
  const [selection, setSelection] = useState<string>("nerdqx-mujina-esp32");
  const [cachedOfficial, setCachedOfficial] = useState<{
    entryId: string;
    name: string;
    data: Uint8Array;
  } | null>(null);
  const [unavailableInfo, setUnavailableInfo] = useState<{
    message: string;
    fallbackUrl?: string;
  } | null>(null);

  const [mergedFile, setMergedFile] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [bootloaderFile, setBootloaderFile] = useState<{ name: string; data: Uint8Array } | null>(
    null
  );
  const [partTableFile, setPartTableFile] = useState<{ name: string; data: Uint8Array } | null>(
    null
  );
  const [appFile, setAppFile] = useState<{ name: string; data: Uint8Array } | null>(null);

  const [port, setPort] = useState<SerialPort | null>(null);
  const [usbId, setUsbId] = useState<UsbIdentity | null>(null);
  const [peekText, setPeekText] = useState<string>("");
  const [asic, setAsic] = useState<AsicIdentity | null>(null);
  const [eraseAll, setEraseAll] = useState(false);
  const [keepSettings, setKeepSettings] = useState(false);

  // Optional USB Wi-Fi & Stratum seeding (collapsed to 1 toggle row by default)
  const [seedNvs, setSeedNvs] = useState(false);
  const [showExtraNvs, setShowExtraNvs] = useState(false);
  const [wifiSsid, setWifiSsid] = useState("");
  const [wifiPass, setWifiPass] = useState("");
  const [showWifiPass, setShowWifiPass] = useState(false);
  const [poolHost, setPoolHost] = useState<string>(DEFAULT_POOL_PRESET.host);
  const [poolPort, setPoolPort] = useState<string>(String(DEFAULT_POOL_PRESET.port));
  const [poolUser, setPoolUser] = useState("");
  const [poolPass, setPoolPass] = useState("x");
  const [tunerProfile, setTunerProfile] = useState<MujinaTunerProfile>("efficient");
  const [uiTheme, setUiTheme] = useState<MujinaUiTheme>("cyberpunk");
  const [importedNvs, setImportedNvs] = useState<Partial<MujinaNvsConfig> | null>(null);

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
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const officialEntries = useMemo(
    () =>
      getEntriesForTarget(manifest, "nerdqx", { includePrereleases }).filter(
        (e) => e.channel !== "stock"
      ),
    [manifest, includePrereleases]
  );
  const isCustomLocal = selection === CUSTOM_LOCAL_ID;
  const isMultiSeg = selection === MULTI_SEG_ID;

  useEffect(() => {
    if (!isCustomLocal && !isMultiSeg && !officialEntries.some((e) => e.id === selection)) {
      const preferred = officialEntries.find((e) => e.recommended) ?? officialEntries[0];
      if (preferred) setSelection(preferred.id);
      setUnavailableInfo(null);
    }
  }, [isCustomLocal, isMultiSeg, officialEntries, selection]);
  const selectedEntry: FirmwareManifestEntry | undefined = useMemo(
    () =>
      !isCustomLocal && !isMultiSeg
        ? officialEntries.find((e) => e.id === selection) ?? officialEntries[0]
        : undefined,
    [isCustomLocal, isMultiSeg, officialEntries, selection]
  );
  const isStockChannel = selectedEntry?.channel === "stock";

  const appendLog = (line: string) => {
    setLogs((prev) => [...prev.slice(-200), `[${new Date().toLocaleTimeString()}] ${line}`]);
  };

  const handleBinFile = async (
    file: File,
    setter: (val: { name: string; data: Uint8Array } | null) => void
  ) => {
    setElfError(null);
    setElfCmd(null);
    setDiag(null);
    const data = new Uint8Array(await file.arrayBuffer());
    if (isElfBinary(data)) {
      setter(null);
      setElfError(`"${file.name}" is a raw ELF binary. Convert it to a merged .bin first:`);
      setElfCmd(
        `espflash save-image --chip esp32s3 --merge --skip-padding --partition-table partitions.csv --flash-size 16mb "${file.name}" mujina-nerdqx-merged.bin`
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

  const buildNvsConfigFromForm = (): MujinaNvsConfig => {
    const cfg: MujinaNvsConfig = { tunerProfile, uiTheme };
    if (wifiSsid.trim()) cfg.wifiSsid = wifiSsid.trim();
    if (wifiPass.length > 0) cfg.wifiPass = wifiPass;
    if (poolHost.trim()) cfg.poolHost = poolHost.trim();
    const parsedPort = Number.parseInt(poolPort, 10);
    if (Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535) {
      cfg.poolPort = parsedPort;
    }
    if (poolUser.trim()) cfg.poolUser = poolUser.trim();
    if (poolPass.length > 0) cfg.poolPass = poolPass;
    return cfg;
  };

  const fetchSelectedOfficial = async (): Promise<{ name: string; data: Uint8Array } | null> => {
    if (!selectedEntry) return null;
    if (cachedOfficial && cachedOfficial.entryId === selectedEntry.id) {
      return { name: cachedOfficial.name, data: cachedOfficial.data };
    }

    setUnavailableInfo(null);
    setDiag(null);
    setProgress(0);
    setProgressLabel(`Fetching ${selectedEntry.label}...`);
    appendLog(`Fetching ${selectedEntry.label} (${selectedEntry.version})...`);

    try {
      const bytes = await fetchFirmwareBinary(selectedEntry, (pct) => {
        setProgress(pct);
        setProgressLabel(`Downloading ${selectedEntry.label} (${pct}%)`);
      });
      trackEvent("firmware_download", {
        target: "nerdqx",
        version: isStockChannel ? "stock" : selectedEntry.version ?? "embedded",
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
        appendLog(`Cloud image unavailable: ${err.message}`);
        return null;
      }
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`Firmware fetch failed: ${(err as Error).message}`);
      return null;
    }
  };

  const requestEspPort = async (): Promise<SerialPort | null> => {
    if (!navigator.serial) {
      setDiag(
        translateHardwareError(
          new Error("Web Serial is not supported in this browser."),
          "esp32-serial"
        )
      );
      return null;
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
      appendLog(`Connected USB port ${id.vidHex}:${id.pidHex} (${id.product})`);
      return selected;
    } catch (err) {
      const translated = translateHardwareError(err, "esp32-serial");
      setDiag(translated);
      appendLog(`Port selection: ${translated.summary}`);
      return null;
    }
  };

  const hasFirmware = isCustomLocal
    ? Boolean(mergedFile)
    : isMultiSeg
    ? Boolean(bootloaderFile && partTableFile && appFile)
    : Boolean(selectedEntry);

  const canStartPrimary = hasFirmware && !isBusy;

  const handlePrimaryConnectAndFlash = async () => {
    if (!canStartPrimary) return;

    // 1) Resolve firmware first if official, so if a mirror isn't available yet we inform immediately
    setIsBusy(true);
    setFlashDone(false);
    setDetectedIp(null);
    setDiag(null);
    setProgress(0);

    try {
      await stopMonitorRef.current?.();

      let segments: Esp32Segment[];
      if (!isCustomLocal && !isMultiSeg) {
        const fetched = await fetchSelectedOfficial();
        if (!fetched) {
          return;
        }
        segments = [
          {
            address: selectedEntry?.flashOffset ?? 0x0,
            data: fetched.data,
            name: fetched.name,
          },
        ];
      } else if (isCustomLocal && mergedFile) {
        segments = [{ address: 0x0, data: mergedFile.data, name: mergedFile.name }];
      } else {
        segments = [
          { address: 0x0, data: bootloaderFile!.data, name: "bootloader" },
          { address: 0x8000, data: partTableFile!.data, name: "partition-table" },
          { address: 0x10000, data: appFile!.data, name: "mujina-esp32" },
        ];
      }

      // 2) Prompt for USB port right inside the click flow if not connected yet
      let targetPort = port;
      if (!targetPort) {
        targetPort = await requestEspPort();
        if (!targetPort) {
          return;
        }
      }

      // 3) Optionally keep existing NVS or splice NVS Wi-Fi & Stratum Pool config at 0x9000
      if (keepSettings && !seedNvs && !eraseAll && segments.length === 1 && segments[0].address === 0x0) {
        segments = sliceEsp32ImagePreservingNvs(segments[0].data, "nerdqx");
      } else if (!isStockChannel && seedNvs) {
        const nvsCfg = buildNvsConfigFromForm();
        const nvsBytes = buildMujinaNvsPartition(nvsCfg);
        appendLog(`Seeding NVS (0x9000): ${summarizeNvsConfigRedacted(nvsCfg)}`);

        if (
          segments.length === 1 &&
          segments[0].address === 0x0 &&
          segments[0].data.length >= MUJINA_NVS_OFFSET + nvsBytes.length
        ) {
          segments = [
            {
              ...segments[0],
              data: patchMergedImageWithNvs(segments[0].data, nvsBytes, MUJINA_NVS_OFFSET),
            },
          ];
        } else {
          segments = [
            ...segments,
            { address: MUJINA_NVS_OFFSET, data: nvsBytes, name: "mujina-nvs" },
          ];
        }
      }

      await flashEsp32Segments(targetPort, segments, {
        flashSize: "16MB",
        eraseAll,
        onLog: appendLog,
        onProgress: (pct, name) => {
          setProgress(pct);
          setProgressLabel(`Flashing ${name} (${pct}%)`);
        },
      });
      setProgress(100);
      setProgressLabel("Complete");
      setFlashDone(true);
      trackEvent("flash_complete", {
        target: "nerdqx",
        version: isCustomLocal
          ? "custom"
          : isStockChannel
          ? "stock"
          : selectedEntry?.version ?? "embedded",
      });
    } catch (err) {
      const translated = translateHardwareError(err, "esp32-serial");
      setDiag(translated);
      trackEvent("flash_error", {
        target: "nerdqx",
        version: isCustomLocal
          ? "custom"
          : isStockChannel
          ? "stock"
          : selectedEntry?.version ?? "embedded",
        reason: translated.code,
      });
      appendLog(`ERROR: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const quickWriteNvsOnly = async () => {
    if (isBusy || (!wifiSsid.trim() && !poolUser.trim())) return;
    let targetPort = port;
    if (!targetPort) {
      targetPort = await requestEspPort();
      if (!targetPort) return;
    }

    setIsBusy(true);
    setDiag(null);
    setProgress(0);
    setProgressLabel("Writing Wi-Fi & Pool NVS...");
    try {
      await stopMonitorRef.current?.();
      const nvsCfg = buildNvsConfigFromForm();
      const nvsBytes = buildMujinaNvsPartition(nvsCfg);
      appendLog(`Quick-writing NVS (0x9000): ${summarizeNvsConfigRedacted(nvsCfg)}`);

      await flashEsp32Segments(
        targetPort,
        [{ address: MUJINA_NVS_OFFSET, data: nvsBytes, name: "mujina-nvs" }],
        {
          flashSize: "16MB",
          eraseAll: false,
          onLog: appendLog,
          onProgress: (pct) => {
            setProgress(pct);
            setProgressLabel(`Writing NVS (${pct}%)`);
          },
        }
      );
      setProgress(100);
      setProgressLabel("Wi-Fi & Pool saved");
      setFlashDone(true);
    } catch (err) {
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`NVS quick-write failed: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const runBackup = async (preset: BackupEsp32Preset) => {
    if (isBusy) return;
    let targetPort = port;
    if (!targetPort) {
      targetPort = await requestEspPort();
      if (!targetPort) return;
    }

    setIsBusy(true);
    setDiag(null);
    setProgress(0);
    setProgressLabel(`Backing up ${preset.label}...`);
    try {
      await stopMonitorRef.current?.();
      const { data } = await backupEsp32Flash(targetPort, preset.address, preset.size, {
        onLog: appendLog,
        onProgress: (pct) => {
          setProgress(pct);
          setProgressLabel(`Reading ${preset.label} (${pct}%)`);
        },
      });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const filename = `nerdqx-backup-${(preset.size / 1024).toFixed(0)}k-${stamp}.bin`;
      triggerBlobDownload(data, filename);
      appendLog(`Saved backup ${filename}`);

      if (data.length >= MUJINA_NVS_OFFSET + 0x6000) {
        try {
          const parsed = parseMujinaNvsPartition(
            data.subarray(MUJINA_NVS_OFFSET, MUJINA_NVS_OFFSET + 0x6000)
          );
          if (parsed.wifiSsid || parsed.poolUser || parsed.poolHost) {
            setImportedNvs(parsed);
            appendLog(
              `Detected existing Mujina NVS config in backup (${summarizeNvsConfigRedacted(parsed)}).`
            );
          }
        } catch {
          // Ignore non-Mujina or blank NVS partitions
        }
      }
      setProgress(100);
      setProgressLabel("Backup saved");
    } catch (err) {
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`Backup failed: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const runPeek = async () => {
    if (isBusy) return;
    let targetPort = port;
    if (!targetPort) {
      targetPort = await requestEspPort();
      if (!targetPort) return;
    }
    setIsBusy(true);
    setDiag(null);
    appendLog("Peeking UART console for 3 seconds (115200 baud)...");
    try {
      await stopMonitorRef.current?.();
      const text = await peekSerialConsole(targetPort, 3000);
      setPeekText(text);
      const detected = detectAsic(text);
      setAsic(detected);
      appendLog(
        detected
          ? `Console peek detected: ${detected.model} (${detected.chip})`
          : "Console peek finished (no identifiable ASIC string captured)."
      );
    } catch (err) {
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`Console peek failed: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const applyImportedNvs = () => {
    if (!importedNvs) return;
    if (importedNvs.wifiSsid !== undefined) setWifiSsid(importedNvs.wifiSsid);
    if (importedNvs.wifiPass !== undefined) setWifiPass(importedNvs.wifiPass);
    if (importedNvs.poolHost !== undefined) setPoolHost(importedNvs.poolHost);
    if (importedNvs.poolPort !== undefined) setPoolPort(String(importedNvs.poolPort));
    if (importedNvs.poolUser !== undefined) setPoolUser(importedNvs.poolUser);
    if (importedNvs.poolPass !== undefined) setPoolPass(importedNvs.poolPass);
    if (importedNvs.tunerProfile !== undefined) setTunerProfile(importedNvs.tunerProfile);
    if (importedNvs.uiTheme !== undefined) setUiTheme(importedNvs.uiTheme);
    setSeedNvs(true);
    setImportedNvs(null);
    appendLog("Imported NVS configuration from flash backup.");
  };

  const hwStatus: HardwareStatus =
    diag?.severity === "error" || elfError
      ? "error"
      : flashDone
      ? "complete"
      : isBusy
      ? "flashing"
      : "idle";

  const statusLabel = flashDone
    ? "FLASHED"
    : isBusy
    ? "WORKING"
    : monitorActive
    ? "UART LIVE"
    : port
    ? "CONNECTED"
    : "READY";

  const primaryLabel = isBusy
    ? progressLabel || `Flashing ${progress}%...`
    : port
    ? `Flash ${selectedEntry ? selectedEntry.label : "NerdQX Firmware"}`
    : `Connect & Flash ${
        selectedEntry?.channel === "stock" ? "Stock ESP-Miner-NerdQAxe+" : "NerdQX"
      }`;

  const benchTools = (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <div className="row-wrap" style={{ gap: 8 }}>
          <span style={{ fontSize: 12, fontFamily: "var(--font-mono)", color: "var(--text-secondary)" }}>
            <HardDriveDownload size={13} style={{ verticalAlign: "text-bottom", marginRight: 5 }} />
            Backup Flash:
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void runBackup(BACKUP_PRESET_NVS_BOOT)}
            disabled={isBusy}
          >
            64 KiB Config
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void runBackup(BACKUP_PRESET_APP_4MB)}
            disabled={isBusy}
          >
            4 MiB
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void runBackup(BACKUP_PRESET_FULL_16MB)}
            disabled={isBusy}
          >
            16 MiB Full
          </button>
        </div>

        <div className="row-wrap" style={{ gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={() => void requestEspPort()} disabled={isBusy}>
            <Usb size={13} /> {port ? "Change Port" : "Select Port"}
          </button>
          <button type="button" className="btn btn-sm" onClick={() => void runPeek()} disabled={isBusy}>
            <Terminal size={13} /> 3s UART Peek
          </button>
        </div>
      </div>

      <label className="checkbox-line" style={{ fontSize: 12.5 }}>
        <input
          type="checkbox"
          checked={eraseAll}
          onChange={(e) => {
            setEraseAll(e.target.checked);
            if (e.target.checked) setKeepSettings(false);
          }}
          disabled={isBusy}
        />
        Full chip erase before flashing (wipes saved settings; recommended if switching from stock)
      </label>

      <BootModeGuide mode="esp32" />

      {onOpenStock && (
        <button
          type="button"
          className="btn btn-sm"
          style={{ alignSelf: "flex-start" }}
          onClick={onOpenStock}
        >
          Looking to restore Stock Nerd*OS? Open Stock Miners →
        </button>
      )}

      {peekText && (
        <pre className="terminal-box" style={{ height: 100, margin: 0 }}>
          {peekText}
        </pre>
      )}
    </div>
  );

  return (
    <CommandDeck
      title="Flash NerdQX"
      subtitle="Install ixOS Embedded standalone Rust firmware over USB-C — mines standalone over Wi-Fi with no host PC (Mujina-compatible API)."
      operatingMode="embedded"
      boardName="NerdQX"
      status={hwStatus}
      statusLabel={statusLabel}
      artwork={<NerdQxSvg size={148} status={hwStatus} />}
      specLine="ESP32-S3R8 • 16 MB Flash • 4× BM1370"
      footerMeta={
        usbId ? (
          <span>
            {usbId.product} ({usbId.vidHex}:{usbId.pidHex})
            {asic ? ` • ${asic.chip}` : ""}
          </span>
        ) : (
          <span>USB-C Web Serial</span>
        )
      }
      toolsLabel="Backup & Advanced"
      toolsContent={benchTools}
      logs={logs}
      onClearLogs={() => setLogs([])}
      serialPort={port}
      serialBusy={isBusy}
      stopMonitorRef={stopMonitorRef}
      onMonitorActiveChange={setMonitorActive}
      onDetectedIp={setDetectedIp}
    >
      {/* 1. Clean Single Firmware Dropdown */}
      <div className="field">
        <label htmlFor="nerdqx-fw-select">Firmware</label>
        <select
          id="nerdqx-fw-select"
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
              {entry.label} ({entry.version}){entry.prerelease ? " (Beta)" : ""}{entry.recommended ? " — Recommended" : ""}
            </option>
          ))}
          <option value={CUSTOM_LOCAL_ID}>Custom local .bin file...</option>
          <option value={MULTI_SEG_ID}>Advanced multi-segment (0x0 / 0x8000 / 0x10000)...</option>
        </select>
      </div>

      {/* Progressive Disclosure: File upload ONLY appears when Custom Local or Multi-Segment is picked */}
      {isCustomLocal && (
        <FileDropzone
          accept=".bin"
          title="Drop merged .bin image here or click to browse"
          subtitle="Flashes at offset 0x0 (16 MB ESP32-S3)"
          fileInfo={mergedFile ? { name: mergedFile.name, sizeBytes: mergedFile.data.length } : null}
          onFile={(f) => void handleBinFile(f, setMergedFile)}
          onClear={() => setMergedFile(null)}
          disabled={isBusy}
          errorText={elfError}
          copyCommand={elfCmd}
        />
      )}

      {isMultiSeg && (
        <div className="grid-3">
          <div className="field">
            <label>Bootloader (0x0)</label>
            <input type="file" accept=".bin" onChange={(e) => void readMultiFile(e, setBootloaderFile)} />
          </div>
          <div className="field">
            <label>Partitions (0x8000)</label>
            <input type="file" accept=".bin" onChange={(e) => void readMultiFile(e, setPartTableFile)} />
          </div>
          <div className="field">
            <label>App (0x10000)</label>
            <input type="file" accept=".bin" onChange={(e) => void readMultiFile(e, setAppFile)} />
          </div>
        </div>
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
                Download from Official Releases
              </a>
            )}
            <button
              type="button"
              className="btn btn-sm btn-accent"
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

      {importedNvs && (
        <div className="alert info">
          <div className="row-wrap" style={{ justifyContent: "space-between", gap: 8 }}>
            <span>Found saved Wi-Fi / Pool config in flash backup.</span>
            <button type="button" className="btn btn-sm btn-accent" onClick={applyImportedNvs}>
              Restore Saved Config
            </button>
          </div>
        </div>
      )}

      {/* 2. Optional 1-Line Toggle for USB Wi-Fi & Stratum Pool Seeding */}
      {!isStockChannel && (
        <div>
          <label className="clean-toggle-row">
            <span className="row-wrap" style={{ gap: 8, fontSize: 13.5, fontWeight: 500 }}>
              <Wifi size={15} color="var(--accent)" />
              <span>Pre-configure Wi-Fi &amp; Stratum Pool over USB</span>
            </span>
            <input
              type="checkbox"
              checked={seedNvs}
              onChange={(e) => {
                setSeedNvs(e.target.checked);
                if (e.target.checked) setKeepSettings(false);
              }}
              disabled={isBusy}
            />
          </label>

          {!seedNvs && !eraseAll && (
            <label className="clean-toggle-row" style={{ marginTop: 8 }}>
              <span style={{ fontSize: 13 }}>
                Keep existing Wi-Fi &amp; pool settings (skip NVS partition)
              </span>
              <input
                type="checkbox"
                checked={keepSettings}
                onChange={(e) => {
                  setKeepSettings(e.target.checked);
                  if (e.target.checked) setSeedNvs(false);
                }}
                disabled={isBusy}
              />
            </label>
          )}

          {seedNvs && (
            <div className="clean-toggle-panel" style={{ marginTop: 8 }}>
              <div className="grid-2">
                <div className="field">
                  <label>2.4 GHz Wi-Fi SSID</label>
                  <input
                    type="text"
                    value={wifiSsid}
                    onChange={(e) => setWifiSsid(e.target.value)}
                    placeholder="MyHomeWiFi"
                    maxLength={32}
                    disabled={isBusy}
                  />
                </div>
                <div className="field">
                  <label>Wi-Fi Password</label>
                  <div className="row-wrap" style={{ flexWrap: "nowrap", gap: 6 }}>
                    <input
                      type={showWifiPass ? "text" : "password"}
                      value={wifiPass}
                      onChange={(e) => setWifiPass(e.target.value)}
                      placeholder="••••••••"
                      maxLength={64}
                      disabled={isBusy}
                      style={{ flex: 1, minWidth: 0 }}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setShowWifiPass((v) => !v)}
                      aria-label={showWifiPass ? "Hide Wi-Fi password" : "Show Wi-Fi password"}
                    >
                      {showWifiPass ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="field">
                <label htmlFor="nerdqx-pool-preset">Pool Preset</label>
                <select
                  id="nerdqx-pool-preset"
                  className="select"
                  aria-label="Pool Preset"
                  value={matchPoolPresetId(poolHost, poolPort)}
                  onChange={(e) => {
                    const preset = POOL_PRESETS.find((p) => p.id === e.target.value);
                    if (preset) {
                      setPoolHost(preset.host);
                      setPoolPort(String(preset.port));
                    }
                  }}
                  disabled={isBusy}
                >
                  {POOL_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.host}:{p.port})
                    </option>
                  ))}
                  <option value="custom">Custom Pool...</option>
                </select>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label>Pool Host &amp; Port</label>
                  <div className="row-wrap" style={{ flexWrap: "nowrap", gap: 6 }}>
                    <input
                      type="text"
                      value={poolHost}
                      onChange={(e) => setPoolHost(e.target.value)}
                      placeholder="ixtech-pool.xyz"
                      disabled={isBusy}
                      style={{ flex: 1.6, minWidth: 0 }}
                    />
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={poolPort}
                      onChange={(e) => setPoolPort(e.target.value)}
                      placeholder="3456"
                      disabled={isBusy}
                      style={{ flex: 0.8, minWidth: 74 }}
                    />
                  </div>
                </div>
                <div className="field">
                  <label>BTC Address / Worker</label>
                  <input
                    type="text"
                    value={poolUser}
                    onChange={(e) => setPoolUser(e.target.value)}
                    placeholder="bc1q...worker1"
                    disabled={isBusy}
                  />
                </div>
              </div>

              {showExtraNvs && (
                <div className="grid-3">
                  <div className="field">
                    <label>Pool Password</label>
                    <input
                      type="text"
                      value={poolPass}
                      onChange={(e) => setPoolPass(e.target.value)}
                      placeholder="x"
                      disabled={isBusy}
                    />
                  </div>
                  <div className="field">
                    <label>Tuner Profile</label>
                    <select
                      value={tunerProfile}
                      onChange={(e) => setTunerProfile(e.target.value as MujinaTunerProfile)}
                      disabled={isBusy}
                    >
                      <option value="efficient">Efficient</option>
                      <option value="balanced">Balanced</option>
                      <option value="quiet">Quiet</option>
                      <option value="max_hash">Max Hash</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Theme</label>
                    <select
                      value={uiTheme}
                      onChange={(e) => setUiTheme(e.target.value as MujinaUiTheme)}
                      disabled={isBusy}
                    >
                      <option value="cyberpunk">Cyberpunk</option>
                      <option value="dune">Dune</option>
                      <option value="minimal">Minimal</option>
                      <option value="parasite">Parasite</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={() => setShowExtraNvs((s) => !s)}
                >
                  {showExtraNvs ? "Hide profile & theme options" : "Profile, theme & pool password"}
                </button>

                {(wifiSsid.trim() || poolUser.trim()) && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void quickWriteNvsOnly()}
                    disabled={isBusy}
                    title="Update only Wi-Fi & Pool settings at 0x9000 in ~2 seconds"
                  >
                    <RefreshCw size={13} />
                    Update Config Only (2s)
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. Single Primary Hero CTA */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <button
          type="button"
          className="btn btn-accent btn-hero"
          onClick={() => void handlePrimaryConnectAndFlash()}
          disabled={!canStartPrimary}
        >
          <Zap size={17} />
          <span>{primaryLabel}</span>
        </button>

        {port && !isBusy && (
          <div style={{ textAlign: "center" }}>
            <button
              type="button"
              className="text-link-btn"
              onClick={() => void requestEspPort()}
            >
              Connected to {usbId?.vidHex}:{usbId?.pidHex} — switch USB port
            </button>
          </div>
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
          mode="network"
          ip={detectedIp ?? undefined}
          softApUrl={
            !detectedIp
              ? isStockChannel
                ? "192.168.4.1"
                : !(seedNvs && wifiSsid.trim()) && !keepSettings
                ? "192.168.71.1"
                : undefined
              : undefined
          }
          title={
            detectedIp
              ? `NerdQX Online • ${detectedIp}`
              : isStockChannel
              ? "Stock ESP-Miner-NerdQAxe+ Restored"
              : seedNvs && wifiSsid.trim()
              ? `NerdQX Flashed & Wi-Fi Configured ("${wifiSsid.trim()}")`
              : "NerdQX Flashed — Join ixOS-NerdQX Wi-Fi"
          }
          subtitle={
            detectedIp
              ? "Scan QR or open the onboard dashboard."
              : isStockChannel
              ? "Join the NerdQX SoftAP (192.168.4.1) or check your router DHCP list to open ESP-Miner-NerdQAxe+."
              : seedNvs && wifiSsid.trim()
              ? "Open Console & Live UART below to watch DHCP IP assignment, or check your router."
              : "Connect to Wi-Fi 'ixOS-NerdQX' (or 'Mujina-NerdQX' on v5.x) or scan QR on the miner LCD to open http://192.168.71.1."
          }
        />
      )}
    </CommandDeck>
  );
}

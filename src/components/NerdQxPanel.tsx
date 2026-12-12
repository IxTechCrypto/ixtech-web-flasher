import {
  Download,
  Eye,
  EyeOff,
  HardDriveDownload,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Usb,
  Wifi,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { translateHardwareError, type TranslatedDiagnostic } from "../lib/diagnostics/errorTranslator";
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
  DEFAULT_FIRMWARE_MANIFEST,
  fetchFirmwareBinary,
  FirmwareUnavailableError,
  getEntriesForTarget,
  loadFirmwareManifest,
  type FirmwareManifest,
  type FirmwareManifestEntry,
} from "../lib/firmware/manifest";
import { ConsolePanel } from "./ConsolePanel";
import { DiagnosticCard } from "./DiagnosticCard";
import { FileDropzone } from "./FileDropzone";
import { NerdQxSvg, type HardwareStatus } from "./HardwareArt";
import { HandoffCard } from "./HandoffCard";
import { StepCard } from "./StepCard";

type FirmwareMode = "official" | "merged" | "multi";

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

export function NerdQxPanel() {
  const [mode, setMode] = useState<FirmwareMode>("official");
  const [manifest, setManifest] = useState<FirmwareManifest>(DEFAULT_FIRMWARE_MANIFEST);
  const [selectedEntryId, setSelectedEntryId] = useState<string>("nerdqx-mujina-esp32");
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
  const [bootloaderFile, setBootloaderFile] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [partTableFile, setPartTableFile] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [appFile, setAppFile] = useState<{ name: string; data: Uint8Array } | null>(null);

  const [port, setPort] = useState<SerialPort | null>(null);
  const [usbId, setUsbId] = useState<UsbIdentity | null>(null);
  const [peekText, setPeekText] = useState<string>("");
  const [asic, setAsic] = useState<AsicIdentity | null>(null);
  const [eraseAll, setEraseAll] = useState(false);

  // NVS Wi-Fi & Stratum seeding state
  const [seedNvsDuringFlash, setSeedNvsDuringFlash] = useState(false);
  const [wifiSsid, setWifiSsid] = useState("");
  const [wifiPass, setWifiPass] = useState("");
  const [showWifiPass, setShowWifiPass] = useState(false);
  const [poolHost, setPoolHost] = useState("parasite.wtf");
  const [poolPort, setPoolPort] = useState("42069");
  const [poolUser, setPoolUser] = useState("");
  const [poolPass, setPoolPass] = useState("x");
  const [tunerProfile, setTunerProfile] = useState<MujinaTunerProfile>("efficient");
  const [uiTheme, setUiTheme] = useState<MujinaUiTheme>("cyberpunk");
  const [nvsOpen, setNvsOpen] = useState(false);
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
      .catch(() => {
        // Keep DEFAULT_FIRMWARE_MANIFEST on offline/fetch failure
      });
    return () => {
      active = false;
    };
  }, []);

  const officialEntries = useMemo(
    () => getEntriesForTarget(manifest, "nerdqx"),
    [manifest]
  );

  const selectedEntry: FirmwareManifestEntry | undefined = useMemo(
    () => officialEntries.find((e) => e.id === selectedEntryId) ?? officialEntries[0],
    [officialEntries, selectedEntryId]
  );

  const isStockChannel = mode === "official" && selectedEntry?.channel === "stock";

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

  const buildNvsConfigFromForm = (): MujinaNvsConfig => {
    const cfg: MujinaNvsConfig = {
      tunerProfile,
      uiTheme,
    };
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

  const connectPort = async () => {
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
      appendLog(`Selected port ${id.vidHex}:${id.pidHex} (${id.product})`);
    } catch (err) {
      const translated = translateHardwareError(err, "esp32-serial");
      setDiag(translated);
      appendLog(`Port selection: ${translated.summary}`);
    }
  };

  const runPeek = async () => {
    if (!port || isBusy) return;
    setIsBusy(true);
    setDiag(null);
    appendLog("Peeking UART console for 3 seconds (115200 baud)...");
    try {
      await stopMonitorRef.current?.();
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
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`Console peek failed: ${(err as Error).message}`);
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
              `Detected existing Mujina NVS config in backup (${summarizeNvsConfigRedacted(
                parsed
              )}).`
            );
          }
        } catch {
          // Ignore non-Mujina or erased NVS partitions during backup
        }
      }
      setProgress(100);
      setProgressLabel("Backup complete");
    } catch (err) {
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`Backup failed: ${(err as Error).message}`);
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
    setSeedNvsDuringFlash(true);
    setNvsOpen(true);
    appendLog("Imported NVS configuration from flash backup into provisioning form.");
    setImportedNvs(null);
  };

  const hasFirmware =
    mode === "official"
      ? Boolean(selectedEntry)
      : mode === "merged"
      ? Boolean(mergedFile)
      : Boolean(bootloaderFile && partTableFile && appFile);

  const canFlash = Boolean(port) && hasFirmware && !isBusy;
  const canQuickWriteNvs =
    Boolean(port) && !isBusy && (wifiSsid.trim().length > 0 || poolUser.trim().length > 0);

  const startFlash = async () => {
    if (!port || !canFlash) return;
    setIsBusy(true);
    setFlashDone(false);
    setDetectedIp(null);
    setDiag(null);
    setProgress(0);

    try {
      await stopMonitorRef.current?.();

      let segments: Esp32Segment[];
      if (mode === "official") {
        const fetched = await preloadOfficialBinary();
        if (!fetched) {
          setIsBusy(false);
          return;
        }
        segments = [
          {
            address: selectedEntry?.flashOffset ?? 0x0,
            data: fetched.data,
            name: fetched.name,
          },
        ];
      } else if (mode === "merged" && mergedFile) {
        segments = [{ address: 0x0, data: mergedFile.data, name: mergedFile.name }];
      } else {
        segments = [
          { address: 0x0, data: bootloaderFile!.data, name: "bootloader" },
          { address: 0x8000, data: partTableFile!.data, name: "partition-table" },
          { address: 0x10000, data: appFile!.data, name: "mujina-esp32" },
        ];
      }

      if (!isStockChannel && seedNvsDuringFlash) {
        const nvsCfg = buildNvsConfigFromForm();
        const nvsBytes = buildMujinaNvsPartition(nvsCfg);
        appendLog(`Seeding NVS (0x9000): ${summarizeNvsConfigRedacted(nvsCfg)}`);

        if (segments.length === 1 && segments[0].address === 0x0) {
          const primary = segments[0];
          if (primary.data.length >= MUJINA_NVS_OFFSET + nvsBytes.length) {
            segments = [
              {
                ...primary,
                data: patchMergedImageWithNvs(primary.data, nvsBytes, MUJINA_NVS_OFFSET),
              },
            ];
          } else {
            segments = [
              primary,
              { address: MUJINA_NVS_OFFSET, data: nvsBytes, name: "mujina-nvs" },
            ];
          }
        } else {
          segments = [
            ...segments,
            { address: MUJINA_NVS_OFFSET, data: nvsBytes, name: "mujina-nvs" },
          ];
        }
      }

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
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`ERROR: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const quickWriteNvsOnly = async () => {
    if (!port || !canQuickWriteNvs) return;
    setIsBusy(true);
    setDiag(null);
    setProgress(0);
    setProgressLabel("Writing NVS config...");
    try {
      await stopMonitorRef.current?.();
      const nvsCfg = buildNvsConfigFromForm();
      const nvsBytes = buildMujinaNvsPartition(nvsCfg);
      appendLog(`Quick-writing NVS (0x9000): ${summarizeNvsConfigRedacted(nvsCfg)}`);

      await flashEsp32Segments(
        port,
        [{ address: MUJINA_NVS_OFFSET, data: nvsBytes, name: "mujina-nvs" }],
        {
          flashSize: "16MB",
          eraseAll: false,
          onLog: appendLog,
          onProgress: (pct, name) => {
            setProgress(pct);
            setProgressLabel(`${name} (${pct}%)`);
          },
        }
      );
      setProgress(100);
      setProgressLabel("NVS config written");
      setFlashDone(true);
    } catch (err) {
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`NVS quick-write failed: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const hwStatus: HardwareStatus = diag?.severity === "error"
    ? "error"
    : flashDone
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
          title="Choose Firmware &amp; Seed Config"
          subtitle="1-click official release or local .bin, with optional USB-C Wi-Fi &amp; Stratum NVS seeding"
          state={hasFirmware ? "done" : elfError ? "error" : "active"}
          badge={<span className="badge accent">No Host PC Needed</span>}
        >
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn ${mode === "official" ? "active" : ""}`}
              onClick={() => {
                setMode("official");
                setUnavailableInfo(null);
              }}
              disabled={isBusy}
            >
              1-Click Official Release
            </button>
            <button
              type="button"
              className={`segmented-btn ${mode === "merged" ? "active" : ""}`}
              onClick={() => {
                setMode("merged");
                setUnavailableInfo(null);
              }}
              disabled={isBusy}
            >
              Custom Local .bin
            </button>
            <button
              type="button"
              className={`segmented-btn ${mode === "multi" ? "active" : ""}`}
              onClick={() => {
                setMode("multi");
                setUnavailableInfo(null);
              }}
              disabled={isBusy}
            >
              Multi-Segment
            </button>
          </div>

          {mode === "official" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="grid-2">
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
                        <span style={{ fontWeight: 700, fontSize: 13.5 }}>{entry.label}</span>
                        {entry.recommended && <span className="badge accent">Recommended</span>}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 4 }}>
                        {entry.description}
                      </div>
                      <div className="row-wrap" style={{ marginTop: 8, gap: 6 }}>
                        <span className="badge">{entry.version}</span>
                        {entry.sizeBytes && (
                          <span className="badge">
                            {(entry.sizeBytes / (1024 * 1024)).toFixed(2)} MiB
                          </span>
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
                      ? "Re-verify Official Binary"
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
                        setMode("merged");
                        setUnavailableInfo(null);
                      }}
                    >
                      Switch to Custom Local .bin
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {mode === "merged" && (
            <FileDropzone
              accept=".bin"
              title="Drop mujina-nerdqx-merged.bin or stock AxeOS .bin here"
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
          )}

          {mode === "multi" && (
            <div className="grid-3">
              <div className="field">
                <label>Bootloader (0x0)</label>
                <input
                  type="file"
                  accept=".bin"
                  onChange={(e) => readMultiFile(e, setBootloaderFile)}
                />
              </div>
              <div className="field">
                <label>Partition Table (0x8000)</label>
                <input
                  type="file"
                  accept=".bin"
                  onChange={(e) => readMultiFile(e, setPartTableFile)}
                />
              </div>
              <div className="field">
                <label>App Binary (0x10000)</label>
                <input type="file" accept=".bin" onChange={(e) => readMultiFile(e, setAppFile)} />
              </div>
            </div>
          )}

          {!isStockChannel && (
            <details
              className="disclosure"
              open={nvsOpen}
              onToggle={(e) => setNvsOpen((e.currentTarget as HTMLDetailsElement).open)}
            >
              <summary>
                <Wifi size={14} style={{ verticalAlign: "text-bottom", marginRight: 6 }} />
                USB-C Wi-Fi &amp; Stratum Pool Provisioning (Skip SoftAP)
              </summary>
              <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                <label className="checkbox-line">
                  <input
                    type="checkbox"
                    checked={seedNvsDuringFlash}
                    onChange={(e) => setSeedNvsDuringFlash(e.target.checked)}
                    disabled={isBusy}
                  />
                  Seed Wi-Fi &amp; Stratum Pool into NVS (0x9000) during firmware flash
                </label>

                <div className="grid-2">
                  <div className="field">
                    <label>2.4 GHz Wi-Fi SSID</label>
                    <input
                      type="text"
                      value={wifiSsid}
                      onChange={(e) => setWifiSsid(e.target.value)}
                      placeholder="MyMiningWiFi"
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

                <div className="grid-2">
                  <div className="field">
                    <label>Stratum Pool Host</label>
                    <input
                      type="text"
                      value={poolHost}
                      onChange={(e) => setPoolHost(e.target.value)}
                      placeholder="parasite.wtf"
                      disabled={isBusy}
                    />
                  </div>
                  <div className="field">
                    <label>Stratum Pool Port</label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={poolPort}
                      onChange={(e) => setPoolPort(e.target.value)}
                      placeholder="42069"
                      disabled={isBusy}
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label>Pool User (BTC Address.Worker)</label>
                    <input
                      type="text"
                      value={poolUser}
                      onChange={(e) => setPoolUser(e.target.value)}
                      placeholder="bc1q...worker01"
                      disabled={isBusy}
                    />
                  </div>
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
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label>Tuner Profile</label>
                    <select
                      value={tunerProfile}
                      onChange={(e) => setTunerProfile(e.target.value as MujinaTunerProfile)}
                      disabled={isBusy}
                    >
                      <option value="efficient">efficient (Recommended)</option>
                      <option value="quiet">quiet</option>
                      <option value="balanced">balanced</option>
                      <option value="max_hash">max_hash</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>LCD &amp; Dashboard Theme</label>
                    <select
                      value={uiTheme}
                      onChange={(e) => setUiTheme(e.target.value as MujinaUiTheme)}
                      disabled={isBusy}
                    >
                      <option value="cyberpunk">cyberpunk</option>
                      <option value="minimal">minimal</option>
                      <option value="parasite">parasite</option>
                      <option value="dune">dune</option>
                    </select>
                  </div>
                </div>

                <div className="row-wrap">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={quickWriteNvsOnly}
                    disabled={!canQuickWriteNvs}
                    title="Writes only the 24 KiB NVS partition at 0x9000 without reflashing firmware"
                  >
                    <RefreshCw size={14} />
                    Write Wi-Fi &amp; Pool Only (2s USB Quick-Config)
                  </button>
                </div>
              </div>
            </details>
          )}

          <details className="disclosure">
            <summary>Advanced Options (Full Flash Erase)</summary>
            <div style={{ marginTop: 10 }}>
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
          title="Connect &amp; Backup Flash"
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

          {importedNvs && (
            <div className="alert info">
              <div className="row-wrap" style={{ justifyContent: "space-between", gap: 8 }}>
                <span>
                  Found existing NVS config in backup ({summarizeNvsConfigRedacted(importedNvs)}).
                </span>
                <button type="button" className="btn btn-sm btn-accent" onClick={applyImportedNvs}>
                  Import into NVS Form
                </button>
              </div>
            </div>
          )}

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
          subtitle="Write firmware to NerdQX and connect to the onboard dashboard"
          state={flashDone ? "done" : canFlash ? "active" : "pending"}
        >
          <button
            type="button"
            className="btn btn-accent"
            onClick={startFlash}
            disabled={!canFlash}
          >
            <Zap size={16} />
            {isBusy
              ? progressLabel || "Flashing..."
              : mode === "official" && selectedEntry
              ? `Flash ${selectedEntry.label}`
              : "Flash mujina-esp32 to NerdQX"}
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

          {diag && <DiagnosticCard diagnostic={diag} onDismiss={() => setDiag(null)} />}

          {flashDone && (
            <HandoffCard
              mode="network"
              ip={detectedIp ?? undefined}
              softApUrl={!detectedIp && !wifiSsid.trim() ? "192.168.71.1" : undefined}
              title={
                detectedIp
                  ? `NerdQX Online • ${detectedIp}`
                  : wifiSsid.trim()
                  ? `NerdQX Flashed & Wi-Fi Seeded ("${wifiSsid.trim()}")`
                  : "NerdQX Flashed — Join Mujina-NerdQX SoftAP"
              }
              subtitle={
                detectedIp
                  ? "Scan QR or open the onboard Mujina dashboard."
                  : wifiSsid.trim()
                  ? "Open Live UART (115200) on the right to watch DHCP lease assignment, or check your router."
                  : "Join Wi-Fi 'Mujina-NerdQX' or scan QR once connected to open http://192.168.71.1"
              }
            />
          )}
        </StepCard>
      </div>

      <ConsolePanel
        boardName="NerdQX (Standalone)"
        status={hwStatus}
        statusLabel={
          flashDone
            ? "FLASHED"
            : isBusy
            ? "FLASHING"
            : monitorActive
            ? "UART LIVE"
            : port
            ? "CONNECTED"
            : "STANDBY"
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
        serialPort={port}
        serialBusy={isBusy}
        stopMonitorRef={stopMonitorRef}
        onMonitorActiveChange={setMonitorActive}
        onDetectedIp={setDetectedIp}
      />
    </div>
  );
}

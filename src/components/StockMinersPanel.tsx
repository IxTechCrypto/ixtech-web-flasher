import {
  CheckCircle2,
  CloudDownload,
  ExternalLink,
  Eye,
  EyeOff,
  HardDriveDownload,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  translateHardwareError,
  type TranslatedDiagnostic,
} from "../lib/diagnostics/errorTranslator";
import { trackEvent } from "../lib/telemetry/counter";
import {
  classifyUsbIdentity,
  ESP32_USB_FILTERS,
  isElfBinary,
  type UsbIdentity,
} from "../lib/esp32/asic";
import {
  BACKUP_PRESET_APP_4MB,
  BACKUP_PRESET_FULL_16MB,
  BACKUP_PRESET_NVS_BOOT,
  backupEsp32Flash,
  detectConnectedEsp32Board,
  flashEsp32Segments,
  type BackupEsp32Preset,
} from "../lib/esp32/flasher";
import {
  patchMergedStockImageWithNvs,
  summarizeStockNvsConfigRedacted,
  type StockMainNvsConfig,
} from "../lib/esp32/nvs";
import {
  DEFAULT_POOL_PRESET,
  matchPoolPresetId,
  POOL_PRESETS,
} from "../lib/esp32/poolPresets";
import {
  sliceEsp32ImagePreservingNvs,
  validateMergedEsp32Image,
} from "../lib/esp32/partitionTable";
import {
  fetchUpstreamStockReleases,
  findStockModel,
  getModelsForFamily,
  STOCK_FAMILIES,
  verifyLocalFirmwareAgainstUpstream,
  type StockFamilyId,
  type UpstreamReleaseOption,
} from "../lib/firmware/stockCatalog";
import { BootModeGuide } from "./BootModeGuide";
import { CommandDeck } from "./CommandDeck";
import { DiagnosticCard } from "./DiagnosticCard";
import { FileDropzone } from "./FileDropzone";
import { HandoffCard } from "./HandoffCard";
import { StockMinerSvg, type HardwareStatus } from "./HardwareArt";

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

export function StockMinersPanel({
  includePrereleases: controlledPrereleases,
  onIncludePrereleasesChange,
}: {
  includePrereleases?: boolean;
  onIncludePrereleasesChange?: (v: boolean) => void;
} = {}) {
  const [family, setFamily] = useState<StockFamilyId>("bitaxe");
  const familyModels = useMemo(() => getModelsForFamily(family), [family]);
  const [modelId, setModelId] = useState<string>("bitaxe-gamma");
  const [localPrereleases, setLocalPrereleases] = useState(false);
  const includePrereleases = controlledPrereleases ?? localPrereleases;
  const setIncludePrereleases = onIncludePrereleasesChange ?? setLocalPrereleases;

  const [releases, setReleases] = useState<UpstreamReleaseOption[]>([]);
  const [releasesLoading, setReleasesLoading] = useState(false);
  const [selectedTag, setSelectedTag] = useState<string>("");

  const [binFile, setBinFile] = useState<{ name: string; data: Uint8Array } | null>(null);
  const [keepSettings, setKeepSettings] = useState(false);
  const [eraseAll, setEraseAll] = useState(false);

  // Optional non-destructive USB Wi-Fi & Stratum Pool pre-seeding (skip SoftAP)
  const [seedWifiPool, setSeedWifiPool] = useState(false);
  const [wifiSsid, setWifiSsid] = useState("");
  const [wifiPass, setWifiPass] = useState("");
  const [showWifiPass, setShowWifiPass] = useState(false);
  const [poolHost, setPoolHost] = useState<string>(DEFAULT_POOL_PRESET.host);
  const [poolPort, setPoolPort] = useState<string>(String(DEFAULT_POOL_PRESET.port));
  const [poolUser, setPoolUser] = useState("");
  const [hostname, setHostname] = useState("");

  const [port, setPort] = useState<SerialPort | null>(null);
  const [usbId, setUsbId] = useState<UsbIdentity | null>(null);
  const [detectedBoardLabel, setDetectedBoardLabel] = useState<string | null>(null);
  const [detectedChip, setDetectedChip] = useState<string | null>(null);

  const [diag, setDiag] = useState<TranslatedDiagnostic | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");
  const [logs, setLogs] = useState<string[]>([]);
  const [flashDone, setFlashDone] = useState(false);
  const [monitorActive, setMonitorActive] = useState(false);
  const [detectedIp, setDetectedIp] = useState<string | null>(null);
  const stopMonitorRef = useRef<(() => Promise<void>) | null>(null);

  const appendLog = (line: string) => {
    setLogs((prev) => [...prev.slice(-200), `[${new Date().toLocaleTimeString()}] ${line}`]);
  };

  useEffect(() => {
    if (family === "custom") {
      setReleases([]);
      return;
    }
    const models = getModelsForFamily(family);
    if (!models.some((m) => m.id === modelId) && models[0]) {
      setModelId(models[0].id);
    }
  }, [family, modelId]);

  const activeModel = useMemo(
    () => (family === "custom" ? undefined : findStockModel(modelId) ?? familyModels[0]),
    [family, familyModels, modelId]
  );

  useEffect(() => {
    if (!activeModel) return;
    let cancelled = false;
    setReleasesLoading(true);
    fetchUpstreamStockReleases(activeModel, includePrereleases)
      .then((list) => {
        if (cancelled) return;
        setReleases(list);
        if (list.length > 0 && !list.some((r) => r.tag === selectedTag)) {
          setSelectedTag(list[0].tag);
        }
      })
      .finally(() => {
        if (!cancelled) setReleasesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeModel, includePrereleases, selectedTag]);

  const activeRelease = useMemo(
    () => releases.find((r) => r.tag === selectedTag) ?? releases[0] ?? null,
    [releases, selectedTag]
  );

  const verification = useMemo(() => {
    if (!binFile) return null;
    return verifyLocalFirmwareAgainstUpstream(binFile.data, activeRelease);
  }, [binFile, activeRelease]);

  const customValidation = useMemo(() => {
    if (!binFile) return null;
    return validateMergedEsp32Image(binFile.data);
  }, [binFile]);

  const handleBinFile = async (file: File) => {
    setDiag(null);
    setFlashDone(false);
    const data = new Uint8Array(await file.arrayBuffer());
    if (isElfBinary(data)) {
      setBinFile(null);
      setDiag({
        code: "generic",
        severity: "error",
        title: "Raw ELF Binary Selected",
        summary: `"${file.name}" is an unmerged ELF binary.`,
        steps: [
          `Convert it first: espflash save-image --chip esp32s3 --merge --skip-padding "${file.name}" "${file.name}.bin"`,
        ],
        rawMessage: `${file.name} is an ELF binary`,
      });
      return;
    }
    setBinFile({ name: file.name, data });
    appendLog(`Loaded ${file.name} (${(data.length / (1024 * 1024)).toFixed(2)} MiB)`);
  };

  const fetchDirectCorsRelease = async () => {
    if (!activeRelease?.directCorsUrl || isBusy) return;
    setDiag(null);
    setFlashDone(false);
    setIsBusy(true);
    setProgress(15);
    setProgressLabel(`Fetching ${activeRelease.assetName}...`);
    appendLog(`Fetching ${activeRelease.assetName} from official upstream mirror...`);
    try {
      const resp = await fetch(activeRelease.directCorsUrl);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} while fetching ${activeRelease.assetName}.`);
      }
      const data = new Uint8Array(await resp.arrayBuffer());
      setBinFile({ name: activeRelease.assetName, data });
      setProgress(100);
      setProgressLabel("Verified & Ready");
      appendLog(`Downloaded ${activeRelease.assetName} (${(data.length / (1024 * 1024)).toFixed(2)} MiB).`);
      trackEvent("firmware_download", {
        target: "stock",
        version: selectedTag || activeModel?.id || "stock",
      });
    } catch (err) {
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`ERROR: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const connectPort = async (): Promise<SerialPort | null> => {
    if (!navigator.serial) return null;
    const selected = await navigator.serial.requestPort({ filters: ESP32_USB_FILTERS });
    setPort(selected);
    const info = selected.getInfo();
    const id = classifyUsbIdentity(info.usbVendorId, info.usbProductId);
    setUsbId(id);
    appendLog(`Selected USB-C port: ${id.vendor} (${id.vidHex}:${id.pidHex})`);
    return selected;
  };

  const handleDetectBoard = async () => {
    if (isBusy) return;
    setDiag(null);
    setIsBusy(true);
    setProgress(20);
    setProgressLabel("Detecting connected ESP32-S3 board...");
    try {
      if (monitorActive && stopMonitorRef.current) {
        await stopMonitorRef.current();
      }
      const targetPort = port ?? (await connectPort());
      if (!targetPort) return;

      const res = await detectConnectedEsp32Board(targetPort, { onLog: appendLog });
      setDetectedChip(res.chip);
      if (res.board) {
        setDetectedBoardLabel(res.board.label);
        if (
          res.board.family === "bitaxe" ||
          res.board.family === "nerdaxe" ||
          res.board.family === "bitforge"
        ) {
          setFamily(res.board.family);
          setModelId(res.board.suggestedModelId);
        }
      } else {
        setDetectedBoardLabel(`${res.chip} (no NVS metadata)`);
      }
      setProgress(100);
      setProgressLabel("Board Detected");
    } catch (err) {
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`ERROR: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const handleFlash = async () => {
    if (!binFile || isBusy) return;
    setIsBusy(true);
    setDiag(null);
    setFlashDone(false);
    setProgress(0);
    setProgressLabel("Preparing firmware...");

    try {
      if (monitorActive && stopMonitorRef.current) {
        await stopMonitorRef.current();
      }
      const targetPort = port ?? (await connectPort());
      if (!targetPort) return;

      let imageToFlash = binFile.data;
      if (seedWifiPool && !keepSettings && !eraseAll) {
        const cfg: StockMainNvsConfig = {};
        if (wifiSsid.trim()) cfg.wifiSsid = wifiSsid.trim();
        if (wifiPass) cfg.wifiPass = wifiPass;
        if (hostname.trim()) cfg.hostname = hostname.trim();
        if (poolHost.trim()) cfg.stratumUrl = poolHost.trim();
        const parsedPort = Number(poolPort.trim());
        if (Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535) {
          cfg.stratumPort = parsedPort;
        }
        if (poolUser.trim()) cfg.stratumUser = poolUser.trim();

        if (Object.keys(cfg).length > 0) {
          appendLog(`Seeding Stock NVS ("main"): ${summarizeStockNvsConfigRedacted(cfg)}`);
          imageToFlash = patchMergedStockImageWithNvs(binFile.data, cfg);
        }
      }

      const segments =
        keepSettings && !eraseAll
          ? sliceEsp32ImagePreservingNvs(imageToFlash, activeModel?.id ?? "stock")
          : [{ name: binFile.name, address: 0x0, data: imageToFlash }];

      await flashEsp32Segments(targetPort, segments, {
        eraseAll,
        onLog: appendLog,
        onProgress: (pct, segName) => {
          setProgress(pct);
          setProgressLabel(`${segName}: ${pct}%`);
        },
      });

      setFlashDone(true);
      setProgress(100);
      setProgressLabel("Flash Complete");
      trackEvent("flash_complete", {
        target: "stock",
        version: selectedTag || activeModel?.id || "custom",
      });
    } catch (err) {
      const translated = translateHardwareError(err, "esp32-serial");
      setDiag(translated);
      appendLog(`ERROR: ${(err as Error).message}`);
      trackEvent("flash_error", {
        target: "stock",
        version: selectedTag || activeModel?.id || "custom",
        reason: translated.code,
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleBackup = async (preset: BackupEsp32Preset) => {
    if (isBusy) return;
    setIsBusy(true);
    setDiag(null);
    setProgress(0);
    setProgressLabel(`Backing up ${preset.label}...`);
    try {
      if (monitorActive && stopMonitorRef.current) {
        await stopMonitorRef.current();
      }
      const targetPort = port ?? (await connectPort());
      if (!targetPort) return;
      const { data } = await backupEsp32Flash(targetPort, preset.address, preset.size, {
        onLog: appendLog,
        onProgress: (pct) => {
          setProgress(pct);
          setProgressLabel(`Reading flash (${pct}%)`);
        },
      });
      const fname = `stock-esp32-backup-${Date.now()}.bin`;
      triggerBlobDownload(data, fname);
      appendLog(`Saved ${fname} (${data.length} bytes).`);
    } catch (err) {
      setDiag(translateHardwareError(err, "esp32-serial"));
      appendLog(`ERROR: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const hwStatus: HardwareStatus = flashDone
    ? "complete"
    : diag?.severity === "error" || verification?.status === "mismatch"
    ? "error"
    : isBusy
    ? "flashing"
    : "idle";

  const statusLabel = flashDone
    ? "FLASHED"
    : isBusy
    ? "WORKING"
    : verification?.status === "verified-upstream"
    ? "SHA VERIFIED"
    : port
    ? "PORT READY"
    : "READY";

  const benchTools = (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <label className="clean-toggle-row" style={{ margin: 0 }}>
          <span>Include prerelease / beta firmware</span>
          <input
            type="checkbox"
            checked={includePrereleases}
            onChange={(e) => setIncludePrereleases(e.target.checked)}
            disabled={isBusy}
          />
        </label>

        <label className="clean-toggle-row" style={{ margin: 0 }}>
          <span>Full chip erase before flash</span>
          <input
            type="checkbox"
            checked={eraseAll}
            onChange={(e) => {
              setEraseAll(e.target.checked);
              if (e.target.checked) setKeepSettings(false);
            }}
            disabled={isBusy}
          />
        </label>
      </div>

      <div className="row-wrap" style={{ gap: 8 }}>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void handleBackup(BACKUP_PRESET_NVS_BOOT)}
          disabled={isBusy}
        >
          <HardDriveDownload size={13} /> Backup NVS (64 KiB)
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void handleBackup(BACKUP_PRESET_APP_4MB)}
          disabled={isBusy}
        >
          <HardDriveDownload size={13} /> Backup 4 MiB
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void handleBackup(BACKUP_PRESET_FULL_16MB)}
          disabled={isBusy}
        >
          <HardDriveDownload size={13} /> Backup 16 MiB
        </button>
      </div>

      <BootModeGuide mode={family === "nerdnos" ? "nerdnos" : "esp32"} />
    </div>
  );

  return (
    <CommandDeck
      title="Stock Miners"
      subtitle="Flash official Bitaxe, Nerd*axe, BitForge, NerdNOS, or custom ESP32-S3 firmware with local upstream SHA-256 verification."
      operatingMode="embedded"
      boardName={activeModel ? activeModel.name : "Custom ESP32-S3"}
      status={hwStatus}
      statusLabel={statusLabel}
      artwork={<StockMinerSvg size={148} status={hwStatus} />}
      specLine={activeModel ? activeModel.spec : "Merged 0x0 ESP32-S3 Binary • Web Serial"}
      footerMeta={
        <span>
          {detectedBoardLabel
            ? `Detected: ${detectedBoardLabel}`
            : usbId
            ? `${usbId.vendor} (${usbId.vidHex}:${usbId.pidHex})`
            : detectedChip ?? "ESP32-S3 Web Serial"}
        </span>
      }
      toolsContent={benchTools}
      logs={logs}
      onClearLogs={() => setLogs([])}
      serialPort={port}
      serialBusy={isBusy}
      stopMonitorRef={stopMonitorRef}
      onMonitorActiveChange={setMonitorActive}
      onDetectedIp={setDetectedIp}
    >
      {/* 1. Optional Step 1: Connect & Auto-Detect Board */}
      <div className="provenance-strip">
        <div className="row-wrap" style={{ justifyContent: "space-between", gap: 8 }}>
          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            {detectedBoardLabel ? (
              <span style={{ color: "var(--green-bright)" }}>
                <strong>Detected:</strong> {detectedBoardLabel}
                {detectedChip ? ` (${detectedChip})` : ""}
              </span>
            ) : (
              <span>
                <strong style={{ color: "var(--text)" }}>Step 1 (Optional):</strong> Plug in USB-C to auto-detect your board, or choose manually below.
              </span>
            )}
          </div>
          <button
            type="button"
            className={`btn btn-sm ${detectedBoardLabel ? "" : "btn-accent"}`}
            onClick={() => void handleDetectBoard()}
            disabled={isBusy}
          >
            <Radar size={13} />
            {detectedBoardLabel ? "Re-detect" : "Connect & Auto-Detect"}
          </button>
        </div>
      </div>

      {/* 2. Family Segmented Control */}
      <div className="segmented" role="group" aria-label="Stock miner family">
        {STOCK_FAMILIES.map((fam) => (
          <button
            key={fam.id}
            type="button"
            className={`segmented-btn ${family === fam.id ? "active" : ""}`}
            onClick={() => {
              setFamily(fam.id);
              setBinFile(null);
              setFlashDone(false);
              setDiag(null);
            }}
            disabled={isBusy}
          >
            {fam.label}
          </button>
        ))}
      </div>

      {/* 2. Model + Release Version Cascade */}
      {family !== "custom" && activeModel && (
        <div className="field-row">
          <div className="field">
            <label className="field-label" htmlFor="stock-model-select">
              Miner Model
            </label>
            <select
              id="stock-model-select"
              className="select"
              value={activeModel.id}
              onChange={(e) => {
                setModelId(e.target.value);
                setBinFile(null);
                setFlashDone(false);
              }}
              disabled={isBusy}
            >
              {familyModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="stock-version-select">
              Release {releasesLoading ? "(Loading...)" : ""}
            </label>
            <select
              id="stock-version-select"
              className="select"
              value={activeRelease?.tag ?? ""}
              onChange={(e) => {
                setSelectedTag(e.target.value);
                setBinFile(null);
                setFlashDone(false);
              }}
              disabled={isBusy || releases.length === 0}
            >
              {releases.map((r) => (
                <option key={r.tag} value={r.tag}>
                  {r.tag}
                  {r.prerelease ? " (Beta)" : ""}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {activeModel?.note && (
        <div className="alert info" style={{ fontSize: 12, padding: "8px 10px" }}>
          {activeModel.note}
        </div>
      )}

      {/* 3. "Don't Trust, Verify" Upstream Provenance Strip */}
      {family !== "custom" && activeRelease && (
        <div className="provenance-strip">
          <div className="row-wrap" style={{ justifyContent: "space-between", gap: 8 }}>
            <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
              <strong style={{ color: "var(--text)" }}>Don&apos;t Trust, Verify:</strong>{" "}
              <span className="code-inline">{activeRelease.repo}</span> ({activeRelease.tag})
              {activeRelease.sha256 && (
                <span className="code-inline" style={{ marginLeft: 6 }}>
                  sha256:{activeRelease.sha256.slice(0, 12)}…
                </span>
              )}
            </div>
            <div className="row-wrap" style={{ gap: 6 }}>
              {activeRelease.directCorsUrl && (
                <button
                  type="button"
                  className="btn btn-sm btn-accent"
                  onClick={() => void fetchDirectCorsRelease()}
                  disabled={isBusy}
                >
                  <CloudDownload size={13} /> 1-Click Fetch
                </button>
              )}
              <a
                className="btn btn-sm"
                href={activeRelease.githubDownloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  trackEvent("firmware_download", {
                    target: "stock",
                    version: selectedTag || activeModel?.id || "stock",
                  })
                }
              >
                <ExternalLink size={13} /> Download from GitHub
              </a>
            </div>
          </div>
        </div>
      )}

      {/* 4. Local .bin Dropzone + Verification Badge */}
      <FileDropzone
        accept=".bin"
        title={
          family === "custom"
            ? "Drop merged ESP32-S3 .bin (0x0)"
            : `Drop ${activeRelease?.assetName ?? "factory .bin"} to verify & flash`
        }
        subtitle="Verified locally via SHA-256 against the official GitHub release."
        fileInfo={binFile ? { name: binFile.name, sizeBytes: binFile.data.length } : null}
        onFile={(f) => void handleBinFile(f)}
        onClear={() => setBinFile(null)}
        disabled={isBusy}
      />

      {verification && (
        <div
          className={`alert ${
            verification.status === "verified-upstream"
              ? "success"
              : verification.status === "mismatch"
              ? "error"
              : "info"
          }`}
          style={{ padding: "8px 10px", fontSize: 12 }}
        >
          <div className="row-wrap" style={{ gap: 8 }}>
            {verification.status === "verified-upstream" ? (
              <ShieldCheck size={15} />
            ) : verification.status === "mismatch" ? (
              <ShieldAlert size={15} />
            ) : (
              <CheckCircle2 size={15} />
            )}
            <span>
              {verification.status === "verified-upstream"
                ? `Verified against official GitHub Release (${activeRelease?.repo} ${activeRelease?.tag})`
                : verification.status === "mismatch"
                ? `SHA-256 mismatch! Expected ${verification.expectedSha256?.slice(0, 14)}…, got ${verification.sha256.slice(0, 14)}…`
                : `Local SHA-256: ${verification.sha256.slice(0, 16)}…`}
            </span>
          </div>
        </div>
      )}

      {family === "custom" && customValidation && !customValidation.valid && (
        <div className="alert error" style={{ padding: "8px 10px", fontSize: 12 }}>
          {customValidation.reason}
        </div>
      )}

      {/* 5. Keep Existing Settings OR Pre-Configure Wi-Fi & Pool */}
      <label className="clean-toggle-row">
        <span>Keep existing Wi-Fi &amp; pool settings (skip NVS partition)</span>
        <input
          type="checkbox"
          checked={keepSettings}
          onChange={(e) => {
            setKeepSettings(e.target.checked);
            if (e.target.checked) setSeedWifiPool(false);
          }}
          disabled={isBusy || eraseAll || (family === "custom" && customValidation?.nvs === undefined)}
        />
      </label>

      {family !== "nerdnos" && activeModel?.id !== "bitaxe-turbo-touch" && (
        <div>
          <label className="clean-toggle-row">
            <span className="row-wrap" style={{ gap: 8, fontSize: 13 }}>
              <Wifi size={14} color="var(--accent)" />
              <span>Pre-configure Wi-Fi &amp; Stratum Pool over USB (skip SoftAP)</span>
            </span>
            <input
              type="checkbox"
              checked={seedWifiPool}
              onChange={(e) => {
                setSeedWifiPool(e.target.checked);
                if (e.target.checked) {
                  setKeepSettings(false);
                  setEraseAll(false);
                }
              }}
              disabled={isBusy || eraseAll}
            />
          </label>

          {seedWifiPool && (
            <div className="clean-toggle-panel" style={{ marginTop: 8 }}>
              <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginBottom: 8 }}>
                Merges Wi-Fi &amp; pool into the factory NVS partition without erasing board calibration — boots directly onto your Wi-Fi.
              </div>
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
                      maxLength={63}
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

              <div className="field" style={{ marginTop: 8 }}>
                <label htmlFor="stock-pool-preset">Pool Preset</label>
                <select
                  id="stock-pool-preset"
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

              <div className="grid-2" style={{ marginTop: 8 }}>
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

              <div className="field" style={{ marginTop: 8 }}>
                <label>Hostname (Optional)</label>
                <input
                  type="text"
                  value={hostname}
                  onChange={(e) => setHostname(e.target.value)}
                  placeholder="bitaxe"
                  maxLength={32}
                  disabled={isBusy}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {diag && <DiagnosticCard diagnostic={diag} onDismiss={() => setDiag(null)} />}

      {isBusy && (
        <div className="progress-wrap">
          <div className="progress-head">
            <span>{progressLabel}</span>
            <span>{progress}%</span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      {/* 6. Single Hero Action CTA */}
      <button
        type="button"
        className="btn btn-accent btn-hero"
        onClick={() => void handleFlash()}
        disabled={
          isBusy ||
          !binFile ||
          (family === "custom" && customValidation ? !customValidation.valid : false)
        }
      >
        <Zap size={16} />
        {port ? "Flash Stock Firmware" : "Connect USB-C & Flash"}
      </button>

      {flashDone && (
        <HandoffCard
          mode="network"
          primaryLabel="Open Miner Dashboard"
          title={`${activeModel?.name ?? "Stock Miner"} Flashed`}
          subtitle={
            detectedIp
              ? "Scan QR or open the onboard dashboard."
              : seedWifiPool && wifiSsid.trim()
              ? `Configured for Wi-Fi "${wifiSsid.trim()}". Open Live UART to watch DHCP IP assignment or check your router.`
              : "Device is rebooting. Connect to its Wi-Fi SoftAP (http://192.168.4.1) or open Live UART to watch DHCP IP assignment."
          }
          ip={detectedIp ?? undefined}
          softApUrl={
            !detectedIp && !(seedWifiPool && wifiSsid.trim()) && !keepSettings
              ? "192.168.4.1"
              : undefined
          }
        />
      )}
    </CommandDeck>
  );
}

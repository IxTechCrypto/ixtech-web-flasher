import {
  Bluetooth,
  CheckCircle2,
  CloudDownload,
  Download,
  ExternalLink,
  HardDriveDownload,
  ShieldCheck,
  Usb,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  translateHardwareError,
  type TranslatedDiagnostic,
} from "../lib/diagnostics/errorTranslator";
import {
  DEFAULT_FIRMWARE_MANIFEST,
  fetchFirmwareBinary,
  FirmwareUnavailableError,
  getEntriesForTarget,
  loadFirmwareManifest,
  type FirmwareManifest,
} from "../lib/firmware/manifest";
import { Sha256 } from "../lib/crypto";
import { trackEvent } from "../lib/telemetry/counter";
import { inspectKdimg, type KdimgInfo } from "../lib/k230/kdimg";
import {
  CANAAN_STOCK_04C84D3_SHA256,
  CANAAN_STOCK_RECOVERY_URL,
  FALLBACK_NANO3S_RELEASE,
  fetchGithubNano3sReleases,
  type LatestNano3sRelease,
  type Nano3sImageRole,
} from "../lib/k230/knownImages";
import {
  backupNano3sSpiNand,
  bootK230Loader,
  detectK230Stage,
  flashKdimgUboot,
  K230_PID,
  K230_VID,
  NANO3S_SPI_NAND_CAPACITY_BYTES,
  restoreNano3sRawBackup,
  waitForUbootDevice,
} from "../lib/k230/protocol";
import { BootModeGuide } from "./BootModeGuide";
import { CommandDeck } from "./CommandDeck";
import { DiagnosticCard } from "./DiagnosticCard";
import { FileDropzone } from "./FileDropzone";
import { Nano3sSvg, type HardwareStatus } from "./HardwareArt";

interface Props {
  onOpenBle: () => void;
  includePrereleases?: boolean;
  onIncludePrereleasesChange?: (v: boolean) => void;
}

export function Nano3sFlashPanel({
  onOpenBle,
  includePrereleases,
  onIncludePrereleasesChange,
}: Props) {
  const [role, setRole] = useState<Nano3sImageRole>("mujina");
  const [release, setRelease] = useState<LatestNano3sRelease>(FALLBACK_NANO3S_RELEASE);
  const [selectedTag, setSelectedTag] = useState<string>(FALLBACK_NANO3S_RELEASE.tag);
  const [localPrereleases, setLocalPrereleases] = useState(false);
  const showPrereleases = includePrereleases ?? localPrereleases;
  const setShowPrereleases = onIncludePrereleasesChange ?? setLocalPrereleases;
  const [backupSha256, setBackupSha256] = useState<string | null>(null);
  const [manifest, setManifest] = useState<FirmwareManifest>(DEFAULT_FIRMWARE_MANIFEST);
  const manifestEntries = useMemo(
    () =>
      getEntriesForTarget(manifest, "nano3s", {
        includePrereleases: showPrereleases,
      }),
    [manifest, showPrereleases]
  );
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudPct, setCloudPct] = useState(0);
  const [cloudFallback, setCloudFallback] = useState<{
    message: string;
    fallbackUrl?: string;
    expectedSha256?: string;
  } | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [kdimgInfo, setKdimgInfo] = useState<KdimgInfo | null>(null);
  const [rawBackupInfo, setRawBackupInfo] = useState<{ sha256: string; sizeBytes: number } | null>(
    null
  );
  const [verifyPct, setVerifyPct] = useState(0);
  const [verifyErr, setVerifyErr] = useState<string | null>(null);
  const [acceptWarnings, setAcceptWarnings] = useState(false);

  const [isBusy, setIsBusy] = useState(false);
  const [awaitingUbootReconnect, setAwaitingUbootReconnect] = useState(false);
  const [awaitingBackupReconnect, setAwaitingBackupReconnect] = useState(false);
  const [flashPct, setFlashPct] = useState(0);
  const [flashLabel, setFlashLabel] = useState("");
  const [flashDone, setFlashDone] = useState(false);
  const [diag, setDiag] = useState<TranslatedDiagnostic | null>(null);
  const [logs, setLogs] = useState<string[]>([]);

  useEffect(() => {
    fetchGithubNano3sReleases().then((rel) => {
      setRelease(rel);
      setSelectedTag(rel.tag);
    });
    loadFirmwareManifest().then((m) => {
      setManifest(m);
    });
  }, []);

  const appendLog = (line: string) => {
    setLogs((prev) => [...prev.slice(-250), `[${new Date().toLocaleTimeString()}] ${line}`]);
  };

  const handleFile = async (selectedFile: File | null, targetRole = role) => {
    if (!selectedFile) return;
    setFile(selectedFile);
    setKdimgInfo(null);
    setRawBackupInfo(null);
    setVerifyErr(null);
    setAcceptWarnings(false);
    setFlashDone(false);
    setVerifyPct(0);

    if (selectedFile.name.toLowerCase().endsWith(".bin")) {
      if (targetRole !== "stock") {
        setVerifyErr('Raw 256 MiB .bin backups can only be flashed in "Restore Stock" mode.');
        return;
      }
      if (selectedFile.size !== NANO3S_SPI_NAND_CAPACITY_BYTES) {
        setVerifyErr(
          `Expected a full 256 MiB (${NANO3S_SPI_NAND_CAPACITY_BYTES.toLocaleString()} bytes) SPI NAND backup, got ${selectedFile.size.toLocaleString()} bytes.`
        );
        return;
      }

      appendLog(
        `Verifying 256 MiB factory NAND backup ${selectedFile.name} (${selectedFile.size.toLocaleString()} bytes)...`
      );
      try {
        const CHUNK = 4 * 1024 * 1024;
        const hasher = new Sha256();
        let hasNonBlank = false;
        for (let offset = 0; offset < selectedFile.size; offset += CHUNK) {
          const slice = new Uint8Array(
            await selectedFile.slice(offset, Math.min(offset + CHUNK, selectedFile.size)).arrayBuffer()
          );
          hasher.update(slice);
          if (!hasNonBlank) {
            hasNonBlank = slice.some((b) => b !== 0 && b !== 0xff);
          }
          setVerifyPct(Math.round(((offset + slice.length) / selectedFile.size) * 100));
        }
        if (!hasNonBlank) {
          setVerifyErr("Backup file appears completely blank (all 0x00 or 0xFF).");
          return;
        }
        const sha256 = hasher.digestHex();
        setRawBackupInfo({ sha256, sizeBytes: selectedFile.size });
        setVerifyPct(100);
        appendLog(`Verified 256 MiB factory backup • SHA-256: ${sha256.slice(0, 16)}...`);
      } catch (err) {
        setVerifyErr((err as Error).message);
        appendLog(`Backup verification failed: ${(err as Error).message}`);
      }
      return;
    }

    appendLog(
      `Inspecting ${selectedFile.name} (${(selectedFile.size / (1024 * 1024)).toFixed(2)} MiB)...`
    );
    try {
      const info = await inspectKdimg(
        selectedFile,
        selectedFile.name,
        targetRole,
        release.digests,
        setVerifyPct
      );
      setKdimgInfo(info);
      appendLog(
        `Verified ${info.parts.length} partitions • SHA-256: ${info.sha256.slice(0, 16)}...`
      );
    } catch (err) {
      setVerifyErr((err as Error).message);
      appendLog(`Image rejected: ${(err as Error).message}`);
    }
  };

  const onRoleChange = (nextRole: Nano3sImageRole) => {
    setRole(nextRole);
    setCloudFallback(null);
    if (file) {
      if (nextRole === "mujina" && file.name.toLowerCase().endsWith(".bin")) {
        setFile(null);
        setRawBackupInfo(null);
        setKdimgInfo(null);
        setVerifyErr(null);
        return;
      }
      void handleFile(file, nextRole);
    }
  };

  const activeCloudEntry = manifestEntries.find((e) => e.channel === role) ?? null;

  const fetchCloudKdimg = async () => {
    if (!activeCloudEntry || cloudLoading || isBusy) return;
    setCloudLoading(true);
    setCloudPct(0);
    setCloudFallback(null);
    setDiag(null);
    appendLog(`Fetching ${activeCloudEntry.label} from ${activeCloudEntry.url ?? "manifest"}...`);
    try {
      const bytes = await fetchFirmwareBinary(activeCloudEntry, (pct) => setCloudPct(pct));
      trackEvent("firmware_download", {
        target: "nano3s",
        version: role === "stock" ? "stock" : activeCloudEntry.version,
      });
      const urlParts = (activeCloudEntry.url ?? "").split("/");
      const rawName = urlParts[urlParts.length - 1] || `${activeCloudEntry.id}.kdimg`;
      const fileName = rawName.endsWith(".kdimg") ? rawName : `${rawName}.kdimg`;
      const cloudFile = new File([bytes as BlobPart], fileName, {
        type: "application/octet-stream",
      });
      await handleFile(cloudFile, role);
    } catch (err) {
      if (err instanceof FirmwareUnavailableError) {
        const fallbackUrl =
          err.fallbackReleaseUrl ??
          (role === "mujina" ? release.kdimgUrl ?? undefined : CANAAN_STOCK_RECOVERY_URL);
        setCloudFallback({
          message:
            role === "mujina"
              ? `Direct cloud mirror not configured (${err.reason}). Download ${release.tag} .kdimg below and drop it into the box.`
              : `Canaan Stock (04c84d3) mirror unavailable (${err.reason}). See Canaan-Creative/Avalon_Nano3s or drop your 256 MiB .bin backup below.`,
          fallbackUrl,
          expectedSha256: activeCloudEntry.sha256,
        });
        appendLog(`Cloud mirror fallback: ${err.message}`);
      } else {
        const msg = (err as Error).message;
        setVerifyErr(msg);
        appendLog(`Cloud fetch error: ${msg}`);
      }
    } finally {
      setCloudLoading(false);
    }
  };

  const runUbootFlash = async (ubootDevice: USBDevice) => {
    if (!file || (!kdimgInfo && !rawBackupInfo)) return;
    setAwaitingUbootReconnect(false);
    if (role === "stock" && rawBackupInfo) {
      appendLog("K230 U-Boot stage ready. Restoring 256 MiB factory SPI NAND backup...");
      await restoreNano3sRawBackup(ubootDevice, file, {
        expectedSha256: rawBackupInfo.sha256,
        onLog: appendLog,
        onProgress: (pct, label) => {
          setFlashPct(pct);
          setFlashLabel(label);
        },
        verifyAfterWrite: true,
      });
    } else if (kdimgInfo) {
      appendLog("K230 U-Boot stage ready. Starting SPI NAND erase & write...");
      await flashKdimgUboot(
        ubootDevice,
        file,
        kdimgInfo,
        appendLog,
        (pct, partName) => {
          setFlashPct(pct);
          setFlashLabel(`Writing ${partName} (${pct}%)`);
        },
        { verifyAfterWrite: true }
      );
    }
    setFlashPct(100);
    setFlashLabel("Complete");
    setFlashDone(true);
    trackEvent("flash_complete", {
      target: "nano3s",
      version: role === "stock" ? "stock" : selectedTag || "custom",
    });
  };

  const connectAndFlash = async () => {
    if (!navigator.usb || !file || (!kdimgInfo && !rawBackupInfo)) return;
    setIsBusy(true);
    setDiag(null);
    setFlashDone(false);
    setFlashPct(0);
    try {
      const device = await navigator.usb.requestDevice({
        filters: [{ vendorId: K230_VID, productId: K230_PID }],
      });
      if (!device.opened) await device.open();
      if (!device.configuration) await device.selectConfiguration(1);
      const stage = await detectK230Stage(device);
      appendLog(`Connected K230 (29f1:0230) in stage: ${stage}`);

      if (stage === "uboot") {
        await runUbootFlash(device);
        return;
      }

      if (stage !== "brom") {
        throw new Error("K230 did not respond to EP0_GET_CPU_INFO. Re-enter USB burn mode.");
      }

      const loaderResp = await fetch("./loaders/loader_spi_nand.bin");
      if (!loaderResp.ok) {
        throw new Error("Failed to load bundled /loaders/loader_spi_nand.bin.");
      }
      const loaderBytes = new Uint8Array(await loaderResp.arrayBuffer());
      await bootK230Loader(device, loaderBytes, appendLog, (pct) => {
        setFlashPct(Math.round(pct * 0.1));
        setFlashLabel(`Uploading loader (${pct}%)`);
      });

      appendLog("Waiting up to 6s for K230 to re-enumerate in U-Boot stage...");
      const ubootDev = await waitForUbootDevice(6000);
      if (!ubootDev) {
        setAwaitingUbootReconnect(true);
        setFlashLabel('Stage 1 done — click Step 2 above & select "USB download gadget"');
        appendLog('K230 rebooted into U-Boot stage. Click Step 2 and select "USB download gadget" in Chrome.');
        return;
      }
      await runUbootFlash(ubootDev);
    } catch (err) {
      const translated = translateHardwareError(err, "k230-webusb");
      setDiag(translated);
      appendLog(`ERROR: ${(err as Error).message}`);
      trackEvent("flash_error", {
        target: "nano3s",
        version: role === "stock" ? "stock" : selectedTag || "custom",
        reason: translated.code,
      });
    } finally {
      setIsBusy(false);
    }
  };

  const reconnectUbootAndFlash = async () => {
    if (!navigator.usb || !file || (!kdimgInfo && !rawBackupInfo)) return;
    setIsBusy(true);
    setDiag(null);
    try {
      const device = await navigator.usb.requestDevice({
        filters: [{ vendorId: K230_VID, productId: K230_PID }],
      });
      if (!device.opened) await device.open();
      if (!device.configuration) await device.selectConfiguration(1);
      const stage = await detectK230Stage(device);
      if (stage !== "uboot") {
        throw new Error(`Expected U-Boot stage, got "${stage}".`);
      }
      await runUbootFlash(device);
    } catch (err) {
      const translated = translateHardwareError(err, "k230-webusb");
      setDiag(translated);
      appendLog(`ERROR: ${(err as Error).message}`);
      trackEvent("flash_error", {
        target: "nano3s",
        version: role === "stock" ? "stock" : selectedTag || "custom",
        reason: translated.code,
      });
    } finally {
      setIsBusy(false);
    }
  };

  const availableReleases = release.releases.filter((r) => showPrereleases || !r.prerelease);
  const selectedRelease =
    availableReleases.find((r) => r.tag === selectedTag) ?? availableReleases[0] ?? null;

  const runUbootBackup = async (ubootDev: USBDevice) => {
    setAwaitingBackupReconnect(false);
    const res = await backupNano3sSpiNand(ubootDev, {
      onLog: appendLog,
      onProgress: (pct, label) => {
        setFlashPct(pct);
        setFlashLabel(label);
      },
      verifyOnDevice: true,
    });

    const url = URL.createObjectURL(res.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `nano3s-spi-nand-backup-${Date.now()}.bin`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setBackupSha256(res.sha256);
    setFlashLabel("Backup complete");
  };

  const backupFactoryNand = async () => {
    if (!navigator.usb || isBusy) return;
    setIsBusy(true);
    setDiag(null);
    setBackupSha256(null);
    setFlashPct(0);
    setFlashLabel("Connecting for 256 MiB backup...");
    try {
      const device = await navigator.usb.requestDevice({
        filters: [{ vendorId: K230_VID, productId: K230_PID }],
      });
      if (!device.opened) await device.open();
      if (!device.configuration) await device.selectConfiguration(1);
      let ubootDev: USBDevice | null = device;
      const stage = await detectK230Stage(device);
      if (stage === "brom") {
        const loaderResp = await fetch("./loaders/loader_spi_nand.bin");
        if (!loaderResp.ok) throw new Error("Failed to load bundled /loaders/loader_spi_nand.bin.");
        const loaderBytes = new Uint8Array(await loaderResp.arrayBuffer());
        await bootK230Loader(device, loaderBytes, appendLog, (pct) => {
          setFlashPct(Math.round(pct * 0.1));
          setFlashLabel(`Uploading v2 loader (${pct}%)`);
        });
        ubootDev = await waitForUbootDevice(6000);
        if (!ubootDev) {
          setAwaitingBackupReconnect(true);
          setFlashLabel('Stage 1 done — click Step 2 above & select "USB download gadget"');
          appendLog('K230 rebooted into U-Boot stage. Click Step 2 and select "USB download gadget" to start reading.');
          return;
        }
      } else if (stage !== "uboot") {
        throw new Error("K230 did not respond. Re-enter USB burn mode.");
      }

      await runUbootBackup(ubootDev);
    } catch (err) {
      setDiag(translateHardwareError(err, "k230-webusb"));
      appendLog(`ERROR: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const reconnectUbootAndBackup = async () => {
    if (!navigator.usb || isBusy) return;
    setIsBusy(true);
    setDiag(null);
    try {
      const device = await navigator.usb.requestDevice({
        filters: [{ vendorId: K230_VID, productId: K230_PID }],
      });
      if (!device.opened) await device.open();
      if (!device.configuration) await device.selectConfiguration(1);
      const stage = await detectK230Stage(device);
      if (stage !== "uboot") {
        throw new Error(`Expected U-Boot stage, got "${stage}".`);
      }
      await runUbootBackup(device);
    } catch (err) {
      setDiag(translateHardwareError(err, "k230-webusb"));
      appendLog(`ERROR: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const imageValid =
    Boolean(file) &&
    ((Boolean(kdimgInfo) &&
      kdimgInfo!.problems.length === 0 &&
      (kdimgInfo!.warnings.length === 0 || acceptWarnings)) ||
      (role === "stock" && Boolean(rawBackupInfo)));

  const canFlash = imageValid && !isBusy;

  const hwStatus: HardwareStatus = flashDone
    ? "complete"
    : verifyErr || (kdimgInfo && kdimgInfo.problems.length > 0) || diag?.severity === "error"
    ? "error"
    : isBusy
    ? "flashing"
    : verifyPct > 0 && verifyPct < 100
    ? "verifying"
    : "idle";

  const statusLabel = flashDone
    ? "FLASHED"
    : isBusy
    ? "FLASHING"
    : awaitingUbootReconnect || awaitingBackupReconnect
    ? "RECONNECT"
    : imageValid
    ? "VERIFIED"
    : "READY";

  const benchTools = (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
          <strong>Windows One-Time Driver:</strong> Use{" "}
          <a
            href="https://zadig.akeo.ie/"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "var(--accent)" }}
          >
            Zadig
          </a>{" "}
          to bind <span className="code-inline">WinUSB</span> to{" "}
          <span className="code-inline">K230 USB Boot Device / USB download gadget (29f1:0230)</span>. macOS &amp; Linux
          need no driver.
        </div>

        {activeCloudEntry?.url && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void fetchCloudKdimg()}
            disabled={cloudLoading || isBusy}
          >
            <CloudDownload size={14} />
            {cloudLoading ? `Fetching (${cloudPct}%)...` : "Fetch from Cloud Mirror"}
          </button>
        )}
      </div>

      <label className="clean-toggle-row" style={{ margin: 0 }}>
        <span>Show prerelease / beta Nano 3S releases</span>
        <input
          type="checkbox"
          checked={showPrereleases}
          onChange={(e) => setShowPrereleases(e.target.checked)}
          disabled={isBusy}
        />
      </label>

      <BootModeGuide mode="nano3s" />

      {kdimgInfo && (
        <div style={{ maxHeight: 190, overflowY: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th>Partition ({kdimgInfo.parts.length})</th>
                <th>Offset</th>
                <th>Write</th>
                <th>Spare Erase</th>
              </tr>
            </thead>
            <tbody>
              {kdimgInfo.parts.map((p) => (
                <tr key={`${p.name}-${p.offset}`}>
                  <td>{p.name}</td>
                  <td>0x{p.offset.toString(16).padStart(8, "0")}</td>
                  <td>{Math.round(p.writeSize / 1024)} KiB</td>
                  <td>{p.eraseSize ? `${Math.round(p.eraseSize / 1024)} KiB` : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return (
    <CommandDeck
      title={role === "mujina" ? "Flash Avalon Nano 3S" : "Restore Canaan Stock"}
      subtitle={
        role === "mujina"
          ? "Install ixOS (Mujina distribution) across all 11 SPI NAND partitions over K230 WebUSB."
          : "Restore Canaan factory firmware from an official .kdimg or your 256 MiB SPI NAND .bin backup over WebUSB."
      }
      operatingMode="embedded"
      boardName="Avalon Nano 3S"
      status={hwStatus}
      statusLabel={statusLabel}
      artwork={<Nano3sSvg size={148} status={hwStatus} />}
      specLine="Canaan K230 • 256 MiB SPI NAND • WebUSB"
      footerMeta={
        kdimgInfo ? (
          <span>SHA-256: {kdimgInfo.sha256.slice(0, 12)}…</span>
        ) : rawBackupInfo ? (
          <span>Backup SHA-256: {rawBackupInfo.sha256.slice(0, 12)}…</span>
        ) : (
          <span>USB ID 29f1:0230</span>
        )
      }
      toolsLabel={kdimgInfo ? `Driver & ${kdimgInfo.parts.length} Partitions` : "Windows Driver & Cloud"}
      toolsContent={benchTools}
      logs={logs}
      onClearLogs={() => setLogs([])}
    >
      {/* 1. Target Mode Pill + Latest Official Release Download Link */}
      <div className="row-wrap" style={{ justifyContent: "space-between" }}>
        <div className="segmented">
          <button
            type="button"
            className={`segmented-btn ${role === "mujina" ? "active" : ""}`}
            onClick={() => onRoleChange("mujina")}
            disabled={isBusy}
          >
            Install ixOS
          </button>
          <button
            type="button"
            className={`segmented-btn ${role === "stock" ? "active" : ""}`}
            onClick={() => onRoleChange("stock")}
            disabled={isBusy}
          >
            Restore Stock
          </button>
        </div>

        {role === "mujina" && (selectedRelease?.kdimgUrl ?? release.kdimgUrl) && (
          <div className="row-wrap" style={{ gap: 8 }}>
            {availableReleases.length > 1 && (
              <select
                className="select select-sm"
                aria-label="ixOS Nano 3S release version"
                value={selectedRelease?.tag ?? release.tag}
                onChange={(e) => setSelectedTag(e.target.value)}
                disabled={isBusy}
                style={{ width: "auto", minWidth: 110 }}
              >
                {availableReleases.map((r) => (
                  <option key={r.tag} value={r.tag}>
                    {r.tag}
                    {r.prerelease ? " (Beta)" : ""}
                  </option>
                ))}
              </select>
            )}
            <a
              className="btn btn-sm"
              href={selectedRelease?.kdimgUrl ?? release.kdimgUrl ?? "#"}
              target="_blank"
              rel="noreferrer"
              onClick={() =>
                trackEvent("firmware_download", {
                  target: "nano3s",
                  version: selectedRelease?.tag ?? release.tag,
                })
              }
            >
              <Download size={14} />
              Get {selectedRelease?.tag ?? release.tag} .kdimg
            </a>
          </div>
        )}

        {role === "stock" && (
          <div className="row-wrap" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm btn-accent"
              onClick={() => void fetchCloudKdimg()}
              disabled={cloudLoading || isBusy}
            >
              <CloudDownload size={14} />
              {cloudLoading ? `Loading (${cloudPct}%)...` : "1-Click Load Stock (34 MB)"}
            </button>
            <a
              className="btn btn-sm"
              href="./firmware/Avalon_Nano3s_04c84d3_stock.kdimg"
              download="Avalon_Nano3s_04c84d3_stock.kdimg"
              onClick={() =>
                trackEvent("firmware_download", {
                  target: "nano3s",
                  version: "stock",
                })
              }
            >
              <Download size={14} />
              Download .kdimg
            </a>
          </div>
        )}
      </div>

      {role === "stock" && (
        <div className="provenance-strip" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
          Restore with either your <strong style={{ color: "var(--text)" }}>256 MiB Factory NAND Backup (.bin)</strong> or Canaan&apos;s official recovery{" "}
          <span className="code-inline">.kdimg</span> (04c84d3 · sha256:{CANAAN_STOCK_04C84D3_SHA256.slice(0, 12)}…).
        </div>
      )}

      <div className="row-wrap" style={{ justifyContent: "space-between", gap: 8 }}>
        {!awaitingBackupReconnect ? (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void backupFactoryNand()}
            disabled={isBusy}
          >
            <HardDriveDownload size={13} />
            Backup Factory NAND (256 MiB, Optional)
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-sm btn-accent btn-pulse-attention"
            onClick={() => void reconnectUbootAndBackup()}
            disabled={isBusy}
          >
            <Zap size={13} />
            Step 2: Continue 256 MiB Backup (U-Boot Stage Ready)
          </button>
        )}
        {backupSha256 && (
          <span className="code-inline" style={{ color: "var(--green-bright)" }}>
            Backup SHA-256: {backupSha256.slice(0, 14)}…
          </span>
        )}
      </div>

      {cloudLoading && (
        <div className="progress-wrap">
          <div className="row-wrap" style={{ justifyContent: "space-between" }}>
            <span>Streaming {activeCloudEntry?.label ?? ".kdimg"}...</span>
            <span>{cloudPct}%</span>
          </div>
          <div className="progress-track">
            <div className="progress-fill active" style={{ width: `${cloudPct}%` }} />
          </div>
        </div>
      )}

      {cloudFallback && (
        <div className="alert info">
          <div>{cloudFallback.message}</div>
          <div className="row-wrap" style={{ marginTop: 6 }}>
            {cloudFallback.fallbackUrl && (
              <a
                className="btn btn-sm btn-accent"
                href={cloudFallback.fallbackUrl}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={13} />
                Download {release.tag} .kdimg
              </a>
            )}
            {cloudFallback.expectedSha256 && (
              <span className="code-inline">
                SHA-256: {cloudFallback.expectedSha256.slice(0, 16)}…
              </span>
            )}
          </div>
        </div>
      )}

      {/* 2. Single Clean .kdimg / .bin Dropzone */}
      <FileDropzone
        accept={role === "stock" ? ".kdimg,.bin" : ".kdimg"}
        title={
          role === "mujina"
            ? "Drop ixos-nano3s / nano-mujina .kdimg here or click to browse"
            : "Drop Canaan stock .kdimg or 256 MiB .bin backup here"
        }
        subtitle={
          role === "mujina"
            ? "CRC32 & per-partition SHA-256 verified locally before flashing"
            : "Verifies .kdimg partitions or full 256 MiB raw SPI NAND backup SHA-256 before flashing"
        }
        fileInfo={file ? { name: file.name, sizeBytes: file.size } : null}
        onFile={(f) => void handleFile(f)}
        onClear={() => {
          setFile(null);
          setKdimgInfo(null);
          setRawBackupInfo(null);
          setVerifyErr(null);
        }}
        disabled={isBusy}
        errorText={verifyErr}
      />

      {verifyPct > 0 && verifyPct < 100 && (
        <div className="progress-wrap">
          <div className="row-wrap" style={{ justifyContent: "space-between" }}>
            <span>Verifying 11 NAND partitions...</span>
            <span>{verifyPct}%</span>
          </div>
          <div className="progress-track">
            <div className="progress-fill active" style={{ width: `${verifyPct}%` }} />
          </div>
        </div>
      )}

      {rawBackupInfo && (
        <div className="row-wrap" style={{ fontSize: 12.5, color: "var(--green-bright)" }}>
          <ShieldCheck size={15} />
          <span>
            Verified 256 MiB Factory NAND Backup (SHA-256: {rawBackupInfo.sha256.slice(0, 14)}…) — ready to restore.
          </span>
        </div>
      )}

      {kdimgInfo?.known && kdimgInfo.problems.length === 0 && (
        <div className="row-wrap" style={{ fontSize: 12.5, color: "var(--green-bright)" }}>
          <ShieldCheck size={15} />
          <span>
            Verified official image: <strong>{kdimgInfo.known.label}</strong> ({kdimgInfo.parts.length}{" "}
            partitions)
          </span>
        </div>
      )}

      {kdimgInfo && kdimgInfo.problems.length > 0 && (
        <div className="alert error">
          {kdimgInfo.problems.map((p) => (
            <div key={p}>• {p}</div>
          ))}
        </div>
      )}

      {kdimgInfo && kdimgInfo.warnings.length > 0 && (
        <div className="alert warn">
          {kdimgInfo.warnings.map((w) => (
            <div key={w}>• {w}</div>
          ))}
          <label className="checkbox-line" style={{ marginTop: 6 }}>
            <input
              type="checkbox"
              checked={acceptWarnings}
              onChange={(e) => setAcceptWarnings(e.target.checked)}
            />
            Flash this .kdimg anyway
          </label>
        </div>
      )}

      {/* 3. Compact 1-Line USB Burn Mode Reminder (zero heavy boxes) */}
      <div className="inline-steps" aria-label="USB Burn Mode steps">
        <span>
          <span className="inline-step-num">1</span>Unplug Wi-Fi USB
        </span>
        <span style={{ opacity: 0.4 }}>→</span>
        <span>
          <span className="inline-step-num">2</span>Connect USB-A Data Cable
        </span>
        <span style={{ opacity: 0.4 }}>→</span>
        <span>
          <span className="inline-step-num">3</span>Hold Reset Pin + Plug 28V DC
        </span>
      </div>

      {(awaitingUbootReconnect || awaitingBackupReconnect) && (
        <div className="alert warn" role="status" style={{ fontSize: 12.5 }}>
          <strong style={{ color: "var(--text)" }}>Action Required — Step 2 of 2:</strong> Stage 1
          booted the Nano 3S into U-Boot. Click <strong>Step 2</strong>{" "}
          {awaitingBackupReconnect ? "above" : "below"} and select{" "}
          <span className="code-inline">USB download gadget</span> in Chrome&apos;s popup to continue.
        </div>
      )}

      {/* 4. Single Primary Hero CTA */}
      {!awaitingUbootReconnect ? (
        <button
          type="button"
          className="btn btn-accent btn-hero"
          onClick={() => void connectAndFlash()}
          disabled={!canFlash}
        >
          <Usb size={17} />
          <span>
            {isBusy
              ? flashLabel || "Flashing..."
              : role === "stock"
              ? "Connect Nano 3S & Restore Stock"
              : "Connect Nano 3S & Flash"}
          </span>
        </button>
      ) : (
        <button
          type="button"
          className="btn btn-accent btn-hero btn-pulse-attention"
          onClick={() => void reconnectUbootAndFlash()}
          disabled={isBusy}
        >
          <Zap size={17} />
          <span>Step 2: Select &quot;USB download gadget&quot; &amp; Continue Flash</span>
        </button>
      )}

      {(isBusy || (flashPct > 0 && flashPct < 100)) && (
        <div className="progress-wrap">
          <div className="row-wrap" style={{ justifyContent: "space-between" }}>
            <span>{flashLabel || "Flashing..."}</span>
            <span>{flashPct}%</span>
          </div>
          <div className="progress-track">
            <div
              className={`progress-fill ${isBusy ? "active" : ""}`}
              style={{ width: `${flashPct}%` }}
            />
          </div>
        </div>
      )}

      {diag && <DiagnosticCard diagnostic={diag} onDismiss={() => setDiag(null)} />}

      {flashDone && (
        <div className="alert success">
          <div className="row-wrap" style={{ gap: 8 }}>
            <CheckCircle2 size={16} />
            <strong>Nano 3S Flash Complete &amp; Verified!</strong>
          </div>
          <ol style={{ margin: "4px 0 6px", paddingLeft: 18, fontSize: 12.5, opacity: 0.94 }}>
            <li>Unplug 28V power, then remove the USB-A cable.</li>
            <li>Re-insert the Wi-Fi dongle into that port and power back on.</li>
            <li>Set up Wi-Fi via Bluetooth below.</li>
          </ol>
          <div style={{ marginTop: 4 }}>
            <button type="button" className="btn btn-sm btn-success" onClick={onOpenBle}>
              <Bluetooth size={14} />
              Set Up Wi-Fi via Bluetooth →
            </button>
          </div>
          <div className="handoff-eco">
            Powered by{" "}
            <a
              href="https://ixtech.xyz/?utm_source=flasher&utm_medium=nano3s_done"
              target="_blank"
              rel="noopener noreferrer"
            >
              IxTech
            </a>{" "}
            • Mine on{" "}
            <a
              href="https://stats.ixtech-pool.xyz/?utm_source=flasher&utm_medium=nano3s_done"
              target="_blank"
              rel="noopener noreferrer"
            >
              IxTech Pool
            </a>{" "}
            • Hardware &amp; support at ixtech.xyz
          </div>
        </div>
      )}
    </CommandDeck>
  );
}

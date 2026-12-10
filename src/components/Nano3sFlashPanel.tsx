import {
  Bluetooth,
  CheckCircle2,
  Download,
  ShieldCheck,
  Usb,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { inspectKdimg, type KdimgInfo } from "../lib/k230/kdimg";
import {
  FALLBACK_NANO3S_RELEASE,
  fetchGithubNano3sReleases,
  type LatestNano3sRelease,
  type Nano3sImageRole,
} from "../lib/k230/knownImages";
import {
  bootK230Loader,
  detectK230Stage,
  flashKdimgUboot,
  K230_PID,
  K230_VID,
  waitForUbootDevice,
} from "../lib/k230/protocol";
import { ConsolePanel } from "./ConsolePanel";
import { FileDropzone } from "./FileDropzone";
import { Nano3sSvg, type HardwareStatus } from "./HardwareArt";
import { StepCard } from "./StepCard";

interface Props {
  onOpenBle: () => void;
}

export function Nano3sFlashPanel({ onOpenBle }: Props) {
  const [role, setRole] = useState<Nano3sImageRole>("mujina");
  const [release, setRelease] = useState<LatestNano3sRelease>(FALLBACK_NANO3S_RELEASE);

  const [file, setFile] = useState<File | null>(null);
  const [kdimgInfo, setKdimgInfo] = useState<KdimgInfo | null>(null);
  const [verifyPct, setVerifyPct] = useState(0);
  const [verifyErr, setVerifyErr] = useState<string | null>(null);
  const [acceptWarnings, setAcceptWarnings] = useState(false);

  const [isBusy, setIsBusy] = useState(false);
  const [awaitingUbootReconnect, setAwaitingUbootReconnect] = useState(false);
  const [flashPct, setFlashPct] = useState(0);
  const [flashLabel, setFlashLabel] = useState("");
  const [flashDone, setFlashDone] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);

  useEffect(() => {
    fetchGithubNano3sReleases().then(setRelease);
  }, []);

  const appendLog = (line: string) => {
    setLogs((prev) => [...prev.slice(-250), `[${new Date().toLocaleTimeString()}] ${line}`]);
  };

  const handleFile = async (selectedFile: File | null, targetRole = role) => {
    if (!selectedFile) return;
    setFile(selectedFile);
    setKdimgInfo(null);
    setVerifyErr(null);
    setAcceptWarnings(false);
    setFlashDone(false);
    setVerifyPct(0);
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
    if (file) {
      void handleFile(file, nextRole);
    }
  };

  const runUbootFlash = async (ubootDevice: USBDevice) => {
    if (!file || !kdimgInfo) return;
    setAwaitingUbootReconnect(false);
    appendLog("K230 U-Boot stage ready. Starting SPI NAND erase & write...");
    await flashKdimgUboot(ubootDevice, file, kdimgInfo, appendLog, (pct, partName) => {
      setFlashPct(pct);
      setFlashLabel(`${partName} (${pct}%)`);
    });
    setFlashPct(100);
    setFlashLabel("Complete");
    setFlashDone(true);
  };

  const connectAndFlash = async () => {
    if (!navigator.usb || !file || !kdimgInfo) return;
    setIsBusy(true);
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
        appendLog(
          "K230 rebooted into U-Boot stage. Click 'Step 2: Re-select K230 (U-Boot Stage Ready)' to continue."
        );
        return;
      }
      await runUbootFlash(ubootDev);
    } catch (err) {
      appendLog(`ERROR: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const reconnectUbootAndFlash = async () => {
    if (!navigator.usb || !file || !kdimgInfo) return;
    setIsBusy(true);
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
      appendLog(`ERROR: ${(err as Error).message}`);
    } finally {
      setIsBusy(false);
    }
  };

  const imageValid =
    Boolean(file) &&
    Boolean(kdimgInfo) &&
    kdimgInfo!.problems.length === 0 &&
    (kdimgInfo!.warnings.length === 0 || acceptWarnings);

  const canFlash = imageValid && !isBusy;

  const hwStatus: HardwareStatus = flashDone
    ? "complete"
    : verifyErr || (kdimgInfo && kdimgInfo.problems.length > 0)
    ? "error"
    : isBusy
    ? "flashing"
    : verifyPct > 0 && verifyPct < 100
    ? "verifying"
    : "idle";

  return (
    <div className="workbench">
      <div className="workbench-main">
        <div className="row-wrap" style={{ justifyContent: "space-between" }}>
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn ${role === "mujina" ? "active" : ""}`}
              onClick={() => onRoleChange("mujina")}
              disabled={isBusy}
            >
              Install Mujina (nano-mujina)
            </button>
            <button
              type="button"
              className={`segmented-btn ${role === "stock" ? "active" : ""}`}
              onClick={() => onRoleChange("stock")}
              disabled={isBusy}
            >
              Restore Canaan Stock
            </button>
          </div>

          {role === "mujina" && release.kdimgUrl && (
            <a
              className="btn btn-sm"
              href={release.kdimgUrl}
              target="_blank"
              rel="noreferrer"
            >
              <Download size={14} />
              Download {release.tag} .kdimg
            </a>
          )}
        </div>

        <StepCard
          step="01"
          title="Verify .kdimg Firmware"
          subtitle="Validates header CRC32, partition SHA-256, and 256 MiB NAND bounds"
          state={imageValid ? "done" : verifyErr ? "error" : "active"}
          badge={
            kdimgInfo?.known ? (
              <span className="badge success">
                <ShieldCheck size={12} /> {kdimgInfo.known.label}
              </span>
            ) : undefined
          }
        >
          <FileDropzone
            accept=".kdimg"
            title={`Drop ${role === "mujina" ? "nano-mujina" : "Canaan stock"} .kdimg here`}
            subtitle="All 11 SPI NAND partitions are verified locally before any byte is written"
            fileInfo={file ? { name: file.name, sizeBytes: file.size } : null}
            onFile={(f) => handleFile(f)}
            onClear={() => {
              setFile(null);
              setKdimgInfo(null);
              setVerifyErr(null);
            }}
            disabled={isBusy}
            errorText={verifyErr}
          />

          {verifyPct > 0 && verifyPct < 100 && (
            <div className="progress-wrap">
              <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                <span>Verifying partition SHA-256 digests...</span>
                <span>{verifyPct}%</span>
              </div>
              <div className="progress-track">
                <div className="progress-fill active" style={{ width: `${verifyPct}%` }} />
              </div>
            </div>
          )}

          {kdimgInfo && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="row-wrap" style={{ justifyContent: "space-between" }}>
                <span className="code-inline">
                  Header v{kdimgInfo.headerVersion} • {kdimgInfo.chipInfo} • {kdimgInfo.boardInfo}
                </span>
                <span className="code-inline">
                  SHA-256: {kdimgInfo.sha256.slice(0, 16)}...
                </span>
              </div>

              {kdimgInfo.problems.length > 0 && (
                <div className="alert error">
                  {kdimgInfo.problems.map((p) => (
                    <div key={p}>• {p}</div>
                  ))}
                </div>
              )}

              {kdimgInfo.warnings.length > 0 && (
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
                    I understand these warnings and want to flash this .kdimg anyway.
                  </label>
                </div>
              )}

              <details className="disclosure">
                <summary>Inspect {kdimgInfo.parts.length} Partitions</summary>
                <table className="table" style={{ marginTop: 8 }}>
                  <thead>
                    <tr>
                      <th>Partition</th>
                      <th>Offset</th>
                      <th>Write Size</th>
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
              </details>
            </div>
          )}
        </StepCard>

        <StepCard
          step="02"
          title="Prepare USB Burn Mode"
          subtitle="Put the K230 BootROM (29f1:0230) into unbrickable USB burn mode"
          state={imageValid ? "active" : "pending"}
        >
          <div className="grid-3">
            <div className="spec-item">
              <div className="spec-label">1. Dongle</div>
              <div className="spec-val">Unplug Wi-Fi USB</div>
            </div>
            <div className="spec-item">
              <div className="spec-label">2. Data Cable</div>
              <div className="spec-val">USB-A to USB-A</div>
            </div>
            <div className="spec-item">
              <div className="spec-label">3. Power On</div>
              <div className="spec-val">Hold Pin + 28V DC</div>
            </div>
          </div>

          <details className="disclosure">
            <summary>Windows One-Time Driver Setup (Zadig WinUSB)</summary>
            <div style={{ marginTop: 8, fontSize: 12, color: "var(--text-secondary)" }}>
              On Windows, use <strong>Zadig</strong> to install the{" "}
              <span className="code-inline">WinUSB</span> driver for{" "}
              <span className="code-inline">K230 USB Boot Device (29f1:0230)</span>. macOS and
              Linux work without extra drivers.
            </div>
          </details>
        </StepCard>

        <StepCard
          step="03"
          title="Flash Nano 3S"
          subtitle="Erases spare NAND blocks and streams all partitions over WebUSB"
          state={flashDone ? "done" : canFlash ? "active" : "pending"}
        >
          {!awaitingUbootReconnect ? (
            <button
              type="button"
              className="btn btn-accent"
              onClick={connectAndFlash}
              disabled={!canFlash}
            >
              <Usb size={16} />
              {isBusy ? `Flashing ${flashLabel}...` : "Connect K230 (29f1:0230) & Flash"}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-success"
              onClick={reconnectUbootAndFlash}
              disabled={isBusy}
            >
              <Zap size={16} />
              Step 2: Re-select K230 (U-Boot Stage Ready)
            </button>
          )}

          {(isBusy || flashPct > 0) && (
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

          {flashDone && (
            <div className="alert success">
              <div className="row-wrap" style={{ gap: 8 }}>
                <CheckCircle2 size={16} />
                <strong>Nano 3S Flash Complete!</strong>
              </div>
              <ol style={{ margin: "4px 0 8px 18px", padding: 0 }}>
                <li>Unplug the 28V DC power jack and the USB-A data cable.</li>
                <li>Plug your factory Wi-Fi USB dongle back in, then power on.</li>
              </ol>
              <button type="button" className="btn btn-success" onClick={onOpenBle}>
                <Bluetooth size={16} />
                Set Up Wi-Fi via Bluetooth →
              </button>
            </div>
          )}
        </StepCard>
      </div>

      <ConsolePanel
        boardName="Avalon Nano 3S"
        status={hwStatus}
        statusLabel={
          flashDone
            ? "FLASHED"
            : isBusy
            ? "FLASHING"
            : awaitingUbootReconnect
            ? "RECONNECT"
            : "STANDBY"
        }
        artwork={<Nano3sSvg size={156} status={hwStatus} />}
        specs={[
          { label: "SoC", value: "Canaan K230" },
          { label: "NAND", value: "256 MiB SPI" },
          { label: "Target", value: role === "mujina" ? "nano-mujina" : "Canaan Stock" },
          { label: "Transport", value: "WebUSB" },
        ]}
        logs={logs}
        onClearLogs={() => setLogs([])}
      />
    </div>
  );
}

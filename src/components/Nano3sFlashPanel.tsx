import { useEffect, useState, type ChangeEvent } from "react";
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

interface Props {
  onOpenBle: () => void;
}

export function Nano3sFlashPanel({ onOpenBle }: Props) {
  const [role, setRole] = useState<Nano3sImageRole>("mujina");
  const [release, setRelease] = useState<LatestNano3sRelease>(FALLBACK_NANO3S_RELEASE);
  const [showGuide, setShowGuide] = useState(false);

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
    appendLog(`Inspecting ${selectedFile.name} (${(selectedFile.size / (1024 * 1024)).toFixed(2)} MiB)...`);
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

  const onFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null;
    void handleFile(f);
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

  const canFlash =
    Boolean(file) &&
    Boolean(kdimgInfo) &&
    kdimgInfo!.problems.length === 0 &&
    (kdimgInfo!.warnings.length === 0 || acceptWarnings) &&
    !isBusy;

  return (
    <div className="card">
      <div className="card-header">
        <span>Avalon Nano 3S Full Flash (.kdimg • K230 WebUSB)</span>
        <button className="btn" onClick={() => setShowGuide((s) => !s)}>
          {showGuide ? "Hide Burn Mode Guide" : "Burn Mode & Zadig Guide"}
        </button>
      </div>

      {showGuide && (
        <div className="alert info">
          <strong>Entering K230 USB Burn Mode (Unbrickable BootROM 29f1:0230):</strong>
          <ol style={{ margin: "6px 0 0 18px", padding: 0 }}>
            <li>Unplug the Wi-Fi USB dongle from the Nano 3S.</li>
            <li>Connect a USB-A to USB-A data cable between your PC and the Nano 3S.</li>
            <li>Hold the recessed button with a paperclip while plugging in the 28V DC power jack.</li>
            <li>
              <strong>Windows only (one-time):</strong> Use <strong>Zadig</strong> to install the{" "}
              <span className="code-inline">WinUSB</span> driver for{" "}
              <span className="code-inline">K230 USB Boot Device (29f1:0230)</span>.
            </li>
          </ol>
        </div>
      )}

      <div className="row-actions">
        <button
          className={`btn ${role === "mujina" ? "btn-orange" : ""}`}
          onClick={() => onRoleChange("mujina")}
          disabled={isBusy}
        >
          Install Mujina (nano-mujina)
        </button>
        <button
          className={`btn ${role === "stock" ? "btn-orange" : ""}`}
          onClick={() => onRoleChange("stock")}
          disabled={isBusy}
        >
          Restore Canaan Factory Stock
        </button>
      </div>

      <div className="alert info">
        {role === "mujina" ? (
          <div className="row-actions" style={{ justifyContent: "space-between" }}>
            <span>
              Latest Mujina release: <strong>{release.releaseName}</strong> ({release.tag})
            </span>
            {release.kdimgUrl && (
              <a className="btn btn-primary" href={release.kdimgUrl} target="_blank" rel="noreferrer">
                Download {release.kdimgName ?? ".kdimg"}
              </a>
            )}
          </div>
        ) : (
          <span>
            Select Canaan&apos;s stock <span className="code-inline">.kdimg</span> (e.g.{" "}
            <span className="code-inline">Avalon_Nano3s 04c84d3</span>) to restore factory firmware.
          </span>
        )}
      </div>

      <div className="field">
        <label>Select .kdimg Firmware File</label>
        <input type="file" accept=".kdimg" onChange={onFileInput} disabled={isBusy} />
        {verifyPct > 0 && verifyPct < 100 && (
          <span className="code-inline">Verifying SHA-256: {verifyPct}%</span>
        )}
      </div>

      {verifyErr && <div className="alert error">{verifyErr}</div>}

      {kdimgInfo && (
        <div className="card" style={{ padding: 14 }}>
          <div className="row-actions" style={{ justifyContent: "space-between" }}>
            <strong>
              {kdimgInfo.known ? `Verified: ${kdimgInfo.known.label}` : "Unverified .kdimg"}
            </strong>
            <span className="code-inline">
              v{kdimgInfo.headerVersion} • {kdimgInfo.chipInfo} • {kdimgInfo.boardInfo}
            </span>
          </div>
          <div style={{ fontSize: 11, fontFamily: "var(--mono)", color: "var(--muted)" }}>
            SHA-256: {kdimgInfo.sha256}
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
              <label className="checkbox-line" style={{ marginTop: 8 }}>
                <input
                  type="checkbox"
                  checked={acceptWarnings}
                  onChange={(e) => setAcceptWarnings(e.target.checked)}
                />
                I understand these warnings and want to flash this .kdimg anyway.
              </label>
            </div>
          )}

          <table className="table">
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
        </div>
      )}

      {!awaitingUbootReconnect ? (
        <button className="btn btn-orange" onClick={connectAndFlash} disabled={!canFlash}>
          {isBusy ? `Flashing ${flashLabel}...` : "Connect K230 (29f1:0230) & Flash"}
        </button>
      ) : (
        <button className="btn btn-green" onClick={reconnectUbootAndFlash} disabled={isBusy}>
          Step 2: Re-select K230 (U-Boot Stage Ready)
        </button>
      )}

      {(isBusy || flashPct > 0) && (
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${flashPct}%` }} />
        </div>
      )}

      {flashDone && (
        <div className="alert success">
          <strong>Nano 3S Flash Complete!</strong>
          <ol style={{ margin: "6px 0 8px 18px", padding: 0 }}>
            <li>Unplug the 28V DC power jack and the USB-A data cable.</li>
            <li>Plug your factory Wi-Fi USB dongle back into the Nano 3S, then power on.</li>
          </ol>
          <button className="btn btn-green" onClick={onOpenBle}>
            Open Nano 3S Bluetooth Wi-Fi Setup →
          </button>
        </div>
      )}

      <div className="log-box">{logs.join("\n") || "Ready."}</div>
    </div>
  );
}

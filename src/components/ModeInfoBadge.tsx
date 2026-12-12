import { Cpu, Info, Server, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

export type DeviceOperatingMode = "embedded" | "hosted";

interface ModeInfoBadgeProps {
  mode: DeviceOperatingMode;
}

export function ModeInfoBadge({ mode }: ModeInfoBadgeProps) {
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [hoverOpen, setHoverOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tooltipId = useId();

  const isOpen = pinnedOpen || hoverOpen;

  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPinnedOpen(false);
        setHoverOpen(false);
      }
    };

    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setPinnedOpen(false);
        setHoverOpen(false);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
  }, [isOpen]);

  const label = mode === "embedded" ? "Embedded Mode" : "Hosted Mode";

  return (
    <div
      ref={wrapRef}
      className="mode-info-wrap"
      onMouseEnter={() => setHoverOpen(true)}
      onMouseLeave={() => setHoverOpen(false)}
    >
      <button
        type="button"
        className={`mode-info-pill ${isOpen ? "open" : ""}`}
        aria-expanded={isOpen}
        aria-describedby={isOpen ? tooltipId : undefined}
        onClick={() => setPinnedOpen((prev) => !prev)}
      >
        {mode === "embedded" ? <Cpu size={12} /> : <Server size={12} />}
        <span>{label}</span>
        <Info size={12} style={{ opacity: 0.8 }} />
      </button>

      {isOpen && (
        <div
          id={tooltipId}
          role="tooltip"
          className="mode-info-popover"
        >
          <div className="mode-info-head">
            <span>Embedded vs. Hosted Mode</span>
            {pinnedOpen && (
              <button
                type="button"
                className="mode-info-close"
                aria-label="Close mode comparison"
                onClick={() => {
                  setPinnedOpen(false);
                  setHoverOpen(false);
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className={`mode-info-item ${mode === "embedded" ? "current" : ""}`}>
            <div className="mode-info-item-title">
              <span className="row-wrap" style={{ gap: 6 }}>
                <Cpu size={13} />
                <strong>Embedded Mode</strong>
              </span>
              {mode === "embedded" && <span className="mode-current-tag">This Tab</span>}
            </div>
            <p>
              Mujina runs <strong>standalone on the miner</strong> (onboard Wi-Fi, Stratum client,
              autotuner &amp; web dashboard). No host PC needed after flashing — just power &amp;
              Wi-Fi.
            </p>
            <div className="mode-devices">Devices: NerdQX, Avalon Nano 3S</div>
          </div>

          <div className={`mode-info-item ${mode === "hosted" ? "current" : ""}`}>
            <div className="mode-info-item-title">
              <span className="row-wrap" style={{ gap: 6 }}>
                <Server size={13} />
                <strong>Hosted Mode</strong>
              </span>
              {mode === "hosted" && <span className="mode-current-tag">This Tab</span>}
            </div>
            <p>
              The board runs lightweight USB bridge firmware (<code>rhapd</code> /{" "}
              <code>bitaxe-raw</code>) and stays plugged into a <strong>host PC or Pi</strong>{" "}
              running <code>mujina-minerd</code> over USB-C.
            </p>
            <div className="mode-devices">Devices: Bitaxe Gamma, NerdQAxe++, NerdQX</div>
          </div>
        </div>
      )}
    </div>
  );
}

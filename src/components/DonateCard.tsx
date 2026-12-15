import { Check, Copy, ExternalLink } from "lucide-react";
import { useMemo, useState } from "react";
import { encodeQrMatrix, renderQrSvgPath } from "../lib/qr/qrCode";
import { ChamferBorder } from "./ChamferBorder";

export const DONATE_BTC_ADDRESS = "bc1q6t03vdfewwgdxgsscqrvzlg5ts2te9jhmmcajz";
export const DONATE_BTC_URI = `bitcoin:${DONATE_BTC_ADDRESS}`;

export function DonateCard() {
  const [copied, setCopied] = useState(false);

  const qrSvg = useMemo(() => {
    const matrix = encodeQrMatrix(DONATE_BTC_URI);
    return renderQrSvgPath(matrix, 2);
  }, []);

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(DONATE_BTC_ADDRESS);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be blocked in restricted contexts; ignore silently.
    }
  };

  return (
    <section className="donate-card" aria-label="Support ongoing development">
      <ChamferBorder
        large={14}
        small={7}
        stroke="rgba(247, 147, 26, 0.42)"
        strokeWidth={1.25}
      />

      <div className="donate-body">
        <div className="donate-title">
          <span className="donate-btc-badge" aria-hidden="true">
            ₿
          </span>
          <span>Support Ongoing Development</span>
        </div>
        <p className="donate-blurb">
          Thanks for stopping by! We build and maintain ixOS and the ixOS Web
          Flasher in our free time outside of our normal work. If you feel like
          donating to help fund ongoing development, Bitcoin contributions are
          greatly appreciated.
        </p>
        <div className="donate-addr-row">
          <code className="code-inline donate-addr">{DONATE_BTC_ADDRESS}</code>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void copyAddress()}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? "Copied!" : "Copy BTC Address"}
          </button>
          <a className="btn btn-sm" href={DONATE_BTC_URI}>
            <ExternalLink size={13} />
            Open Wallet
          </a>
        </div>
      </div>

      <div className="donate-qr" title={DONATE_BTC_URI}>
        <svg
          width="92"
          height="92"
          viewBox={`0 0 ${qrSvg.viewBoxSize} ${qrSvg.viewBoxSize}`}
          shapeRendering="crispEdges"
          role="img"
          aria-label="Bitcoin donation QR code"
        >
          <rect
            width={qrSvg.viewBoxSize}
            height={qrSvg.viewBoxSize}
            fill="#ffffff"
          />
          <path d={qrSvg.pathD} fill="#05070c" />
        </svg>
      </div>
    </section>
  );
}

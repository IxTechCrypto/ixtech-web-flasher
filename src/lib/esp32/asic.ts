export type BitaxeHardwareModel = "gamma" | "nerdqaxe-pp" | "nerdqx";

export interface AsicIdentity {
  chip: string;
  model: string;
  supported: boolean;
  hardwareModel?: BitaxeHardwareModel;
}

export type UsbIdentityStatus =
  | "raw-installed"
  | "rhapd"
  | "flash-candidate"
  | "unknown";

export interface UsbIdentity {
  status: UsbIdentityStatus;
  vendor: string;
  product: string;
  vidHex: string;
  pidHex: string;
}

export const ESP32_USB_FILTERS: SerialPortFilter[] = [
  { usbVendorId: 0x303a, usbProductId: 0x1001 }, // Espressif ESP32-S3 USB-Serial-JTAG
  { usbVendorId: 0xc0de, usbProductId: 0xcafe }, // bitaxe-raw Gamma
  { usbVendorId: 0xc0de, usbProductId: 0xcaf1 }, // bitaxe-raw NerdQAxe++
  { usbVendorId: 0xc0de, usbProductId: 0xcaf2 }, // bitaxe-raw NerdQX
  { usbVendorId: 0x1209, usbProductId: 0x6102 }, // rhapd-bitaxe-gamma
];

const SUPPORTED_CHIPS: ReadonlySet<string> = new Set(["BM1370"]);

const KNOWN_MODELS: Record<string, string> = {
  BM1370: "Bitaxe Gamma / NerdQAxe++ / NerdQX",
  BM1368: "Bitaxe Supra",
  BM1366: "Bitaxe Ultra",
  BM1397: "Bitaxe Max",
};

/**
 * Strip ANSI/VT escape sequences from ESP-IDF serial console output.
 * Mirrors `strip_ansi` in `torii/src-tauri/src/commands/usb.rs`.
 */
export function stripAnsi(input: string): string {
  let out = "";
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch !== "\u001b") {
      out += ch;
      i += 1;
      continue;
    }
    const next = input[i + 1];
    if (next === undefined) {
      i += 1;
      break;
    }
    if (next === "[") {
      i += 2;
      while (i < input.length) {
        const c = input.charCodeAt(i);
        i += 1;
        if (c >= 0x40 && c <= 0x7e) break;
      }
    } else if (next.charCodeAt(0) >= 0x20 && next.charCodeAt(0) <= 0x2f) {
      i += 2;
      while (i < input.length) {
        const c = input.charCodeAt(i);
        i += 1;
        if (c < 0x20 || c > 0x2f) break;
      }
    } else {
      i += 2;
    }
  }
  return out;
}

/**
 * Identify ASIC chip and board model from a read-only serial console peek.
 * Returns `null` when nothing identifiable was captured (quiet boards must remain flashable).
 */
export function detectAsic(peekText: string | null | undefined): AsicIdentity | null {
  if (!peekText) return null;
  const isNerdQx = /\bnerd\s*qx\b/i.test(peekText);
  const isNerdQaxePp = /\bnerdqaxe\+\+|\bnerdqaxe\b/i.test(peekText);
  const m = peekText.match(/\bbm(\d{4})\b/i);

  if (m) {
    const chip = `BM${m[1]}`;
    const supported = SUPPORTED_CHIPS.has(chip);
    if (supported && isNerdQx) {
      return { chip, model: "NerdQX", supported: true, hardwareModel: "nerdqx" };
    }
    if (supported && isNerdQaxePp) {
      return { chip, model: "NerdQAxe++", supported: true, hardwareModel: "nerdqaxe-pp" };
    }
    return {
      chip,
      model: KNOWN_MODELS[chip] ?? `Unrecognized board (${chip})`,
      supported,
    };
  }

  if (isNerdQx) {
    return {
      chip: "BM1370",
      model: "NerdQX",
      supported: true,
      hardwareModel: "nerdqx",
    };
  }

  return null;
}

export function classifyUsbIdentity(vid?: number, pid?: number): UsbIdentity {
  const vidHex = vid !== undefined ? `0x${vid.toString(16).padStart(4, "0")}` : "----";
  const pidHex = pid !== undefined ? `0x${pid.toString(16).padStart(4, "0")}` : "----";

  if (vid === 0x303a && pid === 0x1001) {
    return {
      status: "flash-candidate",
      vendor: "Espressif Systems",
      product: "ESP32-S3 USB-Serial-JTAG (Stock / Unflashed)",
      vidHex,
      pidHex,
    };
  }
  if (vid === 0xc0de && pid === 0xcafe) {
    return {
      status: "raw-installed",
      vendor: "OSMU",
      product: "Bitaxe Gamma (bitaxe-raw)",
      vidHex,
      pidHex,
    };
  }
  if (vid === 0xc0de && pid === 0xcaf1) {
    return {
      status: "raw-installed",
      vendor: "shufps",
      product: "NerdQAxe++ (bitaxe-raw)",
      vidHex,
      pidHex,
    };
  }
  if (vid === 0xc0de && pid === 0xcaf2) {
    return {
      status: "raw-installed",
      vendor: "IxTech",
      product: "NerdQX (bitaxe-raw)",
      vidHex,
      pidHex,
    };
  }
  if (vid === 0x1209 && pid === 0x6102) {
    return {
      status: "rhapd",
      vendor: "256foundation",
      product: "RHAP-D Bitaxe Gamma",
      vidHex,
      pidHex,
    };
  }
  return {
    status: "unknown",
    vendor: "Unknown",
    product: "Unclassified USB Serial Device",
    vidHex,
    pidHex,
  };
}

/**
 * Returns true if `bytes` starts with the ELF magic header (`0x7F 'E' 'L' 'F'`).
 * Raw Rust/ESP-IDF ELFs must be converted with `espflash save-image --merge` before web flashing.
 */
export function isElfBinary(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  );
}

/**
 * Convert Uint8Array to Latin-1 binary string in 32 KiB chunks to avoid call-stack overflow.
 */
export function bytesToBinaryString(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return parts.join("");
}

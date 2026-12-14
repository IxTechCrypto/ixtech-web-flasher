export const AVALON_BLE_SERVICE_UUID = "0000ffff-0000-1000-8000-00805f9b34fb";
export const AVALON_CHAR_FFE1_SCAN = "0000ffe1-0000-1000-8000-00805f9b34fb";
export const AVALON_CHAR_FFE2_WRITE = "0000ffe2-0000-1000-8000-00805f9b34fb";
export const AVALON_CHAR_FFE3_STATUS = "0000ffe3-0000-1000-8000-00805f9b34fb";

export interface WifiNetwork {
  ssid: string;
  auth: number;
  rssi: number;
}

export interface BleStatusPayload {
  conn_state: number;
  ip?: string;
  ssid?: string;
}

export function toHex(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function fromHex(hex: string): string {
  const cleanHex = hex.replace(/[^0-9a-fA-F]/g, "");
  if (!cleanHex || cleanHex.length % 2 !== 0) return "";
  const bytes = new Uint8Array(cleanHex.length / 2);
  for (let i = 0; i < cleanHex.length; i += 2) {
    bytes[i / 2] = parseInt(cleanHex.slice(i, i + 2), 16);
  }
  return new TextDecoder().decode(bytes).replace(/\0/g, "").trim();
}

/**
 * Build the Canaan/Mujina BLE `setssid` command.
 * Stock Canaan firmware requires identity = "none" (`6e6f6e65`).
 */
export function buildSetSsidCommand(ssid: string, password: string, auth = 7): string {
  const hexSsid = toHex(ssid);
  const hexPass = toHex(password);
  const hexId = toHex("none");
  return `setssid,${hexSsid},${hexPass},${hexId},${auth}$$$$`;
}

export function redactBleCommand(cmdStr: string): string {
  return cmdStr.startsWith("setssid,")
    ? cmdStr.replace(/^setssid,([^,]+),([^,]+),/, "setssid,$1,***,")
    : cmdStr;
}

export function chunkBytes(bytes: Uint8Array, chunkSize = 20): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(bytes.slice(i, i + chunkSize));
  }
  return chunks;
}

export function parseWifiScanCsv(scanRaw: string): WifiNetwork[] {
  const parts = scanRaw.split(",");
  const networks: WifiNetwork[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < parts.length; i += 3) {
    const hex = parts[i]?.trim() ?? "";
    const auth = parts[i + 1] ? parseInt(parts[i + 1].trim(), 10) : 7;
    const rssi = parts[i + 2] ? parseInt(parts[i + 2].trim(), 10) : -100;
    if (!hex) continue;
    const ssid = fromHex(hex);
    if (!ssid || ssid === "\0" || seen.has(ssid)) continue;
    seen.add(ssid);
    networks.push({
      ssid,
      auth: Number.isNaN(auth) ? 7 : auth,
      rssi: Number.isNaN(rssi) ? -100 : rssi,
    });
  }

  networks.sort((a, b) => b.rssi - a.rssi);
  return networks;
}

export function parseBleStatusJson(raw: string): BleStatusPayload | null {
  const clean = raw.replace(/\0/g, "").trim();
  if (!clean) return null;
  try {
    const parsed = JSON.parse(clean) as Partial<BleStatusPayload>;
    if (typeof parsed.conn_state !== "number") return null;
    return {
      conn_state: parsed.conn_state,
      ip: parsed.ip,
      ssid: typeof parsed.ssid === "string" ? parsed.ssid : undefined,
    };
  } catch {
    return null;
  }
}

export class AvalonBleClient {
  device: BluetoothDevice | null = null;
  server: BluetoothRemoteGATTServer | null = null;
  charFfe1: BluetoothRemoteGATTCharacteristic | null = null;
  charFfe2: BluetoothRemoteGATTCharacteristic | null = null;
  charFfe3: BluetoothRemoteGATTCharacteristic | null = null;
  private disconnectHandler: (() => void) | null = null;

  get isConnected(): boolean {
    return Boolean(this.server?.connected && this.charFfe2);
  }

  async connect(
    acceptAllDevices: boolean,
    onLog: (msg: string, level?: "info" | "success" | "warn" | "error") => void,
    onDisconnect: () => void
  ): Promise<string> {
    if (!navigator.bluetooth) {
      throw new Error("Web Bluetooth is not supported in this browser. Use Chrome, Edge, or Opera.");
    }

    const options: RequestDeviceOptions = acceptAllDevices
      ? { acceptAllDevices: true, optionalServices: [AVALON_BLE_SERVICE_UUID] }
      : {
          filters: [{ namePrefix: "nan3" }, { namePrefix: "nan3s" }, { namePrefix: "Avalon" }],
          optionalServices: [AVALON_BLE_SERVICE_UUID],
        };

    onLog("Opening Bluetooth browser picker...", "info");
    this.device = await navigator.bluetooth.requestDevice(options);
    const name = this.device.name || this.device.id;
    onLog(`Device selected: ${name}`, "success");

    if (this.disconnectHandler) {
      try {
        this.device.removeEventListener?.("gattserverdisconnected", this.disconnectHandler);
      } catch {
        // ignore
      }
    }
    this.disconnectHandler = onDisconnect;
    this.device.addEventListener("gattserverdisconnected", onDisconnect);

    if (this.device.gatt?.connected) {
      try {
        this.device.gatt.disconnect();
      } catch {
        // ignore stale handle
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    if (!this.device.gatt) {
      throw new Error("Selected Bluetooth device does not expose a GATT server.");
    }

    this.server = await this.device.gatt.connect();
    onLog("Connected to GATT Server", "success");

    const service = await this.server.getPrimaryService(AVALON_BLE_SERVICE_UUID);
    const chars = await service.getCharacteristics();
    this.charFfe1 = null;
    this.charFfe2 = null;
    this.charFfe3 = null;

    for (const c of chars) {
      const u = c.uuid.toLowerCase();
      if (u.includes("ffe1")) this.charFfe1 = c;
      else if (u.includes("ffe2")) this.charFfe2 = c;
      else if (u.includes("ffe3")) this.charFfe3 = c;
    }

    if (!this.charFfe2) {
      throw new Error("Characteristic FFE2 (write) was not found on device.");
    }
    onLog(
      `Characteristics bound: FFE1=${Boolean(this.charFfe1)}, FFE2=${Boolean(this.charFfe2)}, FFE3=${Boolean(this.charFfe3)}`,
      "success"
    );
    return name;
  }

  disconnect(): void {
    if (this.device && this.disconnectHandler) {
      try {
        this.device.removeEventListener?.("gattserverdisconnected", this.disconnectHandler);
      } catch {
        // ignore
      }
      this.disconnectHandler = null;
    }
    if (this.server?.connected) {
      this.server.disconnect();
    }
    this.server = null;
    this.charFfe1 = null;
    this.charFfe2 = null;
    this.charFfe3 = null;
  }

  async writeCommand(
    cmdStr: string,
    onLog: (msg: string, level?: "info" | "success" | "warn" | "error") => void
  ): Promise<void> {
    if (!this.charFfe2) throw new Error("Not connected to miner command characteristic (FFE2).");
    onLog(`Sending: ${redactBleCommand(cmdStr)}`, "info");

    const enc = new TextEncoder().encode(cmdStr);
    const chunks = chunkBytes(enc, 20);
    const props = this.charFfe2.properties;

    for (const chunk of chunks) {
      let written = false;
      if (props.writeWithoutResponse && this.charFfe2.writeValueWithoutResponse) {
        try {
          await this.charFfe2.writeValueWithoutResponse(chunk as BufferSource);
          written = true;
        } catch {
          // fallback below
        }
      }
      if (!written && this.charFfe2.writeValueWithResponse) {
        try {
          await this.charFfe2.writeValueWithResponse(chunk as BufferSource);
          written = true;
        } catch {
          // fallback below
        }
      }
      if (!written && this.charFfe2.writeValue) {
        try {
          await this.charFfe2.writeValue(chunk as BufferSource);
          written = true;
        } catch {
          // fallback below
        }
      }
      if (!written && this.charFfe2.writeValueWithoutResponse) {
        await this.charFfe2.writeValueWithoutResponse(chunk as BufferSource);
        written = true;
      }
      if (!written) throw new Error("Could not write chunk to FFE2");
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  async readStatus(): Promise<BleStatusPayload | null> {
    if (!this.charFfe3 || !this.server?.connected) return null;
    try {
      const raw = await this.charFfe3.readValue();
      const text = new TextDecoder().decode(raw);
      return parseBleStatusJson(text);
    } catch {
      return null;
    }
  }

  async scanNetworks(
    onStatus: (msg: string) => void,
    onLog: (msg: string, level?: "info" | "success" | "warn" | "error") => void
  ): Promise<WifiNetwork[]> {
    if (!this.charFfe2 || !this.charFfe1) {
      throw new Error("Miner not fully connected via Bluetooth.");
    }
    onLog("Triggering 2.4 GHz Wi-Fi scan on miner...", "info");
    await this.writeCommand("scan$$$$", onLog);

    for (let s = 4; s >= 1; s--) {
      onStatus(`Scanning channels (${s}s)...`);
      await new Promise((r) => setTimeout(r, 1000));
    }

    let scanRaw = "";
    for (let attempt = 1; attempt <= 8; attempt++) {
      onStatus(`Reading scan results (attempt ${attempt}/8)...`);
      const raw = await this.charFfe1.readValue();
      scanRaw = new TextDecoder().decode(raw);
      if (scanRaw && scanRaw.trim().length > 0) {
        onLog(`Scan results received (${scanRaw.length} bytes)`, "success");
        break;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }

    if (!scanRaw || !scanRaw.trim()) {
      onLog("Wi-Fi scan returned empty response (stock firmware EBUSY). Manual SSID works.", "warn");
      return [];
    }
    return parseWifiScanCsv(scanRaw);
  }
}

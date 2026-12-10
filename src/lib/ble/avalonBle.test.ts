import { describe, expect, it } from "vitest";
import {
  buildSetSsidCommand,
  chunkBytes,
  fromHex,
  parseBleStatusJson,
  parseWifiScanCsv,
  redactBleCommand,
  toHex,
} from "./avalonBle";

describe("ble/avalonBle", () => {
  it("encodes and decodes hex strings", () => {
    expect(toHex("none")).toBe("6e6f6e65");
    expect(fromHex("6e6f6e65")).toBe("none");
  });

  it("builds and redacts setssid commands", () => {
    const cmd = buildSetSsidCommand("MyWiFi", "secret123", 7);
    expect(cmd).toBe(`setssid,${toHex("MyWiFi")},${toHex("secret123")},6e6f6e65,7$$$$`);
    expect(redactBleCommand(cmd)).toBe(`setssid,${toHex("MyWiFi")},***,6e6f6e65,7$$$$`);
  });

  it("chunks payloads into 20-byte BLE MTU slices", () => {
    const chunks = chunkBytes(new Uint8Array(45), 20);
    expect(chunks.map((c) => c.length)).toEqual([20, 20, 5]);
  });

  it("parses, dedupes, and sorts Wi-Fi scan CSV by RSSI", () => {
    const csv = `${toHex("SlowNet")},7,-78,${toHex("FastNet")},7,-42,${toHex("SlowNet")},7,-80`;
    expect(parseWifiScanCsv(csv)).toEqual([
      { ssid: "FastNet", auth: 7, rssi: -42 },
      { ssid: "SlowNet", auth: 7, rssi: -78 },
    ]);
  });

  it("parses BLE status JSON", () => {
    expect(parseBleStatusJson('{"conn_state":2,"ip":"192.168.1.55"}\0\0')).toEqual({
      conn_state: 2,
      ip: "192.168.1.55",
    });
    expect(parseBleStatusJson("")).toBeNull();
  });
});

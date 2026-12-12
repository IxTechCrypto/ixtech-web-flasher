import { describe, expect, it } from "vitest";
import {
  buildMujinaNvsPartition,
  MUJINA_NVS_NAMESPACE,
  MUJINA_NVS_OFFSET,
  MUJINA_NVS_SIZE,
  parseMujinaNvsPartition,
  patchMergedImageWithNvs,
  summarizeNvsConfigRedacted,
  type MujinaNvsConfig,
} from "./nvs";

function independentEspRomCrc32(bytes: Uint8Array, seed = 0xffffffff): number {
  let crc = (seed ^ 0xffffffff) >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc & 1) !== 0 ? (0xedb88320 ^ (crc >>> 1)) >>> 0 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readU32LE(buf: Uint8Array, offset: number): number {
  return (
    (buf[offset] |
      (buf[offset + 1] << 8) |
      (buf[offset + 2] << 16) |
      (buf[offset + 3] << 24)) >>>
    0
  );
}

function readU16LE(buf: Uint8Array, offset: number): number {
  return (buf[offset] | (buf[offset + 1] << 8)) >>> 0;
}

function getBitmapState(page: Uint8Array, index: number): number {
  const wordOffset = 32 + Math.floor(index / 16) * 4;
  const bitShift = (index % 16) * 2;
  return (readU32LE(page, wordOffset) >>> bitShift) & 0x3;
}

describe("ESP-IDF v5.x NVS v2 generator & parser", () => {
  it("builds a 24 KiB NVS partition with valid page 0 header, independent CRC32, and uninitialized pages 1..5", () => {
    const img = buildMujinaNvsPartition({
      wifiSsid: "MyLab",
      poolPort: 42069,
    });

    expect(img.length).toBe(MUJINA_NVS_SIZE);
    expect(MUJINA_NVS_OFFSET).toBe(0x9000);
    expect(MUJINA_NVS_SIZE).toBe(0x6000);

    // Page 0 header (0..32)
    expect(readU32LE(img, 0)).toBe(0xfffffffe); // ACTIVE
    expect(readU32LE(img, 4)).toBe(0); // mSeqNumber
    expect(img[8]).toBe(0xfe); // NVS v2
    for (let i = 9; i < 28; i++) {
      expect(img[i]).toBe(0xff);
    }
    const expectedHeaderCrc = independentEspRomCrc32(img.subarray(4, 28), 0xffffffff);
    expect(readU32LE(img, 28)).toBe(expectedHeaderCrc);

    // Pages 1..5 must remain all 0xff
    for (let i = 4096; i < img.length; i++) {
      expect(img[i]).toBe(0xff);
    }
  });

  it("writes NUL-padded keys (strncpy), 0xff trailing data padding, and exact entry bitmap states", () => {
    const img = buildMujinaNvsPartition({
      wifiSsid: "LabNet",
      poolPort: 3333,
    });

    // Entry 0: namespace "mujina" (span = 1)
    expect(getBitmapState(img, 0)).toBe(0x2); // WRITTEN
    const nsEntry = img.subarray(64, 96);
    expect(nsEntry[0]).toBe(0); // nsIndex = 0
    expect(nsEntry[1]).toBe(0x01); // U8
    expect(nsEntry[2]).toBe(1); // span = 1
    expect(nsEntry[3]).toBe(0xff); // CHUNK_ANY
    expect(Array.from(nsEntry.subarray(8, 24))).toEqual([
      ...Array.from(new TextEncoder().encode(MUJINA_NVS_NAMESPACE)),
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    expect(nsEntry[24]).toBe(1); // nsId = 1
    for (let i = 25; i < 32; i++) {
      expect(nsEntry[i]).toBe(0xff);
    }

    const nsBuf28 = new Uint8Array(28);
    nsBuf28.set(nsEntry.subarray(0, 4), 0);
    nsBuf28.set(nsEntry.subarray(8, 32), 4);
    expect(readU32LE(nsEntry, 4)).toBe(independentEspRomCrc32(nsBuf28, 0xffffffff));

    // Entry 1..2: wifi_ssid = "LabNet" (7 bytes with NUL -> span = 2)
    expect(getBitmapState(img, 1)).toBe(0x2);
    expect(getBitmapState(img, 2)).toBe(0x2);
    const ssidEntry = img.subarray(64 + 32, 64 + 64);
    expect(ssidEntry[0]).toBe(1);
    expect(ssidEntry[1]).toBe(0x21); // SZ
    expect(ssidEntry[2]).toBe(2); // span = 2
    expect(readU16LE(ssidEntry, 24)).toBe(7); // "LabNet\0"
    expect(readU16LE(ssidEntry, 26)).toBe(0xffff);
    const ssidPayload = img.subarray(64 + 64, 64 + 64 + 7);
    expect(Array.from(ssidPayload)).toEqual([...Array.from(new TextEncoder().encode("LabNet")), 0]);
    expect(readU32LE(ssidEntry, 28)).toBe(independentEspRomCrc32(ssidPayload, 0xffffffff));
    // Trailing padding in data slot (bytes 7..31) must be 0xff
    for (let i = 7; i < 32; i++) {
      expect(img[64 + 64 + i]).toBe(0xff);
    }

    // Entry 3: pool_port = 3333 (U16, span = 1)
    expect(getBitmapState(img, 3)).toBe(0x2);
    const portEntry = img.subarray(64 + 3 * 32, 64 + 4 * 32);
    expect(portEntry[0]).toBe(1);
    expect(portEntry[1]).toBe(0x02); // U16
    expect(portEntry[2]).toBe(1);
    expect(readU16LE(portEntry, 24)).toBe(3333);

    // Entry 4+ must remain EMPTY (0b11)
    expect(getBitmapState(img, 4)).toBe(0x3);
    expect(getBitmapState(img, 125)).toBe(0x3);
  });

  it("handles multi-slot string spanning (>32 bytes) and full round-trip parsing", () => {
    const longPoolUser =
      "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh.nerdqx-rack-04-basement";
    const config: MujinaNvsConfig = {
      wifiSsid: "MiningVLAN",
      wifiPass: "SuperSecretWifiPass!2026",
      poolHost: "parasite.wtf",
      poolPort: 42069,
      poolUser: longPoolUser,
      poolPass: "x",
      uiTheme: "dune",
      tunerProfile: "max_hash",
      psuPreset: "4A",
    };

    const img = buildMujinaNvsPartition(config);
    const parsed = parseMujinaNvsPartition(img);

    expect(parsed).toEqual(config);
  });

  it("returns empty object for erased/uninitialized NVS and throws on CRC corruption", () => {
    const blank = new Uint8Array(MUJINA_NVS_SIZE).fill(0xff);
    expect(parseMujinaNvsPartition(blank)).toEqual({});

    const valid = buildMujinaNvsPartition({ poolHost: "parasite.wtf", poolPort: 42069 });
    const badHeader = new Uint8Array(valid);
    badHeader[28] ^= 0x01;
    expect(() => parseMujinaNvsPartition(badHeader)).toThrow(/header CRC32/i);

    const badData = new Uint8Array(valid);
    // Corrupt first byte of pool_host payload (entry 0 is ns, entry 1 is pool_host header, slot 2 is data)
    badData[64 + 2 * 32] ^= 0xff;
    expect(() => parseMujinaNvsPartition(badData)).toThrow(/data CRC32/i);
  });

  it("patches merged images when large enough and leaves shorter images unchanged", () => {
    const nvs = buildMujinaNvsPartition({ poolHost: "parasite.wtf", poolPort: 42069 });

    const shortMerged = new Uint8Array(0x4000).fill(0xaa);
    expect(patchMergedImageWithNvs(shortMerged, nvs)).toBe(shortMerged);

    const fullMerged = new Uint8Array(0x20000).fill(0x55);
    const patched = patchMergedImageWithNvs(fullMerged, nvs);
    expect(patched).not.toBe(fullMerged);
    expect(fullMerged[MUJINA_NVS_OFFSET]).toBe(0x55); // original untouched
    expect(patched.subarray(MUJINA_NVS_OFFSET, MUJINA_NVS_OFFSET + nvs.length)).toEqual(nvs);
  });

  it("redacts passwords in summaries and never leaks passwords in validation errors", () => {
    const secretWifi = "UltraSecretPass123!";
    const secretPool = "PoolSecret999";

    const summary = summarizeNvsConfigRedacted({
      wifiSsid: "MinerAP",
      wifiPass: secretWifi,
      poolHost: "parasite.wtf",
      poolPort: 42069,
      poolPass: secretPool,
    });

    expect(summary).toContain('wifi_ssid="MinerAP"');
    expect(summary).toContain("wifi_pass=***");
    expect(summary).toContain("pool_pass=***");
    expect(summary).not.toContain(secretWifi);
    expect(summary).not.toContain(secretPool);

    const tooLongPass = "a".repeat(65);
    let errMsg = "";
    try {
      buildMujinaNvsPartition({ wifiPass: tooLongPass });
    } catch (err) {
      errMsg = (err as Error).message;
    }
    expect(errMsg).toMatch(/wifiPass/i);
    expect(errMsg).not.toContain(tooLongPass);
  });
});

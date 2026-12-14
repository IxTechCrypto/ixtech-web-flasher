import { Sha256 } from "../crypto";
import type { KdimgInfo } from "./kdimg";

export const K230_VID = 0x29f1;
export const K230_PID = 0x0230;

// EP0 BootROM / U-Boot stage detection commands
export const EP0_GET_CPU_INFO = 0;
export const EP0_SET_DATA_ADDRESS = 1;
export const EP0_PROG_START = 4;
export const DEFAULT_LOADER_ADDRESS = 0x80360000;
export const BROM_PAGE_SIZE = 1000;

export const KBURN_LOADER_V2_SHA256 =
  "7ffdef7642c88a7ed28f0b3444a465abdb0b60a0b81db5bc4a09515fb8c09ce3";

// U-Boot KBURN protocol constants
export const KBURN_MEDIUM_SPI_NAND = 3;
export const KBURN_CMD_NONE = 0x00;
export const KBURN_CMD_REBOOT = 0x01;
export const KBURN_CMD_DEV_PROBE = 0x10;
export const KBURN_CMD_DEV_GET_INFO = 0x11;
export const KBURN_CMD_ERASE_LBA = 0x20;
export const KBURN_CMD_WRITE_LBA = 0x21;
export const KBURN_CMD_READ_LBA = 0x23;
export const KBURN_CMD_READ_LBA_CHUNK = 0x24;
export const KBURN_CMD_VERIFY_SHA256 = 0x25;

export const CMD_FLAG_DEV_TO_HOST = 0x8000;
export const PACKET_SIZE = 60;
export const HEADER_SIZE = 6;
export const MAX_DATA_SIZE = PACKET_SIZE - HEADER_SIZE; // 54 bytes
export const KBURN_RESULT_OK = 0x1;
export const REBOOT_MARK = 0x52626f74n;

export type K230Stage = "brom" | "uboot" | "unknown";

/**
 * Exact port of `erase_range` from `torii/src-tauri/resources/k230_flash_erase.py`.
 * Returns the spare region `[start, size]` after `writeSize` up to `partEraseSize`,
 * aligned to `mediumEraseSize`, or `null` if no spare erase is needed.
 */
export function eraseRange(
  offset: number,
  writeSize: number,
  partEraseSize: number,
  mediumEraseSize: number
): { start: number; size: number } | null {
  if (!partEraseSize) return null;
  if (!mediumEraseSize) {
    throw new Error("Device reported no erase size; cannot erase safely.");
  }
  const start = Math.ceil((offset + writeSize) / mediumEraseSize) * mediumEraseSize;
  const end = Math.floor((offset + partEraseSize) / mediumEraseSize) * mediumEraseSize;
  return end > start ? { start, size: end - start } : null;
}

/**
 * Pack a 60-byte KBURN command packet: `<HHH` header + 54-byte zero-padded payload.
 */
export function packCommandPacket(cmd: number, data: Uint8Array = new Uint8Array(0)): Uint8Array {
  if (data.length > MAX_DATA_SIZE) {
    throw new Error(`Command data too large: ${data.length} bytes (max ${MAX_DATA_SIZE})`);
  }
  const packet = new Uint8Array(PACKET_SIZE);
  const view = new DataView(packet.buffer);
  view.setUint16(0, cmd, true);
  view.setUint16(2, 0, true);
  view.setUint16(4, data.length, true);
  packet.set(data, HEADER_SIZE);
  return packet;
}

/**
 * Parse and validate a 60-byte KBURN response packet.
 */
export function parseResponsePacket(
  raw: DataView,
  expectedCmd: number,
  expectedLen?: number,
  ignoreResult = false
): Uint8Array {
  if (raw.byteLength < HEADER_SIZE) {
    throw new Error(`Response too short: ${raw.byteLength} bytes`);
  }
  const respCmd = raw.getUint16(0, true);
  const respResult = raw.getUint16(2, true);
  const respSize = raw.getUint16(4, true);

  const expectedRespCmd = expectedCmd | CMD_FLAG_DEV_TO_HOST;
  if (respCmd !== expectedRespCmd) {
    throw new Error(
      `Response cmd mismatch: got 0x${respCmd.toString(16).padStart(4, "0")}, expected 0x${expectedRespCmd.toString(16).padStart(4, "0")}`
    );
  }

  const payloadEnd = Math.min(raw.byteLength, HEADER_SIZE + respSize);
  const payload = new Uint8Array(raw.buffer, raw.byteOffset + HEADER_SIZE, payloadEnd - HEADER_SIZE);

  if (!ignoreResult && respResult !== KBURN_RESULT_OK) {
    const reason = new TextDecoder("utf-8", { fatal: false }).decode(payload).replace(/\0/g, "").trim();
    throw new Error(
      `Device error 0x${respResult.toString(16).padStart(4, "0")}${reason ? `: ${reason}` : ""}`
    );
  }

  if (expectedLen !== undefined && respSize !== expectedLen) {
    throw new Error(`Response length mismatch: expected ${expectedLen}, got ${respSize}`);
  }

  return new Uint8Array(payload);
}

/**
 * Dynamically discover bulk IN/OUT endpoint numbers from the active USB configuration.
 * BootROM exposes OUT=1 while U-Boot exposes OUT=2, so this must never be hardcoded.
 */
export function discoverBulkEndpoints(device: USBDevice): {
  interfaceNumber: number;
  epIn: number;
  epOut: number;
} {
  const cfg = device.configuration;
  if (!cfg) {
    throw new Error("USB device has no active configuration.");
  }
  for (const iface of cfg.interfaces) {
    const alt = iface.alternate;
    let epIn: number | null = null;
    let epOut: number | null = null;
    for (const ep of alt.endpoints) {
      if (ep.type !== "bulk") continue;
      if (ep.direction === "in" && epIn === null) epIn = ep.endpointNumber;
      if (ep.direction === "out" && epOut === null) epOut = ep.endpointNumber;
    }
    if (epIn !== null && epOut !== null) {
      return { interfaceNumber: iface.interfaceNumber, epIn, epOut };
    }
  }
  throw new Error("Could not find bulk IN/OUT endpoints on K230 USB device.");
}

function getBulkOutMaxPacketSize(
  device: USBDevice,
  interfaceNumber: number,
  epOut: number
): number {
  const iface = device.configuration?.interfaces.find((i) => i.interfaceNumber === interfaceNumber);
  const ep = iface?.alternate.endpoints.find(
    (e) => e.type === "bulk" && e.direction === "out" && e.endpointNumber === epOut
  );
  return ep?.packetSize && ep.packetSize > 0 ? ep.packetSize : 512;
}

async function ensureOpenAndClaimed(device: USBDevice): Promise<{
  interfaceNumber: number;
  epIn: number;
  epOut: number;
  epOutMps: number;
}> {
  if (!device.opened) {
    await device.open();
  }
  if (!device.configuration) {
    await device.selectConfiguration(1);
  }
  const eps = discoverBulkEndpoints(device);
  const epOutMps = getBulkOutMaxPacketSize(device, eps.interfaceNumber, eps.epOut);
  await device.claimInterface(eps.interfaceNumber);
  return { ...eps, epOutMps };
}

/**
 * Query EP0_GET_CPU_INFO to distinguish BootROM ("K230") from U-Boot ("Uboot Stage").
 */
export async function detectK230Stage(device: USBDevice): Promise<K230Stage> {
  const res = await device.controlTransferIn(
    {
      requestType: "vendor",
      recipient: "device",
      request: EP0_GET_CPU_INFO,
      value: 0,
      index: 0,
    },
    32
  );
  if (res.status !== "ok" || !res.data) return "unknown";
  const text = new TextDecoder("utf-8", { fatal: false }).decode(
    new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength)
  );
  if (text.includes("Uboot Stage")) return "uboot";
  if (text.includes("K230")) return "brom";
  return "unknown";
}

/**
 * Query vendor request 0 (value=1) to detect Kendryte's v2 `kburn` loader,
 * which supports SPI NAND readback (`0x23`) and on-device SHA-256 verification (`0x25`).
 */
export async function detectKburnLoaderVersion(device: USBDevice): Promise<1 | 2> {
  try {
    const res = await device.controlTransferIn(
      {
        requestType: "vendor",
        recipient: "device",
        request: 0,
        value: 1,
        index: 0,
      },
      4
    );
    if (res.status === "ok" && res.data && res.data.byteLength === 4 && res.data.getUint32(0, true) === 2) {
      return 2;
    }
  } catch {
    // Older v1 loaders stall or reject vendor request 0 with value=1
  }
  return 1;
}

/**
 * Stage 1: Upload `loader_spi_nand.bin` to K230 BootROM SRAM and jump to it.
 */
export async function bootK230Loader(
  device: USBDevice,
  loaderBytes: Uint8Array,
  onLog: (line: string) => void,
  onProgress: (pct: number) => void
): Promise<void> {
  const { interfaceNumber, epOut } = await ensureOpenAndClaimed(device);
  try {
    const addrHigh = (DEFAULT_LOADER_ADDRESS >>> 16) & 0xffff;
    const addrLow = DEFAULT_LOADER_ADDRESS & 0xffff;

    onLog(`Uploading SPI NAND loader (${loaderBytes.length} bytes) to 0x${DEFAULT_LOADER_ADDRESS.toString(16)}...`);
    await device.controlTransferOut({
      requestType: "vendor",
      recipient: "device",
      request: EP0_SET_DATA_ADDRESS,
      value: addrHigh,
      index: addrLow,
    });

    for (let offset = 0; offset < loaderBytes.length; offset += BROM_PAGE_SIZE) {
      const chunk = loaderBytes.subarray(offset, Math.min(offset + BROM_PAGE_SIZE, loaderBytes.length));
      const res = await device.transferOut(epOut, chunk as BufferSource);
      if (res.status !== "ok") {
        throw new Error(`BootROM transferOut failed: ${res.status}`);
      }
      onProgress(Math.min(100, Math.round(((offset + chunk.length) / loaderBytes.length) * 100)));
    }

    onLog("Starting K230 U-Boot loader...");
    await device.controlTransferOut({
      requestType: "vendor",
      recipient: "device",
      request: EP0_PROG_START,
      value: addrHigh,
      index: addrLow,
    });
  } finally {
    try {
      await device.releaseInterface(interfaceNumber);
    } catch {
      // ignore
    }
    try {
      await device.close();
    } catch {
      // ignore
    }
  }
}

/**
 * Poll `navigator.usb.getDevices()` for a K230 that re-enumerated in U-Boot stage.
 * Returns `null` if Chrome requires a fresh `requestDevice()` user gesture.
 */
export async function waitForUbootDevice(timeoutMs = 6000): Promise<USBDevice | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const devices = await navigator.usb.getDevices();
    for (const dev of devices) {
      if (dev.vendorId !== K230_VID || dev.productId !== K230_PID) continue;
      try {
        if (!dev.opened) await dev.open();
        if (!dev.configuration) await dev.selectConfiguration(1);
        const stage = await detectK230Stage(dev);
        if (stage === "uboot") return dev;
        await dev.close();
      } catch {
        try {
          await dev.close();
        } catch {
          // ignore
        }
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}

const KBURN_MAX_STALE_RESPONSES = 8;

async function readKburnResponse(
  device: USBDevice,
  epIn: number,
  cmd: number,
  expectedLen?: number,
  ignoreResult = false
): Promise<Uint8Array> {
  const expectedRespCmd = cmd | CMD_FLAG_DEV_TO_HOST;
  for (let discarded = 0; ; discarded++) {
    const inRes = await device.transferIn(epIn, PACKET_SIZE);
    if (inRes.status !== "ok" || !inRes.data) {
      throw new Error(`USB transferIn failed for cmd 0x${cmd.toString(16)}: ${inRes.status}`);
    }
    if (inRes.data.byteLength >= HEADER_SIZE) {
      const respCmd = inRes.data.getUint16(0, true);
      const respResult = inRes.data.getUint16(2, true);
      const respSize = inRes.data.getUint16(4, true);
      const isExpected =
        respSize <= MAX_DATA_SIZE &&
        respCmd === expectedRespCmd &&
        (cmd !== KBURN_CMD_NONE || ignoreResult || respResult === KBURN_RESULT_OK);
      if (!isExpected && discarded < KBURN_MAX_STALE_RESPONSES) {
        continue;
      }
    }
    return parseResponsePacket(inRes.data, cmd, expectedLen, ignoreResult);
  }
}

async function sendKburnCmd(
  device: USBDevice,
  epOut: number,
  epIn: number,
  cmd: number,
  data: Uint8Array,
  expectedLen?: number,
  ignoreResult = false
): Promise<Uint8Array> {
  const packet = packCommandPacket(cmd, data);
  const outRes = await device.transferOut(epOut, packet as BufferSource);
  if (outRes.status !== "ok") {
    throw new Error(`USB transferOut failed for cmd 0x${cmd.toString(16)}: ${outRes.status}`);
  }
  if (expectedLen === 0) {
    return new Uint8Array(0);
  }
  return readKburnResponse(device, epIn, cmd, expectedLen, ignoreResult);
}

async function kburnNop(device: USBDevice, epOut: number, epIn: number): Promise<void> {
  await sendKburnCmd(device, epOut, epIn, KBURN_CMD_NONE, new Uint8Array(0), undefined, true);
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Ask the v2 K230 loader (`cmd 0x25`) to compute SHA-256 over `[offset, offset + length)` on SPI NAND
 * and verify it matches `expectedSha256`.
 */
export async function verifyK230RangeSha256(
  device: USBDevice,
  epOut: number,
  epIn: number,
  offset: number,
  length: number,
  expectedSha256: string
): Promise<string> {
  const req = new Uint8Array(16);
  const reqView = new DataView(req.buffer);
  reqView.setBigUint64(0, BigInt(offset), true);
  reqView.setBigUint64(8, BigInt(length), true);

  const resp = await sendKburnCmd(device, epOut, epIn, KBURN_CMD_VERIFY_SHA256, req, 48);
  const respView = new DataView(resp.buffer, resp.byteOffset, resp.byteLength);
  const verifiedLen = Number(respView.getBigUint64(32, true));
  const actualSha256 = bytesToHex(resp.subarray(0, 32));

  if (verifiedLen !== length) {
    throw new Error(
      `SPI NAND verification length mismatch at 0x${offset.toString(16)}: expected ${length}, got ${verifiedLen}.`
    );
  }
  if (actualSha256 !== expectedSha256.toLowerCase()) {
    throw new Error(
      `SPI NAND SHA-256 mismatch at 0x${offset.toString(16)}: expected ${expectedSha256.slice(0, 12)}..., got ${actualSha256.slice(0, 12)}...`
    );
  }
  return actualSha256;
}

/**
 * Stage 2: Probe SPI NAND, erase spare regions, stream all `.kdimg` partitions, and reboot.
 */
export async function flashKdimgUboot(
  device: USBDevice,
  file: Blob,
  info: KdimgInfo,
  onLog: (line: string) => void,
  onProgress: (pct: number, partName: string) => void,
  options?: { verifyAfterWrite?: boolean }
): Promise<void> {
  const loaderVersion = await detectKburnLoaderVersion(device);
  const isV2 = loaderVersion === 2;
  const verifyAfterWrite = isV2 && options?.verifyAfterWrite !== false;
  const { interfaceNumber, epIn, epOut, epOutMps } = await ensureOpenAndClaimed(device);

  try {
    onLog(`U-Boot endpoints: IN=${epIn}, OUT=${epOut} (kburn v${loaderVersion})`);
    await kburnNop(device, epOut, epIn);

    // Probe SPI_NAND
    const probePayload = new Uint8Array([KBURN_MEDIUM_SPI_NAND, 0xff]);
    const probeResp = await sendKburnCmd(device, epOut, epIn, KBURN_CMD_DEV_PROBE, probePayload, 16);
    const probeView = new DataView(probeResp.buffer, probeResp.byteOffset, probeResp.byteLength);
    const outChunkSize = Number(probeView.getBigUint64(0, true));
    if (outChunkSize <= 0) {
      throw new Error(`Device returned invalid outChunkSize: ${outChunkSize}`);
    }

    // Get capacity & erase granularity
    const capResp = await sendKburnCmd(device, epOut, epIn, KBURN_CMD_DEV_GET_INFO, new Uint8Array(0), 32);
    const capView = new DataView(capResp.buffer, capResp.byteOffset, capResp.byteLength);
    const capacity = Number(capView.getBigUint64(0, true));
    const blkSz = Number(capView.getBigUint64(8, true));
    const eraseSize = Number(capView.getBigUint64(16, true));

    onLog(
      `SPI NAND ready: capacity=${Math.round(capacity / (1024 * 1024))} MiB, blk=${blkSz}, erase=${eraseSize}, chunk=${outChunkSize}`
    );

    const chunkStep =
      blkSz > 0 && outChunkSize >= blkSz ? Math.floor(outChunkSize / blkSz) * blkSz : outChunkSize;

    for (const part of info.parts) {
      const alignedWriteSize = blkSz > 0 ? Math.ceil(part.writeSize / blkSz) * blkSz : part.writeSize;
      const partMax =
        part.maxSize && part.maxSize > 0
          ? Math.max(part.maxSize, alignedWriteSize)
          : alignedWriteSize;
      const layoutExtent = Math.max(alignedWriteSize, partMax, part.eraseSize || 0);
      if (part.offset + layoutExtent > capacity) {
        throw new Error(
          `Partition "${part.name}" (0x${part.offset.toString(16)} + ${layoutExtent}) exceeds device capacity (${capacity}).`
        );
      }
      if (eraseSize > 0 && part.offset % eraseSize !== 0) {
        throw new Error(
          `Partition "${part.name}" offset 0x${part.offset.toString(16)} is not aligned to erase block size (${eraseSize}).`
        );
      }
    }

    const totalBytes = info.parts.reduce(
      (acc, p) => acc + (blkSz > 0 ? Math.ceil(p.writeSize / blkSz) * blkSz : p.writeSize),
      0
    );
    let writtenTotal = 0;

    for (const part of info.parts) {
      const alignedWriteSize = blkSz > 0 ? Math.ceil(part.writeSize / blkSz) * blkSz : part.writeSize;
      const partMax =
        part.maxSize && part.maxSize > 0
          ? Math.max(part.maxSize, alignedWriteSize)
          : alignedWriteSize;
      const partFlag = part.flag ?? 0n;
      const span = eraseRange(part.offset, alignedWriteSize, part.eraseSize, eraseSize);
      if (span) {
        onLog(
          `Erasing spare region 0x${span.start.toString(16).padStart(8, "0")}..0x${(span.start + span.size).toString(16).padStart(8, "0")} (${part.name})`
        );
        await kburnNop(device, epOut, epIn);
        const eraseBuf = new Uint8Array(16);
        const eraseView = new DataView(eraseBuf.buffer);
        eraseView.setBigUint64(0, BigInt(span.start), true);
        eraseView.setBigUint64(8, BigInt(span.size), true);
        await sendKburnCmd(device, epOut, epIn, KBURN_CMD_ERASE_LBA, eraseBuf);
      }

      onLog(`Writing ${part.name} @ 0x${part.offset.toString(16).padStart(8, "0")} (${Math.round(part.writeSize / 1024)} KiB)...`);
      await kburnNop(device, epOut, epIn);
      const writeCfg = new Uint8Array(32);
      const writeView = new DataView(writeCfg.buffer);
      writeView.setBigUint64(0, BigInt(part.offset), true);
      writeView.setBigUint64(8, BigInt(alignedWriteSize), true);
      writeView.setBigUint64(16, BigInt(partMax), true);
      writeView.setBigUint64(24, partFlag, true);
      await sendKburnCmd(device, epOut, epIn, KBURN_CMD_WRITE_LBA, writeCfg);

      const writeHasher = verifyAfterWrite ? new Sha256() : null;
      let partSent = 0;
      while (partSent < alignedWriteSize) {
        const remaining = alignedWriteSize - partSent;
        const expected = Math.min(outChunkSize, remaining);
        const want = Math.min(chunkStep, remaining);
        const chunk = new Uint8Array(want);
        if (partSent < part.contentSize) {
          const fileWant = Math.min(want, part.contentSize - partSent);
          const slice = new Uint8Array(
            await file
              .slice(part.contentOffset + partSent, part.contentOffset + partSent + fileWant)
              .arrayBuffer()
          );
          chunk.set(slice, 0);
          if (fileWant < want) {
            const ffEnd = Math.min(want, Math.max(fileWant, part.writeSize - partSent));
            chunk.fill(0xff, fileWant, ffEnd);
            if (ffEnd < want) {
              chunk.fill(0x00, ffEnd);
            }
          }
        } else if (partSent < part.writeSize) {
          const ffEnd = Math.min(want, part.writeSize - partSent);
          chunk.fill(0xff, 0, ffEnd);
          if (ffEnd < want) {
            chunk.fill(0x00, ffEnd);
          }
        } else {
          chunk.fill(0x00);
        }

        const outRes = await device.transferOut(epOut, chunk);
        if (outRes.status !== "ok") {
          throw new Error(`Chunk write failed for ${part.name}: ${outRes.status}`);
        }
        if (want < expected && epOutMps > 0 && want % epOutMps === 0) {
          const zlpRes = await device.transferOut(epOut, new Uint8Array(0));
          if (zlpRes.status !== "ok") {
            throw new Error(`USB ZLP write failed for ${part.name}: ${zlpRes.status}`);
          }
        }
        writeHasher?.update(chunk);
        partSent += want;
        writtenTotal += want;
        onProgress(Math.min(100, Math.round((writtenTotal / totalBytes) * 100)), part.name);
      }

      await readKburnResponse(device, epIn, KBURN_CMD_WRITE_LBA);
      await kburnNop(device, epOut, epIn);

      if (verifyAfterWrite && writeHasher && alignedWriteSize > 0) {
        await verifyK230RangeSha256(
          device,
          epOut,
          epIn,
          part.offset,
          alignedWriteSize,
          writeHasher.digestHex()
        );
        onLog(`Verified ${part.name} SHA-256 on SPI NAND.`);
      }
    }

    onLog("All partitions written. Sending reboot command...");
    try {
      await kburnNop(device, epOut, epIn);
      const rebootBuf = new Uint8Array(8);
      new DataView(rebootBuf.buffer).setBigUint64(0, REBOOT_MARK, true);
      await sendKburnCmd(device, epOut, epIn, KBURN_CMD_REBOOT, rebootBuf, 0);
    } catch {
      // Expected when the device immediately resets mid-USB-transfer
    }
    onLog("Nano 3S reboot triggered.");
  } finally {
    try {
      await device.releaseInterface(interfaceNumber);
    } catch {
      // ignore
    }
    try {
      await device.close();
    } catch {
      // ignore
    }
  }
}

export interface BackupNano3sOptions {
  onLog: (line: string) => void;
  onProgress: (pct: number, label: string) => void;
  verifyOnDevice?: boolean;
  maxBytes?: number;
}

/**
 * Read the full Nano 3S SPI NAND (256 MiB) into a downloadable Blob using Kendryte's v2 kburn loader,
 * and optionally verify the resulting SHA-256 directly on-device (`cmd 0x25`).
 */
export async function backupNano3sSpiNand(
  device: USBDevice,
  options: BackupNano3sOptions
): Promise<{ blob: Blob; sha256: string; capacity: number }> {
  const loaderVersion = await detectKburnLoaderVersion(device);
  if (loaderVersion !== 2) {
    throw new Error(
      "SPI NAND backup requires the v2 K230 loader. Re-enter USB boot mode and try again."
    );
  }

  const { interfaceNumber, epIn, epOut } = await ensureOpenAndClaimed(device);

  try {
    await kburnNop(device, epOut, epIn);

    const probePayload = new Uint8Array([KBURN_MEDIUM_SPI_NAND, 0xff]);
    const probeResp = await sendKburnCmd(device, epOut, epIn, KBURN_CMD_DEV_PROBE, probePayload, 16);
    const probeView = new DataView(probeResp.buffer, probeResp.byteOffset, probeResp.byteLength);
    const inChunkSize = Number(probeView.getBigUint64(8, true));
    if (!Number.isSafeInteger(inChunkSize) || inChunkSize < 1 || inChunkSize > 65535) {
      throw new Error(`Invalid K230 read chunk size: ${inChunkSize}`);
    }

    const capResp = await sendKburnCmd(device, epOut, epIn, KBURN_CMD_DEV_GET_INFO, new Uint8Array(0), 32);
    const capView = new DataView(capResp.buffer, capResp.byteOffset, capResp.byteLength);
    const capacity = Number(capView.getBigUint64(0, true));
    const readLength = options.maxBytes ? Math.min(options.maxBytes, capacity) : capacity;
    if (readLength <= 0) {
      throw new Error(`Invalid SPI NAND capacity: ${capacity}`);
    }

    options.onLog(
      `Starting SPI NAND backup (${Math.round(readLength / (1024 * 1024))} MiB, chunk=${inChunkSize})...`
    );

    const readReq = new Uint8Array(16);
    const readView = new DataView(readReq.buffer);
    readView.setBigUint64(0, 0n, true);
    readView.setBigUint64(8, BigInt(readLength), true);
    await sendKburnCmd(device, epOut, epIn, KBURN_CMD_READ_LBA, readReq);

    const hasher = new Sha256();
    const blobParts: Blob[] = [];
    const FLUSH_SIZE = 1024 * 1024;
    let stageBuf = new Uint8Array(FLUSH_SIZE + inChunkSize);
    let stageOffset = 0;
    let received = 0;
    let hasNonBlank = false;
    let lastPct = -1;

    while (received < readLength) {
      const want = Math.min(readLength - received, inChunkSize);
      const inRes = await device.transferIn(epIn, HEADER_SIZE + want);
      if (inRes.status !== "ok" || !inRes.data) {
        throw new Error(`USB transferIn failed during backup: ${inRes.status}`);
      }
      const chunk = parseResponsePacket(inRes.data, KBURN_CMD_READ_LBA_CHUNK, want);
      hasher.update(chunk);
      if (!hasNonBlank) {
        hasNonBlank = chunk.some((b) => b !== 0 && b !== 0xff);
      }

      stageBuf.set(chunk, stageOffset);
      stageOffset += chunk.length;
      received += chunk.length;

      if (stageOffset >= FLUSH_SIZE || received === readLength) {
        blobParts.push(new Blob([stageBuf.subarray(0, stageOffset) as BlobPart]));
        stageOffset = 0;
      }

      const pct = Math.floor((received * 100) / readLength);
      if (pct !== lastPct) {
        lastPct = pct;
        options.onProgress(pct, `Reading SPI NAND (${pct}%)`);
      }
    }

    // Final completion packet for KBURN_CMD_READ_LBA_CHUNK
    await readKburnResponse(device, epIn, KBURN_CMD_READ_LBA_CHUNK);

    if (!hasNonBlank) {
      throw new Error("SPI NAND appears completely blank. Aborting backup.");
    }

    const digest = hasher.digestHex();
    if (options.verifyOnDevice !== false) {
      options.onProgress(100, "Verifying backup SHA-256 on Nano 3S...");
      await verifyK230RangeSha256(device, epOut, epIn, 0, readLength, digest);
      options.onLog(`Backup verified on-device (SHA-256: ${digest.slice(0, 16)}...).`);
    }

    return {
      blob: new Blob(blobParts, { type: "application/octet-stream" }),
      sha256: digest,
      capacity,
    };
  } finally {
    try {
      await device.releaseInterface(interfaceNumber);
    } catch {
      // ignore
    }
    try {
      await device.close();
    } catch {
      // ignore
    }
  }
}

export const NANO3S_SPI_NAND_CAPACITY_BYTES = 256 * 1024 * 1024;

export interface RestoreNano3sBackupOptions {
  onLog: (line: string) => void;
  onProgress: (pct: number, label: string) => void;
  expectedSha256?: string;
  verifyAfterWrite?: boolean;
}

/**
 * Restore a full 256 MiB raw SPI NAND `.bin` factory backup onto the Nano 3S
 * in `eraseSize`-aligned runs (erasing all-0xFF blocks, writing non-blank blocks),
 * then verify the full 256 MiB SHA-256 on-device (`cmd 0x25`) and reboot.
 */
export async function restoreNano3sRawBackup(
  device: USBDevice,
  file: Blob,
  options: RestoreNano3sBackupOptions
): Promise<{ sha256: string; capacity: number }> {
  const loaderVersion = await detectKburnLoaderVersion(device);
  const isV2 = loaderVersion === 2;
  const verifyAfterWrite = isV2 && options.verifyAfterWrite !== false;
  const { interfaceNumber, epIn, epOut, epOutMps } = await ensureOpenAndClaimed(device);

  try {
    options.onLog(`U-Boot endpoints: IN=${epIn}, OUT=${epOut} (kburn v${loaderVersion})`);
    await kburnNop(device, epOut, epIn);

    const probePayload = new Uint8Array([KBURN_MEDIUM_SPI_NAND, 0xff]);
    const probeResp = await sendKburnCmd(device, epOut, epIn, KBURN_CMD_DEV_PROBE, probePayload, 16);
    const probeView = new DataView(probeResp.buffer, probeResp.byteOffset, probeResp.byteLength);
    const outChunkSize = Number(probeView.getBigUint64(0, true));
    if (!Number.isSafeInteger(outChunkSize) || outChunkSize <= 0) {
      throw new Error(`Device returned invalid outChunkSize: ${outChunkSize}`);
    }

    const capResp = await sendKburnCmd(device, epOut, epIn, KBURN_CMD_DEV_GET_INFO, new Uint8Array(0), 32);
    const capView = new DataView(capResp.buffer, capResp.byteOffset, capResp.byteLength);
    const capacity = Number(capView.getBigUint64(0, true));
    const blkSz = Number(capView.getBigUint64(8, true));
    const eraseSize = Number(capView.getBigUint64(16, true));

    if (!Number.isSafeInteger(capacity) || capacity <= 0 || !Number.isSafeInteger(eraseSize) || eraseSize <= 0 || capacity % eraseSize !== 0) {
      throw new Error(`Invalid SPI NAND geometry: capacity=${capacity}, erase=${eraseSize}`);
    }
    if (file.size !== capacity) {
      throw new Error(
        `Backup size mismatch: expected ${capacity} bytes (${Math.round(capacity / (1024 * 1024))} MiB), got ${file.size} bytes.`
      );
    }

    options.onLog(
      `Restoring ${Math.round(capacity / (1024 * 1024))} MiB raw backup (blk=${blkSz}, erase=${eraseSize}, chunk=${outChunkSize})...`
    );

    const chunkStep =
      blkSz > 0 && outChunkSize >= blkSz ? Math.floor(outChunkSize / blkSz) * blkSz : outChunkSize;
    const MAX_ERASE_RUN = 4 * 1024 * 1024;
    const MAX_WRITE_RUN = 1024 * 1024;
    const fullHasher = new Sha256();
    let lastPct = -1;

    let eraseStart = -1;
    let eraseLen = 0;
    let writeStart = -1;
    const writeBlocks: Uint8Array[] = [];
    let writeLen = 0;

    const flushErase = async () => {
      if (eraseStart < 0 || eraseLen <= 0) return;
      await kburnNop(device, epOut, epIn);
      const eraseBuf = new Uint8Array(16);
      const eraseView = new DataView(eraseBuf.buffer);
      eraseView.setBigUint64(0, BigInt(eraseStart), true);
      eraseView.setBigUint64(8, BigInt(eraseLen), true);
      await sendKburnCmd(device, epOut, epIn, KBURN_CMD_ERASE_LBA, eraseBuf);
      eraseStart = -1;
      eraseLen = 0;
    };

    const flushWrite = async () => {
      if (writeStart < 0 || writeLen <= 0) return;
      await kburnNop(device, epOut, epIn);
      const writeCfg = new Uint8Array(32);
      const writeView = new DataView(writeCfg.buffer);
      writeView.setBigUint64(0, BigInt(writeStart), true);
      writeView.setBigUint64(8, BigInt(writeLen), true);
      writeView.setBigUint64(16, BigInt(capacity - writeStart), true);
      writeView.setBigUint64(24, 0n, true);
      await sendKburnCmd(device, epOut, epIn, KBURN_CMD_WRITE_LBA, writeCfg);

      const mergedRun = new Uint8Array(writeLen);
      let copyPos = 0;
      for (const blk of writeBlocks) {
        mergedRun.set(blk, copyPos);
        copyPos += blk.length;
      }

      let sent = 0;
      while (sent < writeLen) {
        const remaining = writeLen - sent;
        const expected = Math.min(outChunkSize, remaining);
        const want = Math.min(chunkStep, remaining);
        const chunk = mergedRun.subarray(sent, sent + want);
        const outRes = await device.transferOut(epOut, chunk as BufferSource);
        if (outRes.status !== "ok") {
          throw new Error(`Chunk write failed at 0x${(writeStart + sent).toString(16)}: ${outRes.status}`);
        }
        if (want < expected && epOutMps > 0 && want % epOutMps === 0) {
          const zlpRes = await device.transferOut(epOut, new Uint8Array(0));
          if (zlpRes.status !== "ok") {
            throw new Error(`USB ZLP write failed at 0x${(writeStart + sent).toString(16)}: ${zlpRes.status}`);
          }
        }
        sent += want;
      }

      await readKburnResponse(device, epIn, KBURN_CMD_WRITE_LBA);
      await kburnNop(device, epOut, epIn);

      writeStart = -1;
      writeBlocks.length = 0;
      writeLen = 0;
    };

    for (let offset = 0; offset < capacity; offset += eraseSize) {
      const block = new Uint8Array(await file.slice(offset, offset + eraseSize).arrayBuffer());
      fullHasher.update(block);
      const isBlank = block.every((b) => b === 0xff);

      if (isBlank) {
        if (writeLen > 0) await flushWrite();
        if (eraseStart < 0) eraseStart = offset;
        eraseLen += eraseSize;
        if (eraseLen >= MAX_ERASE_RUN) await flushErase();
      } else {
        if (eraseLen > 0) await flushErase();
        if (writeStart < 0) writeStart = offset;
        writeBlocks.push(block);
        writeLen += eraseSize;
        if (writeLen >= MAX_WRITE_RUN) await flushWrite();
      }

      const pct = Math.min(98, Math.floor(((offset + eraseSize) * 98) / capacity));
      if (pct !== lastPct) {
        lastPct = pct;
        options.onProgress(pct, `Restoring factory NAND (${pct}%)`);
      }
    }

    await flushErase();
    await flushWrite();

    const actualSha256 = fullHasher.digestHex();
    if (options.expectedSha256 && actualSha256 !== options.expectedSha256.toLowerCase()) {
      throw new Error(
        `Backup SHA-256 mismatch: expected ${options.expectedSha256.slice(0, 12)}..., got ${actualSha256.slice(0, 12)}...`
      );
    }

    if (verifyAfterWrite) {
      options.onProgress(99, "Verifying all 256 MiB on Nano 3S...");
      await verifyK230RangeSha256(device, epOut, epIn, 0, capacity, actualSha256);
      options.onLog("Verified full SPI NAND restore SHA-256 on-device.");
    }

    options.onLog("Factory restore written. Sending reboot command...");
    try {
      await kburnNop(device, epOut, epIn);
      const rebootBuf = new Uint8Array(8);
      new DataView(rebootBuf.buffer).setBigUint64(0, REBOOT_MARK, true);
      await sendKburnCmd(device, epOut, epIn, KBURN_CMD_REBOOT, rebootBuf, 0);
    } catch {
      // Expected when the device immediately resets mid-USB-transfer
    }
    options.onProgress(100, "Complete");
    options.onLog("Nano 3S reboot triggered.");

    return { sha256: actualSha256, capacity };
  } finally {
    try {
      await device.releaseInterface(interfaceNumber);
    } catch {
      // ignore
    }
    try {
      await device.close();
    } catch {
      // ignore
    }
  }
}

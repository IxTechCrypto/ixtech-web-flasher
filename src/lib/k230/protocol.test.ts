import { describe, expect, it, vi } from "vitest";
import { Sha256 } from "../crypto";
import {
  CMD_FLAG_DEV_TO_HOST,
  discoverBulkEndpoints,
  eraseRange,
  KBURN_CMD_DEV_GET_INFO,
  KBURN_CMD_DEV_PROBE,
  KBURN_CMD_ERASE_LBA,
  KBURN_CMD_NONE,
  KBURN_CMD_REBOOT,
  KBURN_CMD_VERIFY_SHA256,
  KBURN_CMD_WRITE_LBA,
  KBURN_RESULT_OK,
  packCommandPacket,
  PACKET_SIZE,
  parseResponsePacket,
  restoreNano3sRawBackup,
} from "./protocol";

describe("k230/protocol", () => {
  it("computes spare erase ranges matching k230_flash_erase.py", () => {
    expect(eraseRange(0, 1024, 0, 128 * 1024)).toBeNull();
    expect(() => eraseRange(0, 1024, 256 * 1024, 0)).toThrow();
    expect(eraseRange(0x100000, 100 * 1024, 512 * 1024, 128 * 1024)).toEqual({
      start: 0x100000 + 128 * 1024,
      size: 384 * 1024,
    });
  });

  it("packs 60-byte command packets and validates responses", () => {
    const pkt = packCommandPacket(KBURN_CMD_DEV_PROBE, new Uint8Array([3, 0xff]));
    expect(pkt.length).toBe(PACKET_SIZE);
    const view = new DataView(pkt.buffer);
    expect(view.getUint16(0, true)).toBe(KBURN_CMD_DEV_PROBE);
    expect(view.getUint16(4, true)).toBe(2);

    const resp = new Uint8Array(PACKET_SIZE);
    const rv = new DataView(resp.buffer);
    rv.setUint16(0, KBURN_CMD_DEV_PROBE | CMD_FLAG_DEV_TO_HOST, true);
    rv.setUint16(2, KBURN_RESULT_OK, true);
    rv.setUint16(4, 2, true);
    resp[6] = 0xaa;
    resp[7] = 0xbb;
    expect(parseResponsePacket(rv, KBURN_CMD_DEV_PROBE, 2)).toEqual(new Uint8Array([0xaa, 0xbb]));
  });

  it("discovers bulk endpoints dynamically", () => {
    const mockDevice = {
      configuration: {
        interfaces: [
          {
            interfaceNumber: 0,
            alternate: {
              endpoints: [
                { type: "bulk", direction: "in", endpointNumber: 1 },
                { type: "bulk", direction: "out", endpointNumber: 2 },
              ],
            },
          },
        ],
      },
    } as unknown as USBDevice;

    expect(discoverBulkEndpoints(mockDevice)).toEqual({
      interfaceNumber: 0,
      epIn: 1,
      epOut: 2,
    });
  });

  it("restores a raw backup with erase for 0xFF blocks, write for data, and on-device SHA-256 verify", async () => {
    const eraseSize = 128 * 1024;
    const capacity = 4 * eraseSize; // 512 KiB synthetic NAND
    const backup = new Uint8Array(capacity).fill(0xff);
    // Block 1 (0x20000..0x40000) has data; Blocks 0, 2, 3 are all-0xFF
    for (let i = 0; i < eraseSize; i++) {
      backup[eraseSize + i] = (i * 7 + 3) & 0xff;
    }
    const expectedShaBytes = new Sha256().update(backup).digest();
    const expectedShaHex = new Sha256().update(backup).digestHex();

    const makeResp = (cmd: number, payload: Uint8Array) => {
      const pkt = new Uint8Array(PACKET_SIZE);
      const rv = new DataView(pkt.buffer);
      rv.setUint16(0, cmd | CMD_FLAG_DEV_TO_HOST, true);
      rv.setUint16(2, KBURN_RESULT_OK, true);
      rv.setUint16(4, payload.length, true);
      pkt.set(payload, 6);
      return rv;
    };

    const cmds: number[] = [];
    const writePayloads: Uint8Array[] = [];
    let activeWriteRemaining = 0;
    const replyQueue: DataView[] = [];

    const mockDevice = {
      opened: true,
      configuration: {
        interfaces: [
          {
            interfaceNumber: 0,
            alternate: {
              endpoints: [
                { type: "bulk", direction: "in", endpointNumber: 1 },
                { type: "bulk", direction: "out", endpointNumber: 2 },
              ],
            },
          },
        ],
      },
      open: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      selectConfiguration: vi.fn(async () => {}),
      claimInterface: vi.fn(async () => {}),
      releaseInterface: vi.fn(async () => {}),
      controlTransferIn: vi.fn(async () => {
        const v2 = new DataView(new ArrayBuffer(4));
        v2.setUint32(0, 2, true);
        return { status: "ok", data: v2 };
      }),
      transferOut: vi.fn(async (_ep: number, data: BufferSource) => {
        const bytes =
          data instanceof ArrayBuffer
            ? new Uint8Array(data)
            : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);

        if (activeWriteRemaining > 0) {
          writePayloads.push(new Uint8Array(bytes));
          activeWriteRemaining -= bytes.length;
          if (activeWriteRemaining === 0) {
            replyQueue.push(makeResp(KBURN_CMD_WRITE_LBA, new Uint8Array(0)));
          }
          return { status: "ok", bytesWritten: bytes.length };
        }

        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const cmd = view.getUint16(0, true);
        cmds.push(cmd);

        if (cmd === KBURN_CMD_NONE) {
          // v2 loader returns data_size = 0 for KBURN_CMD_NONE; inject 1 stale packet first to verify draining
          if (cmds.length === 1) {
            replyQueue.push(makeResp(KBURN_CMD_DEV_PROBE, new Uint8Array(0)));
          }
          replyQueue.push(makeResp(KBURN_CMD_NONE, new Uint8Array(0)));
        } else if (cmd === KBURN_CMD_DEV_PROBE) {
          const p = new Uint8Array(16);
          new DataView(p.buffer).setBigUint64(0, 65536n, true);
          replyQueue.push(makeResp(KBURN_CMD_DEV_PROBE, p));
        } else if (cmd === KBURN_CMD_DEV_GET_INFO) {
          const p = new Uint8Array(32);
          const pv = new DataView(p.buffer);
          pv.setBigUint64(0, BigInt(capacity), true);
          pv.setBigUint64(8, 2048n, true);
          pv.setBigUint64(16, BigInt(eraseSize), true);
          replyQueue.push(makeResp(KBURN_CMD_DEV_GET_INFO, p));
        } else if (cmd === KBURN_CMD_ERASE_LBA) {
          replyQueue.push(makeResp(KBURN_CMD_ERASE_LBA, new Uint8Array(0)));
        } else if (cmd === KBURN_CMD_WRITE_LBA) {
          activeWriteRemaining = Number(view.getBigUint64(6 + 8, true));
          // v2 loader returns data_size = 0 for KBURN_CMD_WRITE_LBA config
          replyQueue.push(makeResp(KBURN_CMD_WRITE_LBA, new Uint8Array(0)));
        } else if (cmd === KBURN_CMD_VERIFY_SHA256) {
          const p = new Uint8Array(48);
          p.set(expectedShaBytes, 0);
          new DataView(p.buffer).setBigUint64(32, BigInt(capacity), true);
          replyQueue.push(makeResp(KBURN_CMD_VERIFY_SHA256, p));
        }
        return { status: "ok", bytesWritten: bytes.length };
      }),
      transferIn: vi.fn(async () => {
        const next = replyQueue.shift() ?? new DataView(new ArrayBuffer(PACKET_SIZE));
        return { status: "ok", data: next };
      }),
    } as unknown as USBDevice;

    const result = await restoreNano3sRawBackup(mockDevice, new Blob([backup]), {
      onLog: () => {},
      onProgress: () => {},
      expectedSha256: expectedShaHex,
      verifyAfterWrite: true,
    });

    expect(result).toEqual({ sha256: expectedShaHex, capacity });
    expect(cmds).toContain(KBURN_CMD_ERASE_LBA);
    expect(cmds).toContain(KBURN_CMD_WRITE_LBA);
    expect(cmds).toContain(KBURN_CMD_VERIFY_SHA256);
    expect(cmds).toContain(KBURN_CMD_REBOOT);
    expect(writePayloads.reduce((acc, c) => acc + c.length, 0)).toBe(eraseSize);

    await expect(
      restoreNano3sRawBackup(mockDevice, new Blob([new Uint8Array(1024)]), {
        onLog: () => {},
        onProgress: () => {},
      })
    ).rejects.toThrow(/Backup size mismatch/i);
  });
});

import { describe, expect, it } from "vitest";
import {
  CMD_FLAG_DEV_TO_HOST,
  discoverBulkEndpoints,
  eraseRange,
  KBURN_CMD_DEV_PROBE,
  KBURN_RESULT_OK,
  packCommandPacket,
  PACKET_SIZE,
  parseResponsePacket,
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
});

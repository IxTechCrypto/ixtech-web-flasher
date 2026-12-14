import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Nano3sBlePanel } from "../components/Nano3sBlePanel";
import { Nano3sFlashPanel } from "../components/Nano3sFlashPanel";
import {
  AVALON_BLE_SERVICE_UUID,
  AVALON_CHAR_FFE1_SCAN,
  AVALON_CHAR_FFE2_WRITE,
  AVALON_CHAR_FFE3_STATUS,
  toHex,
} from "../lib/ble/avalonBle";
import { crc32, Sha256 } from "../lib/crypto";
import {
  KDIMG_HEADER_MAGIC,
  KDIMG_HEADER_SIZE,
  KDIMG_PART_MAGIC,
  KDIMG_PART_SIZE,
} from "../lib/k230/kdimg";
import {
  EP0_GET_CPU_INFO,
  EP0_PROG_START,
  EP0_SET_DATA_ADDRESS,
  K230_PID,
  K230_VID,
  KBURN_CMD_DEV_GET_INFO,
  KBURN_CMD_DEV_PROBE,
  KBURN_CMD_ERASE_LBA,
  KBURN_CMD_NONE,
  KBURN_CMD_REBOOT,
  KBURN_CMD_WRITE_LBA,
  KBURN_MEDIUM_SPI_NAND,
  KBURN_RESULT_OK,
  PACKET_SIZE,
  REBOOT_MARK,
} from "../lib/k230/protocol";

interface SyntheticPartSpec {
  name: string;
  offset: number;
  eraseSize?: number;
  content: Uint8Array;
}

function buildSyntheticKdimg(
  version: number,
  chip: string,
  board: string,
  parts: SyntheticPartSpec[]
): Uint8Array {
  const tableLen = parts.length * KDIMG_PART_SIZE;
  let contentOffset = KDIMG_HEADER_SIZE + tableLen;
  const table = new Uint8Array(tableLen);
  const payloads: Uint8Array[] = [];

  parts.forEach((p, idx) => {
    const raw = new Uint8Array(KDIMG_PART_SIZE);
    const v = new DataView(raw.buffer);
    v.setUint32(0, KDIMG_PART_MAGIC, true);
    v.setUint32(4, p.offset, true);
    v.setUint32(8, p.content.length, true);
    v.setUint32(12, p.eraseSize ?? 0, true);
    const [contentAt, shaAt, nameAt] = version >= 2 ? [32, 40, 72] : [24, 32, 64];
    v.setUint32(contentAt, contentOffset, true);
    v.setUint32(contentAt + 4, p.content.length, true);
    const digest = new Sha256().update(p.content).digest();
    raw.set(digest, shaAt);
    raw.set(new TextEncoder().encode(p.name), nameAt);
    table.set(raw, idx * KDIMG_PART_SIZE);
    payloads.push(p.content);
    contentOffset += p.content.length;
  });

  const header = new Uint8Array(KDIMG_HEADER_SIZE);
  const hv = new DataView(header.buffer);
  hv.setUint32(0, KDIMG_HEADER_MAGIC, true);
  hv.setUint32(12, version, true);
  hv.setUint32(16, parts.length, true);
  hv.setUint32(20, crc32(table), true);
  header.set(new TextEncoder().encode("v5.3.0-test"), 24);
  header.set(new TextEncoder().encode(chip), 56);
  header.set(new TextEncoder().encode(board), 88);
  hv.setUint32(4, crc32(header), true);

  const out = new Uint8Array(contentOffset);
  out.set(header, 0);
  out.set(table, KDIMG_HEADER_SIZE);
  let pos = KDIMG_HEADER_SIZE + tableLen;
  for (const pl of payloads) {
    out.set(pl, pos);
    pos += pl.length;
  }
  return out;
}

function makePatternBytes(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = (i * 31 + seed) & 0xff;
  }
  return out;
}

function makeKburnResponse(cmd: number, result: number, payload: Uint8Array): DataView {
  const pkt = new Uint8Array(PACKET_SIZE);
  const view = new DataView(pkt.buffer);
  view.setUint16(0, cmd | 0x8000, true);
  view.setUint16(2, result, true);
  view.setUint16(4, payload.length, true);
  pkt.set(payload, 6);
  return view;
}

function toUint8Array(data: BufferSource): Uint8Array {
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

interface MockK230Recorder {
  stageTransitions: string[];
  loaderBytes: Uint8Array;
  erasedSpans: Array<{ start: number; size: number }>;
  writtenPartitions: Array<{ offset: number; writeSize: number; bytes: Uint8Array }>;
  rebooted: boolean;
  probeMedium: number | null;
}

function createMockK230Usb(options?: { failOpenWith?: Error }) {
  let stage: "brom" | "uboot" = "brom";
  const loaderChunks: Uint8Array[] = [];
  const inQueue: DataView[] = [];
  let remainingWriteBytes = 0;
  let currentPartOffset = 0;
  let currentPartWriteSize = 0;
  let currentPartChunks: Uint8Array[] = [];

  const recorder: MockK230Recorder = {
    stageTransitions: ["brom"],
    loaderBytes: new Uint8Array(0),
    erasedSpans: [],
    writtenPartitions: [],
    rebooted: false,
    probeMedium: null,
  };

  const makeConfig = (epIn: number, epOut: number): USBConfiguration =>
    ({
      configurationValue: 1,
      configurationName: "mock",
      interfaces: [
        {
          interfaceNumber: 0,
          claimed: false,
          alternate: {
            alternateSetting: 0,
            interfaceClass: 0xff,
            interfaceSubclass: 0,
            interfaceProtocol: 0,
            interfaceName: "kburn",
            endpoints: [
              { endpointNumber: epIn, direction: "in", type: "bulk", packetSize: 512 },
              { endpointNumber: epOut, direction: "out", type: "bulk", packetSize: 512 },
            ],
          },
          alternates: [],
        },
      ],
    }) as unknown as USBConfiguration;

  const device = {
    vendorId: K230_VID,
    productId: K230_PID,
    opened: false,
    configuration: null as USBConfiguration | null,
    open: vi.fn(async () => {
      if (options?.failOpenWith) {
        throw options.failOpenWith;
      }
      device.opened = true;
    }),
    close: vi.fn(async () => {
      device.opened = false;
      device.configuration = null;
    }),
    selectConfiguration: vi.fn(async () => {
      device.configuration = stage === "brom" ? makeConfig(1, 1) : makeConfig(1, 2);
    }),
    claimInterface: vi.fn(async () => {}),
    releaseInterface: vi.fn(async () => {}),
    controlTransferIn: vi.fn(async (setup: USBControlTransferParameters) => {
      if (setup.request === EP0_GET_CPU_INFO) {
        const text = stage === "brom" ? "K230" : "Uboot Stage";
        const bytes = new TextEncoder().encode(text);
        return {
          status: "ok" as USBTransferStatus,
          data: new DataView(bytes.buffer),
        };
      }
      return { status: "stall" as USBTransferStatus };
    }),
    controlTransferOut: vi.fn(async (setup: USBControlTransferParameters) => {
      if (setup.request === EP0_SET_DATA_ADDRESS) {
        return { status: "ok" as USBTransferStatus, bytesWritten: 0 };
      }
      if (setup.request === EP0_PROG_START) {
        const total = loaderChunks.reduce((acc, c) => acc + c.length, 0);
        const merged = new Uint8Array(total);
        let pos = 0;
        for (const c of loaderChunks) {
          merged.set(c, pos);
          pos += c.length;
        }
        recorder.loaderBytes = merged;
        stage = "uboot";
        recorder.stageTransitions.push("uboot");
        device.configuration = null;
        return { status: "ok" as USBTransferStatus, bytesWritten: 0 };
      }
      return { status: "stall" as USBTransferStatus, bytesWritten: 0 };
    }),
    transferOut: vi.fn(async (endpointNumber: number, data: BufferSource) => {
      const bytes = toUint8Array(data);
      if (stage === "brom") {
        expect(endpointNumber).toBe(1);
        loaderChunks.push(new Uint8Array(bytes));
        return { status: "ok" as USBTransferStatus, bytesWritten: bytes.byteLength };
      }

      expect(endpointNumber).toBe(2);
      if (remainingWriteBytes > 0) {
        if (bytes.byteLength === 0) {
          return { status: "ok" as USBTransferStatus, bytesWritten: 0 };
        }
        currentPartChunks.push(new Uint8Array(bytes));
        remainingWriteBytes -= bytes.byteLength;
        if (remainingWriteBytes === 0) {
          const total = currentPartChunks.reduce((acc, c) => acc + c.length, 0);
          const merged = new Uint8Array(total);
          let pos = 0;
          for (const c of currentPartChunks) {
            merged.set(c, pos);
            pos += c.length;
          }
          recorder.writtenPartitions.push({
            offset: currentPartOffset,
            writeSize: currentPartWriteSize,
            bytes: merged,
          });
          inQueue.push(makeKburnResponse(KBURN_CMD_WRITE_LBA, KBURN_RESULT_OK, new Uint8Array(0)));
        }
        return { status: "ok" as USBTransferStatus, bytesWritten: bytes.byteLength };
      }

      if (bytes.byteLength === 0) {
        return { status: "ok" as USBTransferStatus, bytesWritten: 0 };
      }

      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const cmd = view.getUint16(0, true);
      const dataLen = view.getUint16(4, true);
      const payload = bytes.subarray(6, 6 + dataLen);

      switch (cmd) {
        case KBURN_CMD_NONE: {
          inQueue.push(makeKburnResponse(KBURN_CMD_NONE, KBURN_RESULT_OK, new Uint8Array(16)));
          break;
        }
        case KBURN_CMD_DEV_PROBE: {
          recorder.probeMedium = payload[0] ?? null;
          const resp = new Uint8Array(16);
          new DataView(resp.buffer).setBigUint64(0, 4096n, true);
          inQueue.push(makeKburnResponse(KBURN_CMD_DEV_PROBE, KBURN_RESULT_OK, resp));
          break;
        }
        case KBURN_CMD_DEV_GET_INFO: {
          const resp = new Uint8Array(32);
          const rv = new DataView(resp.buffer);
          rv.setBigUint64(0, 256n * 1024n * 1024n, true);
          rv.setBigUint64(8, 2048n, true);
          rv.setBigUint64(16, 131072n, true);
          inQueue.push(makeKburnResponse(KBURN_CMD_DEV_GET_INFO, KBURN_RESULT_OK, resp));
          break;
        }
        case KBURN_CMD_ERASE_LBA: {
          const pv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
          const start = Number(pv.getBigUint64(0, true));
          const size = Number(pv.getBigUint64(8, true));
          recorder.erasedSpans.push({ start, size });
          inQueue.push(makeKburnResponse(KBURN_CMD_ERASE_LBA, KBURN_RESULT_OK, new Uint8Array(0)));
          break;
        }
        case KBURN_CMD_WRITE_LBA: {
          const pv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
          currentPartOffset = Number(pv.getBigUint64(0, true));
          currentPartWriteSize = Number(pv.getBigUint64(8, true));
          remainingWriteBytes = currentPartWriteSize;
          currentPartChunks = [];
          inQueue.push(makeKburnResponse(KBURN_CMD_WRITE_LBA, KBURN_RESULT_OK, new Uint8Array(8)));
          break;
        }
        case KBURN_CMD_REBOOT: {
          const pv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
          expect(pv.getBigUint64(0, true)).toBe(REBOOT_MARK);
          recorder.rebooted = true;
          break;
        }
        default:
          throw new Error(`Unexpected KBURN cmd 0x${cmd.toString(16)}`);
      }

      return { status: "ok" as USBTransferStatus, bytesWritten: bytes.byteLength };
    }),
    transferIn: vi.fn(async (endpointNumber: number) => {
      expect(endpointNumber).toBe(1);
      const next = inQueue.shift();
      if (!next) {
        return { status: "stall" as USBTransferStatus };
      }
      return { status: "ok" as USBTransferStatus, data: next };
    }),
  };

  const usbMock = {
    requestDevice: vi.fn(async () => device as unknown as USBDevice),
    getDevices: vi.fn(async () => [device as unknown as USBDevice]),
  };

  return { usbMock, device, recorder };
}

function createMockBle(options?: {
  statusSequence?: string[];
  failOnScan?: Error;
}) {
  const writtenChunks: Uint8Array[] = [];
  const writtenCommands: string[] = [];
  let currentCmdBytes: number[] = [];
  let statusIdx = 0;
  let statusResponses = options?.statusSequence ?? [
    '{"conn_state":0}\0',
    '{"conn_state":2,"ip":"192.168.4.60"}\0',
  ];

  const charFfe1 = {
    uuid: AVALON_CHAR_FFE1_SCAN,
    properties: { read: true },
    readValue: vi.fn(async () => {
      if (options?.failOnScan) {
        throw options.failOnScan;
      }
      const csv = `${toHex("Lab24G")},7,-41,${toHex("GuestNet")},7,-72`;
      const bytes = new TextEncoder().encode(csv);
      return new DataView(bytes.buffer);
    }),
  };

  const charFfe2 = {
    uuid: AVALON_CHAR_FFE2_WRITE,
    properties: { writeWithoutResponse: true, write: true },
    writeValueWithoutResponse: vi.fn(async (data: BufferSource) => {
      const bytes = toUint8Array(data);
      writtenChunks.push(new Uint8Array(bytes));
      for (const b of bytes) currentCmdBytes.push(b);
      const text = new TextDecoder().decode(new Uint8Array(currentCmdBytes));
      if (text.endsWith("$$$$")) {
        writtenCommands.push(text);
        currentCmdBytes = [];
      }
    }),
  };

  const charFfe3 = {
    uuid: AVALON_CHAR_FFE3_STATUS,
    properties: { read: true },
    readValue: vi.fn(async () => {
      const payload =
        statusResponses[Math.min(statusIdx, statusResponses.length - 1)] ?? '{"conn_state":0}\0';
      statusIdx++;
      const bytes = new TextEncoder().encode(payload);
      return new DataView(bytes.buffer);
    }),
  };

  const server = {
    connected: false,
    connect: vi.fn(async () => {
      server.connected = true;
      return server;
    }),
    disconnect: vi.fn(() => {
      server.connected = false;
    }),
    getPrimaryService: vi.fn(async (uuid: string) => {
      expect(uuid).toBe(AVALON_BLE_SERVICE_UUID);
      return {
        getCharacteristics: vi.fn(async () => [charFfe1, charFfe2, charFfe3]),
      };
    }),
  };

  const device = {
    id: "mock-nan3s-4a2f",
    name: "nan3s_4A2F",
    gatt: server,
    addEventListener: vi.fn(),
  };

  const bluetoothMock = {
    requestDevice: vi.fn(async () => device as unknown as BluetoothDevice),
  };

  return {
    bluetoothMock,
    writtenChunks,
    writtenCommands,
    setStatusResponses: (next: string[]) => {
      statusResponses = next;
      statusIdx = 0;
    },
  };
}

describe("Nano 3S Flash & BLE Full Integration Suite", () => {
  beforeAll(() => {
    if (typeof Blob !== "undefined" && typeof Blob.prototype.arrayBuffer !== "function") {
      Blob.prototype.arrayBuffer = function arrayBuffer() {
        return new Promise<ArrayBuffer>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(reader.error);
          reader.readAsArrayBuffer(this);
        });
      };
    }
  });

  beforeEach(() => {
    Object.defineProperty(navigator, "usb", {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, "bluetooth", {
      configurable: true,
      writable: true,
      value: undefined,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("completes full 2-stage K230 WebUSB burn (BootROM -> loader -> U-Boot KBURN -> spare erase -> write -> reboot -> BLE handoff)", async () => {
    const part0Bytes = makePatternBytes(128 * 1024, 17);
    const part1Bytes = makePatternBytes(4096, 99);
    const kdimgBytes = buildSyntheticKdimg(2, "K230", "K230_nano3", [
      { name: "uboot_spl_a", offset: 0x0, eraseSize: 256 * 1024, content: part0Bytes },
      { name: "rtt", offset: 0x00600000, eraseSize: 0, content: part1Bytes },
    ]);
    const kdimgSha = new Sha256().update(kdimgBytes).digestHex();
    const loaderBytes = makePatternBytes(2048, 55);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
      if (url.includes("api.github.com/repos/IxTechCrypto/mujina/releases")) {
        return new Response(
          JSON.stringify([
            {
              draft: false,
              tag_name: "v5.3.0",
              name: "Mujina v5.3.0",
              html_url: "https://github.com/IxTechCrypto/mujina/releases/tag/v5.3.0",
              assets: [
                {
                  name: "nano-mujina-v5.3.0-release.kdimg",
                  browser_download_url:
                    "https://github.com/IxTechCrypto/mujina/releases/download/v5.3.0/nano-mujina-v5.3.0-release.kdimg",
                  digest: `sha256:${kdimgSha}`,
                },
              ],
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url.includes("manifest.json")) {
        return new Response("{}", { status: 404 });
      }
      if (url.includes("loader_spi_nand.bin")) {
        return new Response(loaderBytes as unknown as BodyInit, { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    });

    const { usbMock, recorder } = createMockK230Usb();
    Object.defineProperty(navigator, "usb", { configurable: true, value: usbMock });

    const onOpenBle = vi.fn();
    const { container } = render(<Nano3sFlashPanel onOpenBle={onOpenBle} />);

    // Wait for mocked GitHub release digest to be loaded into state
    await waitFor(() => {
      expect(screen.getByText(/Get v5\.3\.0 \.kdimg/i)).toBeTruthy();
    });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const kdimgFile = new File([kdimgBytes as BlobPart], "nano-mujina-v5.3.0-release.kdimg", {
      type: "application/octet-stream",
    });
    fireEvent.change(fileInput, { target: { files: [kdimgFile] } });

    await waitFor(() => {
      expect(screen.getByText(/Verified official image:/i)).toBeTruthy();
    });

    const flashBtn = screen.getByRole("button", { name: /Connect Nano 3S & Flash/i }) as HTMLButtonElement;
    expect(flashBtn.disabled).toBe(false);
    fireEvent.click(flashBtn);

    await waitFor(() => {
      expect(screen.getByText(/Nano 3S Flash Complete/i)).toBeTruthy();
    });

    expect(recorder.stageTransitions).toEqual(["brom", "uboot"]);
    expect(recorder.loaderBytes).toEqual(loaderBytes);
    expect(recorder.probeMedium).toBe(KBURN_MEDIUM_SPI_NAND);
    expect(recorder.erasedSpans).toEqual([{ start: 128 * 1024, size: 128 * 1024 }]);
    expect(recorder.writtenPartitions).toHaveLength(2);
    expect(recorder.writtenPartitions[0].offset).toBe(0);
    expect(recorder.writtenPartitions[0].bytes).toEqual(part0Bytes);
    expect(recorder.writtenPartitions[1].offset).toBe(0x00600000);
    expect(recorder.writtenPartitions[1].bytes).toEqual(part1Bytes);
    expect(recorder.rebooted).toBe(true);

    const bleHandoffBtn = screen.getByRole("button", { name: /Set Up Wi-Fi via Bluetooth/i });
    fireEvent.click(bleHandoffBtn);
    expect(onOpenBle).toHaveBeenCalledTimes(1);
  });

  it("enforces role mismatch warning gate, rejects corrupt .kdimg, supports cloud mirror fetch & HTML fallback, and shows Zadig WinUSB DiagnosticCard", async () => {
    const partBytes = makePatternBytes(4096, 12);
    const validKdimg = buildSyntheticKdimg(2, "K230", "K230_nano3", [
      { name: "uboot_spl_a", offset: 0, content: partBytes },
    ]);
    const validSha = new Sha256().update(validKdimg).digestHex();
    let cloudMode: "valid" | "html-fallback" = "valid";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
      if (url.includes("api.github.com/repos/IxTechCrypto/mujina/releases")) {
        return new Response(
          JSON.stringify([
            {
              draft: false,
              tag_name: "v5.3.0",
              name: "Mujina v5.3.0",
              assets: [
                {
                  name: "nano-mujina-v5.3.0-release.kdimg",
                  browser_download_url:
                    "https://github.com/IxTechCrypto/mujina/releases/download/v5.3.0/nano-mujina-v5.3.0-release.kdimg",
                  digest: `sha256:${validSha}`,
                },
              ],
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url.includes("manifest.json")) {
        return new Response(
          JSON.stringify({
            version: 1,
            updatedAt: "2026-12-12T00:00:00Z",
            entries: [
              {
                id: "nano3s-mujina-v5.3.1",
                target: "nano3s",
                channel: "mujina",
                version: "v5.3.1",
                label: "nano-mujina v5.3.1 (IxTech)",
                description: "Test mirror entry",
                url: "./firmware/nano-mujina-v5.3.0-release.kdimg",
                fallbackReleaseUrl:
                  "https://github.com/IxTechCrypto/mujina/releases/download/v5.3.0/nano-mujina-v5.3.0-release.kdimg",
                sha256: validSha,
                recommended: true,
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url.includes("nano-mujina-v5.3.0-release.kdimg")) {
        if (cloudMode === "valid") {
          return new Response(validKdimg as unknown as BodyInit, {
            status: 200,
            headers: { "content-type": "application/octet-stream" },
          });
        }
        return new Response("<!doctype html><html><body>SPA fallback</body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }
      return new Response("Not found", { status: 404 });
    });

    const { usbMock } = createMockK230Usb({
      failOpenWith: new DOMException("Access denied", "SecurityError"),
    });
    Object.defineProperty(navigator, "usb", { configurable: true, value: usbMock });

    const { container } = render(<Nano3sFlashPanel onOpenBle={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText(/Get v5\.3\.0 \.kdimg/i)).toBeTruthy();
    });

    // 1. Corrupt .kdimg rejection
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const corruptBytes = new Uint8Array(validKdimg);
    corruptBytes[30] ^= 0xff;
    const corruptFile = new File([corruptBytes as BlobPart], "corrupt.kdimg");
    fireEvent.change(fileInput, { target: { files: [corruptFile] } });

    await waitFor(() => {
      expect(screen.getByText(/header CRC32 mismatch/i)).toBeTruthy();
    });
    expect(
      (screen.getByRole("button", { name: /Connect Nano 3S & Flash/i }) as HTMLButtonElement).disabled
    ).toBe(true);

    // Clear corrupt file so the dropzone input remounts
    fireEvent.click(screen.getByRole("button", { name: /Remove selected file/i }));

    // 2. Unverified .kdimg warning gate + Install Mujina vs Restore Stock toggle
    const unverifiedBytes = buildSyntheticKdimg(2, "K230", "K230_custom", [
      { name: "uboot_spl_a", offset: 0, content: partBytes },
    ]);
    const unverifiedFile = new File([unverifiedBytes as BlobPart], "custom.kdimg");
    const fileInput2 = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput2, { target: { files: [unverifiedFile] } });

    await waitFor(() => {
      expect(screen.getByText(/Flash this \.kdimg anyway/i)).toBeTruthy();
    });
    expect(
      (screen.getByRole("button", { name: /Connect Nano 3S & Flash/i }) as HTMLButtonElement).disabled
    ).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /Restore Stock/i }));
    await waitFor(() => {
      expect(screen.getByText(/Restore Canaan Stock/i)).toBeTruthy();
    });
    expect(screen.getByRole("button", { name: /1-Click Load Stock \(34 MB\)/i })).toBeTruthy();
    const dlLink = screen.getByRole("link", { name: /Download \.kdimg/i }) as HTMLAnchorElement;
    expect(dlLink.href).toContain("Avalon_Nano3s_04c84d3_stock.kdimg");
    fireEvent.click(screen.getByRole("button", { name: /Remove selected file/i }));
    const stockInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(stockInput.accept).toBe(".kdimg,.bin");

    // Wrong-size .bin is rejected cleanly
    const badBin = new File([new Uint8Array(1024) as BlobPart], "partial-backup.bin");
    fireEvent.change(stockInput, { target: { files: [badBin] } });
    await waitFor(() => {
      expect(screen.getByText(/Expected a full 256 MiB/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Install Mujina/i }));
    const fileInput2b = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput2b, { target: { files: [unverifiedFile] } });

    const warnCheckbox = await screen.findByRole("checkbox", { name: /Flash this \.kdimg anyway/i });
    fireEvent.click(warnCheckbox);
    expect(
      (screen.getByRole("button", { name: /Connect Nano 3S & Flash/i }) as HTMLButtonElement).disabled
    ).toBe(false);

    // 3. Windows Driver & Cloud drawer: valid cloud mirror fetch + role mismatch + HTML fallback
    fireEvent.click(screen.getByRole("button", { name: /Driver & 1 Partitions|Windows Driver & Cloud/i }));
    const fetchMirrorBtn = await screen.findByRole("button", { name: /Fetch from Cloud Mirror/i });
    fireEvent.click(fetchMirrorBtn);

    await waitFor(() => {
      expect(screen.getByText(/Verified official image:/i)).toBeTruthy();
    });

    // Switching to Restore Stock with a verified Mujina image triggers the role mismatch error
    fireEvent.click(screen.getByRole("button", { name: /Restore Stock/i }));
    await waitFor(() => {
      expect(screen.getByText(/doesn't match the selected "stock" action/i)).toBeTruthy();
    });
    expect(
      (screen.getByRole("button", { name: /Connect Nano 3S & Restore Stock/i }) as HTMLButtonElement).disabled
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Install Mujina/i }));
    await waitFor(() => {
      expect(screen.getByText(/Verified official image:/i)).toBeTruthy();
    });

    cloudMode = "html-fallback";
    fireEvent.click(screen.getByRole("button", { name: /Fetch from Cloud Mirror/i }));
    await waitFor(() => {
      expect(screen.getByText(/Direct cloud mirror not configured/i)).toBeTruthy();
      expect(screen.getByText(new RegExp(validSha.slice(0, 16)))).toBeTruthy();
    });

    // 4. SecurityError on device.open() -> Zadig WinUSB DiagnosticCard
    fireEvent.click(screen.getByRole("button", { name: /Connect Nano 3S & Flash/i }));
    await waitFor(() => {
      expect(screen.getByText("WinUSB Driver Missing on K230 (29f1:0230)")).toBeTruthy();
    });
    expect(screen.getByText(/1\. Download & open Zadig/i)).toBeTruthy();
    expect(screen.getByText(/5\. Click Connect K230 & Flash again\./i)).toBeTruthy();
    const zadigLink = screen.getByRole("link", { name: /Download Zadig/i }) as HTMLAnchorElement;
    expect(zadigLink.href).toBe("https://zadig.akeo.ie/");
  });

  it("handles BLE progressive disclosure, Wi-Fi scan & provisioning, password redaction, QR/Nexus handoff, conn_state=3, and GATT error DiagnosticCard", async () => {
    vi.useFakeTimers();

    const { bluetoothMock, writtenCommands, setStatusResponses } = createMockBle();
    Object.defineProperty(navigator, "bluetooth", { configurable: true, value: bluetoothMock });

    render(<Nano3sBlePanel />);

    // Progressive disclosure: Wi-Fi inputs NOT rendered before pairing
    expect(screen.queryByLabelText(/2\.4 GHz Wi-Fi Name \(SSID\)/i)).toBeNull();
    expect(screen.queryByLabelText(/Wi-Fi Password/i)).toBeNull();

    // Pair Avalon Nano
    fireEvent.click(screen.getByRole("button", { name: /Pair Avalon Nano via Bluetooth/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(screen.getByText(/Linked to/i)).toBeTruthy();
    expect(screen.getByText("nan3s_4A2F")).toBeTruthy();

    // Scan Wi-Fi (50ms write + 4x 1000ms dwell + read FFE1)
    fireEvent.click(screen.getByRole("button", { name: /Scan Wi-Fi/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(writtenCommands).toContain("scan$$$$");
    const labBtn = screen.getByRole("button", { name: /Lab24G \(-41 dBm\)/i });
    expect(screen.getByRole("button", { name: /GuestNet \(-72 dBm\)/i })).toBeTruthy();
    fireEvent.click(labBtn);

    const ssidInput = screen.getByLabelText(/2\.4 GHz Wi-Fi Name \(SSID\)/i) as HTMLInputElement;
    expect(ssidInput.value).toBe("Lab24G");

    // Security type toggle: WPA2-PSK -> Open Network (disables password) -> WPA2-PSK
    fireEvent.click(screen.getByRole("button", { name: /Security: WPA2-PSK \(change\)/i }));
    const authSelect = screen.getByLabelText(/Security Type/i) as HTMLSelectElement;
    fireEvent.change(authSelect, { target: { value: "1" } });
    const pwInput = screen.getByLabelText(/Wi-Fi Password/i) as HTMLInputElement;
    expect(pwInput.disabled).toBe(true);

    fireEvent.change(authSelect, { target: { value: "7" } });
    expect(pwInput.disabled).toBe(false);

    // Enter password and connect
    const secretPw = "MyUltraSecretWifi!";
    fireEvent.change(pwInput, { target: { value: secretPw } });

    // Stale conn_state=3 before conn_state=1 should NOT false-abort; it should wait and succeed
    setStatusResponses([
      '{"conn_state":3}\0',
      '{"conn_state":1}\0',
      '{"conn_state":2,"ip":"192.168.4.60"}\0',
    ]);
    fireEvent.click(screen.getByRole("button", { name: /Connect Miner to Wi-Fi/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(7500);
    });

    const expectedCmd = `setssid,${toHex("Lab24G")},${toHex(secretPw)},6e6f6e65,7$$$$`;
    expect(writtenCommands).toContain(expectedCmd);

    // Verify HandoffCard + QR SVG + Nexus deep link
    expect(screen.getByText(/Avalon Nano 3S Online • 192\.168\.4\.60/i)).toBeTruthy();
    const primaryLink = screen.getByRole("link", { name: /http:\/\/192\.168\.4\.60/i }) as HTMLAnchorElement;
    expect(primaryLink.href).toContain("http://192.168.4.60");
    const stockLink = screen.getByRole("link", { name: /Open Stock \(:8088\)/i }) as HTMLAnchorElement;
    expect(stockLink.href).toBe("http://192.168.4.60:8088/");
    expect(screen.queryByRole("link", { name: /Open in Nexus/i })).toBeNull();
    expect(document.querySelector('svg[aria-label*="QR code"]')).toBeTruthy();

    // Open Activity Log and verify password & raw hex are redacted
    fireEvent.click(screen.getByRole("button", { name: /Activity Log/i }));
    const logBox = document.querySelector(".terminal-box") as HTMLElement;
    expect(logBox.textContent).toContain(`setssid,${toHex("Lab24G")},***,6e6f6e65,7$$$$`);
    expect(logBox.textContent).not.toContain(secretPw);
    expect(logBox.textContent).not.toContain(toHex(secretPw));

    // Test real conn_state: 1 -> conn_state: 3 (router rejected password)
    setStatusResponses(['{"conn_state":1}\0', '{"conn_state":3}\0']);
    fireEvent.click(screen.getByRole("button", { name: /Connect Miner to Wi-Fi/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5500);
    });
    expect(
      screen.getByText(/Connection rejected by router — double-check your 2\.4 GHz Wi-Fi password/i)
    ).toBeTruthy();

    // Test BLE GATT error -> DiagnosticCard
    const gattErr = new Error("GATT Server is disconnected");
    const failingBle = createMockBle({ failOnScan: gattErr });
    Object.defineProperty(navigator, "bluetooth", {
      configurable: true,
      value: failingBle.bluetoothMock,
    });
    fireEvent.click(screen.getByRole("button", { name: /Disconnect/i }));
    fireEvent.click(screen.getByRole("button", { name: /Pair Avalon Nano via Bluetooth/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    fireEvent.click(screen.getByRole("button", { name: /Scan Wi-Fi/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(screen.getByText("Nano 3S Bluetooth Connection Dropped")).toBeTruthy();
  });

  it("explains automatic Nano 3S BLE shutdown when GATT disconnects right after sending Wi-Fi credentials", async () => {
    vi.useFakeTimers();

    let disconnectCb: (() => void) | null = null;
    const baseBle = createMockBle({
      statusSequence: ['{"conn_state":1}\0', '{"conn_state":1}\0'],
    });
    const origReq = baseBle.bluetoothMock.requestDevice;
    baseBle.bluetoothMock.requestDevice = vi.fn(async () => {
      const dev = (await origReq()) as unknown as {
        gatt: { connected: boolean };
        addEventListener: ReturnType<typeof vi.fn>;
      };
      dev.addEventListener = vi.fn((evt: string, cb: () => void) => {
        if (evt === "gattserverdisconnected") disconnectCb = cb;
      });
      return dev as unknown as BluetoothDevice;
    });

    Object.defineProperty(navigator, "bluetooth", {
      configurable: true,
      value: baseBle.bluetoothMock,
    });

    render(<Nano3sBlePanel />);
    fireEvent.click(screen.getByRole("button", { name: /Pair Avalon Nano via Bluetooth/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    fireEvent.change(screen.getByLabelText(/2\.4 GHz Wi-Fi Name \(SSID\)/i), {
      target: { value: "Home24G" },
    });
    fireEvent.change(screen.getByLabelText(/Wi-Fi Password/i), {
      target: { value: "ValidPassword123" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Connect Miner to Wi-Fi/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });

    // Simulate Nano 3S ble_setup exiting (std::process::exit(0)) as soon as wlan0 gets an IP
    const dev = await origReq();
    (dev.gatt as unknown as { connected: boolean }).connected = false;
    act(() => {
      disconnectCb?.();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });

    expect(
      screen.getByText(/Nano 3S automatically shuts down BLE once Wi-Fi connects/i)
    ).toBeTruthy();
  });

  it("prompts cleanly for Step 2 U-Boot reconnect during 256 MiB Factory Backup when Windows requires a fresh WebUSB gesture", async () => {
    vi.useFakeTimers();
    const loaderBytes = makePatternBytes(1024, 33);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
      if (url.includes("loader_spi_nand.bin")) {
        return new Response(loaderBytes as unknown as BodyInit, { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    });

    const { usbMock } = createMockK230Usb();
    // Simulate Windows re-enumeration where navigator.usb.getDevices() cannot see the new U-Boot gadget without requestDevice()
    usbMock.getDevices = vi.fn(async () => []);
    Object.defineProperty(navigator, "usb", { configurable: true, value: usbMock });

    render(<Nano3sFlashPanel onOpenBle={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /Backup Factory NAND/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(7000);
    });

    // Must show Action Required banner, updated progress caption, and glowing Step 2 button rather than a red error card
    expect(screen.queryByText(/Hardware Operation Failed/i)).toBeNull();
    expect(screen.getByText(/Action Required — Step 2 of 2:/i)).toBeTruthy();
    expect(
      screen.getByText(/Stage 1 done — click Step 2 above & select "USB download gadget"/i)
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Step 2: Continue 256 MiB Backup \(U-Boot Stage Ready\)/i })
    ).toBeTruthy();
  });
});

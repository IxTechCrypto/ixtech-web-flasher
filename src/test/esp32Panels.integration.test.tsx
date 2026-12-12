import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BitaxePanel } from "../components/BitaxePanel";
import { NerdQxPanel } from "../components/NerdQxPanel";
import { Sha256 } from "../lib/crypto";
import {
  buildMujinaNvsPartition,
  MUJINA_NVS_OFFSET,
  MUJINA_NVS_SIZE,
  parseMujinaNvsPartition,
} from "../lib/esp32/nvs";
import type { FirmwareManifest } from "../lib/firmware/manifest";

const mockMain = vi.fn<() => Promise<string>>();
const mockWriteFlash = vi.fn<(opts: Record<string, unknown>) => Promise<void>>();
const mockReadFlash = vi.fn<
  (
    address: number,
    size: number,
    onProgress?: (packet: Uint8Array, progress: number, totalSize: number) => void
  ) => Promise<Uint8Array>
>();
const mockHardReset = vi.fn<() => Promise<void>>();
const mockDisconnect = vi.fn<() => Promise<void>>();

vi.mock("esptool-js", () => {
  class MockTransport {
    port: SerialPort;
    tracing: boolean;
    disconnect = mockDisconnect;
    constructor(port: SerialPort, tracing = false) {
      this.port = port;
      this.tracing = tracing;
    }
  }

  class MockESPLoader {
    opts: Record<string, unknown>;
    main = mockMain;
    writeFlash = mockWriteFlash;
    readFlash = mockReadFlash;
    hardReset = mockHardReset;
    constructor(opts: Record<string, unknown>) {
      this.opts = opts;
    }
  }

  return {
    ESPLoader: MockESPLoader,
    Transport: MockTransport,
  };
});

interface MockSerialPortHandle {
  port: SerialPort;
  open: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  setSignals: ReturnType<typeof vi.fn>;
  pushUartText: (text: string) => void;
  closeReadable: () => void;
  getTxText: () => string;
}

function createMockSerialPort(options?: {
  vendorId?: number;
  productId?: number;
  peekText?: string;
  autoClosePeek?: boolean;
  openError?: Error;
}): MockSerialPortHandle {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const txChunks: Uint8Array[] = [];
  let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;

  let readable: ReadableStream<Uint8Array> = new ReadableStream<Uint8Array>();

  const initReadable = (emitPeek: boolean) => {
    readable = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
        if (emitPeek && options?.peekText !== undefined) {
          if (options.peekText.length > 0) {
            controller.enqueue(encoder.encode(options.peekText));
          }
          if (options.autoClosePeek !== false) {
            controller.close();
          }
        }
      },
      cancel() {
        streamController = null;
      },
    });
  };
  initReadable(true);

  const writable = new WritableStream<Uint8Array>({
    write(chunk) {
      txChunks.push(chunk);
    },
  });

  let openCount = 0;
  const open = vi.fn(async () => {
    if (options?.openError) {
      throw options.openError;
    }
    openCount += 1;
    if (openCount > 1) {
      initReadable(false);
    }
  });
  const close = vi.fn(async () => {});
  const setSignals = vi.fn(async () => {});

  const port = {
    getInfo: () => ({
      usbVendorId: options?.vendorId ?? 0x303a,
      usbProductId: options?.productId ?? 0x1001,
    }),
    open,
    close,
    setSignals,
    get readable() {
      return readable;
    },
    writable,
  } as unknown as SerialPort;

  return {
    port,
    open,
    close,
    setSignals,
    pushUartText(text: string) {
      streamController?.enqueue(encoder.encode(text));
    },
    closeReadable() {
      try {
        streamController?.close();
      } catch {
        // already closed
      }
    },
    getTxText() {
      const total = txChunks.reduce((acc, c) => acc + c.length, 0);
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const c of txChunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      return decoder.decode(merged);
    },
  };
}

function setNavigatorSerial(requestPortImpl: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, "serial", {
    value: {
      requestPort: requestPortImpl,
      getPorts: vi.fn(async () => []),
    },
    configurable: true,
    writable: true,
  });
}

function binaryStringToUint8Array(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function sha256Hex(bytes: Uint8Array): string {
  return new Sha256().update(bytes).digestHex();
}

function makeSyntheticBin(sizeBytes = 65536, fill = 0xe9): Uint8Array {
  const buf = new Uint8Array(sizeBytes);
  buf.fill(fill);
  return buf;
}

function setupManifestAndBinaryFetch(options?: {
  nerdqxBin?: Uint8Array;
  bitaxeRawBin?: Uint8Array;
  rhapdBin?: Uint8Array;
  stockHtmlFallback?: boolean;
  stockBin?: Uint8Array;
}) {
  const nerdqxBin = options?.nerdqxBin ?? makeSyntheticBin(65536, 0xe9);
  const bitaxeRawBin = options?.bitaxeRawBin ?? makeSyntheticBin(32768, 0xaa);
  const rhopdBin = options?.rhapdBin ?? makeSyntheticBin(32768, 0xbb);
  const stockBin = options?.stockBin ?? makeSyntheticBin(32768, 0xcc);

  const manifest: FirmwareManifest = {
    version: 1,
    updatedAt: "2026-12-12T00:00:00Z",
    entries: [
      {
        id: "nerdqx-mujina-esp32",
        target: "nerdqx",
        channel: "mujina",
        version: "0.1.0",
        label: "mujina-esp32 Standalone",
        description: "Test NerdQX standalone image",
        url: "./firmware/mujina-nerdqx-merged.bin",
        fallbackReleaseUrl: "https://github.com/IxTechCrypto/mujina-nerdqx/releases",
        sha256: sha256Hex(nerdqxBin),
        sizeBytes: nerdqxBin.length,
        flashOffset: 0x0,
        recommended: true,
      },
      {
        id: "nerdqx-stock-esp-miner",
        target: "nerdqx",
        channel: "stock",
        version: "v1.1.3",
        label: "Stock ESP-Miner-NerdQAxe+ (shufps / Pmaxsd)",
        description: "Test NerdQX stock ESP-Miner-NerdQAxePlus restore",
        url: "./firmware/esp-miner-factory-nerdqx.bin",
        fallbackReleaseUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus/releases",
        repoUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus",
        webFlasherUrl: "https://shufps.github.io/nerdqaxe-web-flasher/",
        flashOffset: 0x0,
      },
      {
        id: "bitaxe-gamma-rhapd",
        target: "bitaxe-gamma",
        channel: "rhapd",
        version: "latest",
        label: "rhapd USB Pass-Through",
        description: "Test rhaPd",
        url: "./firmware/rhapd-bitaxe-gamma.bin",
        fallbackReleaseUrl: "https://github.com/256foundation/rhapd/releases",
        flashOffset: 0x0,
        recommended: true,
      },
      {
        id: "bitaxe-gamma-bitaxe-raw",
        target: "bitaxe-gamma",
        channel: "bitaxe-raw",
        version: "legacy",
        label: "bitaxe-raw Legacy Pass-Through",
        description: "Test bitaxe-raw",
        url: "./firmware/bitaxe-raw-gamma.bin",
        sha256: sha256Hex(bitaxeRawBin),
        sizeBytes: bitaxeRawBin.length,
        flashOffset: 0x0,
      },
      {
        id: "bitaxe-gamma-stock-axeos",
        target: "bitaxe-gamma",
        channel: "stock",
        version: "latest",
        label: "Stock AxeOS (esp-miner) Restore",
        description: "Test stock AxeOS",
        url: "./firmware/axeos-gamma-stock.bin",
        fallbackReleaseUrl: "https://github.com/bitaxeorg/ESP-Miner/releases",
        flashOffset: 0x0,
      },
    ],
  };

  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);

    if (url.includes("manifest.json")) {
      return new Response(JSON.stringify(manifest), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("mujina-nerdqx-merged.bin")) {
      return new Response(nerdqxBin as BodyInit, {
        status: 200,
        headers: {
          "content-type": "application/octet-stream",
          "content-length": String(nerdqxBin.length),
        },
      });
    }
    if (url.includes("bitaxe-raw-gamma.bin")) {
      return new Response(bitaxeRawBin as BodyInit, {
        status: 200,
        headers: {
          "content-type": "application/octet-stream",
          "content-length": String(bitaxeRawBin.length),
        },
      });
    }
    if (url.includes("rhapd-bitaxe-gamma.bin")) {
      return new Response(rhopdBin as BodyInit, {
        status: 200,
        headers: {
          "content-type": "application/octet-stream",
          "content-length": String(rhopdBin.length),
        },
      });
    }
    if (
      url.includes("esp-miner-factory-nerdqx.bin") ||
      url.includes("axeos-gamma-stock.bin")
    ) {
      if (options?.stockHtmlFallback) {
        return new Response("<!doctype html><html><body>SPA</body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }
      return new Response(stockBin as BodyInit, {
        status: 200,
        headers: {
          "content-type": "application/octet-stream",
          "content-length": String(stockBin.length),
        },
      });
    }

    return new Response("Not Found", { status: 404 });
  });

  return { fetchSpy, manifest, nerdqxBin, bitaxeRawBin, rhopdBin, stockBin };
}

describe("ESP32 Panels Full End-to-End Integration Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMain.mockResolvedValue("ESP32-S3");
    mockWriteFlash.mockImplementation(async (opts) => {
      const reportProgress = opts.reportProgress as
        | ((fileIndex: number, written: number, total: number) => void)
        | undefined;
      reportProgress?.(0, 100, 100);
    });
    mockReadFlash.mockResolvedValue(new Uint8Array(65536).fill(0xff));
    mockHardReset.mockResolvedValue(undefined);
    mockDisconnect.mockResolvedValue(undefined);

    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn(async () => {}) },
      configurable: true,
      writable: true,
    });
  });

  it("1. NerdQX — 1-Click Official mujina-esp32 Standalone Flash", async () => {
    const user = userEvent.setup();
    const { nerdqxBin } = setupManifestAndBinaryFetch();
    const serialHandle = createMockSerialPort();
    const requestPort = vi.fn(async () => serialHandle.port);
    setNavigatorSerial(requestPort);

    const { container } = render(<NerdQxPanel />);

    // Wait for manifest fetch to settle and click primary CTA
    const flashBtn = await screen.findByRole("button", { name: /Connect & Flash NerdQX/i });
    await user.click(flashBtn);

    await waitFor(() => {
      expect(mockHardReset).toHaveBeenCalledTimes(1);
    });

    expect(requestPort).toHaveBeenCalledTimes(1);
    expect(mockWriteFlash).toHaveBeenCalledTimes(1);

    const writeOpts = mockWriteFlash.mock.calls[0][0];
    const fileArray = writeOpts.fileArray as Array<{ address: number; data: string }>;
    expect(fileArray).toHaveLength(1);
    expect(fileArray[0].address).toBe(0x0);
    expect(fileArray[0].data.length).toBe(nerdqxBin.length);

    // Post-flash HandoffCard renders 192.168.71.1 + inline SVG QR code
    const handoffMatches = await screen.findAllByText(/192\.168\.71\.1/i);
    expect(handoffMatches.length).toBeGreaterThanOrEqual(1);
    const qrSvg = container.querySelector('svg[aria-label*="QR code"]');
    expect(qrSvg).toBeTruthy();
  });

  it("2. NerdQX — USB-C Wi-Fi & Stratum Pool NVS Seeding (0x9000) + Password Redaction", async () => {
    const user = userEvent.setup();
    setupManifestAndBinaryFetch();
    const serialHandle = createMockSerialPort();
    setNavigatorSerial(vi.fn(async () => serialHandle.port));

    const { container } = render(<NerdQxPanel />);

    // Check Pre-configure Wi-Fi & Stratum Pool over USB
    const seedCheckbox = screen.getByRole("checkbox", {
      name: /Pre-configure Wi-Fi & Stratum Pool over USB/i,
    });
    await user.click(seedCheckbox);

    // Fill SSID, Password, Pool Host, Port, BTC Worker
    const ssidInput = screen.getByPlaceholderText("MyHomeWiFi");
    const passInput = screen.getByPlaceholderText("••••••••");
    const hostInput = screen.getByPlaceholderText("parasite.wtf");
    const portInput = screen.getByPlaceholderText("42069");
    const userInput = screen.getByPlaceholderText("bc1q...worker1");

    await user.type(ssidInput, "GrantLab24");
    await user.type(passInput, "TopSecretPass99!");
    await user.clear(hostInput);
    await user.type(hostInput, "parasite.wtf");
    await user.clear(portInput);
    await user.type(portInput, "42069");
    await user.type(userInput, "bc1qtest.nerdqx1");

    // Expand Profile, theme & pool password
    await user.click(screen.getByRole("button", { name: /Profile, theme & pool password/i }));

    const selects = container.querySelectorAll("select");
    // selects[0] = Firmware, selects[1] = Tuner Profile, selects[2] = Theme
    expect(selects.length).toBe(3);
    await user.selectOptions(selects[1], "balanced");
    await user.selectOptions(selects[2], "dune");

    await user.click(screen.getByRole("button", { name: /Connect & Flash NerdQX/i }));

    await waitFor(() => {
      expect(mockWriteFlash).toHaveBeenCalledTimes(1);
    });

    const writeOpts = mockWriteFlash.mock.calls[0][0];
    const fileArray = writeOpts.fileArray as Array<{ address: number; data: string }>;
    expect(fileArray).toHaveLength(1);
    expect(fileArray[0].address).toBe(0x0);

    const flashedBytes = binaryStringToUint8Array(fileArray[0].data);
    const nvsSlice = flashedBytes.subarray(MUJINA_NVS_OFFSET, MUJINA_NVS_OFFSET + MUJINA_NVS_SIZE);
    const parsed = parseMujinaNvsPartition(nvsSlice);

    expect(parsed.wifiSsid).toBe("GrantLab24");
    expect(parsed.wifiPass).toBe("TopSecretPass99!");
    expect(parsed.poolHost).toBe("parasite.wtf");
    expect(parsed.poolPort).toBe(42069);
    expect(parsed.poolUser).toBe("bc1qtest.nerdqx1");
    expect(parsed.tunerProfile).toBe("balanced");
    expect(parsed.uiTheme).toBe("dune");

    // Open Console & Live UART drawer and assert password never appears in Activity Log
    await user.click(screen.getByRole("button", { name: /Console & Live UART/i }));
    const terminalBox = container.querySelector(".terminal-box");
    expect(terminalBox).toBeTruthy();
    expect(terminalBox!.textContent).toContain("Seeding NVS (0x9000)");
    expect(terminalBox!.textContent).not.toContain("TopSecretPass99!");
  });

  it("3. NerdQX — 2-Second Update Config Only (2s) Quick-Write", async () => {
    const user = userEvent.setup();
    setupManifestAndBinaryFetch();
    const serialHandle = createMockSerialPort();
    setNavigatorSerial(vi.fn(async () => serialHandle.port));

    render(<NerdQxPanel />);

    await user.click(
      screen.getByRole("checkbox", { name: /Pre-configure Wi-Fi & Stratum Pool over USB/i })
    );
    await user.type(screen.getByPlaceholderText("MyHomeWiFi"), "QuickNet");
    await user.type(screen.getByPlaceholderText("bc1q...worker1"), "bc1qquick.rig");

    const quickBtn = screen.getByRole("button", { name: /Update Config Only \(2s\)/i });
    await user.click(quickBtn);

    await waitFor(() => {
      expect(mockWriteFlash).toHaveBeenCalledTimes(1);
    });

    const writeOpts = mockWriteFlash.mock.calls[0][0];
    const fileArray = writeOpts.fileArray as Array<{ address: number; data: string }>;
    expect(fileArray).toHaveLength(1);
    expect(fileArray[0].address).toBe(0x9000);
    expect(fileArray[0].data.length).toBe(24576);
    expect(writeOpts.eraseAll).toBe(false);
  });

  it("4. NerdQX — Backup & Advanced Drawer (64 KiB Config Backup + Saved NVS Restore + Full Erase)", async () => {
    const user = userEvent.setup();
    setupManifestAndBinaryFetch();
    const serialHandle = createMockSerialPort();
    setNavigatorSerial(vi.fn(async () => serialHandle.port));

    // Build 64 KiB buffer embedding NVS at 0x9000
    const backupBuf = new Uint8Array(65536).fill(0xff);
    const nvsBytes = buildMujinaNvsPartition({
      wifiSsid: "RestoredNet",
      wifiPass: "RestoredPw",
      poolUser: "bc1qsaved.rig",
    });
    backupBuf.set(nvsBytes, MUJINA_NVS_OFFSET);
    mockReadFlash.mockResolvedValueOnce(backupBuf);

    render(<NerdQxPanel />);

    // Open Backup & Advanced drawer
    await user.click(screen.getByRole("button", { name: /Backup & Advanced/i }));

    // Click 64 KiB Config
    await user.click(screen.getByRole("button", { name: /64 KiB Config/i }));

    await waitFor(() => {
      expect(mockReadFlash).toHaveBeenCalledWith(0x0, 0x10000, expect.any(Function));
    });

    // Verify banner appears
    expect(
      await screen.findByText(/Found saved Wi-Fi \/ Pool config in flash backup\./i)
    ).toBeTruthy();

    // Click Restore Saved Config
    await user.click(screen.getByRole("button", { name: /Restore Saved Config/i }));

    // Verify form fields populate
    const ssidInput = screen.getByPlaceholderText("MyHomeWiFi") as HTMLInputElement;
    const userInput = screen.getByPlaceholderText("bc1q...worker1") as HTMLInputElement;
    expect(ssidInput.value).toBe("RestoredNet");
    expect(userInput.value).toBe("bc1qsaved.rig");

    // Toggle Full chip erase checkbox and verify eraseAll: true on flash
    const eraseCheckbox = screen.getByRole("checkbox", {
      name: /Full chip erase before flashing/i,
    });
    await user.click(eraseCheckbox);
    await user.click(screen.getByRole("button", { name: /Flash mujina-esp32 Standalone/i }));

    await waitFor(() => {
      expect(mockWriteFlash).toHaveBeenCalledTimes(1);
    });
    expect(mockWriteFlash.mock.calls[0][0].eraseAll).toBe(true);
  });

  it("5. NerdQX — Custom Local .bin, Raw ELF Safety Rejection, Multi-Segment, & Stock ESP-Miner-NerdQAxe+ Attribution/Fallback", async () => {
    const user = userEvent.setup({ applyAccept: false });
    setupManifestAndBinaryFetch({ stockHtmlFallback: true });
    const serialHandle = createMockSerialPort();
    setNavigatorSerial(vi.fn(async () => serialHandle.port));

    const { container } = render(<NerdQxPanel />);

    // 1) Stock ESP-Miner-NerdQAxe+ (shufps / Pmaxsd) links & HTML fallback
    const fwSelect = screen.getByLabelText("Firmware") as HTMLSelectElement;
    await user.selectOptions(fwSelect, "nerdqx-stock-esp-miner");
    expect(screen.getByText(/shufps\/ESP-Miner-NerdQAxePlus \(Pmaxsd\)/i)).toBeTruthy();
    expect(screen.getByText(/Nerd\*axe Web Flasher/i)).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: /Connect & Flash Stock ESP-Miner-NerdQAxe\+/i })
    );

    expect(await screen.findByText(/Download from Official Releases/i)).toBeTruthy();
    const uploadLocalBtn = screen.getByRole("button", { name: /Upload Local \.bin/i });
    await user.click(uploadLocalBtn);

    // 2) Raw ELF (\x7fELF) safety rejection in Custom local .bin
    const dropzoneInput = container.querySelector('input[type="file"][accept=".bin"]') as HTMLInputElement;
    expect(dropzoneInput).toBeTruthy();

    const elfFile = new File([new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x01, 0x01])], "mujina.elf");
    await user.upload(dropzoneInput, elfFile);

    expect(await screen.findByText(/espflash save-image/i)).toBeTruthy();
    const primaryBtn = screen.getByRole("button", { name: /Connect & Flash NerdQX/i }) as HTMLButtonElement;
    expect(primaryBtn.disabled).toBe(true);

    // 3) Valid custom .bin flashes cleanly at 0x0
    const validBin = new File([makeSyntheticBin(2048, 0xe9) as BlobPart], "custom-nerdqx.bin");
    await user.upload(dropzoneInput, validBin);

    await waitFor(() => {
      expect(primaryBtn.disabled).toBe(false);
    });
    await user.click(primaryBtn);

    await waitFor(() => {
      expect(mockWriteFlash).toHaveBeenCalledTimes(1);
    });
    const singleSegs = mockWriteFlash.mock.calls[0][0].fileArray as Array<{ address: number; data: string }>;
    expect(singleSegs).toHaveLength(1);
    expect(singleSegs[0].address).toBe(0x0);

    // 4) Multi-segment (0x0 / 0x8000 / 0x10000)
    await user.selectOptions(fwSelect, "__multi_segment__");
    const multiInputs = container.querySelectorAll('input[type="file"][accept=".bin"]');
    expect(multiInputs.length).toBe(3);

    await user.upload(multiInputs[0] as HTMLInputElement, new File([makeSyntheticBin(512, 0x01) as BlobPart], "bootloader.bin"));
    await user.upload(multiInputs[1] as HTMLInputElement, new File([makeSyntheticBin(512, 0x02) as BlobPart], "partitions.bin"));
    await user.upload(multiInputs[2] as HTMLInputElement, new File([makeSyntheticBin(1024, 0x03) as BlobPart], "app.bin"));

    const flashMultiBtn = screen.getByRole("button", { name: /Flash NerdQX Firmware/i });
    await user.click(flashMultiBtn);

    await waitFor(() => {
      expect(mockWriteFlash).toHaveBeenCalledTimes(2);
    });
    const multiSegs = mockWriteFlash.mock.calls[1][0].fileArray as Array<{ address: number; data: string }>;
    expect(multiSegs.map((s) => s.address)).toEqual([0x0, 0x8000, 0x10000]);
  });

  it("6. NerdQX — Console & Live UART Monitor + Auto-Detected DHCP IP -> QR Handoff + Lock Release", async () => {
    const user = userEvent.setup();
    setupManifestAndBinaryFetch();
    const serialHandle = createMockSerialPort();
    setNavigatorSerial(vi.fn(async () => serialHandle.port));

    const { container } = render(<NerdQxPanel />);

    // Connect port via Backup & Advanced -> Select Port
    await user.click(screen.getByRole("button", { name: /Backup & Advanced/i }));
    await user.click(screen.getByRole("button", { name: /Select Port/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Change Port/i })).toBeTruthy();
    });

    // Open Console & Live UART, switch to Live UART (115200), click Start Monitor
    await user.click(screen.getByRole("button", { name: /Console & Live UART/i }));
    await user.click(screen.getByRole("tab", { name: /Live UART \(115200\)/i }));
    await user.click(screen.getByRole("button", { name: /Start Monitor/i }));

    await waitFor(() => {
      expect(serialHandle.open).toHaveBeenCalledWith({ baudRate: 115200 });
    });

    // Push simulated ESP32 UART bytes with DHCP IP
    serialHandle.pushUartText("I (4120) wifi: sta ip: 192.168.4.88, mask: 255.255.255.0\r\n");

    await waitFor(() => {
      const box = container.querySelector(".terminal-box");
      expect(box?.textContent).toContain("192.168.4.88");
    });

    // Send TX with password -> assert redaction in UI log, raw in writable
    const txInput = screen.getByLabelText("UART TX command");
    await user.type(txInput, "wifi GrantLab24 SuperSecret123");
    await user.click(screen.getByRole("button", { name: /Send/i }));

    await waitFor(() => {
      const box = container.querySelector(".terminal-box");
      expect(box?.textContent).toContain("> wifi GrantLab24 ***");
      expect(box?.textContent).not.toContain("SuperSecret123");
    });
    expect(serialHandle.getTxText()).toContain("wifi GrantLab24 SuperSecret123\r\n");

    // Pulse Reset MCU
    await user.click(screen.getByRole("button", { name: /Reset MCU/i }));
    await waitFor(() => {
      expect(serialHandle.setSignals).toHaveBeenCalled();
    });

    // Trigger flash while monitor is active -> monitor must cleanly close port before ESPLoader opens it
    await user.click(screen.getByRole("button", { name: /Flash mujina-esp32 Standalone/i }));

    await waitFor(() => {
      expect(mockWriteFlash).toHaveBeenCalledTimes(1);
    });

    // Port was closed by monitor cleanup before ESPLoader.main() ran
    expect(serialHandle.close).toHaveBeenCalled();
    const closeOrder = serialHandle.close.mock.invocationCallOrder[0];
    const mainOrder = mockMain.mock.invocationCallOrder[0];
    expect(closeOrder).toBeLessThan(mainOrder);

    // Note: handlePrimaryConnectAndFlash resets detectedIp at flash start,
    // so verify IP detection during post-flash or re-emit UART IP after flash if needed;
    // Actually let's verify: if UART monitor is started or IP detected after flash, HandoffCard updates!
    // Re-open monitor & push IP while flashDone is true to verify HandoffCard -> Online + nexus://add-miner?ip=192.168.4.88
    await user.click(screen.getByRole("button", { name: /Start Monitor/i }));
    serialHandle.pushUartText("I (4200) wifi: sta ip: 192.168.4.88, mask: 255.255.255.0\r\n");

    expect(await screen.findByText(/NerdQX Online • 192\.168\.4\.88/i)).toBeTruthy();
    const nexusLink = container.querySelector('a[href="nexus://add-miner?ip=192.168.4.88"]');
    expect(nexusLink).toBeTruthy();
  });

  it("7. Bitaxe / NerdQAxe++ — Board Switcher, 3s UART BM1370 Safety Gate, Bundled/Stock, & Busy Port DiagnosticCard", async () => {
    const user = userEvent.setup();
    setupManifestAndBinaryFetch();

    // 7a) Supported BM1370 UART peek + board switcher
    const bm1370Handle = createMockSerialPort({
      peekText: "I (500) asic: BM1370 initialized\r\n",
      autoClosePeek: true,
    });
    setNavigatorSerial(vi.fn(async () => bm1370Handle.port));

    const { container, unmount } = render(<BitaxePanel />);

    // Test board switcher (Bitaxe Gamma, NerdQAxe++, NerdQX)
    await user.click(screen.getByRole("button", { name: "NerdQAxe++" }));
    expect(screen.getByText(/4× BM1370 • Hosted Mode/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "NerdQX" }));
    expect(screen.getByText(/4× BM1370 • Hosted Mode/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Bitaxe Gamma" }));
    expect(screen.getByText(/1× BM1370 • Hosted Mode/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Hosted Mode/i })).toBeTruthy();

    // Connect & Verify Board -> BM1370 unlocks Flash
    await user.click(screen.getByRole("button", { name: /Connect & Verify Board/i }));
    expect(await screen.findByText(/Verified compatible with mujina-minerd\./i)).toBeTruthy();

    // Select bundled bitaxe-raw and flash
    const fwSelect = screen.getByLabelText("Firmware") as HTMLSelectElement;
    await user.selectOptions(fwSelect, "bitaxe-gamma-bitaxe-raw");
    const flashBtn = screen.getByRole("button", { name: /Flash bitaxe-raw Legacy Pass-Through/i }) as HTMLButtonElement;
    expect(flashBtn.disabled).toBe(false);
    await user.click(flashBtn);

    await waitFor(() => {
      expect(mockWriteFlash).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText(/0x1209:0x6102/i)).toBeTruthy();
    expect(screen.getByText(/mujina-minerd --api-listen/i)).toBeTruthy();
    unmount();

    // 7b) Unsupported BM1366 (Bitaxe Ultra) -> BLOCKED for rhaPd/bitaxe-raw, allowed for Stock AxeOS
    const bm1366Handle = createMockSerialPort({
      peekText: "I (300) asic: BM1366 detected\r\n",
      autoClosePeek: true,
    });
    setNavigatorSerial(vi.fn(async () => bm1366Handle.port));

    const view2 = render(<BitaxePanel />);
    await user.click(screen.getByRole("button", { name: /Connect & Verify Board/i }));

    expect(await screen.findByText("BLOCKED")).toBeTruthy();
    const blockedFlashBtn = screen.getByRole("button", {
      name: /Flash rhaPd USB Pass-Through/i,
    }) as HTMLButtonElement;
    expect(blockedFlashBtn.disabled).toBe(true);

    // Switch Firmware dropdown to Stock AxeOS -> allowed!
    const fwSelect2 = screen.getByLabelText("Firmware") as HTMLSelectElement;
    await user.selectOptions(fwSelect2, "bitaxe-gamma-stock-axeos");
    const stockFlashBtn = screen.getByRole("button", {
      name: /Flash Stock AxeOS \(esp-miner\) Restore/i,
    }) as HTMLButtonElement;
    expect(stockFlashBtn.disabled).toBe(false);
    await user.click(stockFlashBtn);

    await waitFor(() => {
      expect(mockWriteFlash).toHaveBeenCalledTimes(2);
    });
    const stockMatches = await screen.findAllByText(/192\.168\.4\.1/i);
    expect(stockMatches.length).toBeGreaterThanOrEqual(1);
    view2.unmount();

    // 7c) Quiet Board ("") -> requires confirmation checkbox
    const quietHandle = createMockSerialPort({
      peekText: "",
      autoClosePeek: true,
    });
    setNavigatorSerial(vi.fn(async () => quietHandle.port));

    const view3 = render(<BitaxePanel />);
    await user.click(screen.getByRole("button", { name: /Connect & Verify Board/i }));

    const quietCheckbox = (await screen.findByRole("checkbox", {
      name: /Board was quiet during 3s check — I confirm this is a BM1370 board\./i,
    })) as HTMLInputElement;
    const quietFlashBtn = screen.getByRole("button", {
      name: /Flash rhaPd USB Pass-Through/i,
    }) as HTMLButtonElement;
    expect(quietFlashBtn.disabled).toBe(true);

    await user.click(quietCheckbox);
    expect(quietFlashBtn.disabled).toBe(false);
    view3.unmount();

    // 7d) Busy port NetworkError -> renders DiagnosticCard "USB Serial Port Is Busy or Locked"
    const busyHandle = createMockSerialPort({
      openError: new DOMException("Failed to open serial port", "NetworkError"),
    });
    setNavigatorSerial(vi.fn(async () => busyHandle.port));

    render(<BitaxePanel />);
    await user.click(screen.getByRole("button", { name: /Connect & Verify Board/i }));

    const diagAlert = await screen.findByRole("alert");
    expect(within(diagAlert).getByText("USB Serial Port Is Busy or Locked")).toBeTruthy();
    expect(container).toBeTruthy();
  });
});

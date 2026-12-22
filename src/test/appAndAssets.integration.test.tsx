import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
// @ts-expect-error -- Vitest runs in Node where node:fs is available without @types/node
import { existsSync, readFileSync } from "node:fs";
// @ts-expect-error -- Vitest runs in Node where node:path is available without @types/node
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { Sha256 } from "../lib/crypto";
import { sliceEsp32ImagePreservingNvs, validateMergedEsp32Image } from "../lib/esp32/partitionTable";
import { inspectKdimg } from "../lib/k230/kdimg";
import {
  DEFAULT_FIRMWARE_MANIFEST,
  isHtmlFallback,
  type FirmwareManifest,
} from "../lib/firmware/manifest";

const PUBLIC_DIR = resolve(
  (globalThis as unknown as { process: { cwd: () => string } }).process.cwd(),
  "public"
);

type SavedDescriptor = {
  target: object;
  key: PropertyKey;
  descriptor: PropertyDescriptor | undefined;
};

const savedDescriptors: SavedDescriptor[] = [];

function overrideProperty(target: object, key: PropertyKey, value: unknown) {
  const existing = Object.getOwnPropertyDescriptor(target, key);
  savedDescriptors.push({ target, key, descriptor: existing });
  Object.defineProperty(target, key, {
    configurable: true,
    writable: true,
    enumerable: true,
    value,
  });
}

function removeProperty(target: object, key: PropertyKey) {
  const existing = Object.getOwnPropertyDescriptor(target, key);
  if (!existing) return;
  savedDescriptors.push({ target, key, descriptor: existing });
  Reflect.deleteProperty(target, key);
}

function restoreAllDescriptors() {
  while (savedDescriptors.length > 0) {
    const entry = savedDescriptors.pop()!;
    if (entry.descriptor) {
      Object.defineProperty(entry.target, entry.key, entry.descriptor);
    } else {
      Reflect.deleteProperty(entry.target, entry.key);
    }
  }
}

interface MockPlatformOptions {
  userAgent: string;
  isSecureContext: boolean;
  hasSerial?: boolean;
  hasUsb?: boolean;
  hasBle?: boolean;
  clipboardWriteText?: ReturnType<typeof vi.fn>;
}

function mockPlatformEnvironment(opts: MockPlatformOptions) {
  if (typeof window.matchMedia !== "function") {
    overrideProperty(window, "matchMedia", (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));
  }

  const origGetContext = HTMLCanvasElement.prototype.getContext;
  overrideProperty(
    HTMLCanvasElement.prototype,
    "getContext",
    function (this: HTMLCanvasElement, contextId: string, options?: unknown) {
      const ctx = origGetContext?.call(
        this,
        contextId as "2d",
        options as CanvasRenderingContext2DSettings
      ) as Record<string, unknown> | null;
      if (ctx && typeof ctx.setTransform !== "function") {
        ctx.setTransform = () => {};
      }
      return ctx;
    }
  );

  overrideProperty(window, "isSecureContext", opts.isSecureContext);
  overrideProperty(navigator, "userAgent", opts.userAgent);

  if (opts.hasSerial) {
    overrideProperty(navigator, "serial", {});
  } else {
    removeProperty(navigator, "serial");
  }

  if (opts.hasUsb) {
    overrideProperty(navigator, "usb", {});
  } else {
    removeProperty(navigator, "usb");
  }

  if (opts.hasBle) {
    overrideProperty(navigator, "bluetooth", {});
  } else {
    removeProperty(navigator, "bluetooth");
  }

  if (opts.clipboardWriteText) {
    overrideProperty(navigator, "clipboard", {
      writeText: opts.clipboardWriteText,
    });
  }
}

afterEach(() => {
  restoreAllDescriptors();
});

describe("App Shell Platform Matrix, Navigation & PWA Prompt", () => {
  it("renders Desktop Chrome full readiness, switches all 4 hardware tabs/themes, and shows capability popover", async () => {
    const user = userEvent.setup();
    mockPlatformEnvironment({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      isSecureContext: true,
      hasSerial: true,
      hasUsb: true,
      hasBle: true,
    });

    const { container } = render(<App />);

    expect(container.querySelector(".alert.warn")).toBeNull();
    expect(container.querySelector(".alert.info")).toBeNull();

    const statusBtn = screen.getByRole("button", { name: /Browser Ready/i });
    expect(statusBtn).toBeTruthy();

    const ecosystemNav = screen.getByRole("navigation", { name: /IxTech ecosystem/i });
    const navLinks = within(ecosystemNav).getAllByRole("link");
    expect(navLinks.map((a) => a.textContent)).toEqual([
      "IxTech Shop",
      "Miner Repairs",
      "IxTech Pool",
      "GitHub",
    ]);
    const repairsLink = within(ecosystemNav).getByRole("link", { name: "Miner Repairs" });
    expect(repairsLink.getAttribute("href")).toBe(
      "https://ixtech.xyz/products/repair-services?utm_source=flasher&utm_medium=topbar&utm_campaign=miner_repairs"
    );
    expect(repairsLink.getAttribute("target")).toBe("_blank");
    expect(repairsLink.getAttribute("rel")).toBe("noopener noreferrer");

    // Verify Embedded Mode vs. Hosted Mode badge & interactive comparison tooltip
    const embeddedModePill = screen.getByRole("button", { name: /Embedded Mode/i });
    expect(embeddedModePill).toBeTruthy();
    await user.click(embeddedModePill);
    const tooltip = screen.getByRole("tooltip");
    expect(tooltip.textContent).toContain("Embedded vs. Hosted Mode");
    expect(tooltip.textContent).toContain("standalone on the miner");
    expect(tooltip.textContent).toContain("mujina-minerd");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();

    const shell = container.querySelector(".app-shell") as HTMLElement;
    expect(shell).toBeTruthy();
    expect(shell.dataset.theme).toBe("nano3s-flash");
    expect(screen.getByRole("heading", { name: "Flash Avalon Nano 3S" })).toBeTruthy();

    const tabsToVerify: Array<{
      tabName: RegExp;
      theme: string;
      deckTitle: string;
    }> = [
      {
        tabName: /Hosted Mode/i,
        theme: "bitaxe",
        deckTitle: "Hosted Mode Flash",
      },
      {
        tabName: /Stock Miners/i,
        theme: "stock",
        deckTitle: "Stock Miners",
      },
      {
        tabName: /Nano 3S Flash/i,
        theme: "nano3s-flash",
        deckTitle: "Flash Avalon Nano 3S",
      },
      {
        tabName: /Nano 3S Wi-Fi/i,
        theme: "nano3s-ble",
        deckTitle: "Nano 3S Bluetooth Wi-Fi",
      },
      {
        tabName: /NerdQX Embedded/i,
        theme: "nerdqx",
        deckTitle: "Flash NerdQX",
      },
    ];

    for (const item of tabsToVerify) {
      await user.click(screen.getByRole("tab", { name: item.tabName }));
      expect(shell.dataset.theme).toBe(item.theme);
      expect(screen.getByRole("heading", { name: item.deckTitle })).toBeTruthy();
    }

    await user.click(statusBtn);
    const popover = container.querySelector(".status-popover") as HTMLElement;
    expect(popover).toBeTruthy();

    const popScope = within(popover);
    expect(popScope.getByText("OS Detected")).toBeTruthy();
    expect(popScope.getByText("windows")).toBeTruthy();
    expect(popScope.getByText("Secure Context")).toBeTruthy();
    expect(popScope.getByText("Web Serial (ESP32)")).toBeTruthy();
    expect(popScope.getByText("WebUSB (Nano 3S)")).toBeTruthy();
    expect(popScope.getByText("Web Bluetooth (Wi-Fi)")).toBeTruthy();
    expect(popScope.getByText("PWA Offline Ready")).toBeTruthy();
    expect(popScope.getAllByText("OK").length).toBe(4);
  });

  it("auto-selects Nano 3S Wi-Fi and shows Android Ready banner on Android Chrome over HTTPS", () => {
    mockPlatformEnvironment({
      userAgent:
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      isSecureContext: true,
      hasSerial: false,
      hasUsb: true,
      hasBle: true,
    });

    const { container } = render(<App />);
    const shell = container.querySelector(".app-shell") as HTMLElement;

    expect(shell.dataset.theme).toBe("nano3s-ble");
    expect(screen.getByRole("button", { name: /Android Ready/i })).toBeTruthy();

    const infoBanner = container.querySelector(".alert.info") as HTMLElement;
    expect(infoBanner).toBeTruthy();
    expect(infoBanner.textContent).toContain("Nano 3S Bluetooth Wi-Fi");
    expect(infoBanner.textContent).toContain("USB-C OTG Flashing");
  });

  it("shows HTTPS warning and copies link on Android Chrome over plain HTTP LAN", async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);

    mockPlatformEnvironment({
      userAgent:
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      isSecureContext: false,
      hasSerial: false,
      hasUsb: false,
      hasBle: false,
      clipboardWriteText: writeTextMock,
    });

    const { container } = render(<App />);

    const warnBanner = container.querySelector(".alert.warn") as HTMLElement;
    expect(warnBanner).toBeTruthy();
    expect(warnBanner.textContent).toContain(
      "Open HTTPS to Unlock Android BLE & USB-OTG"
    );

    const copyBtn = screen.getByRole("button", {
      name: /Copy Desktop \/ HTTPS Link/i,
    });
    await user.click(copyBtn);

    expect(writeTextMock).toHaveBeenCalledTimes(1);
    expect(writeTextMock).toHaveBeenCalledWith(window.location.href);
    expect(screen.getByRole("button", { name: /Copied!/i })).toBeTruthy();
  });

  it("shows iOS / Bluefy guidance and Copy Desktop / HTTPS Link on iOS Safari", () => {
    mockPlatformEnvironment({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      isSecureContext: true,
      hasSerial: false,
      hasUsb: false,
      hasBle: false,
    });

    const { container } = render(<App />);

    const warnBanner = container.querySelector(".alert.warn") as HTMLElement;
    expect(warnBanner).toBeTruthy();
    expect(warnBanner.textContent).toContain("iOS Browser Limits USB Flashing");
    expect(warnBanner.textContent).toContain("Bluefy");
    expect(
      screen.getByRole("button", { name: /Copy Desktop \/ HTTPS Link/i })
    ).toBeTruthy();
  });

  it("shows Switch to Chrome, Edge, or Brave banner on Desktop Firefox", () => {
    mockPlatformEnvironment({
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0",
      isSecureContext: true,
      hasSerial: false,
      hasUsb: false,
      hasBle: false,
    });

    const { container } = render(<App />);

    const warnBanner = container.querySelector(".alert.warn") as HTMLElement;
    expect(warnBanner).toBeTruthy();
    expect(warnBanner.textContent).toContain(
      "Switch to Chrome, Edge, or Brave for USB Flashing"
    );
  });

  it("surfaces Install Offline App button on beforeinstallprompt and invokes prompt() on click", async () => {
    const user = userEvent.setup();
    mockPlatformEnvironment({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      isSecureContext: true,
      hasSerial: true,
      hasUsb: true,
      hasBle: true,
    });

    const { container } = render(<App />);
    const promptMock = vi.fn().mockResolvedValue(undefined);
    const installEvent = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(installEvent, {
      platforms: ["web"],
      userChoice: Promise.resolve({ outcome: "accepted", platform: "web" }),
      prompt: promptMock,
    });

    act(() => {
      window.dispatchEvent(installEvent);
    });

    const topbarActions = container.querySelector(".topbar-actions") as HTMLElement;
    const installBtn = await waitFor(() =>
      within(topbarActions).getByRole("button", { name: /Install Offline App/i })
    );
    expect(installBtn).toBeTruthy();

    await user.click(installBtn);
    expect(promptMock).toHaveBeenCalledTimes(1);
  });

  it("renders Bitcoin donation section with QR code and copies BTC address on click", async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    mockPlatformEnvironment({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      isSecureContext: true,
      hasSerial: true,
      hasUsb: true,
      hasBle: true,
      clipboardWriteText: writeTextMock,
    });

    const { container } = render(<App />);
    const donateSection = screen.getByRole("region", {
      name: /Support ongoing development/i,
    });
    expect(donateSection.textContent).toContain(
      "bc1q6t03vdfewwgdxgsscqrvzlg5ts2te9jhmmcajz"
    );
    expect(
      container.querySelector('svg[aria-label="Bitcoin donation QR code"]')
    ).toBeTruthy();

    await user.click(
      within(donateSection).getByRole("button", { name: /Copy BTC Address/i })
    );
    expect(writeTextMock).toHaveBeenCalledWith(
      "bc1q6t03vdfewwgdxgsscqrvzlg5ts2te9jhmmcajz"
    );
    expect(
      within(donateSection).getByRole("button", { name: /Copied!/i })
    ).toBeTruthy();
  });
});

describe("Real On-Disk Public Assets & Firmware Binary Integrity Audit", () => {
  it("verifies public/loaders/loader_spi_nand.bin exists, is 180464 bytes (Kendryte v2), and is not HTML", () => {
    const loaderPath = resolve(PUBLIC_DIR, "loaders/loader_spi_nand.bin");
    expect(existsSync(loaderPath)).toBe(true);

    const bytes = new Uint8Array(readFileSync(loaderPath));
    expect(bytes.length).toBe(180464);
    expect(isHtmlFallback(bytes)).toBe(false);
  });

  it("verifies public/manifest.webmanifest is valid standalone manifest with existing SVG icons", () => {
    const webmanifestPath = resolve(PUBLIC_DIR, "manifest.webmanifest");
    expect(existsSync(webmanifestPath)).toBe(true);

    const parsed = JSON.parse(readFileSync(webmanifestPath, "utf-8")) as {
      display: string;
      icons: Array<{ src: string }>;
    };
    expect(parsed.display).toBe("standalone");
    expect(Array.isArray(parsed.icons)).toBe(true);
    expect(parsed.icons.length).toBeGreaterThan(0);

    for (const icon of parsed.icons) {
      const rel = icon.src.replace(/^\.\//, "");
      const iconPath = resolve(PUBLIC_DIR, rel);
      expect(existsSync(iconPath)).toBe(true);
      if (rel.endsWith(".svg")) {
        const svgContent = readFileSync(iconPath, "utf-8").trimStart();
        expect(svgContent.startsWith("<svg")).toBe(true);
      }
    }
  });

  it("verifies public/sw.js and public/_headers exist and precache required assets", () => {
    const swPath = resolve(PUBLIC_DIR, "sw.js");
    const headersPath = resolve(PUBLIC_DIR, "_headers");

    expect(existsSync(swPath)).toBe(true);
    expect(existsSync(headersPath)).toBe(true);

    const swText = readFileSync(swPath, "utf-8");
    expect(swText).toContain("./loaders/loader_spi_nand.bin");
    expect(swText).toContain("./firmware/manifest.json");

    const headersText = readFileSync(headersPath, "utf-8");
    expect(headersText).toContain("/firmware/*");
    expect(headersText).toContain("/loaders/*");
  });

  it("verifies public/firmware/manifest.json matches DEFAULT_FIRMWARE_MANIFEST and all on-disk binaries match sizeBytes and SHA-256", () => {
    const manifestPath = resolve(PUBLIC_DIR, "firmware/manifest.json");
    expect(existsSync(manifestPath)).toBe(true);

    const diskManifest = JSON.parse(
      readFileSync(manifestPath, "utf-8")
    ) as FirmwareManifest;

    const diskIds = diskManifest.entries.map((e) => e.id);
    const defaultIds = DEFAULT_FIRMWARE_MANIFEST.entries.map((e) => e.id);
    expect(diskIds).toEqual(defaultIds);

    let verifiedBinaries = 0;
    for (const entry of diskManifest.entries) {
      if (!entry.url) continue;
      const rel = entry.url.replace(/^\.\//, "");
      const filePath = resolve(PUBLIC_DIR, rel);
      if (!existsSync(filePath)) continue;

      verifiedBinaries++;
      const bytes = new Uint8Array(readFileSync(filePath));
      expect(isHtmlFallback(bytes)).toBe(false);

      if (typeof entry.sizeBytes === "number") {
        expect(bytes.length).toBe(entry.sizeBytes);
      }
      if (entry.sha256) {
        const actualSha256 = new Sha256().update(bytes).digestHex();
        expect(actualSha256).toBe(entry.sha256.toLowerCase());
      }
    }

    // Ensure at least the bundled NerdQX + bitaxe-raw binaries were verified on disk
    expect(verifiedBinaries).toBeGreaterThanOrEqual(4);
  });

  it("parses real on-disk Avalon_Nano3s_04c84d3_stock.kdimg and validates all real ESP32 .bin images", async () => {
    const stockKdimgPath = resolve(PUBLIC_DIR, "firmware/Avalon_Nano3s_04c84d3_stock.kdimg");
    const stockBytes = new Uint8Array(readFileSync(stockKdimgPath));
    const stockBlob = new Blob([stockBytes as BlobPart]);
    const info = await inspectKdimg(stockBlob, "Avalon_Nano3s_04c84d3_stock.kdimg", "stock");
    expect(info.problems).toEqual([]);
    expect(info.warnings).toEqual([]);
    expect(info.known?.role).toBe("stock");
    expect(info.parts.length).toBe(10);
    expect(info.parts[0].maxSize).toBe(0x80000);
    expect(info.parts.find((p) => p.name === "rootfs_ubi")?.maxSize).toBe(0x2c00000);

    const nerdQxBytes = new Uint8Array(readFileSync(resolve(PUBLIC_DIR, "firmware/mujina-nerdqx-merged.bin")));
    const nerdQxVal = validateMergedEsp32Image(nerdQxBytes);
    expect(nerdQxVal.valid).toBe(true);
    const sliced = sliceEsp32ImagePreservingNvs(nerdQxBytes, "nerdqx");
    expect(sliced.length).toBe(2);

    const nerdQxBetaBytes = new Uint8Array(
      readFileSync(resolve(PUBLIC_DIR, "firmware/ixos-nerdqx-v6.0.0-beta1-merged.bin"))
    );
    const nerdQxBetaVal = validateMergedEsp32Image(nerdQxBetaBytes);
    expect(nerdQxBetaVal.valid).toBe(true);
    const slicedBeta = sliceEsp32ImagePreservingNvs(nerdQxBetaBytes, "nerdqx");
    expect(slicedBeta.length).toBe(2);

    for (const binName of ["bitaxe-raw-gamma.bin", "bitaxe-raw-nerdqaxe-pp.bin", "bitaxe-raw-nerdqx.bin"]) {
      const bytes = new Uint8Array(readFileSync(resolve(PUBLIC_DIR, `firmware/${binName}`)));
      expect(validateMergedEsp32Image(bytes).valid).toBe(true);
    }
  });
});

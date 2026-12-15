import { describe, expect, it } from "vitest";
import { sha256Hex } from "../crypto";
import {
  DEFAULT_FIRMWARE_MANIFEST,
  FirmwareChecksumError,
  FirmwareUnavailableError,
  fetchFirmwareBinary,
  getEntriesForTarget,
  loadFirmwareManifest,
  refreshLiveNerdQaxeStockEntries,
  SHUFPS_NERDQAXE_R2_BASE_URL,
  SHUFPS_NERDQAXE_REPO_URL,
  SHUFPS_NERDQAXE_WEB_FLASHER_URL,
  type FirmwareManifestEntry,
} from "./manifest";

function makeStreamResponse(
  chunks: Uint8Array[],
  headers: Record<string, string> = { "content-type": "application/octet-stream" },
  status = 200
): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
  return new Response(stream, { status, headers });
}

describe("firmware manifest", () => {
  it("streams firmware chunks, reports progress, and verifies SHA-256", async () => {
    const part1 = new Uint8Array([0xe9, 0x01, 0x02, 0x03]);
    const part2 = new Uint8Array([0x04, 0x05, 0x06, 0x07]);
    const combined = new Uint8Array([...part1, ...part2]);
    const expectedHash = sha256Hex(combined);

    const entry: FirmwareManifestEntry = {
      id: "test-esp-bin",
      target: "nerdqx",
      channel: "mujina",
      version: "1.0.0",
      label: "Test Firmware",
      description: "Test",
      url: "./firmware/test.bin",
      sha256: expectedHash,
      sizeBytes: combined.length,
    };

    const progressEvents: Array<{ pct: number; loaded: number; total: number }> = [];
    const mockFetch: typeof fetch = async () =>
      makeStreamResponse([part1, part2], {
        "content-type": "application/octet-stream",
        "content-length": String(combined.length),
      });

    const result = await fetchFirmwareBinary(
      entry,
      (pct, loaded, total) => progressEvents.push({ pct, loaded, total }),
      mockFetch
    );

    expect(result).toEqual(combined);
    expect(progressEvents.length).toBeGreaterThanOrEqual(2);
    expect(progressEvents[0]).toEqual({ pct: 50, loaded: 4, total: 8 });
    expect(progressEvents[progressEvents.length - 1]).toEqual({
      pct: 100,
      loaded: 8,
      total: 8,
    });
  });

  it("throws FirmwareChecksumError on SHA-256 mismatch", async () => {
    const payload = new Uint8Array([0xe9, 0xaa, 0xbb, 0xcc]);
    const entry: FirmwareManifestEntry = {
      id: "bad-hash-bin",
      target: "bitaxe-gamma",
      channel: "bitaxe-raw",
      version: "1.0.0",
      label: "Bad Hash",
      description: "Test",
      url: "./firmware/bad.bin",
      sha256: "0".repeat(64),
    };

    const mockFetch: typeof fetch = async () => makeStreamResponse([payload]);

    await expect(
      fetchFirmwareBinary(entry, undefined, mockFetch)
    ).rejects.toThrow(FirmwareChecksumError);
  });

  it("rejects Vite SPA text/html fallback with FirmwareUnavailableError", async () => {
    const entry: FirmwareManifestEntry = {
      id: "spa-content-type",
      target: "bitaxe-gamma",
      channel: "rhapd",
      version: "latest",
      label: "rhapd",
      description: "Test",
      url: "./firmware/rhapd-bitaxe-gamma.bin",
      fallbackReleaseUrl: "https://github.com/256foundation/rhapd/releases",
    };

    const htmlBytes = new TextEncoder().encode("<!doctype html><html></html>");
    const mockFetch: typeof fetch = async () =>
      makeStreamResponse([htmlBytes], { "content-type": "text/html; charset=utf-8" });

    try {
      await fetchFirmwareBinary(entry, undefined, mockFetch);
      expect.unreachable("Expected FirmwareUnavailableError");
    } catch (err) {
      expect(err).toBeInstanceOf(FirmwareUnavailableError);
      const unavailable = err as FirmwareUnavailableError;
      expect(unavailable.reason).toBe("html-fallback");
      expect(unavailable.fallbackReleaseUrl).toBe(entry.fallbackReleaseUrl);
    }
  });

  it("rejects leading <!doctype html bytes even when content-type is octet-stream", async () => {
    const entry: FirmwareManifestEntry = {
      id: "spa-magic-bytes",
      target: "nerdqaxe-pp",
      channel: "stock",
      version: "latest",
      label: "Stock AxeOS",
      description: "Test",
      url: "./firmware/axeos-nerdqaxe-pp-stock.bin",
      fallbackReleaseUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus/releases",
    };

    const htmlBytes = new TextEncoder().encode("  <!DOCTYPE html>\n<html><body>SPA</body></html>");
    const mockFetch: typeof fetch = async () =>
      makeStreamResponse([htmlBytes], { "content-type": "application/octet-stream" });

    try {
      await fetchFirmwareBinary(entry, undefined, mockFetch);
      expect.unreachable("Expected FirmwareUnavailableError");
    } catch (err) {
      expect(err).toBeInstanceOf(FirmwareUnavailableError);
      const unavailable = err as FirmwareUnavailableError;
      expect(unavailable.reason).toBe("html-fallback");
      expect(unavailable.fallbackReleaseUrl).toBe(entry.fallbackReleaseUrl);
    }
  });

  it("rejects HTTP 404 with FirmwareUnavailableError and fallbackReleaseUrl", async () => {
    const entry: FirmwareManifestEntry = {
      id: "missing-404",
      target: "nerdqx",
      channel: "stock",
      version: "latest",
      label: "Stock AxeOS",
      description: "Test",
      url: "./firmware/missing.bin",
      fallbackReleaseUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus/releases",
    };

    const mockFetch: typeof fetch = async () =>
      new Response("Not Found", { status: 404 });

    try {
      await fetchFirmwareBinary(entry, undefined, mockFetch);
      expect.unreachable("Expected FirmwareUnavailableError");
    } catch (err) {
      expect(err).toBeInstanceOf(FirmwareUnavailableError);
      const unavailable = err as FirmwareUnavailableError;
      expect(unavailable.reason).toBe("http-error");
      expect(unavailable.fallbackReleaseUrl).toBe(entry.fallbackReleaseUrl);
    }
  });

  it("rejects CORS / network TypeError with FirmwareUnavailableError and fallbackReleaseUrl", async () => {
    const entry: FirmwareManifestEntry = {
      id: "cors-blocked",
      target: "nano3s",
      channel: "mujina",
      version: "v5.2.0",
      label: "nano-mujina v5.2.0",
      description: "Test",
      url: "https://github.com/IxTechCrypto/mujina/releases/download/v5.2.0/nano-mujina-v5.2.0-release.kdimg",
      fallbackReleaseUrl:
        "https://github.com/IxTechCrypto/mujina/releases/download/v5.2.0/nano-mujina-v5.2.0-release.kdimg",
    };

    const mockFetch: typeof fetch = async () => {
      throw new TypeError("Failed to fetch");
    };

    try {
      await fetchFirmwareBinary(entry, undefined, mockFetch);
      expect.unreachable("Expected FirmwareUnavailableError");
    } catch (err) {
      expect(err).toBeInstanceOf(FirmwareUnavailableError);
      const unavailable = err as FirmwareUnavailableError;
      expect(unavailable.reason).toBe("cors-or-network");
      expect(unavailable.fallbackReleaseUrl).toBe(entry.fallbackReleaseUrl);
    }
  });

  it("rejects null url with FirmwareUnavailableError", async () => {
    const entry: FirmwareManifestEntry = {
      id: "null-url",
      target: "bitaxe-nerdqx",
      channel: "stock",
      version: "latest",
      label: "Stock",
      description: "Test",
      url: null,
      fallbackReleaseUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus/releases",
    };

    await expect(fetchFirmwareBinary(entry)).rejects.toMatchObject({
      name: "FirmwareUnavailableError",
      reason: "missing-url",
      fallbackReleaseUrl: entry.fallbackReleaseUrl,
    });
  });

  it("filters entries by target and puts recommended entries first", () => {
    const gammaEntries = getEntriesForTarget(
      DEFAULT_FIRMWARE_MANIFEST,
      "bitaxe-gamma"
    );
    expect(gammaEntries.map((e) => e.channel)).toEqual([
      "rhapd",
      "bitaxe-raw",
      "stock",
    ]);
    expect(gammaEntries[0].recommended).toBe(true);

    const nanoEntries = getEntriesForTarget(DEFAULT_FIRMWARE_MANIFEST, "nano3s");
    expect(nanoEntries.map((e) => e.id)).toEqual([
      "nano3s-mujina-v5.3.1",
      "nano3s-mujina-v5.3.0",
      "nano3s-mujina-v5.2.0",
      "nano3s-stock-04c84d3",
    ]);
    const nanoBetaEntries = getEntriesForTarget(DEFAULT_FIRMWARE_MANIFEST, "nano3s", {
      includePrereleases: true,
    });
    expect(nanoBetaEntries.some((e) => e.id === "nano3s-ixos-v6.0.0-beta1")).toBe(true);
    expect(nanoEntries.some((e) => e.prerelease)).toBe(false);
    expect(nanoEntries[0].recommended).toBe(true);

    const nerdqxStable = getEntriesForTarget(DEFAULT_FIRMWARE_MANIFEST, "nerdqx");
    expect(nerdqxStable.some((e) => e.id === "nerdqx-ixos-v6.0.0-beta1")).toBe(false);
    const nerdqxBeta = getEntriesForTarget(DEFAULT_FIRMWARE_MANIFEST, "nerdqx", {
      includePrereleases: true,
    });
    expect(nerdqxBeta.some((e) => e.id === "nerdqx-ixos-v6.0.0-beta1")).toBe(true);
  });

  it("loads and merges remote manifest, falling back to DEFAULT_FIRMWARE_MANIFEST when offline", async () => {
    const offlineFetch: typeof fetch = async () => {
      throw new TypeError("NetworkError");
    };
    const fallback = await loadFirmwareManifest(undefined, offlineFetch);
    expect(fallback).toEqual(DEFAULT_FIRMWARE_MANIFEST);

    const overrideFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          version: 2,
          entries: [
            {
              id: "bitaxe-gamma-rhapd",
              target: "bitaxe-gamma",
              channel: "rhapd",
              version: "v0.9.0",
              label: "rhapd v0.9.0",
              description: "Mirrored on R2",
              url: "https://cdn.example.com/rhapd-bitaxe-gamma.bin",
              recommended: true,
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );

    const merged = await loadFirmwareManifest(
      "https://cdn.example.com/manifest.json",
      overrideFetch
    );
    expect(merged.version).toBe(2);
    const updatedGamma = merged.entries.find((e) => e.id === "bitaxe-gamma-rhapd");
    expect(updatedGamma?.url).toBe("https://cdn.example.com/rhapd-bitaxe-gamma.bin");
    expect(updatedGamma?.version).toBe("v0.9.0");
    // Other default entries remain intact
    expect(merged.entries.some((e) => e.id === "nerdqx-mujina-esp32")).toBe(true);
  });

  it("points NerdQX and NerdQAxe++ stock entries to shufps/ESP-Miner-NerdQAxePlus (Pmaxsd) and refreshes live R2 releases", async () => {
    const nerdQxStock = DEFAULT_FIRMWARE_MANIFEST.entries.find(
      (e) => e.id === "nerdqx-stock-esp-miner"
    );
    const nerdQaxeStock = DEFAULT_FIRMWARE_MANIFEST.entries.find(
      (e) => e.id === "nerdqaxe-pp-stock-esp-miner"
    );
    expect(nerdQxStock?.label).toContain("ESP-Miner-NerdQAxe+");
    expect(nerdQxStock?.label).not.toContain("AxeOS");
    expect(nerdQxStock?.repoUrl).toBe(SHUFPS_NERDQAXE_REPO_URL);
    expect(nerdQxStock?.webFlasherUrl).toBe(SHUFPS_NERDQAXE_WEB_FLASHER_URL);
    expect(nerdQxStock?.url).toContain(SHUFPS_NERDQAXE_R2_BASE_URL);
    expect(nerdQaxeStock?.repoUrl).toBe(SHUFPS_NERDQAXE_REPO_URL);

    const newQxHash = "a".repeat(64);
    const newPpHash = "b".repeat(64);
    const mockGithubFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify([
          {
            draft: false,
            prerelease: true,
            tag_name: "v1.2.0-rc.1",
            assets: [{ name: "esp-miner-factory-NerdQX-v1.2.0-rc.1.bin" }],
          },
          {
            draft: false,
            prerelease: false,
            tag_name: "v1.2.0",
            html_url: "https://github.com/shufps/ESP-Miner-NerdQAxePlus/releases/tag/v1.2.0",
            assets: [
              {
                name: "esp-miner-factory-NerdQX-v1.2.0.bin",
                size: 16000000,
                digest: `sha256:${newQxHash}`,
              },
              {
                name: "esp-miner-factory-NerdQAxe++-v1.2.0.bin",
                size: 16000512,
                digest: `sha256:${newPpHash}`,
              },
            ],
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } }
      );

    const refreshed = await refreshLiveNerdQaxeStockEntries(
      DEFAULT_FIRMWARE_MANIFEST,
      mockGithubFetch
    );
    const updatedQx = refreshed.entries.find((e) => e.id === "nerdqx-stock-esp-miner");
    const updatedBitaxeQx = refreshed.entries.find(
      (e) => e.id === "bitaxe-nerdqx-stock-esp-miner"
    );
    const updatedPp = refreshed.entries.find((e) => e.id === "nerdqaxe-pp-stock-esp-miner");

    expect(updatedQx?.version).toBe("v1.2.0");
    expect(updatedQx?.url).toBe(
      `${SHUFPS_NERDQAXE_R2_BASE_URL}/v1.2.0/esp-miner-factory-NerdQX-v1.2.0.bin`
    );
    expect(updatedQx?.sha256).toBe(newQxHash);
    expect(updatedBitaxeQx?.version).toBe("v1.2.0");
    expect(updatedPp?.version).toBe("v1.2.0");
    expect(updatedPp?.sha256).toBe(newPpHash);
  });
});

import { describe, expect, it } from "vitest";
import { sha256Hex } from "../crypto";
import {
  DEFAULT_FIRMWARE_MANIFEST,
  FirmwareChecksumError,
  FirmwareUnavailableError,
  fetchFirmwareBinary,
  getEntriesForTarget,
  loadFirmwareManifest,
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
      "nano3s-mujina-v5.3.0",
      "nano3s-mujina-v5.2.0",
      "nano3s-stock-04c84d3",
    ]);
    expect(nanoEntries[0].recommended).toBe(true);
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
});

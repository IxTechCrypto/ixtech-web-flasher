import { Sha256 } from "../crypto";

export type FirmwareTarget =
  | "nerdqx"
  | "bitaxe-gamma"
  | "nerdqaxe-pp"
  | "bitaxe-nerdqx"
  | "nano3s";

export type FirmwareChannel = "mujina" | "rhapd" | "bitaxe-raw" | "stock";

export interface FirmwareManifestEntry {
  id: string;
  target: FirmwareTarget;
  channel: FirmwareChannel;
  version: string;
  label: string;
  description: string;
  url: string | null;
  fallbackReleaseUrl?: string;
  repoUrl?: string;
  webFlasherUrl?: string;
  sha256?: string;
  sizeBytes?: number;
  flashOffset?: number;
  recommended?: boolean;
  prerelease?: boolean;
}

export const SHUFPS_NERDQAXE_REPO_URL =
  "https://github.com/shufps/ESP-Miner-NerdQAxePlus";
export const SHUFPS_NERDQAXE_RELEASES_URL =
  "https://github.com/shufps/ESP-Miner-NerdQAxePlus/releases";
export const SHUFPS_NERDQAXE_RELEASES_API =
  "https://api.github.com/repos/shufps/ESP-Miner-NerdQAxePlus/releases?per_page=8";
export const SHUFPS_NERDQAXE_R2_BASE_URL =
  "https://pub-4d5436f8cf244b3dab75974d0138a132.r2.dev";
export const SHUFPS_NERDQAXE_WEB_FLASHER_URL =
  "https://shufps.github.io/nerdqaxe-web-flasher/";

export interface FirmwareManifest {
  version: number;
  updatedAt: string;
  entries: FirmwareManifestEntry[];
}

export type FirmwareUnavailableReason =
  | "missing-url"
  | "http-error"
  | "html-fallback"
  | "cors-or-network"
  | "empty-response";

export class FirmwareUnavailableError extends Error {
  readonly entryId: string;
  readonly reason: FirmwareUnavailableReason;
  readonly fallbackReleaseUrl?: string;

  constructor(
    message: string,
    options: {
      entryId: string;
      reason: FirmwareUnavailableReason;
      fallbackReleaseUrl?: string;
    }
  ) {
    super(message);
    this.name = "FirmwareUnavailableError";
    this.entryId = options.entryId;
    this.reason = options.reason;
    this.fallbackReleaseUrl = options.fallbackReleaseUrl;
  }
}

export class FirmwareChecksumError extends Error {
  readonly entryId: string;
  readonly expectedSha256: string;
  readonly actualSha256: string;

  constructor(entryId: string, expectedSha256: string, actualSha256: string) {
    super(
      `SHA-256 mismatch for "${entryId}": expected ${expectedSha256}, got ${actualSha256}`
    );
    this.name = "FirmwareChecksumError";
    this.entryId = entryId;
    this.expectedSha256 = expectedSha256;
    this.actualSha256 = actualSha256;
  }
}

export const DEFAULT_FIRMWARE_MANIFEST: FirmwareManifest = {
  version: 1,
  updatedAt: "2026-12-16T00:00:00Z",
  entries: [
    // NerdQX (standalone)
    {
      id: "nerdqx-mujina-esp32",
      target: "nerdqx",
      channel: "mujina",
      version: "5.3.1",
      label: "mujina-esp32 v5.3.1 (IxTech)",
      description:
        "Standalone Rust firmware for NerdQX (ESP32-S3 merged 16 MB image, unpadded; Mujina-compatible API).",
      url: "./firmware/mujina-nerdqx-merged.bin",
      fallbackReleaseUrl: "https://github.com/IxTechCrypto/mujina/releases",
      sha256:
        "ea8487bfccecb52120552a0d61be5ed4ac9f55df2620937d0c7f3d6050ee3160",
      sizeBytes: 3069008,
      flashOffset: 0x0,
      recommended: true,
    },
    {
      id: "nerdqx-ixos-v6.0.0-beta2",
      target: "nerdqx",
      channel: "mujina",
      version: "v6.0.0-beta2",
      label: "ixOS Embedded (IxTech)",
      description:
        "Prerelease ixOS Embedded v6.0.0-beta2 standalone Rust firmware for NerdQX (ESP32-S3 merged 16 MB image; Wi-Fi OTA, Auto/Manual dual-fan controls, IxTech branding).",
      url: "./firmware/ixos-nerdqx-v6.0.0-beta2-merged.bin",
      fallbackReleaseUrl:
        "https://github.com/IxTechCrypto/mujina/releases/tag/v6.0.0-beta2",
      sha256:
        "bd859df26e2d3d9adad7a62337342bba17a6e4b50df283dcd6132eb85b589c90",
      sizeBytes: 2939168,
      flashOffset: 0x0,
      prerelease: true,
    },
    {
      id: "nerdqx-ixos-v6.0.0-beta1",
      target: "nerdqx",
      channel: "mujina",
      version: "v6.0.0-beta1",
      label: "ixOS Embedded (IxTech)",
      description:
        "Prerelease ixOS Embedded v6.0.0-beta1 standalone Rust firmware for NerdQX (ESP32-S3 merged 16 MB image; BM1370 0x0C nonce partitioning, dynamic HCN, IxTech branding).",
      url: "./firmware/ixos-nerdqx-v6.0.0-beta1-merged.bin",
      fallbackReleaseUrl:
        "https://github.com/IxTechCrypto/mujina/releases/tag/v6.0.0-beta1",
      sha256:
        "7736fed2496f06902529c1e6f249d08b466dd008de9e767ee524564d6b488f38",
      sizeBytes: 2915552,
      flashOffset: 0x0,
      prerelease: true,
    },
    {
      id: "nerdqx-stock-esp-miner",
      target: "nerdqx",
      channel: "stock",
      version: "v1.1.3",
      label: "Stock ESP-Miner-NerdQAxe+ (shufps / Pmaxsd)",
      description:
        "Official ESP-Miner-NerdQAxePlus factory firmware for NerdQX maintained by shufps (Pmaxsd).",
      url: "https://pub-4d5436f8cf244b3dab75974d0138a132.r2.dev/v1.1.3/esp-miner-factory-NerdQX-v1.1.3.bin",
      fallbackReleaseUrl: SHUFPS_NERDQAXE_RELEASES_URL,
      repoUrl: SHUFPS_NERDQAXE_REPO_URL,
      webFlasherUrl: SHUFPS_NERDQAXE_WEB_FLASHER_URL,
      sha256:
        "738c35ed0ccffd3e06f3191701a8db995fba6727e6801479615f4ec815b3e6c2",
      sizeBytes: 15802368,
      flashOffset: 0x0,
    },

    // Bitaxe Gamma
    {
      id: "bitaxe-gamma-rhapd",
      target: "bitaxe-gamma",
      channel: "rhapd",
      version: "latest",
      label: "rhapd USB Pass-Through",
      description:
        "256foundation's modern 0x1209:0x6102 USB pass-through firmware replacing bitaxe-raw.",
      url: "./firmware/rhapd-bitaxe-gamma.bin",
      fallbackReleaseUrl: "https://github.com/256foundation/rhapd-bitaxe-gamma",
      flashOffset: 0x0,
      recommended: true,
    },
    {
      id: "bitaxe-gamma-bitaxe-raw",
      target: "bitaxe-gamma",
      channel: "bitaxe-raw",
      version: "legacy",
      label: "bitaxe-raw Legacy Pass-Through",
      description:
        "Legacy bitaxe-raw USB pass-through firmware for Bitaxe Gamma (unpadded merged image).",
      url: "./firmware/bitaxe-raw-gamma.bin",
      sha256:
        "7b65b3cd1c779c651db29263d820101501a953b756a165afddd15694ca6c06ed",
      sizeBytes: 219424,
      flashOffset: 0x0,
    },
    {
      id: "bitaxe-gamma-stock-axeos",
      target: "bitaxe-gamma",
      channel: "stock",
      version: "latest",
      label: "Stock AxeOS (esp-miner) Restore",
      description:
        "1-click stock AxeOS restore for Bitaxe Gamma when mirrored, or download from official ESP-Miner releases.",
      url: "./firmware/axeos-gamma-stock.bin",
      fallbackReleaseUrl: "https://github.com/bitaxeorg/ESP-Miner/releases",
      flashOffset: 0x0,
    },

    // NerdQAxe++
    {
      id: "nerdqaxe-pp-rhapd",
      target: "nerdqaxe-pp",
      channel: "rhapd",
      version: "latest",
      label: "rhapd USB Pass-Through",
      description:
        "256foundation's modern 0x1209:0x6102 USB pass-through firmware for NerdQAxe++.",
      url: "./firmware/rhapd-nerdqaxe-pp.bin",
      fallbackReleaseUrl: "https://github.com/256foundation/rhap",
      flashOffset: 0x0,
      recommended: true,
    },
    {
      id: "nerdqaxe-pp-bitaxe-raw",
      target: "nerdqaxe-pp",
      channel: "bitaxe-raw",
      version: "legacy",
      label: "bitaxe-raw Pass-Through",
      description:
        "Legacy bitaxe-raw USB pass-through firmware for NerdQAxe++ (unpadded merged image).",
      url: "./firmware/bitaxe-raw-nerdqaxe-pp.bin",
      sha256:
        "75e168ef4c9b36fef490b46d11e1c32ce84659b96796255626df4c01932300f3",
      sizeBytes: 220208,
      flashOffset: 0x0,
    },
    {
      id: "nerdqaxe-pp-stock-esp-miner",
      target: "nerdqaxe-pp",
      channel: "stock",
      version: "v1.1.3",
      label: "Stock ESP-Miner-NerdQAxe+ (shufps / Pmaxsd)",
      description:
        "Official ESP-Miner-NerdQAxePlus factory firmware for NerdQAxe++ maintained by shufps (Pmaxsd).",
      url: "https://pub-4d5436f8cf244b3dab75974d0138a132.r2.dev/v1.1.3/esp-miner-factory-NerdQAxe++-v1.1.3.bin",
      fallbackReleaseUrl: SHUFPS_NERDQAXE_RELEASES_URL,
      repoUrl: SHUFPS_NERDQAXE_REPO_URL,
      webFlasherUrl: SHUFPS_NERDQAXE_WEB_FLASHER_URL,
      sha256:
        "8cd0a487655dd233ef27223b9e2273e4523a2616d5559ca61ee70c39963e6cd6",
      sizeBytes: 15802368,
      flashOffset: 0x0,
    },

    // NerdQX Pass-Through
    {
      id: "bitaxe-nerdqx-rhapd",
      target: "bitaxe-nerdqx",
      channel: "rhapd",
      version: "latest",
      label: "rhapd USB Pass-Through",
      description:
        "256foundation's modern 0x1209:0x6102 USB pass-through firmware for NerdQX.",
      url: "./firmware/rhapd-nerdqx.bin",
      fallbackReleaseUrl: "https://github.com/256foundation/rhap",
      flashOffset: 0x0,
      recommended: true,
    },
    {
      id: "bitaxe-nerdqx-bitaxe-raw",
      target: "bitaxe-nerdqx",
      channel: "bitaxe-raw",
      version: "legacy",
      label: "bitaxe-raw Pass-Through",
      description:
        "Legacy bitaxe-raw USB pass-through firmware for NerdQX (unpadded merged image).",
      url: "./firmware/bitaxe-raw-nerdqx.bin",
      sha256:
        "52fdb37190b5f4fb80e620210e22ff575ba212a96c3361915ce74bbfbe22ad10",
      sizeBytes: 219648,
      flashOffset: 0x0,
    },
    {
      id: "bitaxe-nerdqx-stock-esp-miner",
      target: "bitaxe-nerdqx",
      channel: "stock",
      version: "v1.1.3",
      label: "Stock ESP-Miner-NerdQAxe+ (shufps / Pmaxsd)",
      description:
        "Official ESP-Miner-NerdQAxePlus factory firmware for NerdQX maintained by shufps (Pmaxsd).",
      url: "https://pub-4d5436f8cf244b3dab75974d0138a132.r2.dev/v1.1.3/esp-miner-factory-NerdQX-v1.1.3.bin",
      fallbackReleaseUrl: SHUFPS_NERDQAXE_RELEASES_URL,
      repoUrl: SHUFPS_NERDQAXE_REPO_URL,
      webFlasherUrl: SHUFPS_NERDQAXE_WEB_FLASHER_URL,
      sha256:
        "738c35ed0ccffd3e06f3191701a8db995fba6727e6801479615f4ec815b3e6c2",
      sizeBytes: 15802368,
      flashOffset: 0x0,
    },

    // Avalon Nano 3S (K230 .kdimg)
    {
      id: "nano3s-mujina-v5.3.1",
      target: "nano3s",
      channel: "mujina",
      version: "v5.3.1",
      label: "nano-mujina v5.3.1 (IxTech)",
      description:
        "Verified nano-mujina v5.3.1 K230 .kdimg image for Avalon Nano 3S (IxTech LCD boot & IxTech Pool default).",
      url: null,
      fallbackReleaseUrl:
        "https://github.com/IxTechCrypto/mujina/releases/download/v5.3.1/nano-mujina-v5.3.1-release.kdimg",
      sha256:
        "7921ce00c3a9a0481f57406f29a0823a575eb46f2620fa3f53f8ae59e3f862bb",
      sizeBytes: 129248512,
      recommended: true,
    },
    {
      id: "nano3s-ixos-v6.0.0-beta1",
      target: "nano3s",
      channel: "mujina",
      version: "v6.0.0-beta1",
      label: "ixOS v6.0.0-beta1 (Beta · Stratum V2 + V/F)",
      description:
        "Prerelease ixOS v6.0.0-beta1 K230 .kdimg image for Avalon Nano 3S (Stratum V2, Canaan V/F ordering, IxTech branding).",
      url: null,
      fallbackReleaseUrl:
        "https://github.com/IxTechCrypto/mujina/releases/download/v6.0.0-beta1/ixos-nano3s-v6.0.0-beta1-release.kdimg",
      sha256:
        "914679cf9a2acc973b44dc0499169828ed55002964ea09764783579aa53186fb",
      sizeBytes: 129248512,
      prerelease: true,
    },
    {
      id: "nano3s-mujina-v5.3.0",
      target: "nano3s",
      channel: "mujina",
      version: "v5.3.0",
      label: "nano-mujina v5.3.0",
      description:
        "Verified nano-mujina v5.3.0 K230 .kdimg image for Avalon Nano 3S.",
      url: null,
      fallbackReleaseUrl:
        "https://github.com/IxTechCrypto/mujina/releases/download/v5.3.0/nano-mujina-v5.3.0-release.kdimg",
      sha256:
        "72af3d32a517191dd2fdaf35e508793090caff073a8206c7af3ec0251568a3f3",
    },
    {
      id: "nano3s-mujina-v5.2.0",
      target: "nano3s",
      channel: "mujina",
      version: "v5.2.0",
      label: "nano-mujina v5.2.0",
      description:
        "Verified nano-mujina v5.2.0 K230 .kdimg image for Avalon Nano 3S.",
      url: null,
      fallbackReleaseUrl:
        "https://github.com/IxTechCrypto/mujina/releases/download/v5.2.0/nano-mujina-v5.2.0-release.kdimg",
      sha256:
        "5a19dc47480e5f633fef0ef046caf616bf16818078477f0610d6990833967b64",
    },
    {
      id: "nano3s-stock-04c84d3",
      target: "nano3s",
      channel: "stock",
      version: "04c84d3",
      label: "Canaan Nano 3S Stock (04c84d3)",
      description:
        "Verified Canaan Avalon Nano 3S stock firmware (Avalon_Nano3s 04c84d3).",
      url: "./firmware/Avalon_Nano3s_04c84d3_stock.kdimg",
      fallbackReleaseUrl:
        "https://github.com/Canaan-Creative/Avalon_Nano3s",
      sha256:
        "a5c1e591853b49552b70cdd77030faee8a8c520fcfd7e0537b138ef58b349027",
      sizeBytes: 35885056,
    },
  ],
};

function getEnvManifestUrl(): string | undefined {
  const meta = import.meta as unknown as {
    env?: Record<string, string | undefined>;
  };
  return meta.env?.VITE_FIRMWARE_MANIFEST_URL || undefined;
}

function isValidTarget(value: unknown): value is FirmwareTarget {
  return (
    value === "nerdqx" ||
    value === "bitaxe-gamma" ||
    value === "nerdqaxe-pp" ||
    value === "bitaxe-nerdqx" ||
    value === "nano3s"
  );
}

function isValidChannel(value: unknown): value is FirmwareChannel {
  return (
    value === "mujina" ||
    value === "rhapd" ||
    value === "bitaxe-raw" ||
    value === "stock"
  );
}

function isValidManifestEntry(raw: unknown): raw is FirmwareManifestEntry {
  if (!raw || typeof raw !== "object") return false;
  const e = raw as Record<string, unknown>;
  return (
    typeof e.id === "string" &&
    e.id.length > 0 &&
    isValidTarget(e.target) &&
    isValidChannel(e.channel) &&
    typeof e.version === "string" &&
    typeof e.label === "string" &&
    typeof e.description === "string" &&
    (e.url === null || typeof e.url === "string")
  );
}

function mergeManifests(
  base: FirmwareManifest,
  remote: Partial<FirmwareManifest>
): FirmwareManifest {
  const validRemoteEntries = Array.isArray(remote.entries)
    ? remote.entries.filter(isValidManifestEntry)
    : [];

  if (validRemoteEntries.length === 0) {
    return base;
  }

  const byId = new Map<string, FirmwareManifestEntry>();
  for (const entry of base.entries) {
    byId.set(entry.id, entry);
  }
  for (const entry of validRemoteEntries) {
    byId.set(entry.id, entry);
  }

  return {
    version: typeof remote.version === "number" ? remote.version : base.version,
    updatedAt:
      typeof remote.updatedAt === "string" ? remote.updatedAt : base.updatedAt,
    entries: Array.from(byId.values()),
  };
}

/**
 * Load firmware manifest from `manifestUrl` (or `VITE_FIRMWARE_MANIFEST_URL` / `./firmware/manifest.json`),
 * merging with `DEFAULT_FIRMWARE_MANIFEST` and falling back cleanly when offline.
 */
export async function loadFirmwareManifest(
  manifestUrl?: string,
  fetchImpl: typeof fetch = fetch
): Promise<FirmwareManifest> {
  const resolvedUrl =
    manifestUrl ?? getEnvManifestUrl() ?? "./firmware/manifest.json";

  try {
    const isRelativeOrSameOrigin =
      resolvedUrl.startsWith("./") || resolvedUrl.startsWith("/");
    const resp = await fetchImpl(
      resolvedUrl,
      isRelativeOrSameOrigin ? { cache: "no-cache" } : undefined
    );
    if (!resp.ok) {
      return DEFAULT_FIRMWARE_MANIFEST;
    }
    const contentType = resp.headers.get("content-type")?.toLowerCase() ?? "";
    if (contentType.includes("text/html")) {
      return DEFAULT_FIRMWARE_MANIFEST;
    }
    const parsed = (await resp.json()) as Partial<FirmwareManifest>;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.entries)) {
      return DEFAULT_FIRMWARE_MANIFEST;
    }
    return mergeManifests(DEFAULT_FIRMWARE_MANIFEST, parsed);
  } catch {
    return DEFAULT_FIRMWARE_MANIFEST;
  }
}

/**
 * Query `shufps/ESP-Miner-NerdQAxePlus` GitHub Releases API to keep NerdQX and NerdQAxe++
 * stock factory `.bin` URLs (served via Pmaxsd's public R2 CDN) and SHA-256 digests synced
 * with the latest stable upstream release. Gracefully returns `manifest` if offline.
 */
export async function refreshLiveNerdQaxeStockEntries(
  manifest: FirmwareManifest,
  fetchImpl: typeof fetch = fetch
): Promise<FirmwareManifest> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const resp = await fetchImpl(SHUFPS_NERDQAXE_RELEASES_API, {
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return manifest;

    const releases = (await resp.json()) as Array<{
      draft?: boolean;
      prerelease?: boolean;
      tag_name?: string;
      html_url?: string;
      assets?: Array<{
        name?: string;
        size?: number;
        digest?: string | null;
      }>;
    }>;
    if (!Array.isArray(releases)) return manifest;

    const extractDigest = (digest?: string | null): string | undefined => {
      const m = (digest ?? "").match(/^sha256:([0-9a-fA-F]{64})$/);
      return m ? m[1].toLowerCase() : undefined;
    };

    let nerdQxAsset: { tag: string; name: string; size?: number; sha256?: string; htmlUrl?: string } | null = null;
    let nerdQaxePpAsset: { tag: string; name: string; size?: number; sha256?: string; htmlUrl?: string } | null = null;

    for (const rel of releases) {
      if (rel.draft || rel.prerelease) continue;
      const tag = (rel.tag_name ?? "").trim();
      if (!tag) continue;
      const assets = rel.assets ?? [];

      if (!nerdQxAsset) {
        const expectedPrefix = `esp-miner-factory-nerdqx-${tag}`.toLowerCase();
        const found = assets.find((a) => (a.name ?? "").toLowerCase().startsWith(expectedPrefix));
        if (found?.name) {
          nerdQxAsset = {
            tag,
            name: found.name,
            size: found.size,
            sha256: extractDigest(found.digest),
            htmlUrl: rel.html_url,
          };
        }
      }

      if (!nerdQaxePpAsset) {
        const expectedPrefix = `esp-miner-factory-nerdqaxe++-${tag}`.toLowerCase();
        const found = assets.find((a) => (a.name ?? "").toLowerCase().startsWith(expectedPrefix));
        if (found?.name) {
          nerdQaxePpAsset = {
            tag,
            name: found.name,
            size: found.size,
            sha256: extractDigest(found.digest),
            htmlUrl: rel.html_url,
          };
        }
      }

      if (nerdQxAsset && nerdQaxePpAsset) break;
    }

    if (!nerdQxAsset && !nerdQaxePpAsset) return manifest;

    const updatedEntries = manifest.entries.map((entry) => {
      if (
        (entry.id === "nerdqx-stock-esp-miner" || entry.id === "bitaxe-nerdqx-stock-esp-miner") &&
        nerdQxAsset
      ) {
        return {
          ...entry,
          version: nerdQxAsset.tag,
          url: `${SHUFPS_NERDQAXE_R2_BASE_URL}/${nerdQxAsset.tag}/${nerdQxAsset.name}`,
          sha256: nerdQxAsset.sha256 ?? entry.sha256,
          sizeBytes: nerdQxAsset.size ?? entry.sizeBytes,
          fallbackReleaseUrl: nerdQxAsset.htmlUrl ?? entry.fallbackReleaseUrl,
        };
      }
      if (entry.id === "nerdqaxe-pp-stock-esp-miner" && nerdQaxePpAsset) {
        return {
          ...entry,
          version: nerdQaxePpAsset.tag,
          url: `${SHUFPS_NERDQAXE_R2_BASE_URL}/${nerdQaxePpAsset.tag}/${nerdQaxePpAsset.name}`,
          sha256: nerdQaxePpAsset.sha256 ?? entry.sha256,
          sizeBytes: nerdQaxePpAsset.size ?? entry.sizeBytes,
          fallbackReleaseUrl: nerdQaxePpAsset.htmlUrl ?? entry.fallbackReleaseUrl,
        };
      }
      return entry;
    });

    return { ...manifest, entries: updatedEntries };
  } catch {
    return manifest;
  }
}

/**
 * Return manifest entries for a specific hardware target, with recommended entries first.
 */
export function getEntriesForTarget(
  manifest: FirmwareManifest,
  target: FirmwareTarget,
  options?: { includePrereleases?: boolean }
): FirmwareManifestEntry[] {
  const includePrereleases = Boolean(options?.includePrereleases);
  const matching = manifest.entries.filter(
    (entry) => entry.target === target && (includePrereleases || !entry.prerelease)
  );
  return [...matching].sort((a, b) => {
    const ar = a.recommended ? 1 : 0;
    const br = b.recommended ? 1 : 0;
    return br - ar;
  });
}

/**
 * Detect Vite SPA dev-server HTML fallback (HTTP 200 serving index.html for missing static files).
 */
export function isHtmlFallback(bytes: Uint8Array): boolean {
  let i = 0;
  while (
    i < bytes.length &&
    (bytes[i] === 0x20 ||
      bytes[i] === 0x09 ||
      bytes[i] === 0x0a ||
      bytes[i] === 0x0d)
  ) {
    i++;
  }
  const sliceLen = Math.min(bytes.length - i, 15);
  if (sliceLen < 5) return false;
  let prefix = "";
  for (let j = 0; j < sliceLen; j++) {
    prefix += String.fromCharCode(bytes[i + j]);
  }
  const lower = prefix.toLowerCase();
  return lower.startsWith("<!doctype") || lower.startsWith("<html");
}

function concatChunks(chunks: Uint8Array[], totalLength: number): Uint8Array {
  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * Stream and verify a firmware binary from a manifest entry.
 * Rejects HTTP errors, Vite HTML SPA fallbacks, CORS/network errors, and SHA-256 mismatches.
 */
export async function fetchFirmwareBinary(
  entry: FirmwareManifestEntry,
  onProgress?: (pct: number, loadedBytes: number, totalBytes: number) => void,
  fetchImpl: typeof fetch = fetch
): Promise<Uint8Array> {
  if (!entry.url) {
    throw new FirmwareUnavailableError(
      `No direct download URL configured for "${entry.label}".`,
      {
        entryId: entry.id,
        reason: "missing-url",
        fallbackReleaseUrl: entry.fallbackReleaseUrl,
      }
    );
  }

  let response: Response;
  try {
    const isRelativeOrSameOrigin =
      entry.url.startsWith("./") || entry.url.startsWith("/");
    response = await fetchImpl(
      entry.url,
      isRelativeOrSameOrigin ? { cache: "no-cache" } : undefined
    );
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new FirmwareUnavailableError(
      `Failed to fetch "${entry.label}" from ${entry.url} (network or CORS blocked: ${detail}).`,
      {
        entryId: entry.id,
        reason: "cors-or-network",
        fallbackReleaseUrl: entry.fallbackReleaseUrl,
      }
    );
  }

  if (!response.ok) {
    throw new FirmwareUnavailableError(
      `Firmware "${entry.label}" returned HTTP ${response.status} from ${entry.url}.`,
      {
        entryId: entry.id,
        reason: "http-error",
        fallbackReleaseUrl: entry.fallbackReleaseUrl,
      }
    );
  }

  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (contentType.includes("text/html")) {
    throw new FirmwareUnavailableError(
      `Firmware "${entry.label}" is not hosted at ${entry.url} (received HTML SPA fallback).`,
      {
        entryId: entry.id,
        reason: "html-fallback",
        fallbackReleaseUrl: entry.fallbackReleaseUrl,
      }
    );
  }

  const contentLengthHeader = response.headers.get("content-length");
  const parsedContentLength = contentLengthHeader
    ? Number(contentLengthHeader)
    : 0;
  const totalBytes =
    Number.isFinite(parsedContentLength) && parsedContentLength > 0
      ? parsedContentLength
      : entry.sizeBytes ?? 0;

  const hasher = new Sha256();
  let bytes: Uint8Array;

  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loadedBytes = 0;
    let checkedPrefix = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.length === 0) continue;

      if (!checkedPrefix) {
        checkedPrefix = true;
        if (isHtmlFallback(value)) {
          await reader.cancel().catch(() => undefined);
          throw new FirmwareUnavailableError(
            `Firmware "${entry.label}" is not hosted at ${entry.url} (received HTML content).`,
            {
              entryId: entry.id,
              reason: "html-fallback",
              fallbackReleaseUrl: entry.fallbackReleaseUrl,
            }
          );
        }
      }

      chunks.push(value);
      hasher.update(value);
      loadedBytes += value.length;

      const effectiveTotal = totalBytes > 0 ? totalBytes : loadedBytes;
      const pct =
        totalBytes > 0
          ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100))
          : 0;
      onProgress?.(pct, loadedBytes, effectiveTotal);
    }

    bytes = concatChunks(chunks, loadedBytes);
  } else {
    const buffer = await response.arrayBuffer();
    bytes = new Uint8Array(buffer);
    if (isHtmlFallback(bytes)) {
      throw new FirmwareUnavailableError(
        `Firmware "${entry.label}" is not hosted at ${entry.url} (received HTML content).`,
        {
          entryId: entry.id,
          reason: "html-fallback",
          fallbackReleaseUrl: entry.fallbackReleaseUrl,
        }
      );
    }
    hasher.update(bytes);
    const effectiveTotal = totalBytes > 0 ? totalBytes : bytes.length;
    onProgress?.(100, bytes.length, effectiveTotal);
  }

  if (bytes.length === 0) {
    throw new FirmwareUnavailableError(
      `Firmware "${entry.label}" returned an empty response.`,
      {
        entryId: entry.id,
        reason: "empty-response",
        fallbackReleaseUrl: entry.fallbackReleaseUrl,
      }
    );
  }

  const finalTotal = totalBytes > 0 ? totalBytes : bytes.length;
  onProgress?.(100, bytes.length, finalTotal);

  if (entry.sha256) {
    const actualSha256 = hasher.digestHex();
    const expectedSha256 = entry.sha256.toLowerCase();
    if (actualSha256 !== expectedSha256) {
      throw new FirmwareChecksumError(entry.id, expectedSha256, actualSha256);
    }
  }

  return bytes;
}

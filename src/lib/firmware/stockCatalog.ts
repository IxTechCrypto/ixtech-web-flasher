import { Sha256 } from "../crypto";
import { SHUFPS_NERDQAXE_R2_BASE_URL } from "./manifest";

export type StockFamilyId = "bitaxe" | "nerdaxe" | "bitforge" | "nerdnos" | "custom";

export interface StockBoardModel {
  id: string;
  family: StockFamilyId;
  name: string;
  spec: string;
  repo: string;
  repoUrl: string;
  assetPattern: RegExp;
  r2Supported?: boolean;
  note?: string;
}

export interface UpstreamReleaseOption {
  tag: string;
  name: string;
  prerelease: boolean;
  publishedAt?: string;
  assetName: string;
  githubDownloadUrl: string;
  directCorsUrl?: string;
  releasePageUrl: string;
  sha256?: string;
  sizeBytes?: number;
  repo: string;
}

export const STOCK_FAMILIES: Array<{ id: StockFamilyId; label: string }> = [
  { id: "bitaxe", label: "Bitaxe" },
  { id: "nerdaxe", label: "Nerd*axe" },
  { id: "bitforge", label: "BitForge" },
  { id: "nerdnos", label: "NerdNOS" },
  { id: "custom", label: "Custom .bin" },
];

export const STOCK_MODELS: StockBoardModel[] = [
  // Bitaxe (bitaxeorg/ESP-Miner + BAP-GT-TOUCH)
  {
    id: "bitaxe-gamma",
    family: "bitaxe",
    name: "Bitaxe Gamma (601 / 602)",
    spec: "1× BM1370 • ESP32-S3 • Stock AxeOS",
    repo: "bitaxeorg/ESP-Miner",
    repoUrl: "https://github.com/bitaxeorg/ESP-Miner",
    assetPattern: /^esp-miner-factory-(?:601|602)-.*\.bin$/i,
  },
  {
    id: "bitaxe-gamma-duo",
    family: "bitaxe",
    name: "Bitaxe Gamma Duo (650)",
    spec: "2× BM1370 • ESP32-S3 • Stock AxeOS",
    repo: "bitaxeorg/ESP-Miner",
    repoUrl: "https://github.com/bitaxeorg/ESP-Miner",
    assetPattern: /^esp-miner-factory-650-.*\.bin$/i,
  },
  {
    id: "bitaxe-gamma-turbo",
    family: "bitaxe",
    name: "Bitaxe Gamma Turbo (800)",
    spec: "2× BM1370 • ESP32-S3 • Stock AxeOS",
    repo: "bitaxeorg/ESP-Miner",
    repoUrl: "https://github.com/bitaxeorg/ESP-Miner",
    assetPattern: /^esp-miner-factory-800-.*\.bin$/i,
  },
  {
    id: "bitaxe-gamma-hex",
    family: "bitaxe",
    name: "Bitaxe GammaHex",
    spec: "6× BM1370 • ESP32-S3 • Stock AxeOS",
    repo: "bitaxeorg/ESP-Miner",
    repoUrl: "https://github.com/bitaxeorg/ESP-Miner",
    assetPattern: /^esp-miner-factory-.*gammahex.*\.bin$/i,
  },
  {
    id: "bitaxe-supra",
    family: "bitaxe",
    name: "Bitaxe Supra (401 / 402)",
    spec: "1× BM1368 • ESP32-S3 • Stock AxeOS",
    repo: "bitaxeorg/ESP-Miner",
    repoUrl: "https://github.com/bitaxeorg/ESP-Miner",
    assetPattern: /^esp-miner-factory-(?:401|402)-.*\.bin$/i,
  },
  {
    id: "bitaxe-supra-hex",
    family: "bitaxe",
    name: "Bitaxe SupraHex (701)",
    spec: "6× BM1368 • ESP32-S3 • Stock AxeOS",
    repo: "bitaxeorg/ESP-Miner",
    repoUrl: "https://github.com/bitaxeorg/ESP-Miner",
    assetPattern: /^esp-miner-factory-701-.*\.bin$/i,
  },
  {
    id: "bitaxe-ultra",
    family: "bitaxe",
    name: "Bitaxe Ultra (204)",
    spec: "1× BM1366 • ESP32-S3 • Stock AxeOS",
    repo: "bitaxeorg/ESP-Miner",
    repoUrl: "https://github.com/bitaxeorg/ESP-Miner",
    assetPattern: /^esp-miner-factory-204-.*\.bin$/i,
  },
  {
    id: "bitaxe-ultra-hex",
    family: "bitaxe",
    name: "Bitaxe UltraHex",
    spec: "6× BM1366 • ESP32-S3 • Stock AxeOS",
    repo: "bitaxeorg/ESP-Miner",
    repoUrl: "https://github.com/bitaxeorg/ESP-Miner",
    assetPattern: /^esp-miner-factory-.*ultrahex.*\.bin$/i,
  },
  {
    id: "bitaxe-max",
    family: "bitaxe",
    name: "Bitaxe Max (102)",
    spec: "1× BM1397 • ESP32-S3 • Stock AxeOS",
    repo: "bitaxeorg/ESP-Miner",
    repoUrl: "https://github.com/bitaxeorg/ESP-Miner",
    assetPattern: /^esp-miner-factory-102-.*\.bin$/i,
  },
  {
    id: "bitaxe-naja-duo",
    family: "bitaxe",
    name: "Naja Duo (900)",
    spec: "2× BM1370 • ESP32-S3 • Stock AxeOS",
    repo: "bitaxeorg/ESP-Miner",
    repoUrl: "https://github.com/bitaxeorg/ESP-Miner",
    assetPattern: /^esp-miner-factory-900-.*\.bin$/i,
  },
  {
    id: "bitaxe-turbo-touch",
    family: "bitaxe",
    name: "Bitaxe Turbo Touch (Screen Only)",
    spec: "Touchscreen ESP32-S3 • BAP-GT-TOUCH",
    repo: "bitaxeorg/BAP-GT-TOUCH",
    repoUrl: "https://github.com/bitaxeorg/BAP-GT-TOUCH",
    assetPattern: /^.*\.bin$/i,
    note: "Updates the touchscreen display controller via the screen USB port. Does not flash the Bitaxe GT miner inside.",
  },

  // Nerd*axe (shufps/ESP-Miner-NerdQAxePlus)
  {
    id: "nerdaxe-nerdqx",
    family: "nerdaxe",
    name: "NerdQX",
    spec: "4× BM1370 • ESP32-S3 • Stock Nerd*OS",
    repo: "shufps/ESP-Miner-NerdQAxePlus",
    repoUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus",
    assetPattern: /^esp-miner-factory-NerdQX-.*\.bin$/i,
    r2Supported: true,
  },
  {
    id: "nerdaxe-nerdqaxe-pp",
    family: "nerdaxe",
    name: "NerdQAxe++",
    spec: "4× BM1370 • ESP32-S3 • Stock Nerd*OS",
    repo: "shufps/ESP-Miner-NerdQAxePlus",
    repoUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus",
    assetPattern: /^esp-miner-factory-NerdQAxe\+\+-.*\.bin$/i,
    r2Supported: true,
  },
  {
    id: "nerdaxe-nerdqaxe-p",
    family: "nerdaxe",
    name: "NerdQAxe+",
    spec: "4× BM1368 • ESP32-S3 • Stock Nerd*OS",
    repo: "shufps/ESP-Miner-NerdQAxePlus",
    repoUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus",
    assetPattern: /^esp-miner-factory-NerdQAxe\+-.*\.bin$/i,
    r2Supported: true,
  },
  {
    id: "nerdaxe-nerdoctaxe-gamma",
    family: "nerdaxe",
    name: "NerdOCTAXE Gamma",
    spec: "8× BM1370 • ESP32-S3 • Stock Nerd*OS",
    repo: "shufps/ESP-Miner-NerdQAxePlus",
    repoUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus",
    assetPattern: /^esp-miner-factory-NerdOCTAXE-Gamma-.*\.bin$/i,
    r2Supported: true,
  },
  {
    id: "nerdaxe-nerdoctaxe-p",
    family: "nerdaxe",
    name: "NerdOCTAXE+",
    spec: "8× BM1368 • ESP32-S3 • Stock Nerd*OS",
    repo: "shufps/ESP-Miner-NerdQAxePlus",
    repoUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus",
    assetPattern: /^esp-miner-factory-NerdOCTAXE\+-.*\.bin$/i,
    r2Supported: true,
  },
  {
    id: "nerdaxe-nerdhaxe-gamma",
    family: "nerdaxe",
    name: "NerdHaxe Gamma",
    spec: "6× BM1370 • ESP32-S3 • Stock Nerd*OS",
    repo: "shufps/ESP-Miner-NerdQAxePlus",
    repoUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus",
    assetPattern: /^esp-miner-factory-NerdHaxe-Gamma-.*\.bin$/i,
    r2Supported: true,
  },
  {
    id: "nerdaxe-nerdeko",
    family: "nerdaxe",
    name: "NerdEKO",
    spec: "ESP32-S3 • Stock Nerd*OS",
    repo: "shufps/ESP-Miner-NerdQAxePlus",
    repoUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus",
    assetPattern: /^esp-miner-factory-NerdEKO-.*\.bin$/i,
    r2Supported: true,
  },
  {
    id: "nerdaxe-nerdaxe-gamma",
    family: "nerdaxe",
    name: "NerdAxe Gamma",
    spec: "1× BM1370 • ESP32-S3 • Stock Nerd*OS",
    repo: "shufps/ESP-Miner-NerdQAxePlus",
    repoUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus",
    assetPattern: /^esp-miner-factory-NerdAxeGamma-.*\.bin$/i,
    r2Supported: true,
  },
  {
    id: "nerdaxe-nerdaxe",
    family: "nerdaxe",
    name: "NerdAxe",
    spec: "1× BM1366 • ESP32-S3 • Stock Nerd*OS",
    repo: "shufps/ESP-Miner-NerdQAxePlus",
    repoUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus",
    assetPattern: /^esp-miner-factory-NerdAxe-v.*\.bin$/i,
    r2Supported: true,
  },
  {
    id: "nerdaxe-q1370",
    family: "nerdaxe",
    name: "Q1370",
    spec: "BM1370 • ESP32-S3 • Stock Nerd*OS",
    repo: "shufps/ESP-Miner-NerdQAxePlus",
    repoUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus",
    assetPattern: /^esp-miner-factory-Q1370-.*\.bin$/i,
    r2Supported: true,
  },
  {
    id: "nerdaxe-q1373",
    family: "nerdaxe",
    name: "Q1373",
    spec: "BM1373 • ESP32-S3 • Stock Nerd*OS",
    repo: "shufps/ESP-Miner-NerdQAxePlus",
    repoUrl: "https://github.com/shufps/ESP-Miner-NerdQAxePlus",
    assetPattern: /^esp-miner-factory-Q1373-.*\.bin$/i,
    r2Supported: true,
  },

  // BitForge (WantClue/forge-os)
  {
    id: "bitforge-nano",
    family: "bitforge",
    name: "BitForge Nano",
    spec: "ESP32-S3 • ForgeOS",
    repo: "WantClue/forge-os",
    repoUrl: "https://github.com/WantClue/forge-os",
    assetPattern: /^bitforgeos-factory-Nano-.*\.bin$/i,
  },

  // NerdNOS
  {
    id: "nerdnos-lilygo",
    family: "nerdnos",
    name: "NerdNOS Display (LilyGO T-Display-S3)",
    spec: "ESP32-S3 • NerdNOS",
    repo: "BitMaker-hub/NerdMiner_v2",
    repoUrl: "https://github.com/BitMaker-hub/NerdMiner_v2",
    assetPattern: /^.*\.bin$/i,
    note: "Unplug USB, hold the lower-right LilyGO button, reconnect USB, then release to enter bootloader mode.",
  },
];

interface GithubReleaseRaw {
  draft?: boolean;
  prerelease?: boolean;
  tag_name?: string;
  name?: string;
  published_at?: string;
  html_url?: string;
  assets?: Array<{
    name?: string;
    size?: number;
    browser_download_url?: string;
    digest?: string | null;
  }>;
}

const repoCache = new Map<string, { fetchedAt: number; releases: GithubReleaseRaw[] }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

export function clearStockCatalogCache(): void {
  repoCache.clear();
}

export function getModelsForFamily(family: StockFamilyId): StockBoardModel[] {
  return STOCK_MODELS.filter((m) => m.family === family);
}

export function findStockModel(modelId: string): StockBoardModel | undefined {
  return STOCK_MODELS.find((m) => m.id === modelId);
}

async function fetchRepoReleases(repo: string): Promise<GithubReleaseRaw[]> {
  const cached = repoCache.get(repo);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.releases;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=20`, {
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as GithubReleaseRaw[];
    const list = Array.isArray(data) ? data : [];
    repoCache.set(repo, { fetchedAt: Date.now(), releases: list });
    return list;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export function matchReleasesForModel(
  model: StockBoardModel,
  rawReleases: GithubReleaseRaw[],
  includePrereleases: boolean
): UpstreamReleaseOption[] {
  const matched: UpstreamReleaseOption[] = [];

  for (const rel of rawReleases) {
    if (rel.draft) continue;
    if (rel.prerelease && !includePrereleases) continue;
    const tag = (rel.tag_name ?? "").trim();
    if (!tag) continue;

    const asset = (rel.assets ?? []).find((a) => model.assetPattern.test(a.name ?? ""));
    if (!asset?.name || !asset.browser_download_url) continue;

    const digestMatch = (asset.digest ?? "").match(/^sha256:([0-9a-fA-F]{64})$/);
    const directCorsUrl = model.r2Supported
      ? `${SHUFPS_NERDQAXE_R2_BASE_URL}/${encodeURIComponent(tag)}/${encodeURIComponent(asset.name)}`
      : undefined;

    matched.push({
      tag,
      name: rel.name || tag,
      prerelease: Boolean(rel.prerelease),
      publishedAt: rel.published_at,
      assetName: asset.name,
      githubDownloadUrl: asset.browser_download_url,
      directCorsUrl,
      releasePageUrl: rel.html_url || `${model.repoUrl}/releases/tag/${encodeURIComponent(tag)}`,
      sha256: digestMatch ? digestMatch[1].toLowerCase() : undefined,
      sizeBytes: typeof asset.size === "number" ? asset.size : undefined,
      repo: model.repo,
    });
  }

  // Keep up to 6 stable releases + any eligible prereleases
  const stable = matched.filter((r) => !r.prerelease).slice(0, 6);
  const pre = matched.filter((r) => r.prerelease).slice(0, 3);
  return [...pre, ...stable];
}

export async function fetchUpstreamStockReleases(
  model: StockBoardModel,
  includePrereleases: boolean
): Promise<UpstreamReleaseOption[]> {
  const raw = await fetchRepoReleases(model.repo);
  const parsed = matchReleasesForModel(model, raw, includePrereleases);
  if (parsed.length > 0) return parsed;

  // Offline / rate-limit fallback for primary boards
  if (model.family === "nerdaxe") {
    const tag = "v1.1.3";
    const assetName = `esp-miner-factory-${
      model.id === "nerdaxe-nerdqaxe-pp"
        ? "NerdQAxe++"
        : model.id === "nerdaxe-nerdqx"
        ? "NerdQX"
        : "NerdQAxe+"
    }-${tag}.bin`;
    return [
      {
        tag,
        name: `ESP-Miner-NerdQAxePlus ${tag}`,
        prerelease: false,
        assetName,
        githubDownloadUrl: `${model.repoUrl}/releases/download/${tag}/${assetName}`,
        directCorsUrl: `${SHUFPS_NERDQAXE_R2_BASE_URL}/${tag}/${assetName}`,
        releasePageUrl: `${model.repoUrl}/releases/tag/${tag}`,
        repo: model.repo,
      },
    ];
  }

  return [
    {
      tag: "latest",
      name: `${model.name} Latest Release`,
      prerelease: false,
      assetName: `${model.id}-factory.bin`,
      githubDownloadUrl: `${model.repoUrl}/releases/latest`,
      releasePageUrl: `${model.repoUrl}/releases/latest`,
      repo: model.repo,
    },
  ];
}

export function verifyLocalFirmwareAgainstUpstream(
  data: Uint8Array,
  release: UpstreamReleaseOption | null
): {
  sha256: string;
  status: "verified-upstream" | "mismatch" | "unlisted";
  expectedSha256?: string;
} {
  const sha256 = new Sha256().update(data).digestHex();
  if (!release?.sha256) {
    return { sha256, status: "unlisted" };
  }
  if (sha256 === release.sha256.toLowerCase()) {
    return { sha256, status: "verified-upstream", expectedSha256: release.sha256 };
  }
  return { sha256, status: "mismatch", expectedSha256: release.sha256 };
}

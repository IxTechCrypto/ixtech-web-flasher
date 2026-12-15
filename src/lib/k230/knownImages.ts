export type Nano3sImageRole = "mujina" | "stock";

export interface KnownImageEntry {
  sha256: string;
  label: string;
  role: Nano3sImageRole;
}

export const CANAAN_STOCK_RECOVERY_URL =
  "https://github.com/Canaan-Creative/Avalon_Nano3s";
export const CANAAN_STOCK_04C84D3_SHA256 =
  "a5c1e591853b49552b70cdd77030faee8a8c520fcfd7e0537b138ef58b349027";

/**
 * Verified .kdimg SHA-256 table ported from `torii/src-tauri/src/commands/nano3s.rs`.
 */
export const KNOWN_IMAGES: KnownImageEntry[] = [
  {
    sha256: CANAAN_STOCK_04C84D3_SHA256,
    label: "Canaan Nano 3S stock (Avalon_Nano3s 04c84d3)",
    role: "stock",
  },
  {
    sha256: "914679cf9a2acc973b44dc0499169828ed55002964ea09764783579aa53186fb",
    label: "ixOS v6.0.0-beta1 (Beta)",
    role: "mujina",
  },
  {
    sha256: "7921ce00c3a9a0481f57406f29a0823a575eb46f2620fa3f53f8ae59e3f862bb",
    label: "nano-mujina v5.3.1 (IxTech)",
    role: "mujina",
  },
  {
    sha256: "72af3d32a517191dd2fdaf35e508793090caff073a8206c7af3ec0251568a3f3",
    label: "nano-mujina v5.3.0",
    role: "mujina",
  },
  {
    sha256: "5a19dc47480e5f633fef0ef046caf616bf16818078477f0610d6990833967b64",
    label: "nano-mujina v5.2.0",
    role: "mujina",
  },
  {
    sha256: "57983d3a3e9c833f64dc6340448ba6f5b59e7de67020f4b4a3b4d2d57558c1c5",
    label: "nano-mujina v5.1.0",
    role: "mujina",
  },
  {
    sha256: "a42067113f73db16bf6ba04adcedc3bc0fc61c4e1f7d84b114b46ae4da4dfe52",
    label: "nano-mujina v5.0.8",
    role: "mujina",
  },
  {
    sha256: "ea1cbeedd543a10274dfae00f1c7a1a7bd86edc6126fb3b03817fad2695f424a",
    label: "nano-mujina v5.0.5",
    role: "mujina",
  },
  {
    sha256: "3a0b7bd054ae56abc66c2b2ed3e230a546b355bd0710e20f1d71ca217ecbe1a6",
    label: "nano-mujina v5.0.4",
    role: "mujina",
  },
  {
    sha256: "1adb98b2d2462246899d0efd1b9de5da200122595a47971ac7f3b8beb87cdc34",
    label: "nano-mujina v5.0.3",
    role: "mujina",
  },
  {
    sha256: "aa891f7ae969755e01bf09d6e46d547097ab728e6a8034e187371dfe8a0068fb",
    label: "nano-mujina v5.0.2",
    role: "mujina",
  },
  {
    sha256: "2a53c4402dcfb3ec49c4012a2aa501e8116d0968e8a24a461a353966d925089e",
    label: "nano-mujina v5.0.1",
    role: "mujina",
  },
  {
    sha256: "4492d8c6c07de23408867b40426e55acacbd31fe81b328a54337beaca61d1376",
    label: "nano-mujina v4.0.0",
    role: "mujina",
  },
  {
    sha256: "2065e8ce563c627a5b0f20c21eb9d57b870373dae2a006e6e6f177f09507466e",
    label: "nano-mujina alpha-v3",
    role: "mujina",
  },
];

export interface Nano3sReleaseOption {
  tag: string;
  name: string;
  prerelease: boolean;
  kdimgUrl: string | null;
  kdimgName: string | null;
  sha256?: string;
  sizeBytes?: number;
  htmlUrl: string;
}

export interface LatestNano3sRelease {
  tag: string;
  releaseName: string;
  kdimgUrl: string | null;
  kdimgName: string | null;
  htmlUrl: string;
  digests: KnownImageEntry[];
  releases: Nano3sReleaseOption[];
}

export const FALLBACK_NANO3S_RELEASE: LatestNano3sRelease = {
  tag: "v5.3.1",
  releaseName: "Mujina v5.3.1 (IxTech)",
  kdimgUrl:
    "https://github.com/IxTechCrypto/mujina/releases/download/v5.3.1/nano-mujina-v5.3.1-release.kdimg",
  kdimgName: "nano-mujina-v5.3.1-release.kdimg",
  htmlUrl: "https://github.com/IxTechCrypto/mujina/releases/tag/v5.3.1",
  digests: [],
  releases: [
    {
      tag: "v6.0.0-beta1",
      name: "ixOS v6.0.0-beta1 (Beta)",
      prerelease: true,
      kdimgUrl:
        "https://github.com/IxTechCrypto/mujina/releases/download/v6.0.0-beta1/ixos-nano3s-v6.0.0-beta1-release.kdimg",
      kdimgName: "ixos-nano3s-v6.0.0-beta1-release.kdimg",
      sha256: "914679cf9a2acc973b44dc0499169828ed55002964ea09764783579aa53186fb",
      sizeBytes: 129248512,
      htmlUrl: "https://github.com/IxTechCrypto/mujina/releases/tag/v6.0.0-beta1",
    },
    {
      tag: "v5.3.1",
      name: "Mujina v5.3.1 (IxTech)",
      prerelease: false,
      kdimgUrl:
        "https://github.com/IxTechCrypto/mujina/releases/download/v5.3.1/nano-mujina-v5.3.1-release.kdimg",
      kdimgName: "nano-mujina-v5.3.1-release.kdimg",
      sha256: "7921ce00c3a9a0481f57406f29a0823a575eb46f2620fa3f53f8ae59e3f862bb",
      sizeBytes: 129248512,
      htmlUrl: "https://github.com/IxTechCrypto/mujina/releases/tag/v5.3.1",
    },
    {
      tag: "v5.3.0",
      name: "Mujina v5.3.0",
      prerelease: false,
      kdimgUrl:
        "https://github.com/IxTechCrypto/mujina/releases/download/v5.3.0/nano-mujina-v5.3.0-release.kdimg",
      kdimgName: "nano-mujina-v5.3.0-release.kdimg",
      sha256: "72af3d32a517191dd2fdaf35e508793090caff073a8206c7af3ec0251568a3f3",
      sizeBytes: 129248512,
      htmlUrl: "https://github.com/IxTechCrypto/mujina/releases/tag/v5.3.0",
    },
  ],
};

/**
 * Fetch latest Nano 3S releases & SHA-256 digests from IxTechCrypto/mujina.
 * Falls back gracefully if offline or GitHub API is rate-limited.
 */
export async function fetchGithubNano3sReleases(): Promise<LatestNano3sRelease> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(
      "https://api.github.com/repos/IxTechCrypto/mujina/releases?per_page=10",
      {
        headers: { Accept: "application/vnd.github+json" },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);

    if (!resp.ok) return FALLBACK_NANO3S_RELEASE;
    const releases = (await resp.json()) as Array<{
      draft?: boolean;
      prerelease?: boolean;
      tag_name?: string;
      name?: string;
      html_url?: string;
      assets?: Array<{
        name?: string;
        size?: number;
        browser_download_url?: string;
        digest?: string | null;
      }>;
    }>;

    if (!Array.isArray(releases)) return FALLBACK_NANO3S_RELEASE;

    const digests: KnownImageEntry[] = [];
    const releaseOptions: Nano3sReleaseOption[] = [];
    let latest: LatestNano3sRelease | null = null;

    for (const rel of releases) {
      if (rel.draft) continue;
      const tag = (rel.tag_name ?? "").trim();
      if (!tag) continue;

      let kdimgUrl: string | null = null;
      let kdimgName: string | null = null;
      let sha256: string | undefined;
      let sizeBytes: number | undefined;

      for (const asset of rel.assets ?? []) {
        const name = asset.name ?? "";
        const digest = asset.digest ?? "";
        const m = digest.match(/^sha256:([0-9a-fA-F]{64})$/);
        if (name.endsWith(".kdimg") && !kdimgUrl) {
          kdimgUrl = asset.browser_download_url ?? null;
          kdimgName = name;
          sizeBytes = typeof asset.size === "number" ? asset.size : undefined;
          if (m) sha256 = m[1].toLowerCase();
        }
        if (m && name.endsWith(".kdimg")) {
          digests.push({
            sha256: m[1].toLowerCase(),
            label: `nano-mujina ${tag} (GitHub Release)`,
            role: "mujina",
          });
        }
      }

      if (kdimgUrl) {
        releaseOptions.push({
          tag,
          name: rel.name || tag,
          prerelease: Boolean(rel.prerelease),
          kdimgUrl,
          kdimgName,
          sha256,
          sizeBytes,
          htmlUrl: rel.html_url || FALLBACK_NANO3S_RELEASE.htmlUrl,
        });
      }

      if (!latest && kdimgUrl && !rel.prerelease) {
        latest = {
          tag,
          releaseName: rel.name || tag,
          kdimgUrl,
          kdimgName,
          htmlUrl: rel.html_url || FALLBACK_NANO3S_RELEASE.htmlUrl,
          digests,
          releases: releaseOptions,
        };
      }
    }

    if (latest) {
      latest.digests = digests;
      latest.releases = releaseOptions;
      return latest;
    }
    return {
      ...FALLBACK_NANO3S_RELEASE,
      digests,
      releases: releaseOptions.length > 0 ? releaseOptions : FALLBACK_NANO3S_RELEASE.releases,
    };
  } catch {
    return FALLBACK_NANO3S_RELEASE;
  }
}

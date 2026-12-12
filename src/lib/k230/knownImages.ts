export type Nano3sImageRole = "mujina" | "stock";

export interface KnownImageEntry {
  sha256: string;
  label: string;
  role: Nano3sImageRole;
}

/**
 * Verified .kdimg SHA-256 table ported from `torii/src-tauri/src/commands/nano3s.rs`.
 */
export const KNOWN_IMAGES: KnownImageEntry[] = [
  {
    sha256: "a5c1e591853b49552b70cdd77030faee8a8c520fcfd7e0537b138ef58b349027",
    label: "Canaan Nano 3S stock (Avalon_Nano3s 04c84d3)",
    role: "stock",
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

export interface LatestNano3sRelease {
  tag: string;
  releaseName: string;
  kdimgUrl: string | null;
  kdimgName: string | null;
  htmlUrl: string;
  digests: KnownImageEntry[];
}

export const FALLBACK_NANO3S_RELEASE: LatestNano3sRelease = {
  tag: "v5.3.0",
  releaseName: "Mujina v5.3.0",
  kdimgUrl:
    "https://github.com/IxTechCrypto/mujina/releases/download/v5.3.0/nano-mujina-v5.3.0-release.kdimg",
  kdimgName: "nano-mujina-v5.3.0-release.kdimg",
  htmlUrl: "https://github.com/IxTechCrypto/mujina/releases/tag/v5.3.0",
  digests: [],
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
      tag_name?: string;
      name?: string;
      html_url?: string;
      assets?: Array<{
        name?: string;
        browser_download_url?: string;
        digest?: string | null;
      }>;
    }>;

    if (!Array.isArray(releases)) return FALLBACK_NANO3S_RELEASE;

    const digests: KnownImageEntry[] = [];
    let latest: LatestNano3sRelease | null = null;

    for (const rel of releases) {
      if (rel.draft) continue;
      const tag = (rel.tag_name ?? "").trim();
      if (!tag) continue;

      let kdimgUrl: string | null = null;
      let kdimgName: string | null = null;

      for (const asset of rel.assets ?? []) {
        const name = asset.name ?? "";
        if (name.endsWith(".kdimg") && !kdimgUrl) {
          kdimgUrl = asset.browser_download_url ?? null;
          kdimgName = name;
        }
        const digest = asset.digest ?? "";
        const m = digest.match(/^sha256:([0-9a-fA-F]{64})$/);
        if (m && name.endsWith(".kdimg")) {
          digests.push({
            sha256: m[1].toLowerCase(),
            label: `nano-mujina ${tag} (GitHub Release)`,
            role: "mujina",
          });
        }
      }

      if (!latest && kdimgUrl) {
        latest = {
          tag,
          releaseName: rel.name || tag,
          kdimgUrl,
          kdimgName,
          htmlUrl: rel.html_url || FALLBACK_NANO3S_RELEASE.htmlUrl,
          digests,
        };
      }
    }

    if (latest) {
      latest.digests = digests;
      return latest;
    }
    return { ...FALLBACK_NANO3S_RELEASE, digests };
  } catch {
    return FALLBACK_NANO3S_RELEASE;
  }
}

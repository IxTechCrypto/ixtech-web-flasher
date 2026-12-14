import { describe, expect, it } from "vitest";
import { Sha256 } from "../crypto";
import {
  findStockModel,
  getModelsForFamily,
  matchReleasesForModel,
  verifyLocalFirmwareAgainstUpstream,
} from "./stockCatalog";

describe("stockCatalog", () => {
  it("covers Bitaxe, Nerd*axe, BitForge, and NerdNOS models", () => {
    expect(getModelsForFamily("bitaxe").length).toBeGreaterThanOrEqual(10);
    expect(getModelsForFamily("nerdaxe").length).toBeGreaterThanOrEqual(10);
    expect(getModelsForFamily("bitforge").length).toBeGreaterThanOrEqual(1);
    expect(getModelsForFamily("nerdnos").length).toBeGreaterThanOrEqual(1);
  });

  it("matches factory assets, respects prerelease filter, and verifies SHA-256", () => {
    const model = findStockModel("bitaxe-gamma")!;
    const payload = new Uint8Array([1, 2, 3, 4]);
    const expectedSha = new Sha256().update(payload).digestHex();

    const raw = [
      {
        tag_name: "v2.16.0-rc1",
        prerelease: true,
        assets: [
          {
            name: "esp-miner-factory-601-v2.16.0-rc1.bin",
            browser_download_url: "https://example.com/rc1.bin",
            digest: `sha256:${expectedSha}`,
          },
        ],
      },
      {
        tag_name: "v2.15.4",
        prerelease: false,
        assets: [
          {
            name: "esp-miner-factory-601-v2.15.4.bin",
            browser_download_url: "https://example.com/v2.15.4.bin",
            digest: `sha256:${expectedSha}`,
          },
        ],
      },
    ];

    const stableOnly = matchReleasesForModel(model, raw, false);
    expect(stableOnly).toHaveLength(1);
    expect(stableOnly[0].tag).toBe("v2.15.4");

    const withBeta = matchReleasesForModel(model, raw, true);
    expect(withBeta).toHaveLength(2);

    const ok = verifyLocalFirmwareAgainstUpstream(payload, stableOnly[0]);
    expect(ok.status).toBe("verified-upstream");

    const bad = verifyLocalFirmwareAgainstUpstream(new Uint8Array([9, 9, 9]), stableOnly[0]);
    expect(bad.status).toBe("mismatch");

    const nerdQx = findStockModel("nerdaxe-nerdqx")!;
    const nerdQxMatched = matchReleasesForModel(
      nerdQx,
      [
        {
          tag_name: "v1.1.3",
          prerelease: false,
          assets: [
            {
              name: "esp-miner-factory-NerdQX-v1.1.3.bin",
              browser_download_url: "https://github.com/shufps/ESP-Miner-NerdQAxePlus/releases/download/v1.1.3/esp-miner-factory-NerdQX-v1.1.3.bin",
            },
          ],
        },
      ],
      false
    );
    expect(nerdQxMatched[0].directCorsUrl).toBeUndefined();
  });
});

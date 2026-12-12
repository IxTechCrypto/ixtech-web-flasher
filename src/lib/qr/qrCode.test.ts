import { describe, expect, it } from "vitest";
import { encodeQrMatrix, renderQrSvgPath } from "./qrCode";

function assertFinderPatterns(modules: boolean[][], size: number) {
  // Top-left 7x7 finder corners, center, and separator
  expect(modules[0][0]).toBe(true);
  expect(modules[3][3]).toBe(true);
  expect(modules[1][1]).toBe(false);
  expect(modules[7][7]).toBe(false);

  // Top-right and bottom-left finders
  expect(modules[0][size - 1]).toBe(true);
  expect(modules[3][size - 4]).toBe(true);
  expect(modules[size - 1][0]).toBe(true);
  expect(modules[size - 4][3]).toBe(true);
}

describe("qrCode", () => {
  it("encodes <= 53 byte payloads as Version 3-L (29x29)", () => {
    const qr = encodeQrMatrix("http://192.168.4.122:8088");
    expect(qr.size).toBe(29);
    expect(qr.modules).toHaveLength(29);
    expect(qr.modules[0]).toHaveLength(29);

    assertFinderPatterns(qr.modules, 29);

    // Alignment pattern centered at (22, 22)
    expect(qr.modules[22][22]).toBe(true);
    expect(qr.modules[21][22]).toBe(false);
    expect(qr.modules[20][22]).toBe(true);

    // Dark module at (21, 8)
    expect(qr.modules[21][8]).toBe(true);
  });

  it("encodes 54..106 byte payloads as Version 5-L (37x37)", () => {
    const longUrl =
      "https://flash.ixtech.xyz/#ip=192.168.4.122&miner=avalon-nano3s-livingroom";
    expect(longUrl.length).toBeGreaterThan(53);
    expect(longUrl.length).toBeLessThanOrEqual(106);

    const qr = encodeQrMatrix(longUrl);
    expect(qr.size).toBe(37);
    expect(qr.modules).toHaveLength(37);
    expect(qr.modules[0]).toHaveLength(37);

    assertFinderPatterns(qr.modules, 37);

    // Alignment pattern centered at (30, 30)
    expect(qr.modules[30][30]).toBe(true);
    expect(qr.modules[29][30]).toBe(false);
    expect(qr.modules[28][30]).toBe(true);

    // Dark module at (29, 8)
    expect(qr.modules[29][8]).toBe(true);
  });

  it("renders a single-path SVG with quiet zone", () => {
    const qr = encodeQrMatrix("http://192.168.71.1");
    const svg = renderQrSvgPath(qr, 2);

    expect(svg.viewBoxSize).toBe(33); // 29 + 2*2
    expect(svg.pathD.startsWith("M2,2h1v1h-1z")).toBe(true);
    expect(svg.pathD.length).toBeGreaterThan(500);
  });
});

import { describe, expect, it } from "vitest";
import { crc32, Sha256 } from "../crypto";
import {
  inspectKdimg,
  KDIMG_HEADER_MAGIC,
  KDIMG_HEADER_SIZE,
  KDIMG_PART_MAGIC,
  KDIMG_PART_SIZE,
} from "./kdimg";

interface TestPart {
  name: string;
  offset: number;
  content: Uint8Array;
}

function buildKdimg(version: number, chip: string, board: string, parts: TestPart[]): Uint8Array {
  const tableLen = parts.length * KDIMG_PART_SIZE;
  let contentOffset = KDIMG_HEADER_SIZE + tableLen;
  const table = new Uint8Array(tableLen);
  const payloads: Uint8Array[] = [];

  parts.forEach((p, idx) => {
    const raw = new Uint8Array(KDIMG_PART_SIZE);
    const v = new DataView(raw.buffer);
    v.setUint32(0, KDIMG_PART_MAGIC, true);
    v.setUint32(4, p.offset, true);
    v.setUint32(8, p.content.length, true);
    const [contentAt, shaAt, nameAt] = version >= 2 ? [32, 40, 72] : [24, 32, 64];
    v.setUint32(contentAt, contentOffset, true);
    v.setUint32(contentAt + 4, p.content.length, true);
    const digest = new Sha256().update(p.content).digest();
    raw.set(digest, shaAt);
    raw.set(new TextEncoder().encode(p.name), nameAt);
    table.set(raw, idx * KDIMG_PART_SIZE);
    payloads.push(p.content);
    contentOffset += p.content.length;
  });

  const header = new Uint8Array(KDIMG_HEADER_SIZE);
  const hv = new DataView(header.buffer);
  hv.setUint32(0, KDIMG_HEADER_MAGIC, true);
  hv.setUint32(12, version, true);
  hv.setUint32(16, parts.length, true);
  hv.setUint32(20, crc32(table), true);
  header.set(new TextEncoder().encode("v1.1.0"), 24);
  header.set(new TextEncoder().encode(chip), 56);
  header.set(new TextEncoder().encode(board), 88);
  hv.setUint32(4, crc32(header), true);

  const out = new Uint8Array(contentOffset);
  out.set(header, 0);
  out.set(table, KDIMG_HEADER_SIZE);
  let pos = KDIMG_HEADER_SIZE + tableLen;
  for (const pl of payloads) {
    out.set(pl, pos);
    pos += pl.length;
  }
  return out;
}

describe("k230/kdimg", () => {
  const stockParts: TestPart[] = [
    { name: "uboot_spl_a", offset: 0, content: new Uint8Array(4096).fill(0xa5) },
    { name: "rtt", offset: 6 << 20, content: new Uint8Array(8192).fill(0x5a) },
  ];

  it("accepts valid v1 and v2 kdimg files", async () => {
    for (const v of [1, 2]) {
      const bytes = buildKdimg(v, "K230", "K230_nano3", stockParts);
      const info = await inspectKdimg(new Blob([bytes as BlobPart]), "test.kdimg", "stock");
      expect(info.problems).toEqual([]);
      expect(info.chipInfo).toBe("K230");
      expect(info.parts).toHaveLength(2);
      expect(info.warnings).toHaveLength(1);
    }
  });

  it("rejects gzipped files with helpful hint", async () => {
    const gz = new Uint8Array(600);
    gz[0] = 0x1f;
    gz[1] = 0x8b;
    await expect(inspectKdimg(new Blob([gz as BlobPart]), "a.kdimg.gz", "mujina")).rejects.toThrow(
      "decompressed first"
    );
  });

  it("rejects header CRC32 corruption", async () => {
    const bytes = buildKdimg(2, "K230", "K230_nano3", stockParts);
    bytes[30] ^= 0xff;
    await expect(inspectKdimg(new Blob([bytes as BlobPart]), "bad.kdimg", "stock")).rejects.toThrow(
      "header CRC32"
    );
  });

  it("flags tampered partition content and oversized flash", async () => {
    const bytes = buildKdimg(2, "K230", "K230_nano3", stockParts);
    bytes[bytes.length - 1] ^= 0xff;
    const tampered = await inspectKdimg(new Blob([bytes as BlobPart]), "tampered.kdimg", "stock");
    expect(tampered.problems.some((p) => p.includes('Partition "rtt" fails its SHA-256'))).toBe(true);

    const bigParts: TestPart[] = [
      { name: "big", offset: 255 << 20, content: new Uint8Array(2 << 20).fill(1) },
    ];
    const big = await inspectKdimg(
      new Blob([buildKdimg(2, "K510", "other", bigParts) as BlobPart]),
      "big.kdimg",
      "mujina"
    );
    expect(big.problems.some((p) => p.includes('targets chip "K510"'))).toBe(true);
    expect(big.problems.some((p) => p.includes("256 MiB flash"))).toBe(true);
  });
});

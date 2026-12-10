import { describe, expect, it } from "vitest";
import { crc32, Sha256, sha256Hex } from "./crypto";

describe("crypto", () => {
  it("computes standard IEEE 802.3 CRC32", () => {
    const bytes = new TextEncoder().encode("123456789");
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it("computes SHA-256 for empty and known vectors", () => {
    expect(sha256Hex(new Uint8Array(0))).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
    expect(sha256Hex(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
  });

  it("matches single-shot SHA-256 when streamed across multiple chunks", () => {
    const payload = new Uint8Array(200);
    for (let i = 0; i < payload.length; i++) payload[i] = (i * 31) & 0xff;

    const hasher = new Sha256();
    hasher.update(payload.subarray(0, 17));
    hasher.update(payload.subarray(17, 129));
    hasher.update(payload.subarray(129));
    expect(hasher.digestHex()).toBe(sha256Hex(payload));
  });
});

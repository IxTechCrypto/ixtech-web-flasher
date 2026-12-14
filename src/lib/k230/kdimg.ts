import { crc32, Sha256 } from "../crypto";
import { KNOWN_IMAGES, type KnownImageEntry, type Nano3sImageRole } from "./knownImages";

export const KDIMG_HEADER_MAGIC = 0x27cb8f93;
export const KDIMG_PART_MAGIC = 0x91df6da4;
export const KDIMG_HEADER_SIZE = 512;
export const KDIMG_PART_SIZE = 256;
export const KDIMG_MAX_PARTS = 512;
export const NANO3S_FLASH_BYTES = 2048 * 128 * 1024; // 256 MiB
export const EXPECTED_CHIP_INFO = "K230";
export const STOCK_BOARD_INFO = "K230_nano3";

export const UNVERIFIED_SHA_WARNING =
  "This image's SHA-256 isn't in the verified images list; compare it with the hash published by its source before flashing.";

export interface KdimgPart {
  name: string;
  offset: number;
  size: number;
  eraseSize: number;
  maxSize: number;
  flag: bigint;
  contentOffset: number;
  contentSize: number;
  writeSize: number;
  expectedSha256: string;
}

export interface KdimgInfo {
  fileName: string;
  fileSize: number;
  sha256: string;
  headerVersion: number;
  imageInfo: string;
  chipInfo: string;
  boardInfo: string;
  parts: KdimgPart[];
  known: { label: string; role: Nano3sImageRole } | null;
  problems: string[];
  warnings: string[];
}

function readCString(bytes: Uint8Array, start: number, len: number): string {
  const slice = bytes.subarray(start, start + len);
  const zero = slice.indexOf(0);
  const end = zero === -1 ? slice.length : zero;
  return new TextDecoder("utf-8", { fatal: false }).decode(slice.subarray(0, end)).trim();
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

async function sha256BlobRange(
  blob: Blob,
  offset: number,
  length: number,
  onChunk?: (bytesRead: number) => void
): Promise<string> {
  const CHUNK_SIZE = 2 * 1024 * 1024; // 2 MiB
  const hasher = new Sha256();
  let remaining = length;
  let pos = offset;

  while (remaining > 0) {
    const want = Math.min(CHUNK_SIZE, remaining);
    const buf = new Uint8Array(await blob.slice(pos, pos + want).arrayBuffer());
    if (buf.length !== want) {
      throw new Error("Image is truncated");
    }
    hasher.update(buf);
    pos += want;
    remaining -= want;
    onChunk?.(want);
  }
  return hasher.digestHex();
}

function parsePartition(raw: Uint8Array, headerVersion: number): KdimgPart {
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== KDIMG_PART_MAGIC) {
    throw new Error(`bad partition magic 0x${magic.toString(16).padStart(8, "0").toUpperCase()}`);
  }

  const offset = view.getUint32(4, true);
  const size = view.getUint32(8, true);
  const eraseSize = view.getUint32(12, true);
  const maxSize = view.getUint32(16, true);
  const flag = headerVersion >= 2 ? view.getBigUint64(24, true) : BigInt(view.getUint32(20, true));
  const [contentAt, shaAt, nameAt] = headerVersion >= 2 ? [32, 40, 72] : [24, 32, 64];

  const contentOffset = view.getUint32(contentAt, true);
  const contentSize = view.getUint32(contentAt + 4, true);
  const expectedSha256 = bytesToHex(raw.subarray(shaAt, shaAt + 32));
  const name = readCString(raw, nameAt, 32);

  return {
    name,
    offset,
    size,
    eraseSize,
    maxSize,
    flag,
    contentOffset,
    contentSize,
    writeSize: Math.max(contentSize, size),
    expectedSha256,
  };
}

/**
 * Inspect and cryptographically verify a `.kdimg` Blob/File for Avalon Nano 3S.
 * Mirrors `inspect_kdimg_file` in `torii/src-tauri/src/commands/nano3s.rs` and `kdimage.py`.
 */
export async function inspectKdimg(
  blob: Blob,
  fileName: string,
  role: Nano3sImageRole,
  remoteDigests: KnownImageEntry[] = [],
  onVerifyProgress?: (pct: number) => void
): Promise<KdimgInfo> {
  const fileSize = blob.size;
  if (fileSize < KDIMG_HEADER_SIZE) {
    throw new Error("Not a .kdimg: file is shorter than the 512-byte header.");
  }

  const headerBytes = new Uint8Array(await blob.slice(0, KDIMG_HEADER_SIZE).arrayBuffer());
  const headerView = new DataView(headerBytes.buffer);
  const magic = headerView.getUint32(0, true);
  if (magic !== KDIMG_HEADER_MAGIC) {
    const gzipHint =
      headerBytes[0] === 0x1f && headerBytes[1] === 0x8b
        ? " (a .kdimg.gz must be decompressed first)"
        : "";
    throw new Error(
      `Not a .kdimg: header magic is 0x${magic.toString(16).padStart(8, "0").toUpperCase()}, expected 0x${KDIMG_HEADER_MAGIC.toString(16).toUpperCase()}${gzipHint}`
    );
  }

  const headerCrc = headerView.getUint32(4, true);
  const zeroed = new Uint8Array(headerBytes);
  zeroed.fill(0, 4, 8);
  if (crc32(zeroed) !== headerCrc) {
    throw new Error("Corrupt .kdimg: header CRC32 mismatch.");
  }

  const headerVersion = headerView.getUint32(12, true);
  const partCount = headerView.getUint32(16, true);
  const partTableCrc = headerView.getUint32(20, true);
  const imageInfo = readCString(headerBytes, 24, 32);
  const chipInfo = readCString(headerBytes, 56, 32);
  const boardInfo = readCString(headerBytes, 88, 64);

  if (partCount === 0 || partCount > KDIMG_MAX_PARTS) {
    throw new Error(`Corrupt .kdimg: implausible partition count ${partCount}.`);
  }

  const tableLen = partCount * KDIMG_PART_SIZE;
  if (KDIMG_HEADER_SIZE + tableLen > fileSize) {
    throw new Error("Corrupt .kdimg: partition table is truncated.");
  }

  const tableBytes = new Uint8Array(
    await blob.slice(KDIMG_HEADER_SIZE, KDIMG_HEADER_SIZE + tableLen).arrayBuffer()
  );
  if (crc32(tableBytes) !== partTableCrc) {
    throw new Error("Corrupt .kdimg: partition table CRC32 mismatch.");
  }

  const parts: KdimgPart[] = [];
  for (let i = 0; i < partCount; i++) {
    const raw = tableBytes.subarray(i * KDIMG_PART_SIZE, (i + 1) * KDIMG_PART_SIZE);
    try {
      parts.push(parsePartition(raw, headerVersion));
    } catch (err) {
      throw new Error(`Partition ${i}: ${(err as Error).message}`);
    }
  }
  parts.sort((a, b) => a.offset - b.offset);

  const problems: string[] = [];
  const warnings: string[] = [];

  if (chipInfo.toUpperCase() !== EXPECTED_CHIP_INFO) {
    problems.push(`Image targets chip "${chipInfo}", not the Nano 3S's ${EXPECTED_CHIP_INFO}.`);
  }
  if (boardInfo !== STOCK_BOARD_INFO) {
    warnings.push(
      `Image is stamped for board "${boardInfo}", not "${STOCK_BOARD_INFO}" as Canaan's stock Nano 3S build is.`
    );
  }

  const totalContentBytes = parts.reduce((acc, p) => acc + p.contentSize, 0);
  const totalHashWork = totalContentBytes + fileSize;
  let hashedSoFar = 0;
  const report = (delta: number) => {
    hashedSoFar += delta;
    if (onVerifyProgress && totalHashWork > 0) {
      onVerifyProgress(Math.min(100, Math.round((hashedSoFar / totalHashWork) * 100)));
    }
  };

  for (const part of parts) {
    const end = part.offset + Math.max(part.size, part.writeSize, part.maxSize, part.eraseSize);
    if (end > NANO3S_FLASH_BYTES) {
      problems.push(
        `Partition "${part.name}" ends at 0x${end.toString(16)}, past the Nano 3S's ${NANO3S_FLASH_BYTES / (1024 * 1024)} MiB flash.`
      );
    }
    if (part.contentOffset + part.contentSize > fileSize) {
      problems.push(`Partition "${part.name}" content runs past the end of the file.`);
      continue;
    }
    const digest = await sha256BlobRange(blob, part.contentOffset, part.contentSize, report);
    if (digest !== part.expectedSha256) {
      problems.push(
        `Partition "${part.name}" fails its SHA-256 check (image is corrupt or was modified).`
      );
    }
  }

  const sha256 = await sha256BlobRange(blob, 0, fileSize, report);
  const allKnown = [...KNOWN_IMAGES, ...remoteDigests];
  const matched = allKnown.find((k) => k.sha256.toLowerCase() === sha256.toLowerCase()) ?? null;

  if (matched) {
    if (matched.role !== role) {
      problems.push(
        `This is the verified image "${matched.label}", which doesn't match the selected "${role}" action.`
      );
    }
  } else {
    warnings.push(UNVERIFIED_SHA_WARNING);
  }

  onVerifyProgress?.(100);

  return {
    fileName,
    fileSize,
    sha256,
    headerVersion,
    imageInfo,
    chipInfo,
    boardInfo,
    parts,
    known: matched ? { label: matched.label, role: matched.role } : null,
    problems,
    warnings,
  };
}

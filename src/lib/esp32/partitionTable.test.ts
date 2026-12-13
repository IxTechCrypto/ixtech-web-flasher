import { describe, expect, it } from "vitest";
import {
  ESP_IMAGE_MAGIC,
  ESP_PART_SUBTYPE_NVS,
  ESP_PART_TYPE_DATA,
  ESP_PARTITION_ENTRY_MAGIC,
  ESP_PARTITION_MD5_MAGIC,
  ESP_PARTITION_TABLE_OFFSET,
  parseEsp32PartitionTable,
  sliceEsp32ImagePreservingNvs,
  validateMergedEsp32Image,
} from "./partitionTable";

function buildSyntheticEsp32Image(options?: {
  totalSize?: number;
  nvsOffset?: number;
  nvsSize?: number;
  md5Terminator?: boolean;
  omitNvs?: boolean;
}): Uint8Array {
  const totalSize = options?.totalSize ?? 0x40000;
  const nvsOffset = options?.nvsOffset ?? 0x9000;
  const nvsSize = options?.nvsSize ?? 0x6000;
  const img = new Uint8Array(totalSize).fill(0xaa);
  img[0] = ESP_IMAGE_MAGIC;
  img.fill(0xff, ESP_PARTITION_TABLE_OFFSET, ESP_PARTITION_TABLE_OFFSET + 0x1000);

  const view = new DataView(img.buffer);
  let cursor = ESP_PARTITION_TABLE_OFFSET;

  const writeEntry = (type: number, subtype: number, offset: number, size: number, label: string) => {
    view.setUint16(cursor, ESP_PARTITION_ENTRY_MAGIC, true);
    img[cursor + 2] = type;
    img[cursor + 3] = subtype;
    view.setUint32(cursor + 4, offset, true);
    view.setUint32(cursor + 8, size, true);
    img.set(new TextEncoder().encode(label), cursor + 12);
    cursor += 32;
  };

  if (!options?.omitNvs) {
    writeEntry(ESP_PART_TYPE_DATA, ESP_PART_SUBTYPE_NVS, nvsOffset, nvsSize, "nvs");
  }
  writeEntry(0x00, 0x00, nvsOffset + nvsSize, 0x20000, "factory");

  if (options?.md5Terminator) {
    view.setUint16(cursor, ESP_PARTITION_MD5_MAGIC, true);
  }
  return img;
}

describe("ESP32 partitionTable", () => {
  it("parses valid partition table and slices around NVS", () => {
    const img = buildSyntheticEsp32Image({ md5Terminator: true });
    const parts = parseEsp32PartitionTable(img);
    expect(parts).toHaveLength(2);
    expect(parts[0].label).toBe("nvs");

    const segments = sliceEsp32ImagePreservingNvs(img, "bitaxe");
    expect(segments).toHaveLength(2);
    expect(segments[0].address).toBe(0x0);
    expect(segments[0].data.length).toBe(0x9000);
    expect(segments[1].address).toBe(0xf000);
    expect(segments[1].data.length).toBe(0x40000 - 0xf000);
  });

  it("rejects images without NVS partition or with corrupted magic", () => {
    const noNvs = buildSyntheticEsp32Image({ omitNvs: true });
    expect(() => sliceEsp32ImagePreservingNvs(noNvs)).toThrow(/single NVS partition/i);

    const badImg = new Uint8Array(0x20000);
    expect(validateMergedEsp32Image(badImg).valid).toBe(false);
  });
});

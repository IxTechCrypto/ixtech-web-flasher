import type { Esp32Segment } from "./flasher";

export const ESP_IMAGE_MAGIC = 0xe9;
export const ESP_PARTITION_TABLE_OFFSET = 0x8000;
export const ESP_PARTITION_TABLE_END = 0x9000;
export const ESP_PARTITION_ENTRY_SIZE = 32;
export const ESP_PARTITION_ENTRY_MAGIC = 0x50aa;
export const ESP_PARTITION_MD5_MAGIC = 0xebeb;
export const ESP_MAX_FLASH_BYTES = 32 * 1024 * 1024;
export const ESP_SECTOR_SIZE = 4096;

export const ESP_PART_TYPE_DATA = 0x01;
export const ESP_PART_SUBTYPE_NVS = 0x02;

export interface Esp32PartitionEntry {
  type: number;
  subtype: number;
  offset: number;
  size: number;
  label: string;
  flags: number;
}

const textDecoder = new TextDecoder("utf-8", { fatal: false });

/**
 * Parse an ESP-IDF binary partition table at `0x8000..0x9000` inside a merged ESP32-S3 `.bin`.
 */
export function parseEsp32PartitionTable(image: Uint8Array): Esp32PartitionEntry[] {
  if (image.length <= ESP_PARTITION_TABLE_END || image[0] !== ESP_IMAGE_MAGIC) {
    throw new Error(
      "Firmware partition table is invalid or missing; settings cannot be preserved safely."
    );
  }

  const view = new DataView(image.buffer, image.byteOffset, image.byteLength);
  const entries: Esp32PartitionEntry[] = [];
  let terminated = false;

  for (
    let pos = ESP_PARTITION_TABLE_OFFSET;
    pos + ESP_PARTITION_ENTRY_SIZE <= ESP_PARTITION_TABLE_END;
    pos += ESP_PARTITION_ENTRY_SIZE
  ) {
    const magic = view.getUint16(pos, true);
    if (magic === 0xffff || magic === ESP_PARTITION_MD5_MAGIC) {
      terminated = true;
      break;
    }
    if (magic !== ESP_PARTITION_ENTRY_MAGIC) {
      throw new Error(
        `Invalid ESP32 partition table magic 0x${magic.toString(16)} at 0x${pos.toString(16)}.`
      );
    }

    const type = image[pos + 2];
    const subtype = image[pos + 3];
    const offset = view.getUint32(pos + 4, true);
    const size = view.getUint32(pos + 8, true);
    const end = offset + size;

    if (
      offset < ESP_PARTITION_TABLE_END ||
      offset % ESP_SECTOR_SIZE !== 0 ||
      size === 0 ||
      size % ESP_SECTOR_SIZE !== 0 ||
      end > ESP_MAX_FLASH_BYTES
    ) {
      throw new Error(
        `Invalid ESP32 partition geometry (offset=0x${offset.toString(16)}, size=0x${size.toString(16)}).`
      );
    }

    if (entries.some((e) => offset < e.offset + e.size && end > e.offset)) {
      throw new Error("Overlapping ESP32 partition table entries detected.");
    }

    const rawLabel = image.subarray(pos + 12, pos + 28);
    const endIdx = rawLabel.findIndex((b) => b === 0 || b === 0xff);
    const label = textDecoder
      .decode(rawLabel.subarray(0, endIdx === -1 ? rawLabel.length : endIdx))
      .trim();
    const flags = view.getUint32(pos + 28, true);

    entries.push({ type, subtype, offset, size, label, flags });
  }

  if (!terminated || entries.length === 0) {
    throw new Error("ESP32 partition table is incomplete or empty.");
  }

  return entries;
}

/**
 * Slice a merged ESP32-S3 `.bin` into two segments around its `nvs` partition (`type=1, subtype=2`)
 * so existing Wi-Fi and pool settings remain untouched in flash.
 */
export function sliceEsp32ImagePreservingNvs(
  image: Uint8Array,
  namePrefix = ""
): Esp32Segment[] {
  const entries = parseEsp32PartitionTable(image);
  const nvsEntries = entries.filter(
    (e) => e.type === ESP_PART_TYPE_DATA && e.subtype === ESP_PART_SUBTYPE_NVS
  );

  if (nvsEntries.length !== 1) {
    throw new Error(
      "Firmware does not declare a single NVS partition; settings cannot be preserved safely."
    );
  }

  const nvs = nvsEntries[0];
  const nvsEnd = nvs.offset + nvs.size;
  if (nvsEnd >= image.length) {
    throw new Error(
      "Firmware image ends before the NVS partition; settings cannot be preserved safely."
    );
  }

  const prefix = namePrefix ? `${namePrefix}-` : "";
  return [
    {
      name: `${prefix}bootloader+table`,
      address: 0x0,
      data: image.slice(0, nvs.offset),
    },
    {
      name: `${prefix}firmware`,
      address: nvsEnd,
      data: image.slice(nvsEnd),
    },
  ];
}

export function validateMergedEsp32Image(image: Uint8Array): {
  valid: boolean;
  reason?: string;
  nvs?: { offset: number; size: number };
  partitions?: Esp32PartitionEntry[];
} {
  if (image.length === 0) {
    return { valid: false, reason: "The selected firmware file is empty." };
  }
  if (image.length > ESP_MAX_FLASH_BYTES) {
    return { valid: false, reason: "The selected firmware file is larger than 32 MiB." };
  }
  if (image[0] !== ESP_IMAGE_MAGIC) {
    return {
      valid: false,
      reason: "The selected file is not a bootable ESP32 binary image for address 0x0.",
    };
  }
  try {
    const partitions = parseEsp32PartitionTable(image);
    const nvs = partitions.find(
      (p) => p.type === ESP_PART_TYPE_DATA && p.subtype === ESP_PART_SUBTYPE_NVS
    );
    return {
      valid: true,
      partitions,
      nvs: nvs && nvs.offset + nvs.size < image.length ? { offset: nvs.offset, size: nvs.size } : undefined,
    };
  } catch (err) {
    return {
      valid: false,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

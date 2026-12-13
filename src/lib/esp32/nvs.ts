import { crc32 } from "../crypto";

export const MUJINA_NVS_OFFSET = 0x9000;
export const MUJINA_NVS_SIZE = 0x6000;
export const MUJINA_NVS_NAMESPACE = "mujina";

const NVS_PAGE_SIZE = 4096;
const NVS_HEADER_SIZE = 32;
const NVS_BITMAP_SIZE = 32;
const NVS_ENTRIES_OFFSET = NVS_HEADER_SIZE + NVS_BITMAP_SIZE; // 64
const NVS_ENTRY_SIZE = 32;
const NVS_MAX_ENTRIES = 126;

const NVS_PAGE_STATE_UNINITIALIZED = 0xffffffff;
const NVS_PAGE_STATE_ACTIVE = 0xfffffffe;
const NVS_VERSION_2 = 0xfe;

const NVS_ENTRY_STATE_WRITTEN = 0x2;

const NVS_TYPE_U8 = 0x01;
const NVS_TYPE_U16 = 0x02;
const NVS_TYPE_SZ = 0x21;
const NVS_CHUNK_ANY = 0xff;

export type MujinaUiTheme = "cyberpunk" | "minimal" | "parasite" | "dune";
export type MujinaTunerProfile = "quiet" | "efficient" | "balanced" | "max_hash";
export type MujinaPsuPreset = "1A" | "2A" | "1B" | "4A";

export interface MujinaNvsConfig {
  wifiSsid?: string;
  wifiPass?: string;
  poolHost?: string;
  poolPort?: number;
  poolUser?: string;
  poolPass?: string;
  uiTheme?: MujinaUiTheme;
  tunerProfile?: MujinaTunerProfile;
  psuPreset?: MujinaPsuPreset;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

function writeU16LE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >>> 8) & 0xff;
}

function readU16LE(buf: Uint8Array, offset: number): number {
  return (buf[offset] | (buf[offset + 1] << 8)) >>> 0;
}

function writeU32LE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >>> 8) & 0xff;
  buf[offset + 2] = (value >>> 16) & 0xff;
  buf[offset + 3] = (value >>> 24) & 0xff;
}

function readU32LE(buf: Uint8Array, offset: number): number {
  return (
    (buf[offset] |
      (buf[offset + 1] << 8) |
      (buf[offset + 2] << 16) |
      (buf[offset + 3] << 24)) >>>
    0
  );
}

function computeItemCrc32(item: Uint8Array): number {
  const buf28 = new Uint8Array(28);
  buf28.set(item.subarray(0, 4), 0);
  buf28.set(item.subarray(8, 32), 4);
  return crc32(buf28, 0xffffffff);
}

function setEntryStateWritten(page: Uint8Array, entryIndex: number): void {
  const wordOffset = NVS_HEADER_SIZE + Math.floor(entryIndex / 16) * 4;
  const bitShift = (entryIndex % 16) * 2;
  const current = readU32LE(page, wordOffset);
  const mask = (0x3 << bitShift) >>> 0;
  const updated = ((current & ~mask) | ((NVS_ENTRY_STATE_WRITTEN << bitShift) >>> 0)) >>> 0;
  writeU32LE(page, wordOffset, updated);
}

function getEntryState(page: Uint8Array, entryIndex: number): number {
  const wordOffset = NVS_HEADER_SIZE + Math.floor(entryIndex / 16) * 4;
  const bitShift = (entryIndex % 16) * 2;
  return (readU32LE(page, wordOffset) >>> bitShift) & 0x3;
}

function writeKeyField(item: Uint8Array, key: string): void {
  const keyBytes = textEncoder.encode(key);
  if (keyBytes.length === 0 || keyBytes.length > 15) {
    throw new Error(`Invalid NVS key "${key}": must be 1..15 UTF-8 bytes`);
  }
  // ESP-IDF fills key[16] via strncpy: NUL-padded through byte 23.
  item.fill(0x00, 8, 24);
  item.set(keyBytes, 8);
}

function writeNamespaceEntry(page: Uint8Array, entryIndex: number, namespaceName: string, nsId: number): number {
  const itemOffset = NVS_ENTRIES_OFFSET + entryIndex * NVS_ENTRY_SIZE;
  const item = page.subarray(itemOffset, itemOffset + NVS_ENTRY_SIZE);
  item.fill(0xff);
  item[0] = 0; // nsIndex = 0 for namespace definition
  item[1] = NVS_TYPE_U8;
  item[2] = 1; // span = 1
  item[3] = NVS_CHUNK_ANY;
  writeKeyField(item, namespaceName);
  item[24] = nsId & 0xff;
  writeU32LE(item, 4, computeItemCrc32(item));
  setEntryStateWritten(page, entryIndex);
  return entryIndex + 1;
}

function writeU16Entry(page: Uint8Array, entryIndex: number, nsId: number, key: string, value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new Error(`Invalid U16 value for NVS key "${key}"`);
  }
  if (entryIndex + 1 > NVS_MAX_ENTRIES) {
    throw new Error("NVS page 0 capacity exceeded (max 126 slots)");
  }
  const itemOffset = NVS_ENTRIES_OFFSET + entryIndex * NVS_ENTRY_SIZE;
  const item = page.subarray(itemOffset, itemOffset + NVS_ENTRY_SIZE);
  item.fill(0xff);
  item[0] = nsId;
  item[1] = NVS_TYPE_U16;
  item[2] = 1;
  item[3] = NVS_CHUNK_ANY;
  writeKeyField(item, key);
  writeU16LE(item, 24, value);
  writeU32LE(item, 4, computeItemCrc32(item));
  setEntryStateWritten(page, entryIndex);
  return entryIndex + 1;
}

function writeSzEntry(page: Uint8Array, entryIndex: number, nsId: number, key: string, value: string): number {
  const utf8 = textEncoder.encode(value);
  const payload = new Uint8Array(utf8.length + 1);
  payload.set(utf8, 0);
  payload[utf8.length] = 0x00;

  const dataSlots = Math.ceil(payload.length / NVS_ENTRY_SIZE);
  const span = 1 + dataSlots;
  if (entryIndex + span > NVS_MAX_ENTRIES) {
    throw new Error("NVS page 0 capacity exceeded (max 126 slots)");
  }

  const itemOffset = NVS_ENTRIES_OFFSET + entryIndex * NVS_ENTRY_SIZE;
  const item = page.subarray(itemOffset, itemOffset + NVS_ENTRY_SIZE);
  item.fill(0xff);
  item[0] = nsId;
  item[1] = NVS_TYPE_SZ;
  item[2] = span;
  item[3] = NVS_CHUNK_ANY;
  writeKeyField(item, key);
  writeU16LE(item, 24, payload.length);
  writeU16LE(item, 26, 0xffff);
  writeU32LE(item, 28, crc32(payload, 0xffffffff));
  writeU32LE(item, 4, computeItemCrc32(item));

  const dataOffset = NVS_ENTRIES_OFFSET + (entryIndex + 1) * NVS_ENTRY_SIZE;
  page.set(payload, dataOffset);

  for (let i = 0; i < span; i++) {
    setEntryStateWritten(page, entryIndex + i);
  }
  return entryIndex + span;
}

function validateConfig(config: MujinaNvsConfig): void {
  if (config.wifiSsid !== undefined && textEncoder.encode(config.wifiSsid).length > 32) {
    throw new Error("wifiSsid exceeds maximum 32 UTF-8 bytes");
  }
  if (config.wifiPass !== undefined && textEncoder.encode(config.wifiPass).length > 64) {
    throw new Error("wifiPass exceeds maximum 64 UTF-8 bytes");
  }
  if (config.poolPort !== undefined) {
    if (!Number.isInteger(config.poolPort) || config.poolPort < 1 || config.poolPort > 65535) {
      throw new Error("poolPort must be an integer between 1 and 65535");
    }
  }
}

/**
 * Build an ESP-IDF v5.x NVS v2 binary partition image for the `"mujina"` namespace.
 */
export function buildMujinaNvsPartition(
  config: MujinaNvsConfig,
  sizeBytes = MUJINA_NVS_SIZE
): Uint8Array {
  if (!Number.isInteger(sizeBytes) || sizeBytes < NVS_PAGE_SIZE || sizeBytes % NVS_PAGE_SIZE !== 0) {
    throw new Error(`NVS partition size must be a positive multiple of ${NVS_PAGE_SIZE} bytes`);
  }
  validateConfig(config);

  const partition = new Uint8Array(sizeBytes);
  partition.fill(0xff);

  const page0 = partition.subarray(0, NVS_PAGE_SIZE);
  writeU32LE(page0, 0, NVS_PAGE_STATE_ACTIVE);
  writeU32LE(page0, 4, 0); // mSeqNumber = 0
  page0[8] = NVS_VERSION_2;
  // bytes 9..28 remain 0xff
  writeU32LE(page0, 28, crc32(page0.subarray(4, 28), 0xffffffff));

  const nsId = 1;
  let nextIndex = writeNamespaceEntry(page0, 0, MUJINA_NVS_NAMESPACE, nsId);

  const stringEntries: Array<[string, string | undefined]> = [
    ["wifi_ssid", config.wifiSsid],
    ["wifi_pass", config.wifiPass],
    ["pool_host", config.poolHost],
    ["pool_user", config.poolUser],
    ["pool_pass", config.poolPass],
    ["ui_theme", config.uiTheme],
    ["tuner_profile", config.tunerProfile],
    ["psu_preset", config.psuPreset],
  ];

  for (const [key, val] of stringEntries) {
    if (val !== undefined) {
      nextIndex = writeSzEntry(page0, nextIndex, nsId, key, val);
    }
  }

  if (config.poolPort !== undefined) {
    nextIndex = writeU16Entry(page0, nextIndex, nsId, "pool_port", config.poolPort);
  }

  return partition;
}

export const generateMujinaNvsPartition = buildMujinaNvsPartition;

/**
 * Parse and CRC-verify an ESP-IDF NVS v2 partition image for the `"mujina"` namespace.
 */
export function parseMujinaNvsPartition(bytes: Uint8Array): Partial<MujinaNvsConfig> {
  if (bytes.length < NVS_PAGE_SIZE) {
    throw new Error(`NVS partition too short (${bytes.length} bytes, expected >= ${NVS_PAGE_SIZE})`);
  }

  const page0 = bytes.subarray(0, NVS_PAGE_SIZE);
  const mState = readU32LE(page0, 0);
  if (mState === NVS_PAGE_STATE_UNINITIALIZED) {
    return {};
  }
  if (mState !== NVS_PAGE_STATE_ACTIVE) {
    throw new Error(`Unsupported NVS page 0 state: 0x${mState.toString(16)}`);
  }
  if (page0[8] !== NVS_VERSION_2) {
    throw new Error(`Unsupported NVS version byte: 0x${page0[8].toString(16)}`);
  }

  const expectedHeaderCrc = crc32(page0.subarray(4, 28), 0xffffffff);
  const actualHeaderCrc = readU32LE(page0, 28);
  if (actualHeaderCrc !== expectedHeaderCrc) {
    throw new Error("NVS page 0 header CRC32 mismatch");
  }

  const result: Partial<MujinaNvsConfig> = {};
  let mujinaNsId: number | null = null;

  let index = 0;
  while (index < NVS_MAX_ENTRIES) {
    const state = getEntryState(page0, index);
    if (state !== NVS_ENTRY_STATE_WRITTEN) {
      index += 1;
      continue;
    }

    const itemOffset = NVS_ENTRIES_OFFSET + index * NVS_ENTRY_SIZE;
    const item = page0.subarray(itemOffset, itemOffset + NVS_ENTRY_SIZE);
    const actualItemCrc = readU32LE(item, 4);
    const expectedItemCrc = computeItemCrc32(item);
    if (actualItemCrc !== expectedItemCrc) {
      throw new Error(`NVS entry ${index} header CRC32 mismatch`);
    }

    const nsIndex = item[0];
    const datatype = item[1];
    const span = item[2];
    if (span < 1 || index + span > NVS_MAX_ENTRIES) {
      throw new Error(`NVS entry ${index} has invalid span ${span}`);
    }

    let keyEnd = 8;
    while (keyEnd < 24 && item[keyEnd] !== 0x00) {
      keyEnd += 1;
    }
    const key = textDecoder.decode(item.subarray(8, keyEnd));

    if (nsIndex === 0 && datatype === NVS_TYPE_U8 && key === MUJINA_NVS_NAMESPACE) {
      mujinaNsId = item[24];
    } else if (mujinaNsId !== null && nsIndex === mujinaNsId) {
      if (key === "pool_port" && datatype === NVS_TYPE_U16) {
        result.poolPort = readU16LE(item, 24);
      } else if (datatype === NVS_TYPE_SZ) {
        const dataSize = readU16LE(item, 24);
        const expectedDataCrc = readU32LE(item, 28);
        const maxDataBytes = (span - 1) * NVS_ENTRY_SIZE;
        if (dataSize < 1 || dataSize > maxDataBytes) {
          throw new Error(`NVS string entry "${key}" has invalid dataSize ${dataSize}`);
        }
        const dataOffset = NVS_ENTRIES_OFFSET + (index + 1) * NVS_ENTRY_SIZE;
        const payload = page0.subarray(dataOffset, dataOffset + dataSize);
        if (crc32(payload, 0xffffffff) !== expectedDataCrc) {
          throw new Error(`NVS string entry "${key}" data CRC32 mismatch`);
        }
        const strSlice = payload[dataSize - 1] === 0x00 ? payload.subarray(0, dataSize - 1) : payload;
        const strVal = textDecoder.decode(strSlice);

        switch (key) {
          case "wifi_ssid":
            result.wifiSsid = strVal;
            break;
          case "wifi_pass":
            result.wifiPass = strVal;
            break;
          case "pool_host":
            result.poolHost = strVal;
            break;
          case "pool_user":
            result.poolUser = strVal;
            break;
          case "pool_pass":
            result.poolPass = strVal;
            break;
          case "ui_theme":
            result.uiTheme = strVal as MujinaUiTheme;
            break;
          case "tuner_profile":
            result.tunerProfile = strVal as MujinaTunerProfile;
            break;
          case "psu_preset":
            result.psuPreset = strVal as MujinaPsuPreset;
            break;
        }
      }
    }

    index += span;
  }

  return result;
}

/**
 * Splice a generated NVS partition into a merged flash image when it covers `offset + nvsPartition.length`.
 * If `merged` is shorter (e.g. only bootloader/app or shorter than `offset`), returns `merged` unchanged
 * so the caller can pass `{ address: offset, data: nvsPartition, name: "nvs-config" }` as a separate segment.
 */
export function patchMergedImageWithNvs(
  merged: Uint8Array,
  nvsPartition: Uint8Array,
  offset = MUJINA_NVS_OFFSET
): Uint8Array {
  if (merged.length < offset + nvsPartition.length) {
    return merged;
  }
  const patched = new Uint8Array(merged);
  patched.set(nvsPartition, offset);
  return patched;
}

/**
 * Return a log-safe summary of NVS config with passwords redacted.
 */
export function summarizeNvsConfigRedacted(cfg: MujinaNvsConfig): string {
  const parts: string[] = [];
  if (cfg.wifiSsid !== undefined) parts.push(`wifi_ssid="${cfg.wifiSsid}"`);
  if (cfg.wifiPass !== undefined) parts.push(`wifi_pass=${cfg.wifiPass.length > 0 ? "***" : "(empty)"}`);
  if (cfg.poolHost !== undefined) parts.push(`pool_host="${cfg.poolHost}"`);
  if (cfg.poolPort !== undefined) parts.push(`pool_port=${cfg.poolPort}`);
  if (cfg.poolUser !== undefined) parts.push(`pool_user="${cfg.poolUser}"`);
  if (cfg.poolPass !== undefined) parts.push(`pool_pass=${cfg.poolPass.length > 0 ? "***" : "(empty)"}`);
  if (cfg.uiTheme !== undefined) parts.push(`ui_theme="${cfg.uiTheme}"`);
  if (cfg.tunerProfile !== undefined) parts.push(`tuner_profile="${cfg.tunerProfile}"`);
  if (cfg.psuPreset !== undefined) parts.push(`psu_preset="${cfg.psuPreset}"`);
  return parts.length > 0 ? parts.join(", ") : "(empty NVS config)";
}

const NVS_PAGE_STATE_FULL = 0xfffffffc;

/**
 * Decode all active/full 4 KiB NVS v2 pages across every namespace (`main`, `mujina`, etc.).
 */
export function parseEspNvsAllNamespaces(
  partition: Uint8Array
): Record<string, Record<string, string | number>> {
  const out: Record<string, Record<string, string | number>> = {};
  const nsIdToName = new Map<number, string>();
  const pageCount = Math.floor(partition.length / NVS_PAGE_SIZE);

  for (let p = 0; p < pageCount; p++) {
    const page = partition.subarray(p * NVS_PAGE_SIZE, (p + 1) * NVS_PAGE_SIZE);
    const state = readU32LE(page, 0);
    if (state !== NVS_PAGE_STATE_ACTIVE && state !== NVS_PAGE_STATE_FULL) continue;

    for (let i = 0; i < NVS_MAX_ENTRIES; i++) {
      if (getEntryState(page, i) !== NVS_ENTRY_STATE_WRITTEN) continue;
      const item = page.subarray(
        NVS_ENTRIES_OFFSET + i * NVS_ENTRY_SIZE,
        NVS_ENTRIES_OFFSET + (i + 1) * NVS_ENTRY_SIZE
      );
      const nsIndex = item[0];
      const type = item[1];
      const span = Math.max(1, item[2]);
      const keyBytes = item.subarray(8, 24);
      const zero = keyBytes.indexOf(0);
      const key = textDecoder.decode(keyBytes.subarray(0, zero === -1 ? keyBytes.length : zero));

      if (nsIndex === 0 && type === NVS_TYPE_U8) {
        const nsId = item[24];
        nsIdToName.set(nsId, key);
        if (!out[key]) out[key] = {};
        continue;
      }

      const nsName = nsIdToName.get(nsIndex);
      if (!nsName) {
        i += span - 1;
        continue;
      }
      if (!out[nsName]) out[nsName] = {};

      if (type === NVS_TYPE_U8) {
        out[nsName][key] = item[24];
      } else if (type === NVS_TYPE_U16) {
        out[nsName][key] = readU16LE(item, 24);
      } else if (type === NVS_TYPE_SZ && span >= 2) {
        const strLen = readU16LE(item, 24);
        const dataOffset = NVS_ENTRIES_OFFSET + (i + 1) * NVS_ENTRY_SIZE;
        const maxLen = Math.max(0, Math.min(strLen, (span - 1) * NVS_ENTRY_SIZE));
        const raw = page.subarray(dataOffset, dataOffset + maxLen);
        const nul = raw.indexOf(0);
        out[nsName][key] = textDecoder.decode(raw.subarray(0, nul === -1 ? raw.length : nul));
        i += span - 1;
      } else if (span > 1) {
        i += span - 1;
      }
    }
  }

  return out;
}

export interface DetectedBoardInfo {
  family: "bitaxe" | "nerdaxe" | "bitforge" | "mujina";
  suggestedModelId: string;
  label: string;
  boardVersion?: string;
  deviceModel?: string;
  asicModel?: string;
  hostname?: string;
}

const BOARD_VERSION_MAP: Record<string, { family: DetectedBoardInfo["family"]; modelId: string; label: string }> = {
  "102": { family: "bitaxe", modelId: "bitaxe-max", label: "Bitaxe Max (102)" },
  "204": { family: "bitaxe", modelId: "bitaxe-ultra", label: "Bitaxe Ultra (204)" },
  "401": { family: "bitaxe", modelId: "bitaxe-supra", label: "Bitaxe Supra (401)" },
  "402": { family: "bitaxe", modelId: "bitaxe-supra", label: "Bitaxe Supra (402)" },
  "601": { family: "bitaxe", modelId: "bitaxe-gamma", label: "Bitaxe Gamma (601)" },
  "602": { family: "bitaxe", modelId: "bitaxe-gamma", label: "Bitaxe Gamma (602)" },
  "650": { family: "bitaxe", modelId: "bitaxe-gamma-duo", label: "Bitaxe Gamma Duo (650)" },
  "701": { family: "bitaxe", modelId: "bitaxe-supra-hex", label: "Bitaxe SupraHex (701)" },
  "800": { family: "bitaxe", modelId: "bitaxe-gamma-turbo", label: "Bitaxe Gamma Turbo (800)" },
  "900": { family: "bitaxe", modelId: "bitaxe-naja-duo", label: "Naja Duo (900)" },
};

/**
 * Inspect decoded NVS namespaces (`main`, `mujina`) to identify the connected ESP32-S3 miner board.
 */
export function detectBoardFromNvs(partition: Uint8Array): DetectedBoardInfo | null {
  const namespaces = parseEspNvsAllNamespaces(partition);
  const main = namespaces.main ?? namespaces.nvs;
  const mujina = namespaces.mujina;

  if (main) {
    const boardVersion = main.boardversion !== undefined ? String(main.boardversion).trim() : undefined;
    const deviceModel = main.devicemodel !== undefined ? String(main.devicemodel).trim() : undefined;
    const asicModel = main.asicmodel !== undefined ? String(main.asicmodel).trim() : undefined;
    const hostname = main.hostname !== undefined ? String(main.hostname).trim() : undefined;

    if (deviceModel) {
      const lower = deviceModel.toLowerCase();
      if (lower.includes("nerdqaxe++")) {
        return { family: "nerdaxe", suggestedModelId: "nerdaxe-nerdqaxe-pp", label: deviceModel, boardVersion, deviceModel, asicModel, hostname };
      }
      if (lower.includes("nerdqaxe+")) {
        return { family: "nerdaxe", suggestedModelId: "nerdaxe-nerdqaxe-p", label: deviceModel, boardVersion, deviceModel, asicModel, hostname };
      }
      if (lower.includes("nerdqx")) {
        return { family: "nerdaxe", suggestedModelId: "nerdaxe-nerdqx", label: deviceModel, boardVersion, deviceModel, asicModel, hostname };
      }
      if (lower.includes("nerdoctaxe+")) {
        return { family: "nerdaxe", suggestedModelId: "nerdaxe-nerdoctaxe-p", label: deviceModel, boardVersion, deviceModel, asicModel, hostname };
      }
      if (lower.includes("nerdoctaxe")) {
        return { family: "nerdaxe", suggestedModelId: "nerdaxe-nerdoctaxe-gamma", label: deviceModel, boardVersion, deviceModel, asicModel, hostname };
      }
      if (lower.includes("nerdhaxe")) {
        return { family: "nerdaxe", suggestedModelId: "nerdaxe-nerdhaxe-gamma", label: deviceModel, boardVersion, deviceModel, asicModel, hostname };
      }
      if (lower.includes("nerdeko")) {
        return { family: "nerdaxe", suggestedModelId: "nerdaxe-nerdeko", label: deviceModel, boardVersion, deviceModel, asicModel, hostname };
      }
      if (lower.includes("nerdaxe gamma")) {
        return { family: "nerdaxe", suggestedModelId: "nerdaxe-nerdaxe-gamma", label: deviceModel, boardVersion, deviceModel, asicModel, hostname };
      }
      if (lower.includes("nerdaxe")) {
        return { family: "nerdaxe", suggestedModelId: "nerdaxe-nerdaxe", label: deviceModel, boardVersion, deviceModel, asicModel, hostname };
      }
      if (lower.includes("bitforge")) {
        return { family: "bitforge", suggestedModelId: "bitforge-nano", label: deviceModel, boardVersion, deviceModel, asicModel, hostname };
      }
    }

    if (boardVersion && BOARD_VERSION_MAP[boardVersion]) {
      const mapped = BOARD_VERSION_MAP[boardVersion];
      return {
        family: mapped.family,
        suggestedModelId: mapped.modelId,
        label: mapped.label,
        boardVersion,
        deviceModel,
        asicModel,
        hostname,
      };
    }

    if (boardVersion || deviceModel || asicModel) {
      return {
        family: "bitaxe",
        suggestedModelId: "bitaxe-gamma",
        label: deviceModel || `ESP-Miner (${boardVersion ?? asicModel})`,
        boardVersion,
        deviceModel,
        asicModel,
        hostname,
      };
    }
  }

  if (mujina) {
    return {
      family: "mujina",
      suggestedModelId: "nerdqx",
      label: "Mujina ESP32 (NerdQX Embedded)",
      hostname: mujina.hostname !== undefined ? String(mujina.hostname) : undefined,
    };
  }

  return null;
}

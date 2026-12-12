import { ESPLoader, Transport } from "esptool-js";
import { bytesToBinaryString, stripAnsi } from "./asic";

export interface Esp32Segment {
  address: number;
  data: Uint8Array;
  name: string;
}

export interface FlashEsp32Options {
  flashSize?: string;
  eraseAll?: boolean;
  baudrate?: number;
  onLog: (line: string) => void;
  onProgress: (pct: number, segmentName: string) => void;
}

export interface BackupEsp32Preset {
  address: number;
  size: number;
  label: string;
}

export const BACKUP_PRESET_NVS_BOOT: BackupEsp32Preset = {
  address: 0x0,
  size: 0x10000,
  label: "Boot + NVS Config (64 KiB)",
};

export const BACKUP_PRESET_APP_4MB: BackupEsp32Preset = {
  address: 0x0,
  size: 0x400000,
  label: "Full 4 MiB Flash Image",
};

export const BACKUP_PRESET_FULL_16MB: BackupEsp32Preset = {
  address: 0x0,
  size: 0x1000000,
  label: "Full 16 MiB Flash Image",
};

export interface BackupEsp32Options {
  baudrate?: number;
  hardResetAfter?: boolean;
  onLog?: (line: string) => void;
  onProgress?: (pct: number, bytesRead: number, totalBytes: number) => void;
}

/**
 * Read-only 3-second UART console peek at 115200 baud.
 * Always closes the port in `finally` so `esptool-js` can reopen it cleanly.
 */
export async function peekSerialConsole(
  port: SerialPort,
  durationMs = 3000,
  maxBytes = 8192
): Promise<string> {
  await port.open({ baudRate: 115200 });
  const reader = port.readable?.getReader();
  if (!reader) {
    await port.close();
    return "";
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  const deadline = Date.now() + durationMs;

  try {
    while (Date.now() < deadline && total < maxBytes) {
      const remainingMs = Math.max(50, deadline - Date.now());
      const readPromise = reader.read();
      const timeoutPromise = new Promise<{ value?: undefined; done: true }>((resolve) =>
        setTimeout(() => resolve({ done: true }), remainingMs)
      );
      const res = await Promise.race([readPromise, timeoutPromise]);
      if (res.done || !res.value) break;
      chunks.push(res.value);
      total += res.value.length;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore cancel errors
    }
    try {
      reader.releaseLock();
    } catch {
      // ignore lock errors
    }
    try {
      await port.close();
    } catch {
      // ignore close errors
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return stripAnsi(new TextDecoder("utf-8", { fatal: false }).decode(merged));
}

/**
 * Flash one or more binary segments onto an ESP32-S3 via Web Serial + esptool-js.
 */
export async function flashEsp32Segments(
  port: SerialPort,
  segments: Esp32Segment[],
  options: FlashEsp32Options
): Promise<void> {
  if (segments.length === 0) {
    throw new Error("No firmware segments provided.");
  }

  const transport = new Transport(port, false);
  const terminal = {
    clean: () => {},
    writeLine: (data: string) => options.onLog(data),
    write: (data: string) => {
      const trimmed = data.trimEnd();
      if (trimmed) options.onLog(trimmed);
    },
  };

  const loader = new ESPLoader({
    transport,
    baudrate: options.baudrate ?? 460800,
    romBaudrate: 115200,
    terminal,
  });

  try {
    options.onLog("Connecting to ESP32-S3 bootloader...");
    const chip = await loader.main();
    options.onLog(`Detected chip: ${chip}`);
    if (!chip.toUpperCase().includes("ESP32-S3")) {
      throw new Error(`Expected ESP32-S3, but detected "${chip}". Aborting for safety.`);
    }

    const fileArray = segments.map((seg) => ({
      address: seg.address,
      data: bytesToBinaryString(seg.data),
    }));

    options.onLog(
      `Flashing ${segments.length} segment(s) (${segments
        .map((s) => `${s.name}@0x${s.address.toString(16)}`)
        .join(", ")})...`
    );

    await loader.writeFlash({
      fileArray,
      flashSize: options.flashSize ?? "keep",
      flashMode: "keep",
      flashFreq: "keep",
      eraseAll: Boolean(options.eraseAll),
      compress: true,
      reportProgress: (fileIndex, written, total) => {
        const seg = segments[fileIndex];
        const pct = total > 0 ? Math.min(100, Math.round((written / total) * 100)) : 0;
        options.onProgress(pct, seg ? seg.name : `segment-${fileIndex}`);
      },
    });

    options.onLog("Flash write complete. Resetting device...");
    await loader.hardReset();
    options.onLog("Hard reset complete.");
  } finally {
    try {
      await transport.disconnect();
    } catch {
      // ignore disconnect cleanup errors
    }
  }
}

/**
 * Read a region of ESP32-S3 SPI flash via Web Serial + esptool-js.
 * Always disconnects transport in `finally` so the port is left clean.
 */
export async function backupEsp32Flash(
  port: SerialPort,
  address: number,
  size: number,
  options: BackupEsp32Options = {}
): Promise<{ data: Uint8Array; chip: string }> {
  if (!Number.isInteger(address) || address < 0) {
    throw new Error(`Invalid flash read address: ${address}`);
  }
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error(`Invalid flash read size: ${size}`);
  }

  const log = options.onLog ?? (() => {});
  const transport = new Transport(port, false);
  const terminal = {
    clean: () => {},
    writeLine: (data: string) => log(data),
    write: (data: string) => {
      const trimmed = data.trimEnd();
      if (trimmed) log(trimmed);
    },
  };

  const loader = new ESPLoader({
    transport,
    baudrate: options.baudrate ?? 921600,
    romBaudrate: 115200,
    terminal,
  });

  try {
    log("Connecting to ESP32-S3 bootloader for flash backup...");
    const chip = await loader.main();
    log(`Detected chip: ${chip}`);

    log(`Reading 0x${size.toString(16)} bytes from 0x${address.toString(16)}...`);
    const data = await loader.readFlash(address, size, (_packet, progress, totalSize) => {
      const total = totalSize > 0 ? totalSize : size;
      const pct = total > 0 ? Math.min(100, Math.round((progress / total) * 100)) : 0;
      options.onProgress?.(pct, progress, total);
    });
    options.onProgress?.(100, data.length, size);
    log(`Flash backup complete (${data.length} bytes).`);

    if (options.hardResetAfter !== false) {
      log("Resetting device...");
      await loader.hardReset();
      log("Hard reset complete.");
    }

    return { data, chip };
  } finally {
    try {
      await transport.disconnect();
    } catch {
      // ignore disconnect cleanup errors
    }
  }
}

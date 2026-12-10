import { describe, expect, it } from "vitest";
import {
  bytesToBinaryString,
  classifyUsbIdentity,
  detectAsic,
  isElfBinary,
  stripAnsi,
} from "./asic";

describe("esp32/asic", () => {
  it("strips ESP-IDF ANSI color codes and charset escapes", () => {
    const raw = "\u001b[0;32mI (1234) power: Temp 55.0\u001b[0m";
    expect(stripAnsi(raw)).toBe("I (1234) power: Temp 55.0");
    expect(stripAnsi("a\u001b(Bb")).toBe("ab");
  });

  it("detects supported and blocked ASICs", () => {
    expect(detectAsic("")).toBeNull();
    expect(detectAsic("bm1370: Job ID 01")).toEqual({
      chip: "BM1370",
      model: "Bitaxe Gamma / NerdQAxe++ / NerdQX",
      supported: true,
    });
    expect(detectAsic("NerdQX bm1370 init")).toEqual({
      chip: "BM1370",
      model: "NerdQX",
      supported: true,
      hardwareModel: "nerdqx",
    });
    expect(detectAsic("NerdQAxe++ BM1370")).toEqual({
      chip: "BM1370",
      model: "NerdQAxe++",
      supported: true,
      hardwareModel: "nerdqaxe-pp",
    });
    expect(detectAsic("bm1366: Job ID 00")?.supported).toBe(false);
    expect(detectAsic("bm1368: Job ID 00")?.supported).toBe(false);
    expect(detectAsic("bm1397: Job ID 00")?.supported).toBe(false);
  });

  it("classifies USB VID/PIDs", () => {
    expect(classifyUsbIdentity(0x303a, 0x1001).status).toBe("flash-candidate");
    expect(classifyUsbIdentity(0xc0de, 0xcaf2).vendor).toBe("IxTech");
    expect(classifyUsbIdentity(0x1209, 0x6102).status).toBe("rhapd");
  });

  it("detects ELF magic and converts bytes to binary string", () => {
    expect(isElfBinary(new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02]))).toBe(true);
    expect(isElfBinary(new Uint8Array([0xe9, 0x00, 0x00, 0x00]))).toBe(false);
    expect(bytesToBinaryString(new Uint8Array([65, 66, 67]))).toBe("ABC");
  });
});

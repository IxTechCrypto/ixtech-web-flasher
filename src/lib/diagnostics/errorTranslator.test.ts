import { describe, expect, it } from "vitest";
import { translateHardwareError } from "./errorTranslator";

describe("translateHardwareError", () => {
  it("detects missing WinUSB driver on K230 WebUSB", () => {
    const err = new DOMException("Access denied.", "SecurityError");
    const result = translateHardwareError(err, "k230-webusb", "windows");

    expect(result.code).toBe("zadig-winusb");
    expect(result.severity).toBe("error");
    expect(result.title).toContain("29f1:0230");
    expect(result.steps.length).toBe(5);
    expect(result.actionLink?.url).toBe("https://zadig.akeo.ie/");
  });

  it("detects Linux udev permission issue on K230 WebUSB when osHint is linux", () => {
    const err = new Error("Unable to claim interface 0");
    const result = translateHardwareError(err, "k230-webusb", "linux");

    expect(result.code).toBe("usb-claim-failed");
    expect(result.severity).toBe("error");
    expect(result.steps.some((s) => s.includes("udev"))).toBe(true);
  });

  it("detects busy COM port on ESP32 serial", () => {
    const err = new DOMException("Failed to open serial port.", "NetworkError");
    const result = translateHardwareError(err, "esp32-serial");

    expect(result.code).toBe("serial-port-busy");
    expect(result.severity).toBe("error");
    expect(result.steps.some((s) => s.includes("mujina-minerd"))).toBe(true);
    expect(result.steps.some((s) => s.includes("dialout"))).toBe(true);
  });

  it("detects ESP32 ROM bootloader sync timeout", () => {
    const err = new Error("Failed to connect with Espressif device: Timed out waiting for packet header");
    const result = translateHardwareError(err, "esp32-serial");

    expect(result.code).toBe("esp32-bootloader-sync");
    expect(result.severity).toBe("warn");
    expect(result.steps).toHaveLength(3);
    expect(result.steps[0]).toContain("BOOT");
  });

  it("provides context-specific picker-cancelled guidance", () => {
    const err = new DOMException("No device selected.", "NotFoundError");

    const k230 = translateHardwareError(err, "k230-webusb");
    expect(k230.code).toBe("picker-cancelled");
    expect(k230.severity).toBe("info");
    expect(k230.steps.some((s) => s.includes("29f1:0230"))).toBe(true);

    const ble = translateHardwareError(err, "nano3s-ble");
    expect(ble.code).toBe("picker-cancelled");
    expect(ble.steps.some((s) => s.includes("90 seconds"))).toBe(true);

    const esp = translateHardwareError(err, "esp32-serial");
    expect(esp.code).toBe("picker-cancelled");
    expect(esp.steps.some((s) => s.includes("USB-C data cable"))).toBe(true);
  });

  it("detects insecure context errors", () => {
    const err = new DOMException(
      "WebUSB is only available in secure contexts (HTTPS).",
      "SecurityError",
    );
    const result = translateHardwareError(err, "k230-webusb");

    expect(result.code).toBe("insecure-context");
    expect(result.severity).toBe("warn");
    expect(result.steps.some((s) => s.includes("https://"))).toBe(true);
  });

  it("detects BLE GATT disconnect and cached pairing issues", () => {
    const err = new Error("GATT Server is disconnected. Cannot retrieve services.");
    const result = translateHardwareError(err, "nano3s-ble");

    expect(result.code).toBe("ble-gatt-disconnected");
    expect(result.severity).toBe("warn");
    expect(result.steps.some((s) => s.includes("90 seconds"))).toBe(true);
    expect(result.steps.some((s) => s.includes("chrome://settings/content/bluetoothDevices"))).toBe(true);
  });

  it("classifies K230 protocol and SHA-256 verification errors without blaming the USB cable", () => {
    const mismatch = translateHardwareError(
      new Error("Response length mismatch: expected 16, got 0"),
      "k230-webusb",
    );
    expect(mismatch.code).toBe("protocol-or-verify-error");
    expect(mismatch.severity).toBe("error");
    expect(mismatch.steps[0]).toContain("USB cable is working");

    const shaErr = translateHardwareError(
      new Error("SPI NAND SHA-256 mismatch at 0x1200000"),
      "k230-webusb",
    );
    expect(shaErr.code).toBe("protocol-or-verify-error");
  });

  it("falls back to generic error for unknown messages", () => {
    const result = translateHardwareError("Unexpected checksum mismatch", "esp32-serial");

    expect(result.code).toBe("generic");
    expect(result.severity).toBe("error");
    expect(result.rawMessage).toBe("Unexpected checksum mismatch");
  });
});

import { describe, expect, it } from "vitest";
import { analyzePlatform } from "./platform";

describe("analyzePlatform", () => {
  it("detects iOS and recommends Bluefy / desktop fallback", () => {
    const report = analyzePlatform({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
      isSecureContext: true,
      hasSerial: false,
      hasUsb: false,
      hasBle: false,
    });

    expect(report.os).toBe("ios");
    expect(report.isMobile).toBe(true);
    expect(report.recommendedTab).toBe("nano3s-ble");
    expect(report.showCopyDesktopLink).toBe(true);
    expect(report.guidance).toContain("Bluefy");
  });

  it("detects Android over plain HTTP and prompts for HTTPS", () => {
    const report = analyzePlatform({
      userAgent:
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36",
      isSecureContext: false,
      hasSerial: false,
      hasUsb: false,
      hasBle: false,
    });

    expect(report.os).toBe("android");
    expect(report.isMobile).toBe(true);
    expect(report.isSecure).toBe(false);
    expect(report.canAndroidBle).toBe(false);
    expect(report.canAndroidUsbOtg).toBe(false);
    expect(report.showCopyDesktopLink).toBe(true);
    expect(report.guidance).toContain("https://flash.ixtech.xyz");
  });

  it("detects Android Chrome over HTTPS with BLE + USB-OTG", () => {
    const report = analyzePlatform({
      userAgent:
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36",
      isSecureContext: true,
      hasSerial: false,
      hasUsb: true,
      hasBle: true,
    });

    expect(report.os).toBe("android");
    expect(report.canAndroidBle).toBe(true);
    expect(report.canAndroidUsbOtg).toBe(true);
    expect(report.recommendedTab).toBe("nano3s-ble");
    expect(report.showCopyDesktopLink).toBe(false);
  });

  it("detects Android Chrome over HTTPS with USB-OTG only", () => {
    const report = analyzePlatform({
      userAgent:
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36",
      isSecureContext: true,
      hasSerial: false,
      hasUsb: true,
      hasBle: false,
    });

    expect(report.recommendedTab).toBe("nano3s-flash");
    expect(report.canAndroidUsbOtg).toBe(true);
    expect(report.canAndroidBle).toBe(false);
  });

  it("detects Windows Chrome with all APIs ready", () => {
    const report = analyzePlatform({
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
      isSecureContext: true,
      hasSerial: true,
      hasUsb: true,
      hasBle: true,
    });

    expect(report.os).toBe("windows");
    expect(report.isMobile).toBe(false);
    expect(report.allDesktopApisReady).toBe(true);
    expect(report.recommendedTab).toBe("nano3s-flash");
    expect(report.showCopyDesktopLink).toBe(false);
  });

  it("detects Desktop Firefox missing WebSerial/WebUSB", () => {
    const report = analyzePlatform({
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0",
      isSecureContext: true,
      hasSerial: false,
      hasUsb: false,
      hasBle: false,
    });

    expect(report.os).toBe("linux");
    expect(report.allDesktopApisReady).toBe(false);
    expect(report.showCopyDesktopLink).toBe(true);
    expect(report.guidance).toContain("Chrome");
  });
});

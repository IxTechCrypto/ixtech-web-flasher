export type DeviceOs =
  | "ios"
  | "android"
  | "windows"
  | "macos"
  | "linux"
  | "unknown";

export interface PlatformInput {
  userAgent?: string;
  isSecureContext?: boolean;
  hasSerial?: boolean;
  hasUsb?: boolean;
  hasBle?: boolean;
}

export interface PlatformReport {
  os: DeviceOs;
  isMobile: boolean;
  isSecure: boolean;
  hasSerial: boolean;
  hasUsb: boolean;
  hasBle: boolean;
  allDesktopApisReady: boolean;
  recommendedTab: "nano3s-flash" | "nano3s-ble" | "bitaxe" | "nerdqx" | "stock";
  headline: string;
  guidance: string;
  showCopyDesktopLink: boolean;
  canAndroidBle: boolean;
  canAndroidUsbOtg: boolean;
}

function detectOs(userAgent: string): DeviceOs {
  if (/iPad|iPhone|iPod/i.test(userAgent)) {
    return "ios";
  }
  if (/Android/i.test(userAgent)) {
    return "android";
  }
  if (/Windows/i.test(userAgent)) {
    return "windows";
  }
  if (/Macintosh|Mac OS X/i.test(userAgent)) {
    return "macos";
  }
  if (/Linux|X11/i.test(userAgent)) {
    return "linux";
  }
  return "unknown";
}

function readDefaultEnvironment(): Required<PlatformInput> {
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  const win = typeof window !== "undefined" ? window : undefined;

  return {
    userAgent: nav?.userAgent ?? "",
    isSecureContext: win?.isSecureContext ?? false,
    hasSerial: nav ? "serial" in nav : false,
    hasUsb: nav ? "usb" in nav : false,
    hasBle: nav ? "bluetooth" in nav : false,
  };
}

export function analyzePlatform(input?: PlatformInput): PlatformReport {
  const defaults = readDefaultEnvironment();
  const userAgent = input?.userAgent ?? defaults.userAgent;
  const isSecure = input?.isSecureContext ?? defaults.isSecureContext;
  const hasSerial = input?.hasSerial ?? defaults.hasSerial;
  const hasUsb = input?.hasUsb ?? defaults.hasUsb;
  const hasBle = input?.hasBle ?? defaults.hasBle;

  const os = detectOs(userAgent);
  const isMobile = os === "ios" || os === "android";
  const canAndroidBle = os === "android" && isSecure && hasBle;
  const canAndroidUsbOtg = os === "android" && isSecure && hasUsb;
  const allDesktopApisReady =
    !isMobile && isSecure && hasSerial && hasUsb && hasBle;

  if (os === "ios") {
    return {
      os,
      isMobile,
      isSecure,
      hasSerial,
      hasUsb,
      hasBle,
      allDesktopApisReady,
      recommendedTab: "nano3s-ble",
      headline: "iOS Browser Limits USB Flashing",
      guidance:
        "Apple WebKit blocks Web Serial and WebUSB on iOS. Use desktop Chrome, Edge, or Brave to flash firmware, or open this page in the Bluefy browser on iOS for Nano 3S Bluetooth Wi-Fi setup.",
      showCopyDesktopLink: true,
      canAndroidBle,
      canAndroidUsbOtg,
    };
  }

  if (os === "android") {
    if (!isSecure) {
      return {
        os,
        isMobile,
        isSecure,
        hasSerial,
        hasUsb,
        hasBle,
        allDesktopApisReady,
        recommendedTab: "nano3s-ble",
        headline: "Open HTTPS to Unlock Android BLE & USB-OTG",
        guidance:
          "Opening over a plain LAN http:// address disables Chrome's Web Bluetooth and WebUSB APIs. Open the HTTPS deployment (https://flash.ixtech.xyz) to use Nano 3S Bluetooth Wi-Fi setup and USB-C OTG flashing on Android.",
        showCopyDesktopLink: true,
        canAndroidBle,
        canAndroidUsbOtg,
      };
    }

    if (hasBle || hasUsb) {
      return {
        os,
        isMobile,
        isSecure,
        hasSerial,
        hasUsb,
        hasBle,
        allDesktopApisReady,
        recommendedTab: hasBle ? "nano3s-ble" : "nano3s-flash",
        headline: "Android Ready for Nano 3S Setup & USB-OTG Flashing",
        guidance:
          "Nano 3S Bluetooth Wi-Fi Setup and USB-C OTG Nano 3S Flashing work natively right from Android Chrome. For ESP32-S3 boards (NerdQX / Bitaxe), use desktop Chrome, Edge, or Brave.",
        showCopyDesktopLink: false,
        canAndroidBle,
        canAndroidUsbOtg,
      };
    }

    return {
      os,
      isMobile,
      isSecure,
      hasSerial,
      hasUsb,
      hasBle,
      allDesktopApisReady,
      recommendedTab: "nano3s-ble",
      headline: "Use Android Chrome for Nano 3S Hardware Access",
      guidance:
        "This Android browser does not expose Web Bluetooth or WebUSB. Switch to Chrome on Android over HTTPS for Nano 3S Bluetooth Wi-Fi setup and USB-C OTG flashing, or use a desktop browser.",
      showCopyDesktopLink: true,
      canAndroidBle,
      canAndroidUsbOtg,
    };
  }

  if (!isSecure) {
    return {
      os,
      isMobile,
      isSecure,
      hasSerial,
      hasUsb,
      hasBle,
      allDesktopApisReady,
      recommendedTab: "nano3s-flash",
      headline: "HTTPS Required for WebSerial, WebUSB & Web Bluetooth",
      guidance:
        "Chrome disables hardware APIs on plain http:// LAN URLs. Open the HTTPS deployment (https://flash.ixtech.xyz) or http://localhost to flash NerdQX, Bitaxe, and Nano 3S.",
      showCopyDesktopLink: false,
      canAndroidBle,
      canAndroidUsbOtg,
    };
  }

  if (!hasSerial || !hasUsb) {
    return {
      os,
      isMobile,
      isSecure,
      hasSerial,
      hasUsb,
      hasBle,
      allDesktopApisReady,
      recommendedTab: "nano3s-flash",
      headline: "Switch to Chrome, Edge, or Brave for USB Flashing",
      guidance:
        "This browser is missing Web Serial or WebUSB support (Firefox and Safari do not implement them). Open this page in desktop Chrome, Edge, or Brave to flash miners over USB.",
      showCopyDesktopLink: true,
      canAndroidBle,
      canAndroidUsbOtg,
    };
  }

  return {
    os,
    isMobile,
    isSecure,
    hasSerial,
    hasUsb,
    hasBle,
    allDesktopApisReady,
    recommendedTab: "nano3s-flash",
    headline: "Desktop Browser Ready for All Miners",
    guidance: hasBle
      ? "Web Serial, WebUSB, and Web Bluetooth are all available."
      : "Web Serial and WebUSB are ready. Web Bluetooth is unavailable in this browser/OS.",
    showCopyDesktopLink: false,
    canAndroidBle,
    canAndroidUsbOtg,
  };
}

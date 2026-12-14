export type DiagnosticContext = "k230-webusb" | "esp32-serial" | "nano3s-ble";

export type DiagnosticCode =
  | "zadig-winusb"
  | "serial-port-busy"
  | "picker-cancelled"
  | "esp32-bootloader-sync"
  | "insecure-context"
  | "usb-claim-failed"
  | "ble-gatt-disconnected"
  | "device-not-in-burn-mode"
  | "protocol-or-verify-error"
  | "generic";

export interface TranslatedDiagnostic {
  code: DiagnosticCode;
  severity: "info" | "warn" | "error";
  title: string;
  summary: string;
  steps: string[];
  actionLink?: { label: string; url: string };
  rawMessage: string;
}

function extractErrorDetails(err: unknown): { name: string; message: string } {
  if (err instanceof Error) {
    return {
      name: err.name || "Error",
      message: err.message || err.name || "Unknown error",
    };
  }
  if (typeof err === "object" && err !== null) {
    const record = err as { name?: unknown; message?: unknown };
    const name = typeof record.name === "string" ? record.name : "";
    const message =
      typeof record.message === "string"
        ? record.message
        : String(err);
    return { name, message };
  }
  if (typeof err === "string") {
    return { name: "", message: err };
  }
  return { name: "", message: String(err ?? "Unknown error") };
}

function isInsecureOriginError(name: string, message: string): boolean {
  const combined = `${name} ${message}`;
  if (
    /only available in secure contexts|secure origin|requires https|insecure context|isSecureContext/i.test(
      combined,
    )
  ) {
    return true;
  }
  if (
    name === "SecurityError" &&
    /https|secure|origin/i.test(message)
  ) {
    return true;
  }
  return false;
}

function isPickerCancelledError(name: string, message: string): boolean {
  if (name === "NotFoundError") {
    return true;
  }
  return /no port selected|no device selected|user cancelled|user canceled|cancelled the request|canceled the request|chooser/i.test(
    message,
  );
}

export function translateHardwareError(
  err: unknown,
  context: DiagnosticContext,
  osHint?: string,
): TranslatedDiagnostic {
  const { name, message } = extractErrorDetails(err);
  const rawMessage = name && !message.startsWith(name) ? `${name}: ${message}` : message;
  const combined = `${name} ${message}`;
  const normalizedOs = osHint?.toLowerCase() ?? "";

  if (isInsecureOriginError(name, message)) {
    return {
      code: "insecure-context",
      severity: "warn",
      title: "HTTPS Required for Browser Hardware APIs",
      summary:
        "Chrome blocks WebUSB, Web Serial, and Web Bluetooth on plain HTTP LAN addresses.",
      steps: [
        "Open the HTTPS deployment (for example https://flash.ixtech.xyz) instead of a plain http:// LAN URL.",
        "For local development, http://localhost or http://127.0.0.1 is also treated as a secure context by Chrome.",
      ],
      rawMessage,
    };
  }

  if (isPickerCancelledError(name, message)) {
    if (context === "k230-webusb") {
      return {
        code: "picker-cancelled",
        severity: "info",
        title: "No K230 USB Boot Device Selected",
        summary:
          "The browser device picker was closed before selecting K230 (29f1:0230).",
        steps: [
          "If 29f1:0230 did not appear in Chrome's popup, unplug any Wi-Fi USB dongle from the Nano 3S.",
          "Use a data-capable USB-A to USB-A cable directly between your computer and the Nano 3S.",
          "Hold the reset pin while plugging in the 28V DC power barrel, then click Connect K230 & Flash again.",
        ],
        rawMessage,
      };
    }

    if (context === "nano3s-ble") {
      return {
        code: "picker-cancelled",
        severity: "info",
        title: "No Nano 3S Bluetooth Device Selected",
        summary:
          "The Bluetooth chooser was dismissed without selecting an Avalon Nano 3S.",
        steps: [
          "Power-cycle the Nano 3S — stock Canaan firmware disables BLE advertising after 90 seconds.",
          "Keep your phone or computer within a few meters of the miner and scan again immediately after boot.",
        ],
        rawMessage,
      };
    }

    return {
      code: "picker-cancelled",
      severity: "info",
      title: "No USB Serial Port Selected",
      summary:
        "The serial port picker was closed before choosing an ESP32-S3 port.",
      steps: [
        "Verify you are using a USB-C data cable (not a charge-only cable).",
        "Confirm the board is powered and connected directly to your computer, then retry.",
      ],
      rawMessage,
    };
  }

  if (
    context === "k230-webusb" &&
    (name === "SecurityError" ||
      /SecurityError|Access denied|Unable to claim interface|Failed to open|WinUSB/i.test(
        combined,
      ))
  ) {
    if (normalizedOs === "linux" && !/WinUSB/i.test(combined)) {
      return {
        code: "usb-claim-failed",
        severity: "error",
        title: "Linux USB Permissions Blocked K230 (29f1:0230)",
        summary:
          "Chrome could not claim the K230 USB Boot interface due to missing udev permissions or another process holding the device.",
        steps: [
          'Add a udev rule: SUBSYSTEM=="usb", ATTR{idVendor}=="29f1", ATTR{idProduct}=="0230", MODE="0666" and run sudo udevadm control --reload-rules.',
          "Unplug and replug the USB cable, and ensure no other flasher (kburn / another browser tab) has the device open.",
        ],
        rawMessage,
      };
    }

    return {
      code: "zadig-winusb",
      severity: "error",
      title: "WinUSB Driver Missing on K230 (29f1:0230)",
      summary:
        "Windows does not automatically attach the WinUSB driver required by WebUSB for the K230 boot ROM.",
      steps: [
        "1. Download & open Zadig (zadig.akeo.ie).",
        "2. Click Options → List All Devices.",
        '3. Select "K230 USB Boot Device" or "USB download gadget" (USB ID 29F1 0230).',
        '4. Choose target driver "WinUSB" and click Replace Driver / Install Driver.',
        "5. Click Connect K230 & Flash again.",
      ],
      actionLink: {
        label: "Download Zadig (Official)",
        url: "https://zadig.akeo.ie/",
      },
      rawMessage,
    };
  }

  if (
    context === "k230-webusb" &&
    /burn mode|not in maskrom|bootrom|29f1:0230/i.test(combined)
  ) {
    return {
      code: "device-not-in-burn-mode",
      severity: "warn",
      title: "K230 Is Not in USB Burn Mode",
      summary:
        "The Nano 3S must be booted into K230 MaskROM/USB burn mode (29f1:0230) before flashing.",
      steps: [
        "Unplug the 28V DC power cable and any Wi-Fi USB dongle.",
        "Connect the USB-A to USB-A data cable, hold the reset pin, and plug in 28V DC power.",
        "Release the reset pin after 2 seconds and click Connect K230 & Flash.",
      ],
      rawMessage,
    };
  }

  if (
    context === "esp32-serial" &&
    (name === "NetworkError" ||
      /NetworkError|Failed to open serial port|already open|Access is denied|Permission denied/i.test(
        combined,
      ))
  ) {
    const steps = [
      "Stop any running mujina-minerd process or close the Torii desktop app if it is connected to this miner.",
      "Close the Live Serial Monitor drawer in this app, PuTTY, espflash, or any other browser tab holding the COM port.",
      "Unplug and replug the USB-C cable if the port remains locked by the OS.",
    ];
    if (normalizedOs === "linux" || !normalizedOs) {
      steps.push(
        "On Linux, grant serial port access with: sudo usermod -aG dialout $USER (then log out and back in).",
      );
    }

    return {
      code: "serial-port-busy",
      severity: "error",
      title: "USB Serial Port Is Busy or Locked",
      summary:
        "Another application, background miner daemon, or browser tab already holds this serial port.",
      steps,
      rawMessage,
    };
  }

  if (
    /Failed to connect with Espressif|Timed out waiting for packet|Invalid head of packet/i.test(
      combined,
    )
  ) {
    return {
      code: "esp32-bootloader-sync",
      severity: "warn",
      title: "ESP32-S3 Did Not Enter ROM Bootloader",
      summary:
        "esptool could not sync with the ESP32-S3 ROM bootloader over USB.",
      steps: [
        "1. Hold down the BOOT button on the board.",
        "2. Tap and release RESET while holding BOOT, then release BOOT.",
        "3. Verify you are using a USB-C data cable (not charge-only) plugged directly into the ESP32-S3 port.",
      ],
      rawMessage,
    };
  }

  if (
    context === "nano3s-ble" &&
    /GATT Server is disconnected|Authentication|Connection attempt failed|GATT operation failed|NotConnectedError/i.test(
      combined,
    )
  ) {
    return {
      code: "ble-gatt-disconnected",
      severity: "warn",
      title: "Nano 3S Bluetooth Connection Dropped",
      summary:
        "The BLE GATT link disconnected or failed authentication before provisioning finished.",
      steps: [
        "Power-cycle the Nano 3S — stock Canaan firmware disables BLE advertising 90 seconds after boot.",
        "If Chrome has a stale cached pairing, open chrome://settings/content/bluetoothDevices and remove the old Avalon entry.",
        "Keep your device close to the miner and retry immediately after reboot.",
      ],
      rawMessage,
    };
  }

  if (
    /Response (?:length|cmd) mismatch|Device error 0x|SPI NAND (?:SHA-256|verification)|Backup (?:size|SHA-256) mismatch|Expected U-Boot stage|exceeds device capacity|not aligned to erase/i.test(
      combined,
    )
  ) {
    return {
      code: "protocol-or-verify-error",
      severity: "error",
      title:
        context === "k230-webusb"
          ? "K230 Flash Protocol or Verification Error"
          : "Firmware Protocol or Verification Error",
      summary: message,
      steps:
        context === "k230-webusb"
          ? [
              "Your USB cable is working — the K230 responded with an unexpected protocol packet or flash verification status.",
              "Power-cycle the Nano 3S back into USB Burn Mode (hold reset pin while plugging in 28V DC) and retry.",
              "Open Activity Log → Diagnostics below to copy the exact trace if the issue persists.",
            ]
          : [
              "Re-verify the selected firmware image and retry the operation.",
              "Open Activity Log → Diagnostics below to inspect the full protocol log.",
            ],
      rawMessage,
    };
  }

  return {
    code: "generic",
    severity: "error",
    title: "Hardware Operation Failed",
    summary:
      message || "An unexpected hardware communication error occurred.",
    steps: [
      "Check the physical USB/power connection and ensure no other tool is using the device.",
      "Review the technical error details below and retry.",
    ],
    rawMessage,
  };
}

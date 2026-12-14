# ixOS Web Flasher

Zero-install browser-based hardware provisioner for **ixOS** (Mujina-based home miner firmware), **ixOS Embedded** (NerdQX standalone Rust MCU), and stock ASIC miners using **Web Serial**, **WebUSB**, and **Web Bluetooth** (Chrome, Edge, or Brave).

## Supported Hardware

1. **NerdQX Standalone (`mujina-esp32`)** — Web Serial (`esptool-js`) for 1-click official releases, merged 16 MB `.bin` images (`0x0`), or multi-segment (`0x0` / `0x8000` / `0x10000`).
2. **Bitaxe Gamma / NerdQAxe++ / NerdQX Pass-Through (`rhapd` / `bitaxe-raw`)** — Web Serial (`esptool-js`) with automatic 3-second UART safety peek to block unsupported ASICs (`BM1366`, `BM1368`, `BM1397`).
3. **Avalon Nano 3S Full Flash (`.kdimg`)** — WebUSB port of `k230-flash` + spare-region NAND erase (`KBURN_CMD_ERASE_LBA`) for both **Install Mujina** and **Restore Canaan Stock**.
4. **Avalon Nano 3S Wi-Fi Setup (BLE)** — Web Bluetooth GATT provisioner (`0xFFFF` / `FFE1`–`FFE3`) for both Stock Canaan and Mujina firmware.

## Key Capabilities

- **1-Click Cloud Firmware Manifest & R2/Pages Hosting (`public/firmware/manifest.json`)**: Streams verified firmware binaries with incremental SHA-256 verification and SPA HTML-fallback rejection; supports local `./firmware/` bundles, Cloudflare R2 mirrors (`VITE_FIRMWARE_MANIFEST_URL`), or direct GitHub Release fallbacks.
- **ESP32 Flash Backup & Stock Firmware Restore**: Read back `64 KiB Boot+NVS`, `4 MiB`, or `16 MiB` flash backups before flashing (`backupEsp32Flash`), automatically parse existing `0x9000` NVS Wi-Fi/Stratum config, and restore stock **ESP-Miner-NerdQAxe+** (`shufps/ESP-Miner-NerdQAxePlus` by Pmaxsd, live R2 CDN synced) on NerdQX/NerdQAxe++ or stock **AxeOS** (`bitaxeorg/ESP-Miner`) on Bitaxe Gamma anytime.
- **USB-C `0x9000` NVS Provisioning & Live Serial Monitor**: Pre-seed NerdQX Wi-Fi SSID/password and Stratum pool credentials directly into the `0x9000` NVS partition during flashing, then watch DHCP lease assignment or send commands over the built-in `115200` baud Live UART monitor.
- **Mobile / Android Chrome HTTPS & Offline PWA**: Automatic platform capability detection (`analyzePlatform`) routes Android Chrome HTTPS users to native BLE Wi-Fi setup and USB-C OTG Nano 3S flashing, with an installable offline Service Worker (`public/sw.js` + `public/manifest.webmanifest`).
- **Human-Readable Driver & Port Error Translator**: Automatically translates cryptic WebUSB/WebSerial/BLE errors into actionable recovery steps, including the 5-step **Windows Zadig WinUSB** guide for K230 (`29f1:0230`), busy COM port lock detection, ESP32-S3 ROM bootloader sync hints, and BLE 90-second window / cached pairing fixes.
- **`rhapd` Standard & QR / Nexus Handoff**: Recommends 256foundation's `rhapd` (`0x1209:0x6102`) as the default USB pass-through firmware alongside `bitaxe-raw`, and renders scannable inline SVG QR codes + `nexus://` deep links for provisioned miners.

## Development

```bash
npm install
npm run dev
```

Open `http://localhost:5179` in Chrome, Edge, or Brave.

## Verification

```bash
npm test
npm run typecheck
npm run build
```

## Exporting Web-Flashable ESP32 `.bin` Images

`esptool-js` requires merged `.bin` images rather than raw Rust/ESP-IDF ELF files:

```powershell
.\scripts\export-esp-bins.ps1
```

## Windows Note for Avalon Nano 3S (WebUSB)

The Kendryte K230 BootROM (`29f1:0230`) requires a one-time **WinUSB** driver installation via **Zadig** on Windows.

# Mujina Web Flasher

Zero-install browser-based hardware provisioner for Mujina ASIC miners using **Web Serial**, **WebUSB**, and **Web Bluetooth** (Chrome, Edge, or Brave).

## Supported Hardware

1. **NerdQX Standalone (`mujina-esp32`)** — Web Serial (`esptool-js`) for merged 16 MB `.bin` images (`0x0`) or multi-segment (`0x0` / `0x8000` / `0x10000`).
2. **Bitaxe Gamma / NerdQAxe++ / NerdQX Pass-Through (`bitaxe-raw` / `rhapd`)** — Web Serial (`esptool-js`) with automatic 3-second UART safety peek to block unsupported ASICs (`BM1366`, `BM1368`, `BM1397`).
3. **Avalon Nano 3S Full Flash (`.kdimg`)** — WebUSB port of `k230-flash` + spare-region NAND erase (`KBURN_CMD_ERASE_LBA`) for both **Install Mujina** and **Restore Canaan Factory Stock**.
4. **Avalon Nano 3S Wi-Fi Setup (BLE)** — Web Bluetooth GATT provisioner (`0xFFFF` / `FFE1`–`FFE3`) for both Stock Canaan and Mujina firmware.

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

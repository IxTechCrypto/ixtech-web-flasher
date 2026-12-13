import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StockMinersPanel } from "../components/StockMinersPanel";
import { Sha256 } from "../lib/crypto";

describe("StockMinersPanel", () => {
  it("renders all 5 stock families and verifies dropped .bin against upstream SHA-256", async () => {
    const user = userEvent.setup();
    const payload = new Uint8Array(0x10000).fill(0xaa);
    const sha = new Sha256().update(payload).digestHex();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => [
          {
            tag_name: "v2.15.4",
            prerelease: false,
            assets: [
              {
                name: "esp-miner-factory-601-v2.15.4.bin",
                browser_download_url: "https://github.com/bitaxeorg/ESP-Miner/releases/download/v2.15.4/esp-miner-factory-601-v2.15.4.bin",
                digest: `sha256:${sha}`,
              },
            ],
          },
        ],
      }))
    );

    render(<StockMinersPanel />);

    const detectBtn = screen.getByRole("button", { name: /Connect & Auto-Detect/i });
    const bitaxeBtn = screen.getByRole("button", { name: "Bitaxe" });
    expect(detectBtn.compareDocumentPosition(bitaxeBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(screen.getByRole("button", { name: "Nerd*axe" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "BitForge" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "NerdNOS" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Custom .bin" })).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText(/Don't Trust, Verify:/i)).toBeTruthy();
    });

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([payload], "esp-miner-factory-601-v2.15.4.bin", {
      type: "application/octet-stream",
    });
    await user.upload(input, file);

    await waitFor(() => {
      expect(screen.getByText(/Verified against official GitHub Release/i)).toBeTruthy();
    });
  });
});

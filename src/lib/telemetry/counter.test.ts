import { afterEach, describe, expect, it, vi } from "vitest";
import { sanitizeVersionTag, trackEvent } from "./counter";

describe("sanitizeVersionTag", () => {
  it("keeps clean release tags and labels", () => {
    expect(sanitizeVersionTag("v6.0.0-beta2")).toBe("v6.0.0-beta2");
    expect(sanitizeVersionTag("stock")).toBe("stock");
    expect(sanitizeVersionTag("  custom  ")).toBe("custom");
  });

  it("strips disallowed characters and clamps length", () => {
    expect(sanitizeVersionTag("v1.0/../../bad?x=1")).toBe("v1.0....badx1");
    expect(sanitizeVersionTag("a".repeat(50))?.length).toBe(32);
    expect(sanitizeVersionTag("   ")).toBeUndefined();
    expect(sanitizeVersionTag(null)).toBeUndefined();
  });
});

describe("trackEvent", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is a no-op when no endpoint is configured", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    trackEvent("page_view", undefined, "");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("posts minimal cookieless JSON payload without credentials", () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 204 }));

    trackEvent(
      "flash_complete",
      { target: "nano3s", version: "v6.0.0-beta2" },
      "https://flash-stats.ixtech.xyz/"
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://flash-stats.ixtech.xyz/event");
    expect(init?.method).toBe("POST");
    expect(init?.credentials).toBe("omit");
    expect(init?.keepalive).toBe(true);
    expect(init?.cache).toBe("no-store");
    expect(JSON.parse(String(init?.body))).toEqual({
      event: "flash_complete",
      target: "nano3s",
      version: "v6.0.0-beta2",
    });
  });

  it("swallows network failures silently", () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    expect(() =>
      trackEvent("flash_error", { target: "nerdqx" }, "https://flash-stats.ixtech.xyz")
    ).not.toThrow();
  });

  it("includes sanitized reason codes when provided", () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 204 }));

    trackEvent(
      "flash_error",
      { target: "nano3s", version: "v5.3.1", reason: "zadig-winusb" },
      "https://flash-stats.ixtech.xyz"
    );

    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({
      event: "flash_error",
      target: "nano3s",
      version: "v5.3.1",
      reason: "zadig-winusb",
    });
  });
});

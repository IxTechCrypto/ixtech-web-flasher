/**
 * Minimal, cookieless, aggregate-only event counter.
 *
 * - Sends only `{ event, target?, version? }` — zero cookies, no localStorage,
 *   no client IDs, no IP storage, no device serials, and no Wi-Fi/pool data.
 * - Strictly a no-op unless `VITE_STATS_ENDPOINT` is configured at build time.
 * - Fire-and-forget: swallows network/offline errors so flashing never fails.
 */

export type CounterEvent =
  | "page_view"
  | "firmware_download"
  | "flash_complete"
  | "flash_error"
  | "ble_wifi_complete";

export type CounterTarget =
  | "nano3s"
  | "nano3s-ble"
  | "hosted"
  | "nerdqx"
  | "stock";

export interface CounterPayload {
  event: CounterEvent;
  target?: CounterTarget;
  version?: string;
  reason?: string;
}

const VERSION_PATTERN = /^[a-zA-Z0-9._-]{1,32}$/;
const REASON_PATTERN = /^[a-z0-9-]{1,40}$/;

export function sanitizeVersionTag(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 32);
  if (!cleaned || !VERSION_PATTERN.test(cleaned)) return undefined;
  return cleaned;
}

export function sanitizeReasonCode(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
  if (!cleaned || !REASON_PATTERN.test(cleaned)) return undefined;
  return cleaned;
}

export function getStatsEndpoint(): string {
  const configured = import.meta.env?.VITE_STATS_ENDPOINT?.trim() ?? "";
  return configured.replace(/\/+$/, "");
}

export function trackEvent(
  event: CounterEvent,
  details?: { target?: CounterTarget; version?: string | null; reason?: string | null },
  endpointOverride?: string
): void {
  const baseUrl = (endpointOverride ?? getStatsEndpoint()).replace(/\/+$/, "");
  if (!baseUrl) return;

  const payload: CounterPayload = { event };
  if (details?.target) payload.target = details.target;
  const version = sanitizeVersionTag(details?.version);
  if (version) payload.version = version;
  const reason = sanitizeReasonCode(details?.reason);
  if (reason) payload.reason = reason;

  try {
    if (typeof fetch !== "function") return;
    void fetch(`${baseUrl}/event`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
      credentials: "omit",
      mode: "cors",
      cache: "no-store",
    }).catch(() => {
      // Ignore offline, ad-blocker, or transient network errors.
    });
  } catch {
    // Never interrupt flashing.
  }
}

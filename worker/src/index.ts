export interface Env {
  STATS_KV: KVNamespace;
  STATS_TOKEN: string;
  ALLOWED_ORIGINS?: string;
}

const VALID_EVENTS = new Set([
  "page_view",
  "firmware_download",
  "flash_complete",
  "flash_error",
  "ble_wifi_complete",
]);

const VALID_TARGETS = new Set([
  "nano3s",
  "nano3s-ble",
  "hosted",
  "nerdqx",
  "stock",
]);

const VALID_REASONS = new Set([
  "zadig-winusb",
  "serial-port-busy",
  "picker-cancelled",
  "esp32-bootloader-sync",
  "insecure-context",
  "usb-claim-failed",
  "ble-gatt-disconnected",
  "device-not-in-burn-mode",
  "protocol-or-verify-error",
  "generic",
]);

const VERSION_PATTERN = /^[a-zA-Z0-9._-]{1,32}$/;

interface DayBucket {
  events: Record<string, number>;
  targets: Record<string, number>;
  versions: Record<string, number>;
  reasons?: Record<string, number>;
}

function getAllowedOrigins(env: Env): Set<string> {
  const raw = env.ALLOWED_ORIGINS ?? "https://flash.ixtech.xyz";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

function corsHeaders(request: Request, env: Env): Headers {
  const headers = new Headers();
  const origin = request.headers.get("Origin");
  if (origin && getAllowedOrigins(env).has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  headers.set("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  headers.set("Cache-Control", "no-store");
  return headers;
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function utcDayKey(date = new Date()): string {
  return `day:${date.toISOString().slice(0, 10)}`;
}

function bump(map: Record<string, number>, key: string): void {
  map[key] = (map[key] ?? 0) + 1;
}

function mergeCounts(dest: Record<string, number>, src?: Record<string, number>): void {
  if (!src) return;
  for (const [k, v] of Object.entries(src)) {
    dest[k] = (dest[k] ?? 0) + (typeof v === "number" ? v : 0);
  }
}

async function handleEvent(request: Request, env: Env): Promise<Response> {
  const headers = corsHeaders(request, env);

  const origin = request.headers.get("Origin");
  if (origin && !getAllowedOrigins(env).has(origin)) {
    return new Response("Forbidden origin", { status: 403, headers });
  }

  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > 256) {
      return new Response("Payload too large", { status: 413, headers });
    }
    body = JSON.parse(text);
  } catch {
    return new Response("Invalid JSON", { status: 400, headers });
  }

  if (!body || typeof body !== "object") {
    return new Response("Invalid payload", { status: 400, headers });
  }

  const { event, target, version, reason } = body as Record<string, unknown>;
  if (typeof event !== "string" || !VALID_EVENTS.has(event)) {
    return new Response("Invalid event", { status: 400, headers });
  }

  let cleanTarget: string | undefined;
  if (target !== undefined) {
    if (typeof target !== "string" || !VALID_TARGETS.has(target)) {
      return new Response("Invalid target", { status: 400, headers });
    }
    cleanTarget = target;
  }

  let cleanVersion: string | undefined;
  if (version !== undefined) {
    if (typeof version !== "string" || !VERSION_PATTERN.test(version)) {
      return new Response("Invalid version", { status: 400, headers });
    }
    cleanVersion = version;
  }

  let cleanReason: string | undefined;
  if (reason !== undefined) {
    if (typeof reason !== "string" || !VALID_REASONS.has(reason)) {
      return new Response("Invalid reason", { status: 400, headers });
    }
    cleanReason = reason;
  }

  // Zero IP, User-Agent, or cookie storage — only aggregate daily counters.
  const key = utcDayKey();
  const existing = (await env.STATS_KV.get<DayBucket>(key, "json")) ?? {
    events: {},
    targets: {},
    versions: {},
    reasons: {},
  };

  bump(existing.events, event);
  if (cleanTarget) {
    bump(existing.targets, `${event}:${cleanTarget}`);
  }
  if (cleanVersion && cleanTarget) {
    bump(existing.versions, `${event}:${cleanTarget}:${cleanVersion}`);
  }
  if (cleanReason) {
    if (!existing.reasons) existing.reasons = {};
    bump(
      existing.reasons,
      cleanTarget ? `${event}:${cleanTarget}:${cleanReason}` : `${event}:${cleanReason}`
    );
  }

  await env.STATS_KV.put(key, JSON.stringify(existing));
  return new Response(null, { status: 204, headers });
}

async function handleStats(request: Request, env: Env): Promise<Response> {
  const headers = corsHeaders(request, env);
  headers.set("Content-Type", "application/json");

  const expected = env.STATS_TOKEN ?? "";
  const auth = request.headers.get("Authorization") ?? "";
  const supplied = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!expected || !supplied || !timingSafeEqual(supplied, expected)) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers,
    });
  }

  const url = new URL(request.url);
  const rawDays = Number(url.searchParams.get("days") ?? "30");
  const days = Number.isFinite(rawDays)
    ? Math.max(1, Math.min(365, Math.floor(rawDays)))
    : 30;

  const list = await env.STATS_KV.list({ prefix: "day:" });
  const sortedKeys = list.keys
    .map((k) => k.name)
    .sort()
    .slice(-days);

  const totals: DayBucket = { events: {}, targets: {}, versions: {}, reasons: {} };
  const daily: Record<string, DayBucket> = {};

  for (const key of sortedKeys) {
    const bucket = await env.STATS_KV.get<DayBucket>(key, "json");
    if (!bucket) continue;
    const day = key.slice(4);
    daily[day] = bucket;
    mergeCounts(totals.events, bucket.events);
    mergeCounts(totals.targets, bucket.targets);
    mergeCounts(totals.versions, bucket.versions);
    mergeCounts(totals.reasons!, bucket.reasons);
  }

  return new Response(
    JSON.stringify({ days: sortedKeys.length, totals, daily }, null, 2),
    { status: 200, headers }
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    if (request.method === "POST" && url.pathname === "/event") {
      return handleEvent(request, env);
    }

    if (request.method === "GET" && url.pathname === "/stats") {
      return handleStats(request, env);
    }

    return new Response("Not found", { status: 404 });
  },
};

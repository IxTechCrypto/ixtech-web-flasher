/* ixOS Web Flasher — Offline Bench Flashing Service Worker */

const CACHE_VERSION = "ixos-flasher-v10";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const FIRMWARE_CACHE = `${CACHE_VERSION}-firmware`;
const MAX_CACHE_BYTES = 32 * 1024 * 1024; // 32 MiB cap so large .kdimg files don't blow storage quota

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/ixtech-logo.png",
  "./icons/icon.svg",
  "./loaders/loader_spi_nand.bin",
  "./firmware/manifest.json",
];

function resolveScopeUrl(relativePath) {
  return new URL(relativePath, self.registration.scope).href;
}

function getScopeRelativePath(url) {
  const scopeUrl = new URL(self.registration.scope);
  if (url.origin !== scopeUrl.origin) {
    return null;
  }
  if (!url.pathname.startsWith(scopeUrl.pathname)) {
    return null;
  }
  return url.pathname.slice(scopeUrl.pathname.length);
}

function isBinaryAssetPath(relPath) {
  return (
    relPath.startsWith("loaders/") ||
    relPath.startsWith("firmware/") && (relPath.endsWith(".bin") || relPath.endsWith(".kdimg"))
  );
}

function isCacheFirstPath(relPath) {
  return relPath.startsWith("icons/");
}

function isDevPath(pathname) {
  return (
    pathname.startsWith("/@vite") ||
    pathname.startsWith("/@react-refresh") ||
    pathname.startsWith("/src/") ||
    pathname.startsWith("/node_modules/")
  );
}

async function isResponseCacheable(response, relPath) {
  if (!response || !response.ok || response.status !== 200) {
    return false;
  }

  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (isBinaryAssetPath(relPath) && contentType.includes("text/html")) {
    return false;
  }

  if (relPath.endsWith(".kdimg")) {
    return false;
  }

  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_CACHE_BYTES) {
      return false;
    }
    return true;
  }

  if (isBinaryAssetPath(relPath)) {
    const blob = await response.clone().blob();
    return blob.size <= MAX_CACHE_BYTES;
  }

  return true;
}

async function safeCachePut(cacheName, request, response, relPath) {
  try {
    const cacheable = await isResponseCacheable(response, relPath);
    if (!cacheable) {
      return;
    }
    const cache = await caches.open(cacheName);
    await cache.put(request, response);
  } catch {
    // Ignore quota or transient cache errors so flashing never fails
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await Promise.allSettled(
        PRECACHE_URLS.map(async (rel) => {
          const href = resolveScopeUrl(rel);
          try {
            const res = await fetch(href, { cache: "no-cache" });
            if (res.ok && res.status === 200) {
              const relPath = rel.replace(/^\.\//, "");
              if (await isResponseCacheable(res, relPath)) {
                await cache.put(href, res);
              }
            }
          } catch {
            // Optional precache entries (e.g. firmware/manifest.json before first build) may not exist yet
          }
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  const expectedCaches = new Set([STATIC_CACHE, FIRMWARE_CACHE]);
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => !expectedCaches.has(key))
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

async function handleCacheFirst(request, relPath) {
  const cacheName = relPath.startsWith("firmware/") || relPath.startsWith("loaders/")
    ? FIRMWARE_CACHE
    : STATIC_CACHE;

  const cached = await caches.match(request);
  const networkPromise = fetch(request)
    .then(async (response) => {
      await safeCachePut(cacheName, request, response.clone(), relPath);
      return response;
    })
    .catch(() => null);

  if (cached) {
    // Background revalidate
    void networkPromise;
    return cached;
  }

  const networkResponse = await networkPromise;
  if (networkResponse) {
    return networkResponse;
  }

  return new Response("Offline asset unavailable", { status: 503, statusText: "Service Unavailable" });
}

async function handleNetworkFirst(request, relPath) {
  const isFirmwareOrLoader =
    relPath.startsWith("firmware/") || relPath.startsWith("loaders/");
  const cacheName = isFirmwareOrLoader ? FIRMWARE_CACHE : STATIC_CACHE;

  try {
    const response = await fetch(
      request,
      isFirmwareOrLoader ? { cache: "no-cache" } : undefined,
    );
    await safeCachePut(cacheName, request, response.clone(), relPath);
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) {
      return cached;
    }

    if (request.mode === "navigate") {
      const fallback =
        (await caches.match(resolveScopeUrl("./index.html"))) ||
        (await caches.match(resolveScopeUrl("./")));
      if (fallback) {
        return fallback;
      }
    }

    return new Response("Offline", { status: 503, statusText: "Service Unavailable" });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  if (isDevPath(url.pathname)) {
    return;
  }

  const relPath = getScopeRelativePath(url);
  if (relPath === null) {
    return;
  }

  if (isCacheFirstPath(relPath)) {
    event.respondWith(handleCacheFirst(request, relPath));
    return;
  }

  event.respondWith(handleNetworkFirst(request, relPath));
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") {
    return;
  }

  if (data.type === "SKIP_WAITING") {
    void self.skipWaiting();
    return;
  }

  if (data.type === "GET_CACHE_STATUS") {
    event.waitUntil(
      (async () => {
        const cacheNames = [FIRMWARE_CACHE, STATIC_CACHE];
        const urls = [];

        for (const name of cacheNames) {
          const cache = await caches.open(name);
          const requests = await cache.keys();
          for (const req of requests) {
            if (req.url.includes("/firmware/") || req.url.includes("/loaders/")) {
              urls.push(req.url);
            }
          }
        }

        const payload = {
          type: "CACHE_STATUS",
          cacheVersion: CACHE_VERSION,
          cachedFirmwareUrls: Array.from(new Set(urls)),
        };

        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage(payload);
        } else if (event.source && "postMessage" in event.source) {
          event.source.postMessage(payload);
        }
      })(),
    );
  }
});

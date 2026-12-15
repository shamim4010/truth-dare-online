/* Truth & Dare service worker — true offline entry (2026-12-15).
 *
 * After ONE online load, the app shell, home page and /offline page
 * (with its bundled question cards) are cached, so the app opens and
 * Offline Mode plays with no internet at all — including inside the
 * Android TWA, which loads this same site.
 *
 * Rules:
 * - API / socket traffic is NEVER cached (cross-origin backend, and
 *   same-origin /api/* is excluded too): online rooms stay live-only.
 * - Navigations: network-first (fresh app when online), cache
 *   fallback when offline; unknown routes fall back to /offline.
 * - Static assets (/_next/static/*, icons, manifest): cache-first
 *   with background refresh — hashed filenames make this safe.
 * Bump VERSION whenever this file's logic changes.
 */
const VERSION = "td-sw-v2";
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;
const PRECACHE_URLS = [
  "/",
  "/offline",
  "/manifest.webmanifest",
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
  "/favicon.ico",
];

// Pull the hashed JS/CSS asset URLs out of a page's HTML so the
// precached pages can actually boot offline (their chunks were
// fetched before this worker first controlled the page).
async function cachePageAndAssets(cache, url) {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) return;
  const html = await res.clone().text();
  await cache.put(url, res);
  const assets = new Set();
  const re = /(?:src|href)="(\/_next\/static\/[^"]+)"/g;
  let m;
  while ((m = re.exec(html)) !== null) assets.add(m[1]);
  await Promise.allSettled(
    [...assets].map(async (asset) => {
      const assetRes = await fetch(asset, { credentials: "same-origin" });
      if (assetRes.ok) {
        const assetCache = await caches.open(ASSET_CACHE);
        await assetCache.put(asset, assetRes);
      }
    })
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.allSettled(
        PRECACHE_URLS.map((url) =>
          url === "/" || url === "/offline"
            ? cachePageAndAssets(cache, url)
            : cache.add(url)
        )
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith("td-sw-") && !k.startsWith(VERSION))
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

// The page can hand us the exact resource URLs it just loaded (fonts,
// chunks) so everything needed to boot is cached even on first visit.
self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "TD_CACHE_URLS" && Array.isArray(data.urls)) {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(ASSET_CACHE);
        await Promise.allSettled(
          data.urls
            .filter((u) => typeof u === "string" && u.startsWith(self.location.origin))
            .slice(0, 120)
            .map(async (u) => {
              if (await cache.match(u)) return;
              const res = await fetch(u, { credentials: "same-origin" });
              if (res.ok) await cache.put(u, res);
            })
        );
      })()
    );
  }
  if (data.type === "TD_SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Never touch the backend API or realtime sockets.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/socket.io/")) return;

  // Page navigations: fresh when online, cached shell when offline.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(request);
          if (res.ok && (url.pathname === "/" || url.pathname === "/offline")) {
            const cache = await caches.open(SHELL_CACHE);
            cache.put(url.pathname, res.clone());
          }
          return res;
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          return (
            (await cache.match(url.pathname)) ||
            (await cache.match("/offline")) ||
            (await cache.match("/")) ||
            new Response(
              "<!doctype html><meta charset=utf-8><title>Offline</title>" +
                "<body style='font-family:sans-serif;background:#0b0615;color:#fff;text-align:center;padding:40px'>" +
                "<h1>You are offline</h1><p>Open the app once with internet so Offline Mode can be saved on this device.</p>",
              { headers: { "Content-Type": "text/html; charset=utf-8" } }
            )
          );
        }
      })()
    );
    return;
  }

  // Static assets: cache-first, refresh in the background.
  const isStatic =
    url.pathname.startsWith("/_next/static/") ||
    /\.(?:js|css|png|jpg|jpeg|webp|svg|ico|woff2?|webmanifest)$/.test(url.pathname);
  if (isStatic) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(ASSET_CACHE);
        const cached = await cache.match(request);
        const network = fetch(request)
          .then((res) => {
            if (res.ok) cache.put(request, res.clone());
            return res;
          })
          .catch(() => cached);
        return cached || network;
      })()
    );
  }
});

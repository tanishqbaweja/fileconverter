const CACHE_NAME = "within-shell-v43";
// Vite supplies exact filenames, never user-controlled URL prefixes.
const buildPaths = /* STATIC_PATHS */ null;
const APP_SHELL = [
  "/",
  "/icon.svg",
  "/manifest.webmanifest",
  "/THIRD_PARTY_NOTICES.txt",
];
const staticPaths = new Set([...APP_SHELL, "/og.png", "/sw.js", ...(buildPaths ?? [])]);

function isSvgQualificationAsset(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); }
  catch { return false; }
  const segments = [];
  for (const segment of decoded.replaceAll("\\", "/").split("/")) {
    if (segment === "..") segments.pop();
    else if (segment && segment !== ".") segments.push(segment);
  }
  return segments[0]?.toLowerCase() === "engines" && segments[1]?.toLowerCase() === "svg";
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("within-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // A bare return allows normal networking. Only bypass the cache for
  // deliberate local navigation or the separate static validator.
  if (!["GET", "HEAD"].includes(request.method) || url.origin !== self.location.origin ||
      url.username || url.password) {
    event.respondWith(Response.error());
    return;
  }
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (local && request.mode === "navigate" && url.pathname === "/" &&
      (url.searchParams.get("test") === "1" || url.searchParams.get("timed-text-picker") === "1")) return;
  if (url.search || url.hash) {
    event.respondWith(Response.error());
    return;
  }
  if (url.pathname === "/test-validator.html") return;
  if (isSvgQualificationAsset(url.pathname)) {
    if (local && ["/engines/svg/resvg.wasm", "/engines/svg/build-manifest.json"].includes(url.pathname)) return;
    event.respondWith(Response.error());
    return;
  }
  if (!staticPaths.has(url.pathname)) {
    if (!local || buildPaths !== null) event.respondWith(Response.error());
    return; // Unbundled development requests are not cacheable.
  }
  if (request.method === "HEAD") return;

  event.respondWith(
    caches.match(request, { cacheName: CACHE_NAME }).then(async (cached) => {
      if (cached) return cached;
      try {
        const response = await fetch(request, { redirect: "error" });
        if (response.ok) {
          if (url.pathname.startsWith("/engines/") && url.pathname.endsWith(".wasm")) {
            // Cache the static engine once, then let the compiler consume
            // the stored response. Awaiting put(clone) before returning the
            // original otherwise queues its entire unread branch in memory.
            try {
              const engineCache = await caches.open(CACHE_NAME);
              await engineCache.put(request, response);
              const stored = await engineCache.match(request);
              if (stored) return stored;
            } catch {
              // A quota error need not prevent an online conversion.
            }
            // The cache can be evicted during the handoff. Retry the
            // original same-origin static GET at most once, without a tee.
            if (response.bodyUsed || response.body?.locked) return fetch(request, { redirect: "error" });
            return response;
          }
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
        return response;
      } catch (error) {
        if (request.mode === "navigate") {
          const fallback = await caches.match("/", { cacheName: CACHE_NAME });
          if (fallback) return fallback;
        }
        throw error;
      }
    }),
  );
});

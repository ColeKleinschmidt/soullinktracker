// Keeps the Pokémon and item pictures in this browser. They come from GitHub, which tells the browser to ask again after five minutes, so every picture on a screen was asked for
// again each time the site was opened, and the pictures were gone whenever GitHub was slow or away. Here each is fetched once and kept; one that has been kept for two weeks is
// asked for again in the background (the page still gets the kept one at once).
//
// Nothing else is touched. Every other request goes to the network as if this file were not here, a picture that GitHub does not have (or an error) is never kept, and when anything here
// fails the page's own request is sent as it was.
const SPRITES = "https://raw.githubusercontent.com/PokeAPI/sprites/";
const CACHE = "sprites-1";
const ASK_AGAIN_AFTER_MS = 14 * 24 * 60 * 60 * 1000;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name !== CACHE && name.startsWith("sprites-")) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith(SPRITES)) return;
  event.respondWith(picture(request.url, event));
});

async function picture(url, event) {
  const cache = await caches.open(CACHE);
  // GitHub's answer varies on headers a page's picture request does not send the same way (Vary: Authorization), and the pictures do not differ by them.
  const kept = await cache.match(url, { ignoreVary: true });
  if (kept) {
    const age = Date.now() - Number(kept.headers.get("x-kept-at") || 0);
    if (age > ASK_AGAIN_AFTER_MS) event.waitUntil(keep(url, cache).catch(() => undefined));
    return labelled(kept, "kept");
  }
  // The first request to GitHub after a quiet while can fail on a connection that has gone stale and succeed at once when sent again, so it is sent twice before giving up.
  let failure;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return labelled(await keep(url, cache), "fetched");
    } catch (error) {
      failure = error;
    }
  }
  // Whatever went wrong here, the page gets what it would have got without this file: its own request, as it made it.
  console.warn("sprites: not kept", url, String(failure));
  return fetch(event.request);
}

/** The answer with where it came from, for whoever is looking at why a picture is the way it is (a page can read it with fetch). */
function labelled(response, source) {
  const headers = new Headers(response.headers);
  headers.set("x-sprite-source", source);
  return new Response(response.body, { status: response.status, headers });
}

/** Fetches a picture (with CORS, so the answer can be read and is not counted as megabytes of the site's storage) and keeps it with the time. */
async function keep(url, cache) {
  const response = await fetch(url, { mode: "cors", credentials: "omit" });
  if (!response.ok) return response;
  const headers = new Headers(response.headers);
  headers.set("x-kept-at", String(Date.now()));
  const copy = new Response(await response.blob(), { status: 200, headers });
  await cache.put(url, copy.clone());
  return copy;
}

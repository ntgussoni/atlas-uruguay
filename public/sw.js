/*
 * Opens Atlas without signal. The network always goes first for pages and data; these copies answer when it fails.
 * The state of the chargers is not kept here: src/app/cargadores/use-chargers.ts saves it with its time, to show how old it is.
 */
const version = "1";
const names = { pages: `atlas-${version}-pages`, assets: `atlas-${version}-assets`, data: `atlas-${version}-data`, streets: `atlas-${version}-streets` };
/** The oldest copies leave when there are more than these. */
const limits = { assets: 300, data: 40, streets: 500 };
/** Pages that work with a saved copy. The rest answer with the offline page. */
const shells = ["/", "/cargadores"];
const offline = "/sin-conexion.html";
/** On a road the signal can be too weak to load, without failing. */
const patience = { page: 6000, data: 6000, streets: 3000 };
const largest = 5_000_000;
const streets = "https://tiles.openfreemap.org";

const isAsset = (url) => url.origin === location.origin && url.pathname.startsWith("/_next/static/");
const isData = (url) => url.origin === location.origin && /^\/data\/.+\.(json|geojson)$/.test(url.pathname);

async function trim(kind) {
  const cache = await caches.open(names[kind]), keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - limits[kind])).map((key) => cache.delete(key)));
}

/** Uses up the answer it gets, so give it a clone. A full disk must not break the page. */
async function save(kind, request, response) {
  if (response.status !== 200 || response.redirected || Number(response.headers.get("content-length")) > largest) return;
  try {
    const cache = await caches.open(names[kind]);
    await cache.put(request, response);
    if (limits[kind] && Math.random() < 0.05) await trim(kind);
  } catch { /* It stays without a copy. */ }
}

async function add(kind, address) {
  if (await caches.match(address, { cacheName: names[kind] })) return;
  const response = await fetch(address);
  await save(kind, address, response);
}

/** A saved page is of no use without its own scripts and styles, so they are saved first. */
async function savePage(path, response) {
  if (response.status !== 200 || response.redirected) return;
  const html = await response.clone().text();
  const assets = new Set(html.match(/\/_next\/static\/[^"'\\\s<>)]+/g) ?? []);
  await Promise.all([...assets].map((asset) => add("assets", new URL(asset.replaceAll("&amp;", "&"), location.origin).href)));
  await save("pages", path, response);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The answer of the network, or the copy when that one is an error or takes too long. A late answer is still saved. */
async function race(event, keep, saved, ms) {
  let clone;
  const network = fetch(event.request).then((response) => { clone = response.clone(); return response; });
  event.waitUntil(network.then(() => keep(clone)).catch(() => {}));
  const response = await Promise.race([network, wait(ms).then(saved).then((copy) => copy ?? network)]);
  return response.status >= 500 ? await saved() ?? response : response;
}

/** The network first, and the copy if it fails. */
async function fresh(event, kind) {
  const { request } = event;
  const saved = () => caches.match(request, { cacheName: names[kind] });
  const answer = race(event, (response) => save(kind, request, response), saved, patience[kind]);
  try {
    return await answer;
  } catch (error) {
    const copy = await saved();
    if (copy) return copy;
    throw error;
  }
}

/** For files that never change under the same address. */
async function kept(event, kind) {
  const copy = await caches.match(event.request, { cacheName: names[kind] });
  if (copy) return copy;
  const response = await fetch(event.request);
  event.waitUntil(save(kind, event.request, response.clone()));
  return response;
}

async function page(event, url) {
  const shell = shells.includes(url.pathname);
  // The copy has no query: a link to one place opens the plain map when there is no signal.
  const saved = async () => shell ? caches.match(url.pathname, { cacheName: names.pages }) : undefined;
  try {
    if (!shell) return await fetch(event.request);
    return await race(event, async (response) => { if (!url.search) await savePage(url.pathname, response); }, saved, patience.page);
  } catch {
    return await saved() ?? await caches.match(offline, { cacheName: names.pages }) ?? Response.error();
  }
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil((async () => {
    await save("pages", offline, await fetch(offline, { cache: "reload" }));
    // A page that fails now is saved on the next visit.
    await Promise.all(shells.map(async (path) => savePage(path, await fetch(path)).catch(() => {})));
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const current = Object.values(names);
    await Promise.all((await caches.keys()).filter((name) => name.startsWith("atlas-") && !current.includes(name)).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

/** The first visit loads its files before this worker exists, so the page tells which ones it used. */
self.addEventListener("message", (event) => {
  if (event.data?.type !== "used" || !Array.isArray(event.data.files)) return;
  event.waitUntil(Promise.all(event.data.files.map((file) => {
    const url = new URL(file, location.origin), kind = isAsset(url) ? "assets" : isData(url) ? "data" : null;
    return kind && add(kind, url.href).catch(() => {});
  })));
});

self.addEventListener("fetch", (event) => {
  const { request } = event, url = new URL(request.url);
  // Parts of a file cannot be kept, such as the ones of the parcel map.
  if (request.method !== "GET" || request.headers.has("range")) return;
  if (request.mode === "navigate" && url.origin === location.origin) return event.respondWith(page(event, url));
  if (isAsset(url)) return event.respondWith(kept(event, "assets"));
  if (isData(url)) return event.respondWith(fresh(event, "data"));
  // Tiles, letters and icons have the version in their address. The two files that point to them do not.
  if (url.origin === streets) event.respondWith(/^\/(styles\/|planet$)/.test(url.pathname) ? fresh(event, "streets") : kept(event, "streets"));
});

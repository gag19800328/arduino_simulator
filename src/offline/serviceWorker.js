/*
 * Offline support for the online edition. The build fills in the two placeholders and writes
 * this file to dist/sw.js (see vite.config.ts).
 *
 * Every release is stored in its own cache. A new release is downloaded in the background, but
 * pages keep opening the current one until the user presses the update button.
 */
const VERSION = '__VERSION__';
/** [relative path, SHA-256 integrity] of every file except the compiler archive. */
const FILES = __FILES__;

const PREFIX = 'arduino-simulator-';
const SHELL_PREFIX = `${PREFIX}shell-`;
const META = `${PREFIX}meta`;
const scope = self.registration.scope;
const absolute = (path) => new URL(path, scope).href;
const STATE_URL = absolute('__offline-state__');
const INDEX_URL = absolute('index.html');

/** `previous` is kept so tabs still running it can load the parts they have not opened yet. */
async function readState() {
  const saved = await (await caches.open(META)).match(STATE_URL);
  const state = saved ? await saved.json() : {};
  if (!state.current || !(await caches.has(SHELL_PREFIX + state.current))) return { current: VERSION };
  return state;
}

async function writeState(state) {
  await (await caches.open(META)).put(STATE_URL, new Response(JSON.stringify(state)));
  const keep = [state.current, state.previous, VERSION].map((version) => SHELL_PREFIX + version);
  for (const name of await caches.keys()) {
    if (name.startsWith(SHELL_PREFIX) && !keep.includes(name)) await caches.delete(name);
  }
}

async function findInAnyCache(url) {
  // The site shares its origin with the owner's other GitHub Pages, so only look in our caches.
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX) || name === META) continue;
    const hit = await (await caches.open(name)).match(url);
    if (hit) return hit;
  }
  return undefined;
}

async function download([path, integrity]) {
  const url = absolute(path);
  // Files in assets/ have a content hash in their name, so an earlier copy is still valid.
  if (path.startsWith('assets/')) {
    const existing = await findInAnyCache(url);
    if (existing) return [url, existing];
  }
  // The query avoids stale CDN copies; the integrity check rejects a half-finished deployment.
  const res = await fetch(`${url}?v=${VERSION}`, { cache: 'no-store', integrity });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${path}`);
  const headers = { 'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream' };
  return [url, new Response(await res.blob(), { headers })];
}

async function install() {
  const files = await Promise.all(FILES.map(download));
  const cache = await caches.open(SHELL_PREFIX + VERSION);
  await Promise.all(files.map(([url, res]) => cache.put(url, res)));
  // Safe to take over at once: open pages keep getting the release recorded in the state.
  await self.skipWaiting();
}

async function activate() {
  await writeState(await readState());
  await self.clients.claim();
}

async function respond(request) {
  const { current } = await readState();
  const url = request.mode === 'navigate' ? INDEX_URL : request.url;
  const hit =
    (await (await caches.open(SHELL_PREFIX + current)).match(url)) || (await findInAnyCache(url));
  return hit || fetch(request);
}

async function handleMessage(type) {
  let state = await readState();
  if (type === 'update' && state.current !== VERSION) {
    state = { current: VERSION, previous: state.current };
    await writeState(state);
  }
  return { updateAvailable: state.current !== VERSION };
}

self.addEventListener('install', (event) => event.waitUntil(install()));
self.addEventListener('activate', (event) => event.waitUntil(activate()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const path = request.url.slice(scope.length).split(/[?#]/)[0];
  if (path.startsWith('api/')) return;
  if (request.mode === 'navigate' && path !== '' && path !== 'index.html') return;
  event.respondWith(respond(request));
});

self.addEventListener('message', (event) => {
  event.waitUntil(
    handleMessage(event.data && event.data.type).then((reply) => {
      if (event.ports[0]) event.ports[0].postMessage(reply);
    }),
  );
});

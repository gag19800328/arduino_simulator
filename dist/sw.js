/*
 * Offline support for the online edition. The build fills in the two placeholders and writes
 * this file to dist/sw.js (see vite.config.ts).
 *
 * Every release is stored in its own cache. A new release is downloaded in the background, but
 * pages keep opening the current one until the user presses the update button.
 */
const VERSION = '1b007923f496';
/** [relative path, SHA-256 integrity] of every file except the compiler archive. */
const FILES = [
  [
    "apple-touch-icon.png",
    "sha256-R07yPoEXYbxj2v3jsMethV8b/SQtNpF2zMpynePYj3g="
  ],
  [
    "assets/App-BBqbyTMA.js",
    "sha256-aDaJcddu8alhyZQlttDPr/CjnvRHf51wOUdlZ4Ru5tw="
  ],
  [
    "assets/CircuitWindow-Dv9vryS5.js",
    "sha256-g9W8iPDNthquEwDtdOhCvKWPJp5dEiUQ5lmS8QvT4Y4="
  ],
  [
    "assets/StandaloneView-BXJcMLZq.js",
    "sha256-m3SJZunWiR91GTxhSPB9KWUPBFrOj9hAK3VJAKMVj5Y="
  ],
  [
    "assets/WaveformWindow-KO_9PtWv.js",
    "sha256-Hycg0CfNBkFdFwjHAd/cAIvu4Ep+jvXbf/YtN+r57Do="
  ],
  [
    "assets/avrWasmWorker-uR9sVsDB.js",
    "sha256-pUUI4vGY7Ie2hE+Il6yo7JN6e335R1BhQjOpvskny48="
  ],
  [
    "assets/circuitSolver-CzXdaxMx.js",
    "sha256-/i1cBOogL5vsispJ5xl2pJ1qJJg+S4qXDTHsz5+reCI="
  ],
  [
    "assets/index-CtjpBWNG.css",
    "sha256-mFBnaaZi2HsgIwxcIKdU0zsmXDWf9Fu4osuyVgSquFo="
  ],
  [
    "assets/index-Cy7_fUWX.js",
    "sha256-/8n0nv4nuKJhKOSC0Bgsxqz3tHv0HSk8dyDh5cW0BqE="
  ],
  [
    "assets/rotate-ccw-CI6zwPUE.js",
    "sha256-11lNwB26CNx53CTphTIuSoqgYGw81wnAKZWSkoUahOU="
  ],
  [
    "assets/sb3Importer-Bv7DdVMD.js",
    "sha256-7kqvITqx/dDPpsTaG4I+sfentZsulMvSmINjaAFaclY="
  ],
  [
    "assets/trash-2-Bc0fUky0.js",
    "sha256-FFnAYxyoQh8R8hcudv+1HopeF5RvVXS8QvIF6qvy1WY="
  ],
  [
    "assets/waveformUtils-B0kCgaWX.js",
    "sha256-6ktPl/NF22AfMc0JoYQue9IIk/8WUbX+TGwcaQF8P0Q="
  ],
  [
    "assets/x-BTXzuRlu.js",
    "sha256-8MHsF6m4kP30KrXFqO12QnFgH452hELD2KHhGToYPQg="
  ],
  [
    "blockly-media/1x1.gif",
    "sha256-odiLLJUreQ9fI0c8Y++ZRzMn0C4R6+F0eZrZEtsI9ik="
  ],
  [
    "blockly-media/click.mp3",
    "sha256-EEjyU5rEfk6qS9FoiWjA17mVa9b+9QdkTuUTGSTGUXw="
  ],
  [
    "blockly-media/click.ogg",
    "sha256-kPYolB16oQ20PQ64T7CXX1WyfFuRMLz71tbhTbIPRps="
  ],
  [
    "blockly-media/click.wav",
    "sha256-HCGUoNEqcdQW2XZlxDeosLD7g8FLJqX81wEwieFkhFs="
  ],
  [
    "blockly-media/delete-icon.svg",
    "sha256-Pu4CsG9HbOdGVmgIF4VDOJ5TzU6df9MraeMp7/T8ce8="
  ],
  [
    "blockly-media/delete.mp3",
    "sha256-bqCvqwYss7pUCdxl16n9+F1gKxhw0jHYC988xbMkMrY="
  ],
  [
    "blockly-media/delete.ogg",
    "sha256-uW1rANyNMFPu//iZf+2RyB43EFadR6EhTgMh7RljtmQ="
  ],
  [
    "blockly-media/delete.wav",
    "sha256-it/FfaNd07atZa3Ge5z58u/ry9lLqvFnGrMgMxSXq+8="
  ],
  [
    "blockly-media/disconnect.mp3",
    "sha256-hJRlqJaINqtbJLaKconudsoaalC6h6KVoy7+HlB+NFE="
  ],
  [
    "blockly-media/disconnect.ogg",
    "sha256-Y862ZoiQsXMWbrIHpmXQLBs6j/gPwgQU7CXr4bLoiqw="
  ],
  [
    "blockly-media/disconnect.wav",
    "sha256-r2vnRC8XIjQhzAEsWb9yvVMD4oeNAoestNA2jTmVz4o="
  ],
  [
    "blockly-media/dropdown-arrow.svg",
    "sha256-vDhzsIayWgHEF8s7X+Yf1+7zYLj3yFwsf3uAKiYm+vk="
  ],
  [
    "blockly-media/foldout-icon.svg",
    "sha256-CsdHi1b15cxYPCZxDLfuXtzttWPN5lzSOF9N0+ngjGQ="
  ],
  [
    "blockly-media/handclosed.cur",
    "sha256-ShY34W8z4bAvlvaZraaV7e3t/QiVMDchJtN1rZ7S8KU="
  ],
  [
    "blockly-media/handdelete.cur",
    "sha256-5T7yANdv72F70uMHoQDXeINK1JeE+AwavG2lR+ULgEA="
  ],
  [
    "blockly-media/handopen.cur",
    "sha256-0uyagdmnaw9ktxaOXwXuZg/7a6fjVpXKr5hR5rAaBP0="
  ],
  [
    "blockly-media/pilcrow.png",
    "sha256-TkqjfODBYrAjkgPlOKeuju5wZVRRT/YRz7OpS6qmYWc="
  ],
  [
    "blockly-media/quote0.png",
    "sha256-oG96BdnIaFEmblU1cJDTrzf/JOEWJYyU1SxPQ2xhTHw="
  ],
  [
    "blockly-media/quote1.png",
    "sha256-VsUvx1z30pJtdQKqp+le+0bCKaomYwbZMnlTJXIqujU="
  ],
  [
    "blockly-media/resize-handle.svg",
    "sha256-yV0Hs/s6qgiOZmUGGwGVLn6p3aRitwMqheCVv4oShVs="
  ],
  [
    "blockly-media/sprites.png",
    "sha256-a+SRdtyL70HJeVjgKQPHfF4pi43CbSoJkFhRv7c8xFk="
  ],
  [
    "blockly-media/sprites.svg",
    "sha256-hi3g7ggfqbr1BOZzc210RkOcFSRkUiWMq5ZKglZu9A8="
  ],
  [
    "favicon.svg",
    "sha256-NVvV08oAP+8NTbhwOJajsvcp4Cq32dfDzo1xH0QDAuM="
  ],
  [
    "icon-192.png",
    "sha256-Qup3orN5QS6hr2GghZh7du1ldFw0Lb2nNBYnvLodIJU="
  ],
  [
    "icon-512.png",
    "sha256-5ys6QDlfKjHki2LmUQppZfG4kNMxNL4BWGAz8JzJxTg="
  ],
  [
    "index.html",
    "sha256-f1sHYFJPFo2vfFNpRPp7DUjuqU+J9hThdHy4ZlnOroQ="
  ],
  [
    "manifest.webmanifest",
    "sha256-8A+mH8mSXcC/1qVvXlVj8Tve2Eg5qbDjkW4ODLokC58="
  ]
];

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

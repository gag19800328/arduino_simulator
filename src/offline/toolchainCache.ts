/** Downloads the ~15 MB WASM compiler in the background and keeps it for offline use. */
export const WASM_TOOLCHAIN_ARCHIVE_REL = './avr-wasm/avr-toolchain-wasm-1.1.0.tar.gz';
export const WASM_TOOLCHAIN_BYTES = 14964348;
export const WASM_TOOLCHAIN_SHA256 = 'f8112d1843977ec06b4e5eb59762cd61d703a3036a11684386e75afcbda4961a';

/** The service worker answers from every cache with the `arduino-simulator-` prefix. */
const CACHE_PREFIX = 'arduino-simulator-toolchain-';
const CACHE_NAME = CACHE_PREFIX + WASM_TOOLCHAIN_SHA256.slice(0, 12);

type ProgressListener = (percent: number) => void;

let running: Promise<void> | null = null;
let lastPercent = 0;
const listeners = new Set<ProgressListener>();

export async function readVerified(
  res: Response,
  expected: { bytes: number; sha256: string },
  onProgress: ProgressListener,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const out = new Uint8Array(expected.bytes);
  const reader = res.body.getReader();
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (received + value.length > out.length) {
      void reader.cancel();
      throw new Error('編譯器檔案大小不符');
    }
    out.set(value, received);
    received += value.length;
    onProgress(Math.floor((received / out.length) * 100));
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', out));
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (received !== out.length || hex !== expected.sha256) throw new Error('編譯器檔案不完整');
  return out;
}

async function download(): Promise<void> {
  const url = new URL(WASM_TOOLCHAIN_ARCHIVE_REL, window.location.href).href;
  const cache = await caches.open(CACHE_NAME);
  if (await cache.match(url)) return;

  const bytes = await readVerified(
    await fetch(url, { priority: 'low' } as RequestInit),
    { bytes: WASM_TOOLCHAIN_BYTES, sha256: WASM_TOOLCHAIN_SHA256 },
    (percent) => {
      if (percent === lastPercent) return;
      lastPercent = percent;
      for (const listener of listeners) listener(percent);
    },
  );
  await cache.put(
    url,
    new Response(bytes, {
      headers: { 'Content-Type': 'application/gzip', 'Content-Length': String(bytes.length) },
    }),
  );
  for (const name of await caches.keys()) {
    if (name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME) await caches.delete(name);
  }
}

/** Resolves once the compiler is stored. The lock keeps several open tabs from each downloading it. */
export function storeToolchain(onProgress: ProgressListener): Promise<void> {
  listeners.add(onProgress);
  if (!running) {
    lastPercent = 0;
    const locked = async () => {
      if (navigator.locks) await navigator.locks.request(CACHE_NAME, download);
      else await download();
    };
    running = locked().finally(() => {
      running = null;
      listeners.clear();
    });
  }
  return running;
}

/** Lets a compile started during the background download reuse it instead of downloading twice. */
export async function waitForToolchainDownload(onProgress: ProgressListener): Promise<void> {
  if (!running) return;
  onProgress(lastPercent);
  // On failure the compiler worker tries the download itself and reports the error.
  await storeToolchain(onProgress).catch(() => undefined);
}

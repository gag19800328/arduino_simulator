// @ts-expect-error - Node built-in used by Vitest runner (no @types/node in project)
import { createHash } from 'node:crypto';
// @ts-expect-error - Node built-in used by Vitest runner (no @types/node in project)
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  readVerified,
  WASM_TOOLCHAIN_ARCHIVE_REL,
  WASM_TOOLCHAIN_BYTES,
  WASM_TOOLCHAIN_SHA256,
} from '../offline/toolchainCache';

const SCOPE = 'https://example.test/arduino_simulator/';
const template = readFileSync('src/offline/serviceWorker.js', 'utf8');

/** A browser profile: caches outlive each service worker version. */
function createBrowser() {
  const stores = new Map<string, Map<string, Response>>();
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        match: async (url: string) => store.get(url)?.clone(),
        put: async (url: string, res: Response) => void store.set(url, res),
      };
    },
    has: async (name: string) => stores.has(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };

  return {
    stores,
    async deploy(version: string, files: Record<string, string>, failing?: string) {
      const handlers: Record<string, (event: unknown) => void> = {};
      const self = {
        registration: { scope: SCOPE },
        clients: { claim: async () => undefined },
        skipWaiting: async () => undefined,
        addEventListener: (type: string, fn: (event: unknown) => void) => (handlers[type] = fn),
      };
      const fetched: string[] = [];
      const fetchStub = async (input: string | { url: string }) => {
        const path = (typeof input === 'string' ? input : input.url).slice(SCOPE.length).split('?')[0];
        fetched.push(path);
        if (path === failing) throw new TypeError('integrity mismatch');
        return new Response(files[path] ?? 'network', { status: 200 });
      };
      const source = template
        .replace('__VERSION__', version)
        .replace('__FILES__', JSON.stringify(Object.keys(files).map((path) => [path, 'sha256-x'])));
      new Function('self', 'caches', 'fetch', source)(self, caches, fetchStub);

      const run = async (type: string, event: object = {}) => {
        let result: unknown;
        const settle = (promise: unknown) => (result = promise);
        handlers[type]({ waitUntil: settle, respondWith: settle, ...event });
        return result;
      };
      const send = async (type: string) => {
        let reply: unknown;
        await run('message', { data: { type }, ports: [{ postMessage: (r: unknown) => (reply = r) }] });
        return reply;
      };
      const open = async (path: string, mode = 'no-cors') => {
        const res = (await run('fetch', { request: { method: 'GET', url: SCOPE + path, mode } })) as
          | Response
          | undefined;
        return res?.text();
      };
      return { fetched, send, open, install: () => run('install'), activate: () => run('activate') };
    },
  };
}

const V1 = { 'index.html': 'page 1', 'assets/app-1.js': 'app 1', 'assets/same.js': 'same' };
const V2 = { 'index.html': 'page 2', 'assets/app-2.js': 'app 2', 'assets/same.js': 'same' };

describe('線上版離線使用', () => {
  it('第一次安裝後由快取提供頁面，且不攔截後端 API', async () => {
    const sw = await createBrowser().deploy('v1', V1);
    await sw.install();
    await sw.activate();
    sw.fetched.length = 0;
    expect(await sw.open('', 'navigate')).toBe('page 1');
    expect(await sw.open('?view=circuit', 'navigate')).toBe('page 1');
    expect(await sw.open('assets/app-1.js')).toBe('app 1');
    expect(await sw.open('api/arduino/status')).toBeUndefined();
    expect(sw.fetched).toEqual([]);
    expect(await sw.send('status')).toEqual({ updateAvailable: false });
  });

  it('新版下載完成後仍使用舊版，直到使用者按下更新', async () => {
    const browser = createBrowser();
    const v1 = await browser.deploy('v1', V1);
    await v1.install();
    await v1.activate();

    const v2 = await browser.deploy('v2', V2);
    await v2.install();
    await v2.activate();
    expect(v2.fetched).toEqual(['index.html', 'assets/app-2.js']);
    expect(await v2.send('status')).toEqual({ updateAvailable: true });
    expect(await v2.open('', 'navigate')).toBe('page 1');

    expect(await v2.send('update')).toEqual({ updateAvailable: false });
    expect(await v2.open('', 'navigate')).toBe('page 2');
    // 仍開著舊版的其他分頁可以繼續載入尚未開啟的部分
    expect(await v2.open('assets/app-1.js')).toBe('app 1');
  });

  it('略過的版本會清除，不影響同網域其他網站的快取', async () => {
    const browser = createBrowser();
    browser.stores.set('other-site', new Map());
    for (const [version, files] of [['v1', V1], ['v2', V2], ['v3', V2]] as const) {
      const sw = await browser.deploy(version, files);
      await sw.install();
      await sw.activate();
    }
    const shells = [...browser.stores.keys()].filter((name) => name.includes('shell'));
    expect(shells).toEqual(['arduino-simulator-shell-v1', 'arduino-simulator-shell-v3']);
    expect(browser.stores.has('other-site')).toBe(true);
  });

  it('下載不完整時安裝失敗，不留下半套版本', async () => {
    const browser = createBrowser();
    const sw = await browser.deploy('v1', V1, 'index.html');
    await expect(sw.install()).rejects.toThrow();
    expect(browser.stores.has('arduino-simulator-shell-v1')).toBe(false);
  });

  it('編譯器的大小與雜湊值和實際檔案一致', () => {
    const archive = readFileSync(`public/${WASM_TOOLCHAIN_ARCHIVE_REL}`);
    expect(archive.length).toBe(WASM_TOOLCHAIN_BYTES);
    expect(createHash('sha256').update(archive).digest('hex')).toBe(WASM_TOOLCHAIN_SHA256);
  });

  it('編譯器下載回報進度，並拒絕不完整或錯誤的內容', async () => {
    const sha256 = createHash('sha256').update('abcd').digest('hex');
    const seen: number[] = [];
    const bytes = await readVerified(new Response('abcd'), { bytes: 4, sha256 }, (p) => seen.push(p));
    expect(new TextDecoder().decode(bytes)).toBe('abcd');
    expect(seen.at(-1)).toBe(100);
    for (const body of ['abc', 'abcx', 'abcde']) {
      await expect(readVerified(new Response(body), { bytes: 4, sha256 }, () => {})).rejects.toThrow();
    }
    await expect(
      readVerified(new Response('abcd', { status: 404 }), { bytes: 4, sha256 }, () => {}),
    ).rejects.toThrow('404');
  });
});

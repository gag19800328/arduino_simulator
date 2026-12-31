import { useSyncExternalStore } from 'react';
import { IS_STANDALONE } from '../edition';
import { storeToolchain } from './toolchainCache';

export interface OfflineStatus {
  /**
   * off: not available here; preparing: storing the basic features; compiler: downloading the
   * compiler; retry: the compiler download failed and will be retried; ready: all stored.
   */
  phase: 'off' | 'preparing' | 'compiler' | 'retry' | 'ready';
  percent: number;
  updateAvailable: boolean;
}

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const RETRY_DELAY_MS = 60 * 1000;

let status: OfflineStatus = { phase: 'off', percent: 0, updateAvailable: false };
const subscribers = new Set<() => void>();

function setStatus(patch: Partial<OfflineStatus>): void {
  status = { ...status, ...patch };
  for (const notify of subscribers) notify();
}

export function useOfflineStatus(): OfflineStatus {
  return useSyncExternalStore(
    (notify) => {
      subscribers.add(notify);
      return () => subscribers.delete(notify);
    },
    () => status,
  );
}

function ask(type: 'status' | 'update'): Promise<{ updateAvailable: boolean }> {
  return new Promise((resolve, reject) => {
    const worker = navigator.serviceWorker.controller;
    if (!worker) {
      reject(new Error('離線服務尚未啟動'));
      return;
    }
    const { port1, port2 } = new MessageChannel();
    const timer = window.setTimeout(() => reject(new Error('離線服務沒有回應')), 10000);
    port1.onmessage = (event) => {
      window.clearTimeout(timer);
      resolve(event.data as { updateAvailable: boolean });
    };
    worker.postMessage({ type }, [port2]);
  });
}

async function refreshUpdateAvailable(): Promise<void> {
  try {
    setStatus({ updateAvailable: (await ask('status')).updateAvailable });
  } catch {
    // Asked again when the next service worker takes over.
  }
}

/** Switches to the downloaded release. The project is autosaved, so reloading restores it. */
export async function applyUpdate(): Promise<void> {
  await ask('update');
  window.location.reload();
}

async function storeCompiler(): Promise<void> {
  if (status.phase === 'compiler' || status.phase === 'ready') return;
  setStatus({ phase: 'compiler', percent: 0 });
  try {
    await storeToolchain((percent) => setStatus({ percent }));
    setStatus({ phase: 'ready' });
  } catch {
    setStatus({ phase: 'retry' });
    window.setTimeout(() => void storeCompiler(), RETRY_DELAY_MS);
  }
}

/** Starts offline support in the editor window of the online edition. */
export async function startOfflineSupport(): Promise<void> {
  // The standalone edition is served from this computer already and must keep reaching its server.
  if (IS_STANDALONE || !('serviceWorker' in navigator) || !('caches' in window)) return;

  // Added here rather than in index.html so the standalone edition does not offer installation.
  const manifest = document.createElement('link');
  manifest.rel = 'manifest';
  manifest.href = './manifest.webmanifest';
  document.head.append(manifest);

  setStatus({ phase: 'preparing' });
  navigator.serviceWorker.addEventListener('controllerchange', () => void refreshUpdateAvailable());
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    let lastCheck = Date.now();
    const checkForUpdate = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastCheck < UPDATE_CHECK_INTERVAL_MS) return;
      lastCheck = Date.now();
      registration.update().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', checkForUpdate);
    window.setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
    window.addEventListener('online', () => {
      if (status.phase === 'retry') void storeCompiler();
    });

    // `ready` never settles when the first installation fails, so watch for that separately.
    const installing = registration.active ? null : registration.installing;
    installing?.addEventListener('statechange', () => {
      if (installing.state === 'redundant' && !registration.active) setStatus({ phase: 'off' });
    });
    await navigator.serviceWorker.ready;
    await refreshUpdateAvailable();
    await storeCompiler();
  } catch {
    setStatus({ phase: 'off' });
  }
}

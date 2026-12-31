import type { ArduinoJobResult } from '../arduinoCli';
import { BUNDLED_LIBRARY_FILES } from './bundledLibraries';
import { WASM_TOOLCHAIN_ARCHIVE_REL, waitForToolchainDownload } from '../../offline/toolchainCache';
import type { WasmCompileRequest, WasmWorkerResponse } from './avrWasmWorker';

interface PendingJob {
  resolve: (result: ArduinoJobResult) => void;
  onProgress?: (message: string) => void;
}

let worker: Worker | null = null;
let toolchainReady = false;
let nextRequestId = 1;
let queueTail: Promise<void> = Promise.resolve();
const pending = new Map<number, PendingJob>();

export function isWasmToolchainReady(): boolean {
  return toolchainReady;
}

function resolveToolchainUrl(): string {
  if (typeof window !== 'undefined' && window.location?.href) {
    return new URL(WASM_TOOLCHAIN_ARCHIVE_REL, window.location.href).href;
  }
  return WASM_TOOLCHAIN_ARCHIVE_REL;
}

function resetWorker(reason: string): void {
  const old = worker;
  worker = null;
  toolchainReady = false;
  if (old) {
    try {
      old.terminate();
    } catch {
      // ignore
    }
  }
  for (const job of pending.values()) {
    job.resolve({
      success: false,
      output: reason,
      errors: [],
      durationMs: 0,
      backend: 'wasm',
    });
  }
  pending.clear();
}

function ensureWorker(): Worker {
  if (worker) return worker;

  const instance = new Worker(new URL('./avrWasmWorker.ts', import.meta.url), {
    type: 'module',
  });

  instance.onmessage = (event: MessageEvent<WasmWorkerResponse>) => {
    const msg = event.data;
    if (!msg) return;
    const job = pending.get(msg.id);
    if (!job) return;

    if (msg.type === 'progress') {
      job.onProgress?.(msg.message);
      return;
    }

    if (msg.type === 'result') {
      pending.delete(msg.id);
      if (msg.result.success || msg.result.errors.length > 0) {
        toolchainReady = true;
      }
      job.resolve(msg.result);
    }
  };

  instance.onerror = (event: ErrorEvent) => {
    const detail =
      event.message ||
      (event.filename
        ? `${event.filename}:${event.lineno}`
        : 'Worker 載入失敗（請檢查網路連線或瀏覽器安全原則）');
    resetWorker(`WASM 編譯器 Worker 發生錯誤並已重設：${detail}`);
  };

  worker = instance;
  return instance;
}

export interface WasmCompileOptions {
  code: string;
  fqbn: string;
  onProgress?: (message: string) => void;
}

/**
 * Compile an Arduino sketch in-browser using WebAssembly avr-gcc running in a lazy Web Worker.
 * Concurrent calls are serialized so the cached virtual core state stays consistent.
 */
export function compileWithWasm(options: WasmCompileOptions): Promise<ArduinoJobResult> {
  const run = async (): Promise<ArduinoJobResult> => {
    if (!options.code.trim()) {
      return {
        success: false,
        output: '沒有可編譯的程式碼。',
        errors: [],
        durationMs: 0,
        backend: 'wasm',
      };
    }

    await waitForToolchainDownload((percent) =>
      options.onProgress?.(`正在下載 WebAssembly avr-gcc 工具鏈 ${percent}%…`),
    );

    const activeWorker = ensureWorker();
    const id = nextRequestId;
    nextRequestId += 1;

    return new Promise<ArduinoJobResult>((resolve) => {
      pending.set(id, { resolve, onProgress: options.onProgress });
      const request: WasmCompileRequest = {
        id,
        type: 'compile',
        toolchainUrl: resolveToolchainUrl(),
        code: options.code,
        fqbn: options.fqbn,
        libraries: BUNDLED_LIBRARY_FILES,
      };
      activeWorker.postMessage(request);
    });
  };

  const resultPromise = queueTail.then(run, run);
  queueTail = resultPromise.then(
    () => undefined,
    () => undefined,
  );
  return resultPromise;
}

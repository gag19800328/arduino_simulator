import { parseIntelHex } from '../webSerial/intelHex';
import { getWasmBoardConfig, NANO_EIGHT_ANALOG_PINS_H } from './boardConfigs';
import {
  cleanWasmCompileLog,
  formatFlashSizeSummary,
  parseCompileErrors,
  preprocessInoSketch,
} from './inoPreprocessor';
import { decompressIfGzip, readUstar } from './ustar';
import type { ArduinoJobResult } from '../arduinoCli';

export interface WasmCompileRequest {
  id: number;
  type: 'compile';
  toolchainUrl: string;
  code: string;
  fqbn: string;
  libraries: ReadonlyArray<readonly [string, string]>;
}

export type WasmWorkerResponse =
  | { id: number; type: 'progress'; message: string }
  | { id: number; type: 'result'; result: ArduinoJobResult };

interface WorkerGlobalLike {
  onmessage: ((event: MessageEvent<WasmCompileRequest>) => void) | null;
  postMessage(message: WasmWorkerResponse): void;
}

interface UpstreamToolEntry {
  factory: (moduleArg?: Record<string, unknown>) => unknown;
  module: WebAssembly.Module;
}

interface UpstreamToolchain {
  run: unknown;
}

interface UpstreamBuildResult {
  ok: boolean;
  hex?: string;
  log: string;
  libraries: string[];
}

interface UpstreamRuntime {
  createToolchain: (opts: {
    tools: Record<string, UpstreamToolEntry>;
    install: Map<string, Uint8Array>;
  }) => UpstreamToolchain;
  PREFIX: string;
  TOOLS: string[];
  buildSketch: (
    toolchain: UpstreamToolchain,
    opts: {
      sketch: string;
      arduino: Map<string, Uint8Array>;
      libraries: Map<string, Uint8Array>;
      board: { mcu: string; fCpu: string; board: string; variant: string };
      cache: Map<string, Uint8Array>;
    },
  ) => UpstreamBuildResult;
  ARDUINO_ROOT: string;
  readTar: (tar: Uint8Array, root?: string) => Map<string, Uint8Array>;
  tools: Record<string, UpstreamToolEntry>;
  install328Bytes: Uint8Array;
  arduino328Bytes: Uint8Array;
  install2560Bytes: Uint8Array | null;
  arduino2560Bytes: Uint8Array | null;
  install328: Map<string, Uint8Array>;
  arduino328: Map<string, Uint8Array>;
  toolchain328: UpstreamToolchain;
  arduino2560: Map<string, Uint8Array> | null;
  toolchain2560: UpstreamToolchain | null;
}

const workerSelf = self as unknown as WorkerGlobalLike;
const encoder = new TextEncoder();
const coreCache = new Map<string, Uint8Array>();

let initPromise: Promise<UpstreamRuntime> | null = null;
let initializedUrl: string | null = null;

async function importModuleFromBytes(bytes: Uint8Array): Promise<Record<string, unknown>> {
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'text/javascript' });
  const url = URL.createObjectURL(blob);
  try {
    return (await import(/* @vite-ignore */ url)) as Record<string, unknown>;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function fetchWithProgress(
  url: string,
  onProgress: (message: string) => void,
): Promise<Uint8Array> {
  const res = await fetch(url).catch(() => {
    throw new Error('編譯器尚未下載完成，請連上網路後再試一次。');
  });
  if (!res.ok) {
    throw new Error(`無法下載 WASM 工具鏈（HTTP ${res.status}）：${url}`);
  }

  const contentLength = Number(res.headers.get('content-length') || 0);
  if (!res.body || typeof res.body.getReader !== 'function') {
    onProgress('正在下載 WebAssembly avr-gcc 工具鏈…');
    return new Uint8Array(await res.arrayBuffer());
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  let lastPercent = -1;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.length > 0) {
      chunks.push(value);
      received += value.length;
      if (contentLength > 0) {
        const pct = Math.min(100, Math.round((received / contentLength) * 100));
        if (pct !== lastPercent) {
          lastPercent = pct;
          const gotMb = (received / (1024 * 1024)).toFixed(1);
          const totalMb = (contentLength / (1024 * 1024)).toFixed(1);
          onProgress(`正在下載 WebAssembly avr-gcc 工具鏈 ${pct}% (${gotMb} / ${totalMb} MB)…`);
        }
      } else {
        const gotMb = (received / (1024 * 1024)).toFixed(1);
        onProgress(`正在下載 WebAssembly avr-gcc 工具鏈 (${gotMb} MB)…`);
      }
    }
  }

  const out = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function initRuntime(
  toolchainUrl: string,
  onProgress: (message: string) => void,
): Promise<UpstreamRuntime> {
  const downloaded = await fetchWithProgress(toolchainUrl, onProgress);

  onProgress('正在解壓縮 WebAssembly 工具鏈…');
  const outerTarBytes = await decompressIfGzip(downloaded);
  const outerFiles = readUstar(outerTarBytes);

  let prefix = '';
  for (const path of outerFiles.keys()) {
    if (path.endsWith('runtime/toolchain.mjs')) {
      prefix = path.slice(0, -'runtime/toolchain.mjs'.length);
      break;
    }
  }

  const getFile = (rel: string): Uint8Array => {
    const found = outerFiles.get(`${prefix}${rel}`);
    if (!found) throw new Error(`工具鏈壓縮檔缺少必要檔案：${rel}`);
    return found;
  };

  const getOptionalFile = (rel: string): Uint8Array | null => {
    const found = outerFiles.get(`${prefix}${rel}`);
    return found ? found.slice() : null;
  };

  const tarMod = await importModuleFromBytes(getFile('runtime/tar.mjs'));
  const toolchainMod = await importModuleFromBytes(getFile('runtime/toolchain.mjs'));
  const arduinoMod = await importModuleFromBytes(getFile('runtime/arduino.mjs'));

  const readTar = tarMod.readTar as UpstreamRuntime['readTar'];
  const createToolchain = toolchainMod.createToolchain as UpstreamRuntime['createToolchain'];
  const PREFIX = toolchainMod.PREFIX as string;
  const TOOLS = toolchainMod.TOOLS as string[];
  const buildSketch = arduinoMod.buildSketch as UpstreamRuntime['buildSketch'];
  const ARDUINO_ROOT = arduinoMod.ARDUINO_ROOT as string;

  const tools: Record<string, UpstreamToolEntry> = {};
  for (let i = 0; i < TOOLS.length; i += 1) {
    const name = TOOLS[i];
    onProgress(`正在初始化編譯工具 (${i + 1}/${TOOLS.length})：${name}…`);
    const jsBytes = getFile(`tools/${name}.mjs`);
    const wasmBytes = getFile(`tools/${name}.wasm`).slice();
    const mod = await importModuleFromBytes(jsBytes);
    const factory = mod.default as UpstreamToolEntry['factory'];
    const module = await WebAssembly.compile(wasmBytes as Uint8Array<ArrayBuffer>);
    tools[name] = { factory, module };
  }

  // Copy kept tarballs so the large outer tar buffer can be garbage-collected immediately.
  const install328Bytes = getFile('install.tar').slice();
  const arduino328Bytes = getFile('arduino.tar').slice();
  const install2560Bytes = getOptionalFile('install-atmega2560.tar');
  const arduino2560Bytes = getOptionalFile('arduino-atmega2560.tar');

  onProgress('正在準備 Arduino AVR 核心…');
  const install328 = readTar(install328Bytes, PREFIX);
  const arduino328 = readTar(arduino328Bytes, ARDUINO_ROOT);
  arduino328.set(
    `${ARDUINO_ROOT}/variants/eightanaloginputs/pins_arduino.h`,
    encoder.encode(NANO_EIGHT_ANALOG_PINS_H),
  );
  const toolchain328 = createToolchain({ tools, install: install328 });

  return {
    createToolchain,
    PREFIX,
    TOOLS,
    buildSketch,
    ARDUINO_ROOT,
    readTar,
    tools,
    install328Bytes,
    arduino328Bytes,
    install2560Bytes,
    arduino2560Bytes,
    install328,
    arduino328,
    toolchain328,
    arduino2560: null,
    toolchain2560: null,
  };
}

function ensureInitialized(
  toolchainUrl: string,
  onProgress: (message: string) => void,
): Promise<UpstreamRuntime> {
  if (initPromise && initializedUrl === toolchainUrl) {
    return initPromise;
  }
  initializedUrl = toolchainUrl;
  initPromise = initRuntime(toolchainUrl, onProgress).catch((err) => {
    initPromise = null;
    initializedUrl = null;
    throw err;
  });
  return initPromise;
}

function getBoardContext(
  rt: UpstreamRuntime,
  needsMegaTar: boolean,
): { toolchain: UpstreamToolchain; arduino: Map<string, Uint8Array> } {
  if (!needsMegaTar) {
    return { toolchain: rt.toolchain328, arduino: rt.arduino328 };
  }
  if (!rt.install2560Bytes || !rt.arduino2560Bytes) {
    throw new Error('目前的 WASM 工具鏈壓縮檔未包含 ATmega2560 (Mega 2560) 核心資料。');
  }
  if (!rt.toolchain2560 || !rt.arduino2560) {
    const install2560 = rt.readTar(rt.install2560Bytes, rt.PREFIX);
    const mergedInstall = new Map<string, Uint8Array>([...rt.install328, ...install2560]);
    rt.toolchain2560 = rt.createToolchain({ tools: rt.tools, install: mergedInstall });
    const ard2560 = rt.readTar(rt.arduino2560Bytes, rt.ARDUINO_ROOT);
    rt.arduino2560 = new Map<string, Uint8Array>([...rt.arduino328, ...ard2560]);
  }
  return { toolchain: rt.toolchain2560, arduino: rt.arduino2560 };
}

workerSelf.onmessage = async (event: MessageEvent<WasmCompileRequest>) => {
  const req = event.data;
  if (!req || req.type !== 'compile') return;

  const startedAt = Date.now();
  const postProgress = (message: string) => {
    workerSelf.postMessage({ id: req.id, type: 'progress', message });
  };

  const boardCfg = getWasmBoardConfig(req.fqbn);
  if (!boardCfg) {
    workerSelf.postMessage({
      id: req.id,
      type: 'result',
      result: {
        success: false,
        output: `瀏覽器 WASM 編譯器尚未支援此開發板（${req.fqbn}），請改用本機 Arduino CLI 編譯。`,
        errors: [],
        durationMs: Date.now() - startedAt,
        backend: 'wasm',
      },
    });
    return;
  }

  try {
    const rt = await ensureInitialized(req.toolchainUrl, postProgress);
    const { toolchain, arduino } = getBoardContext(rt, boardCfg.needsMegaTar);

    postProgress(`正在使用 WASM avr-gcc 編譯（${boardCfg.label}）…`);
    const preprocessed = preprocessInoSketch(req.code);
    const libraries = new Map<string, Uint8Array>();
    for (const [virtualPath, content] of req.libraries) {
      libraries.set(virtualPath, encoder.encode(content));
    }

    const res = rt.buildSketch(toolchain, {
      sketch: preprocessed,
      arduino,
      libraries,
      board: {
        mcu: boardCfg.mcu,
        fCpu: boardCfg.fCpu,
        board: boardCfg.board,
        variant: boardCfg.variant,
      },
      cache: coreCache,
    });

    const durationMs = Date.now() - startedAt;
    const cleanedLog = cleanWasmCompileLog(res.log);
    const errors = parseCompileErrors(cleanedLog);

    if (!res.ok || !res.hex) {
      workerSelf.postMessage({
        id: req.id,
        type: 'result',
        result: {
          success: false,
          output: cleanedLog || 'WASM 編譯失敗（沒有輸出訊息）。',
          errors,
          durationMs,
          backend: 'wasm',
        },
      });
      return;
    }

    const parsedHex = parseIntelHex(res.hex, boardCfg.pageSize);
    const sizeSummary = formatFlashSizeSummary(parsedHex.totalDataBytes, boardCfg.maxFlashBytes);
    const libsNote = res.libraries.length > 0 ? `使用程式庫：${res.libraries.join(', ')}\n` : '';
    const notice =
      '工具鏈：repath-sim/avr-toolchain-wasm v1.1.0（avr-gcc 7.3.0 / Arduino AVR core 1.8.6，GPL-3.0）';
    const output = [cleanedLog, `${libsNote}${sizeSummary}\n${notice}`]
      .filter(Boolean)
      .join('\n\n');

    workerSelf.postMessage({
      id: req.id,
      type: 'result',
      result: {
        success: true,
        output,
        errors,
        sizeSummary,
        durationMs,
        hex: res.hex,
        backend: 'wasm',
      },
    });
  } catch (err) {
    workerSelf.postMessage({
      id: req.id,
      type: 'result',
      result: {
        success: false,
        output: `WASM 編譯器錯誤：${err instanceof Error ? err.message : String(err)}`,
        errors: [],
        durationMs: Date.now() - startedAt,
        backend: 'wasm',
      },
    });
  }
};

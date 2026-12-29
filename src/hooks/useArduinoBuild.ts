import { useCallback, useEffect, useState } from 'react';
import {
  ARDUINO_BOARDS,
  getArduinoStatus,
  listArduinoPorts,
  runArduinoJob,
  type ArduinoCliStatus,
  type ArduinoJobResult,
  type ArduinoPort,
} from '../services/arduinoCli';
import { getWasmBoardConfig } from '../services/avrWasm/boardConfigs';
import { compileWithWasm, isWasmToolchainReady } from '../services/avrWasm/avrWasmCompiler';
import { uploadHexViaWebSerial } from '../services/webSerial/webSerialUploader';
import {
  formatWebSerialPortLabel,
  getWebSerial,
  isWebSerialSupported,
  type WebSerialPort,
} from '../services/webSerial/webSerialTypes';

const STORAGE_FQBN = 'arduino_scratch_fqbn_v1';
const STORAGE_PORT = 'arduino_scratch_port_v1';
const STORAGE_BACKEND = 'arduino_scratch_backend_v1';

export type BuildAction = 'compile' | 'upload';
export type BuildBackend = 'cli' | 'wasm';
export type BackendPreference = 'auto' | 'cli' | 'wasm';

export interface BuildRun {
  action: BuildAction;
  running: boolean;
  startedAt: number;
  code: string;
  progressText?: string;
  result?: ArduinoJobResult;
}

export interface UseArduinoBuildOptions {
  beforeWebSerialUpload?: () => Promise<boolean>;
}

function readStorage(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

function readBackendPreference(): BackendPreference {
  const saved = readStorage(STORAGE_BACKEND, 'auto');
  if (saved === 'cli' || saved === 'wasm' || saved === 'auto') return saved;
  return 'auto';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function useArduinoBuild(code: string, options?: UseArduinoBuildOptions) {
  const [status, setStatus] = useState<ArduinoCliStatus | null>(null);
  const [ports, setPorts] = useState<ArduinoPort[]>([]);
  const [portsLoading, setPortsLoading] = useState(false);
  const [fqbn, setFqbnState] = useState(() => readStorage(STORAGE_FQBN, ARDUINO_BOARDS[0].fqbn));
  const [port, setPortState] = useState(() => readStorage(STORAGE_PORT, ''));
  const [backendPreference, setBackendPreferenceState] =
    useState<BackendPreference>(readBackendPreference);
  const [wasmReady, setWasmReady] = useState<boolean>(() => isWasmToolchainReady());
  const [webSerialPorts, setWebSerialPorts] = useState<WebSerialPort[]>([]);
  const [selectedWebPortIndex, setSelectedWebPortIndex] = useState<number>(-1);
  const [run, setRun] = useState<BuildRun | null>(null);

  const webSerialSupported = isWebSerialSupported();
  const cliReady = !!status?.available && status.cores.length > 0;
  const activeBackend: BuildBackend =
    backendPreference === 'wasm' || (backendPreference === 'auto' && status !== null && !cliReady)
      ? 'wasm'
      : 'cli';

  const selectedWebPort =
    selectedWebPortIndex >= 0 && selectedWebPortIndex < webSerialPorts.length
      ? webSerialPorts[selectedWebPortIndex]
      : null;

  const setFqbn = useCallback((value: string) => {
    setFqbnState(value);
    writeStorage(STORAGE_FQBN, value);
  }, []);

  const setPort = useCallback((value: string) => {
    setPortState(value);
    writeStorage(STORAGE_PORT, value);
  }, []);

  const setBackendPreference = useCallback((value: BackendPreference) => {
    setBackendPreferenceState(value);
    writeStorage(STORAGE_BACKEND, value);
  }, []);

  const refreshPorts = useCallback(async () => {
    setPortsLoading(true);
    try {
      const { ports: found } = await listArduinoPorts();
      setPorts(found);
      setPortState((current) => {
        if (found.some((p) => p.address === current)) return current;
        const next = found[0]?.address ?? '';
        writeStorage(STORAGE_PORT, next);
        return next;
      });
      // 偵測到已知開發板時自動切換 FQBN
      const known = found.find((p) => p.fqbn && ARDUINO_BOARDS.some((b) => b.fqbn === p.fqbn));
      if (known?.fqbn && found.length === 1) {
        setFqbn(known.fqbn);
      }
    } catch {
      setPorts([]);
    } finally {
      setPortsLoading(false);
    }
  }, [setFqbn]);

  // Probe local Arduino CLI status on startup
  useEffect(() => {
    let cancelled = false;
    getArduinoStatus().then((s) => {
      if (cancelled) return;
      setStatus(s);
      if (s.available && s.cores.length > 0) {
        void refreshPorts();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [refreshPorts]);

  // Track already-authorized Web Serial ports and USB hot-plug events
  useEffect(() => {
    const serialApi = getWebSerial();
    if (!serialApi) return;
    let cancelled = false;

    const syncWebPorts = async () => {
      try {
        const list = await serialApi.getPorts();
        if (cancelled) return;
        setWebSerialPorts(list);
        setSelectedWebPortIndex((prev) => {
          if (list.length === 0) return -1;
          if (prev >= 0 && prev < list.length) return prev;
          return 0;
        });
      } catch {
        // ignore
      }
    };

    void syncWebPorts();
    const onChange = () => {
      void syncWebPorts();
    };
    serialApi.addEventListener('connect', onChange);
    serialApi.addEventListener('disconnect', onChange);
    return () => {
      cancelled = true;
      serialApi.removeEventListener('connect', onChange);
      serialApi.removeEventListener('disconnect', onChange);
    };
  }, []);

  const requestWebSerialPort = useCallback(async (): Promise<WebSerialPort | null> => {
    const serialApi = getWebSerial();
    if (!serialApi) return null;
    try {
      // Must be invoked before any async await to preserve user gesture activation.
      const chosen = await serialApi.requestPort();
      setWebSerialPorts((prev) => {
        const existingIdx = prev.indexOf(chosen);
        if (existingIdx >= 0) {
          setSelectedWebPortIndex(existingIdx);
          return prev;
        }
        const next = [...prev, chosen];
        setSelectedWebPortIndex(next.length - 1);
        return next;
      });
      return chosen;
    } catch (err) {
      // User dismissed the device chooser dialog
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        return null;
      }
      return null;
    }
  }, []);

  const execute = useCallback(
    async (action: BuildAction) => {
      if (run?.running) return;
      const snapshot = code;

      if (activeBackend === 'wasm') {
        const boardCfg = getWasmBoardConfig(fqbn);
        if (!boardCfg) {
          setRun({
            action,
            running: false,
            startedAt: Date.now(),
            code: snapshot,
            result: {
              success: false,
              output: `瀏覽器 WASM 編譯器尚未支援此開發板（${fqbn}），請改用本機 Arduino CLI。`,
              errors: [],
              durationMs: 0,
              backend: 'wasm',
            },
          });
          return;
        }

        let targetPort: WebSerialPort | null = null;
        if (action === 'upload') {
          if (!webSerialSupported) {
            setRun({
              action,
              running: false,
              startedAt: Date.now(),
              code: snapshot,
              result: {
                success: false,
                output: '此瀏覽器不支援 Web Serial API，請使用桌面版 Chrome 或 Edge 進行線上燒錄。',
                errors: [],
                durationMs: 0,
                backend: 'wasm',
              },
            });
            return;
          }
          // Preserve user activation by prompting for a USB device BEFORE any compile await.
          targetPort = selectedWebPort ?? (await requestWebSerialPort());
          if (!targetPort) {
            return;
          }
        }

        const startedAt = Date.now();
        setRun({
          action,
          running: true,
          startedAt,
          code: snapshot,
          progressText: '準備啟動 WebAssembly avr-gcc 編譯器…',
        });

        let compileResult: ArduinoJobResult;
        try {
          compileResult = await compileWithWasm({
            code: snapshot,
            fqbn,
            onProgress: (message) => {
              setRun((prev) => (prev && prev.running ? { ...prev, progressText: message } : prev));
            },
          });
          setWasmReady(isWasmToolchainReady());
        } catch (err) {
          compileResult = {
            success: false,
            output: `WASM 編譯失敗：${err instanceof Error ? err.message : String(err)}`,
            errors: [],
            durationMs: Date.now() - startedAt,
            backend: 'wasm',
          };
        }

        if (!compileResult.success || action === 'compile' || !compileResult.hex || !targetPort) {
          setRun({
            action,
            running: false,
            startedAt,
            code: snapshot,
            result: {
              ...compileResult,
              durationMs: Date.now() - startedAt,
              backend: 'wasm',
            },
          });
          return;
        }

        // Upload compiled HEX via Web Serial
        const uploadLogs: string[] = [];
        try {
          if (options?.beforeWebSerialUpload) {
            const released = await options.beforeWebSerialUpload();
            if (released) {
              uploadLogs.push('[提示] 上傳前已自動斷開 Web Serial 序列埠監控連線。');
              await sleep(150);
            }
          }

          await uploadHexViaWebSerial({
            port: targetPort,
            hex: compileResult.hex,
            board: boardCfg,
            verify: true,
            onLog: (line) => uploadLogs.push(line),
            onProgress: (_pct, message) => {
              setRun((prev) => (prev && prev.running ? { ...prev, progressText: message } : prev));
            },
          });

          const portIdx = webSerialPorts.indexOf(targetPort);
          const portLabel = formatWebSerialPortLabel(targetPort, portIdx >= 0 ? portIdx : 0);
          uploadLogs.push(`已成功燒錄至 ${portLabel}。`);

          setRun({
            action,
            running: false,
            startedAt,
            code: snapshot,
            result: {
              ...compileResult,
              success: true,
              output: [compileResult.output, uploadLogs.join('\n')].filter(Boolean).join('\n\n'),
              durationMs: Date.now() - startedAt,
              backend: 'wasm',
            },
          });
        } catch (err) {
          const uploadErr = err instanceof Error ? err.message : String(err);
          uploadLogs.push(`上傳失敗：${uploadErr}`);
          setRun({
            action,
            running: false,
            startedAt,
            code: snapshot,
            result: {
              ...compileResult,
              success: false,
              output: [compileResult.output, uploadLogs.join('\n')].filter(Boolean).join('\n\n'),
              durationMs: Date.now() - startedAt,
              backend: 'wasm',
            },
          });
        }
        return;
      }

      // Local Arduino CLI backend
      const startedAt = Date.now();
      setRun({
        action,
        running: true,
        startedAt,
        code: snapshot,
        progressText:
          action === 'upload'
            ? '正在使用 Arduino CLI 編譯並上傳…'
            : '正在使用 Arduino CLI 編譯程式碼…',
      });
      let result: ArduinoJobResult;
      try {
        result = await runArduinoJob(action, {
          code: snapshot,
          fqbn,
          port: action === 'upload' ? port : undefined,
        });
        result = { ...result, backend: 'cli' };
      } catch (err) {
        result = {
          success: false,
          output: `無法執行：${err instanceof Error ? err.message : String(err)}`,
          errors: [],
          durationMs: 0,
          backend: 'cli',
        };
      }
      setRun({ action, running: false, startedAt: Date.now(), code: snapshot, result });
    },
    [
      activeBackend,
      code,
      fqbn,
      options,
      port,
      requestWebSerialPort,
      run?.running,
      selectedWebPort,
      webSerialPorts,
      webSerialSupported,
    ],
  );

  const clearRun = useCallback(() => setRun(null), []);

  // 只有在程式碼未變動時，才在程式碼面板標示錯誤行
  const errorLines =
    run?.result && !run.running && run.code === code
      ? new Map(run.result.errors.map((e) => [e.line, e.message]))
      : new Map<number, string>();

  return {
    status,
    cliReady,
    activeBackend,
    backendPreference,
    setBackendPreference,
    wasmReady,
    ports,
    portsLoading,
    fqbn,
    setFqbn,
    port,
    setPort,
    refreshPorts,
    webSerialSupported,
    webSerialPorts,
    selectedWebPortIndex,
    setSelectedWebPortIndex,
    selectedWebPort,
    requestWebSerialPort,
    run,
    verify: () => execute('compile'),
    upload: () => execute('upload'),
    clearRun,
    errorLines,
  };
}

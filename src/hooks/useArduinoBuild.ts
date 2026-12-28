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

const STORAGE_FQBN = 'arduino_scratch_fqbn_v1';
const STORAGE_PORT = 'arduino_scratch_port_v1';

export type BuildAction = 'compile' | 'upload';

export interface BuildRun {
  action: BuildAction;
  running: boolean;
  startedAt: number;
  code: string;
  result?: ArduinoJobResult;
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

export function useArduinoBuild(code: string) {
  const [status, setStatus] = useState<ArduinoCliStatus | null>(null);
  const [ports, setPorts] = useState<ArduinoPort[]>([]);
  const [portsLoading, setPortsLoading] = useState(false);
  const [fqbn, setFqbnState] = useState(() => readStorage(STORAGE_FQBN, ARDUINO_BOARDS[0].fqbn));
  const [port, setPortState] = useState(() => readStorage(STORAGE_PORT, ''));
  const [run, setRun] = useState<BuildRun | null>(null);

  const setFqbn = useCallback((value: string) => {
    setFqbnState(value);
    writeStorage(STORAGE_FQBN, value);
  }, []);

  const setPort = useCallback((value: string) => {
    setPortState(value);
    writeStorage(STORAGE_PORT, value);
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

  useEffect(() => {
    let cancelled = false;
    getArduinoStatus().then((s) => {
      if (cancelled) return;
      setStatus(s);
      if (s.available) {
        void refreshPorts();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [refreshPorts]);

  const execute = useCallback(
    async (action: BuildAction) => {
      if (run?.running) return;
      const snapshot = code;
      setRun({ action, running: true, startedAt: Date.now(), code: snapshot });
      let result: ArduinoJobResult;
      try {
        result = await runArduinoJob(action, {
          code: snapshot,
          fqbn,
          port: action === 'upload' ? port : undefined,
        });
      } catch (err) {
        result = {
          success: false,
          output: `無法執行：${err instanceof Error ? err.message : String(err)}`,
          errors: [],
          durationMs: 0,
        };
      }
      setRun({ action, running: false, startedAt: Date.now(), code: snapshot, result });
    },
    [code, fqbn, port, run?.running],
  );

  const clearRun = useCallback(() => setRun(null), []);

  // 只有在程式碼未變動時，才在程式碼面板標示錯誤行
  const errorLines =
    run?.result && !run.running && run.code === code
      ? new Map(run.result.errors.map((e) => [e.line, e.message]))
      : new Map<number, string>();

  return {
    status,
    ports,
    portsLoading,
    fqbn,
    setFqbn,
    port,
    setPort,
    refreshPorts,
    run,
    verify: () => execute('compile'),
    upload: () => execute('upload'),
    clearRun,
    errorLines,
  };
}

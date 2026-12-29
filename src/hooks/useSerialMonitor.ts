import { useCallback, useEffect, useRef, useState } from 'react';
import {
  connectSerialPort,
  disconnectSerialPort,
  sendSerialData,
  SERIAL_LINE_ENDINGS,
  subscribeSerialStream,
  type SerialLineEnding,
  type SerialStatus,
} from '../services/arduinoCli';
import {
  formatWebSerialPortLabel,
  type WebSerialPort,
} from '../services/webSerial/webSerialTypes';
import {
  appendSerialChunk,
  formatAllSerialLines,
  type SerialLine,
} from '../utils/serialFormat';

const STORAGE_BAUD = 'arduino_scratch_serial_baud_v1';
const STORAGE_LINE_ENDING = 'arduino_scratch_serial_eol_v1';
const STORAGE_AUTOSCROLL = 'arduino_scratch_serial_autoscroll_v1';
const STORAGE_TIMESTAMP = 'arduino_scratch_serial_timestamp_v1';

export interface UseSerialMonitorOptions {
  backend: 'cli' | 'wasm';
  webSerialPort: WebSerialPort | null;
  onRequestWebSerialPort?: () => Promise<WebSerialPort | null>;
}

function readBool(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === 'true';
  } catch {
    return fallback;
  }
}

function readNum(key: string, fallback: number): number {
  try {
    const v = Number(localStorage.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : fallback;
  } catch {
    return fallback;
  }
}

function readLineEnding(): SerialLineEnding {
  try {
    const v = localStorage.getItem(STORAGE_LINE_ENDING);
    if (v === 'none' || v === 'nl' || v === 'cr' || v === 'both') return v;
  } catch {
    // ignore
  }
  return 'nl';
}

export function useSerialMonitor(
  selectedPort: string,
  cliAvailable: boolean,
  options?: UseSerialMonitorOptions,
) {
  const backend = options?.backend ?? 'cli';
  const webSerialPort = options?.webSerialPort ?? null;
  const onRequestWebSerialPort = options?.onRequestWebSerialPort;

  const [baudRate, setBaudRateState] = useState<number>(() => readNum(STORAGE_BAUD, 9600));
  const [lineEnding, setLineEndingState] = useState<SerialLineEnding>(readLineEnding);
  const [autoScroll, setAutoScrollState] = useState<boolean>(() => readBool(STORAGE_AUTOSCROLL, true));
  const [showTimestamp, setShowTimestampState] = useState<boolean>(() => readBool(STORAGE_TIMESTAMP, true));
  const [status, setStatus] = useState<SerialStatus>({
    connected: false,
    port: '',
    baudRate: 9600,
    message: '',
  });
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<SerialLine[]>([]);

  const nextIdRef = useRef(1);
  const activeWebPortRef = useRef<WebSerialPort | null>(null);
  const activeWebReaderRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const activeWebWriterRef = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(null);
  const webReadLoopPromiseRef = useRef<Promise<void> | null>(null);
  const webClosingRef = useRef(false);
  const encoderRef = useRef(new TextEncoder());

  const closeWebSerialSession = useCallback(async (reason = '已斷開 Web Serial 連線') => {
    const port = activeWebPortRef.current;
    if (!port && !activeWebReaderRef.current && !activeWebWriterRef.current) {
      return false;
    }

    webClosingRef.current = true;
    const reader = activeWebReaderRef.current;
    activeWebReaderRef.current = null;
    if (reader) {
      try {
        await reader.cancel();
      } catch {
        // ignore cancel errors
      }
      if (webReadLoopPromiseRef.current) {
        try {
          await webReadLoopPromiseRef.current;
        } catch {
          // ignore
        }
      }
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
    }
    webReadLoopPromiseRef.current = null;

    const writer = activeWebWriterRef.current;
    activeWebWriterRef.current = null;
    if (writer) {
      try {
        writer.releaseLock();
      } catch {
        // ignore
      }
    }

    activeWebPortRef.current = null;
    if (port) {
      try {
        await port.close();
      } catch {
        // ignore close errors
      }
    }

    setStatus((prev) => ({
      connected: false,
      port: '',
      baudRate: prev.baudRate,
      message: reason,
    }));
    webClosingRef.current = false;
    return true;
  }, []);

  const openWebSerialSession = useCallback(
    async (port: WebSerialPort, targetBaud: number) => {
      await closeWebSerialSession('重新連線前已斷開舊連線');
      webClosingRef.current = false;

      await port.open({ baudRate: targetBaud });
      activeWebPortRef.current = port;
      activeWebWriterRef.current = port.writable ? port.writable.getWriter() : null;
      const label = formatWebSerialPortLabel(port, 0);

      setStatus({
        connected: true,
        port: label,
        baudRate: targetBaud,
        message: `已透過 Web Serial 連接 ${label}（${targetBaud} 鮑率）`,
      });

      if (port.readable) {
        const reader = port.readable.getReader();
        activeWebReaderRef.current = reader;
        const decoder = new TextDecoder('utf-8', { fatal: false });

        webReadLoopPromiseRef.current = (async () => {
          try {
            while (!webClosingRef.current) {
              const { value, done } = await reader.read();
              if (done) break;
              if (value && value.length > 0) {
                const text = decoder.decode(value, { stream: true });
                if (text) {
                  setLines((prev) => appendSerialChunk(prev, text, Date.now(), nextIdRef));
                }
              }
            }
            const flushed = decoder.decode();
            if (flushed) {
              setLines((prev) => appendSerialChunk(prev, flushed, Date.now(), nextIdRef));
            }
          } catch (err) {
            if (!webClosingRef.current) {
              const msg = err instanceof Error ? err.message : String(err);
              setError(`Web Serial 讀取錯誤：${msg}`);
            }
          } finally {
            if (!webClosingRef.current && activeWebPortRef.current === port) {
              void closeWebSerialSession('USB 序列埠已中斷連線');
            }
          }
        })();
      }
    },
    [closeWebSerialSession],
  );

  // Subscribe to SSE stream only in local CLI mode
  useEffect(() => {
    if (backend !== 'cli' || !cliAvailable) return;
    const unsubscribe = subscribeSerialStream({
      onStatus: (nextStatus) => {
        setStatus(nextStatus);
        if (!nextStatus.connected && nextStatus.message && nextStatus.message.includes('錯誤')) {
          setError(nextStatus.message);
        }
      },
      onData: (chunk) => {
        setLines((prev) => appendSerialChunk(prev, chunk.text, chunk.ts, nextIdRef));
      },
    });
    return unsubscribe;
  }, [backend, cliAvailable]);

  // Clean up Web Serial session when switching back to CLI mode
  useEffect(() => {
    if (backend === 'cli' && activeWebPortRef.current) {
      void closeWebSerialSession('已切換至本機 CLI 模式，Web Serial 已斷開');
    }
  }, [backend, closeWebSerialSession]);

  // Clean up Web Serial session on unmount
  useEffect(() => {
    return () => {
      if (activeWebPortRef.current) {
        void closeWebSerialSession();
      }
    };
  }, [closeWebSerialSession]);

  const setBaudRate = useCallback(
    async (nextBaud: number) => {
      setBaudRateState(nextBaud);
      try {
        localStorage.setItem(STORAGE_BAUD, String(nextBaud));
      } catch {
        // ignore
      }

      if (backend === 'wasm') {
        const activePort = activeWebPortRef.current;
        if (activePort && status.connected) {
          setConnecting(true);
          setError(null);
          try {
            await openWebSerialSession(activePort, nextBaud);
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          } finally {
            setConnecting(false);
          }
        }
        return;
      }

      // 若目前已連接，切換鮑率時自動以新鮑率重連
      if (status.connected && (status.port || selectedPort)) {
        setConnecting(true);
        setError(null);
        try {
          const res = await connectSerialPort(status.port || selectedPort, nextBaud);
          if (!res.ok) setError(res.error || '重新連接失敗');
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setConnecting(false);
        }
      }
    },
    [backend, openWebSerialSession, selectedPort, status.connected, status.port],
  );

  const setLineEnding = useCallback((eol: SerialLineEnding) => {
    setLineEndingState(eol);
    try {
      localStorage.setItem(STORAGE_LINE_ENDING, eol);
    } catch {
      // ignore
    }
  }, []);

  const toggleAutoScroll = useCallback(() => {
    setAutoScrollState((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_AUTOSCROLL, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const toggleShowTimestamp = useCallback(() => {
    setShowTimestampState((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_TIMESTAMP, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const connect = useCallback(async () => {
    if (backend === 'wasm') {
      // Call requestPort before any other await to preserve user gesture activation.
      const port = webSerialPort ?? (onRequestWebSerialPort ? await onRequestWebSerialPort() : null);
      if (!port) {
        return;
      }
      setConnecting(true);
      setError(null);
      try {
        await openWebSerialSession(port, baudRate);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(`無法連接 Web Serial：${msg}`);
      } finally {
        setConnecting(false);
      }
      return;
    }

    if (!selectedPort) {
      setError('請先在上方選擇要連接的 COM Port。');
      return;
    }
    setConnecting(true);
    setError(null);
    try {
      const res = await connectSerialPort(selectedPort, baudRate);
      if (!res.ok) {
        setError(res.error || '連接序列埠失敗');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  }, [backend, baudRate, onRequestWebSerialPort, openWebSerialSession, selectedPort, webSerialPort]);

  const disconnect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      if (backend === 'wasm') {
        await closeWebSerialSession('已斷開 Web Serial 連線');
      } else {
        await disconnectSerialPort();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  }, [backend, closeWebSerialSession]);

  const ensureDisconnectedForUpload = useCallback(async (): Promise<boolean> => {
    if (!activeWebPortRef.current) return false;
    return closeWebSerialSession('上傳前已自動斷開 Web Serial 連線');
  }, [closeWebSerialSession]);

  const send = useCallback(
    async (text: string) => {
      if (!status.connected) return false;
      const suffix = SERIAL_LINE_ENDINGS.find((e) => e.id === lineEnding)?.suffix ?? '';
      setError(null);
      if (backend === 'wasm') {
        const writer = activeWebWriterRef.current;
        if (!writer) {
          setError('Web Serial 無法寫入（writable stream 不存在）');
          return false;
        }
        try {
          await writer.write(encoderRef.current.encode(text + suffix));
          return true;
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
          return false;
        }
      }
      try {
        const res = await sendSerialData(text + suffix);
        if (!res.ok) {
          setError(res.error || '傳送訊息失敗');
          return false;
        }
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return false;
      }
    },
    [backend, lineEnding, status.connected],
  );

  const clear = useCallback(() => {
    setLines([]);
    setError(null);
  }, []);

  const getCopyText = useCallback(
    () => formatAllSerialLines(lines, showTimestamp),
    [lines, showTimestamp],
  );

  return {
    baudRate,
    setBaudRate,
    lineEnding,
    setLineEnding,
    autoScroll,
    toggleAutoScroll,
    showTimestamp,
    toggleShowTimestamp,
    status,
    connecting,
    error,
    lines,
    connect,
    disconnect,
    ensureDisconnectedForUpload,
    send,
    clear,
    getCopyText,
  };
}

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
  appendSerialChunk,
  formatAllSerialLines,
  type SerialLine,
} from '../utils/serialFormat';

const STORAGE_BAUD = 'arduino_scratch_serial_baud_v1';
const STORAGE_LINE_ENDING = 'arduino_scratch_serial_eol_v1';
const STORAGE_AUTOSCROLL = 'arduino_scratch_serial_autoscroll_v1';
const STORAGE_TIMESTAMP = 'arduino_scratch_serial_timestamp_v1';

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

export function useSerialMonitor(selectedPort: string, cliAvailable: boolean) {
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

  useEffect(() => {
    if (!cliAvailable) return;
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
  }, [cliAvailable]);

  const setBaudRate = useCallback(
    async (nextBaud: number) => {
      setBaudRateState(nextBaud);
      try {
        localStorage.setItem(STORAGE_BAUD, String(nextBaud));
      } catch {
        // ignore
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
    [selectedPort, status.connected, status.port],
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
  }, [baudRate, selectedPort]);

  const disconnect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      await disconnectSerialPort();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  }, []);

  const send = useCallback(
    async (text: string) => {
      if (!status.connected) return false;
      const suffix = SERIAL_LINE_ENDINGS.find((e) => e.id === lineEnding)?.suffix ?? '';
      setError(null);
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
    [lineEnding, status.connected],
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
    send,
    clear,
    getCopyText,
  };
}

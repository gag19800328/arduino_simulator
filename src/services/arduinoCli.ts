import { IS_STANDALONE } from '../edition';

/**
 * 前端呼叫本機 Arduino CLI 服務（/api/arduino/*）的用戶端。
 * 線上靜態部署（無後端）時，status() 會回傳 available=false，改用瀏覽器 WASM 編譯與 Web Serial。
 */

export interface ArduinoBoardOption {
  label: string;
  fqbn: string;
}

export const ARDUINO_BOARDS: ArduinoBoardOption[] = [
  { label: 'Arduino Uno', fqbn: 'arduino:avr:uno' },
  { label: 'Arduino Nano / 5016B 教具板', fqbn: 'arduino:avr:nano:cpu=atmega328' },
  { label: 'Arduino Nano / 5016B（舊版 Bootloader）', fqbn: 'arduino:avr:nano:cpu=atmega328old' },
  { label: 'Arduino Mega 2560', fqbn: 'arduino:avr:mega:cpu=atmega2560' },
  { label: 'Arduino Leonardo', fqbn: 'arduino:avr:leonardo' },
];

export const SERIAL_BAUD_RATES = [
  300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 74880, 115200, 230400, 250000,
] as const;

export type SerialLineEnding = 'none' | 'nl' | 'cr' | 'both';

export const SERIAL_LINE_ENDINGS: Array<{ id: SerialLineEnding; label: string; suffix: string }> = [
  { id: 'none', label: '沒有斷行字元', suffix: '' },
  { id: 'nl', label: '換行 (NL)', suffix: '\n' },
  { id: 'cr', label: '歸位 (CR)', suffix: '\r' },
  { id: 'both', label: 'CR + NL', suffix: '\r\n' },
];

export interface SerialStatus {
  connected: boolean;
  port: string;
  baudRate: number;
  message: string;
}

export interface SerialChunkEvent {
  text: string;
  ts: number;
}

export interface ArduinoCliStatus {
  available: boolean;
  version?: string;
  cores: { id: string; version: string }[];
  message?: string;
}

export interface ArduinoPort {
  address: string;
  label: string;
  protocolLabel: string;
  boardName?: string;
  fqbn?: string;
}

export interface ArduinoCompileError {
  line: number;
  column: number;
  message: string;
}

export interface ArduinoJobResult {
  success: boolean;
  output: string;
  errors: ArduinoCompileError[];
  sizeSummary?: string;
  durationMs: number;
  hex?: string;
  backend?: 'cli' | 'wasm';
}

const ONLINE_MESSAGE =
  '線上版使用瀏覽器內建編譯器驗證，並透過 Web Serial 上傳（需 Chrome 或 Edge）。';

const API_BASE = './api/arduino';

async function fetchJson<T>(input: string, init?: RequestInit): Promise<T> {
  const res = await fetch(input, init);
  const type = res.headers.get('content-type') || '';
  if (!type.includes('application/json')) {
    throw new Error('此環境沒有提供 Arduino 編譯服務');
  }
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export async function getArduinoStatus(): Promise<ArduinoCliStatus> {
  try {
    return await fetchJson<ArduinoCliStatus>(`${API_BASE}/status`);
  } catch (err) {
    return {
      available: false,
      cores: [],
      message:
        !IS_STANDALONE || (err instanceof Error && err.message.includes('沒有提供'))
          ? ONLINE_MESSAGE
          : `無法連線到 Arduino CLI 服務：${err instanceof Error ? err.message : err}`,
    };
  }
}

export async function listArduinoPorts(): Promise<{ ports: ArduinoPort[]; message?: string }> {
  return fetchJson(`${API_BASE}/ports`);
}

export async function runArduinoJob(
  action: 'compile' | 'upload',
  payload: { code: string; fqbn: string; port?: string },
): Promise<ArduinoJobResult> {
  return fetchJson<ArduinoJobResult>(`${API_BASE}/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function connectSerialPort(
  port: string,
  baudRate: number,
): Promise<{ ok: boolean; status?: SerialStatus; error?: string }> {
  return fetchJson(`${API_BASE}/serial/connect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ port, baudRate }),
  });
}

export async function disconnectSerialPort(): Promise<{ ok: boolean; status?: SerialStatus }> {
  return fetchJson(`${API_BASE}/serial/disconnect`, {
    method: 'POST',
  });
}

export async function sendSerialData(data: string): Promise<{ ok: boolean; error?: string }> {
  return fetchJson(`${API_BASE}/serial/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data }),
  });
}

export function subscribeSerialStream(handlers: {
  onStatus: (status: SerialStatus) => void;
  onData: (chunk: SerialChunkEvent) => void;
}): () => void {
  const es = new EventSource(`${API_BASE}/serial/stream`);
  es.addEventListener('status', (ev) => {
    try {
      handlers.onStatus(JSON.parse((ev as MessageEvent<string>).data) as SerialStatus);
    } catch {
      // ignore malformed event
    }
  });
  es.addEventListener('data', (ev) => {
    try {
      handlers.onData(JSON.parse((ev as MessageEvent<string>).data) as SerialChunkEvent);
    } catch {
      // ignore malformed event
    }
  });
  return () => {
    es.close();
  };
}

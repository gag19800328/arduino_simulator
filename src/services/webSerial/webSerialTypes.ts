export interface WebSerialPortInfo {
  usbVendorId?: number;
  usbProductId?: number;
}

export interface WebSerialOpenOptions {
  baudRate: number;
  dataBits?: 7 | 8;
  stopBits?: 1 | 2;
  parity?: 'none' | 'even' | 'odd';
  bufferSize?: number;
  flowControl?: 'none' | 'hardware';
}

export interface WebSerialSignals {
  dataTerminalReady?: boolean;
  requestToSend?: boolean;
  break?: boolean;
}

export interface WebSerialPort {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  getInfo(): WebSerialPortInfo;
  open(options: WebSerialOpenOptions): Promise<void>;
  close(): Promise<void>;
  setSignals?(signals: WebSerialSignals): Promise<void>;
}

export interface WebSerialPortFilter {
  usbVendorId?: number;
  usbProductId?: number;
}

export interface WebSerialApi {
  getPorts(): Promise<WebSerialPort[]>;
  requestPort(options?: { filters?: WebSerialPortFilter[] }): Promise<WebSerialPort>;
  addEventListener(type: 'connect' | 'disconnect', listener: EventListenerOrEventListenerObject): void;
  removeEventListener(type: 'connect' | 'disconnect', listener: EventListenerOrEventListenerObject): void;
}

/**
 * Minimal async byte-stream contract shared by STK500v1, STK500v2,
 * the real BufferedSerialTransport, and mock unit tests.
 */
export interface SerialByteStream {
  write(data: Uint8Array): Promise<void>;
  readExact(count: number, timeoutMs: number): Promise<Uint8Array>;
  drain(quietMs?: number): Promise<void>;
  setSignals?(signals: WebSerialSignals): Promise<void>;
}

export function getWebSerial(): WebSerialApi | null {
  if (typeof navigator === 'undefined') return null;
  const candidate = (navigator as unknown as { serial?: WebSerialApi }).serial;
  if (!candidate || typeof candidate.requestPort !== 'function' || typeof candidate.getPorts !== 'function') {
    return null;
  }
  return candidate;
}

export function isWebSerialSupported(): boolean {
  return getWebSerial() !== null;
}

const KNOWN_USB_VENDORS: Record<number, string> = {
  0x2341: 'Arduino',
  0x2a03: 'Arduino',
  0x1a86: 'CH340',
  0x0403: 'FTDI',
  0x10c4: 'CP210x',
};

const KNOWN_USB_PRODUCTS: Record<string, string> = {
  '2341:0043': 'Arduino Uno',
  '2341:0001': 'Arduino Uno',
  '2341:0042': 'Arduino Mega 2560',
  '2341:0010': 'Arduino Mega 2560',
  '2a03:0043': 'Arduino Uno',
  '2a03:0042': 'Arduino Mega 2560',
  '1a86:7523': 'CH340 USB-Serial',
  '1a86:5523': 'CH341 USB-Serial',
  '0403:6001': 'FT232R USB-Serial',
  '10c4:ea60': 'CP210x USB-Serial',
};

function toHex4(val: number): string {
  return val.toString(16).toUpperCase().padStart(4, '0');
}

export function formatWebSerialPortLabel(port: WebSerialPort, index: number): string {
  const info = port.getInfo?.() ?? {};
  if (typeof info.usbVendorId === 'number' && typeof info.usbProductId === 'number') {
    const vid = info.usbVendorId.toString(16).padStart(4, '0');
    const pid = info.usbProductId.toString(16).padStart(4, '0');
    const exact = KNOWN_USB_PRODUCTS[`${vid}:${pid}`];
    if (exact) return `${exact} (${toHex4(info.usbVendorId)}:${toHex4(info.usbProductId)})`;
    const vendor = KNOWN_USB_VENDORS[info.usbVendorId];
    if (vendor) return `${vendor} (${toHex4(info.usbVendorId)}:${toHex4(info.usbProductId)})`;
    return `USB 裝置 ${toHex4(info.usbVendorId)}:${toHex4(info.usbProductId)}`;
  }
  return `USB 序列埠 #${index + 1}`;
}

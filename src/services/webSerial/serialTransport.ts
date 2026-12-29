import type { SerialByteStream, WebSerialPort, WebSerialSignals } from './webSerialTypes';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Buffered async byte transport over an already-opened WebSerialPort.
 * Supports exact-length reads with timeout, silent-window drain, DTR/RTS reset pulse,
 * and deterministic lock release on close.
 */
export class BufferedSerialTransport implements SerialByteStream {
  private readonly port: WebSerialPort;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private readonly queue: Uint8Array[] = [];
  private queuedLength = 0;
  private closed = false;
  private readError: Error | null = null;
  private pumpPromise: Promise<void> | null = null;
  private waiters: Array<() => void> = [];

  constructor(port: WebSerialPort) {
    this.port = port;
    if (port.readable) {
      this.reader = port.readable.getReader();
      this.pumpPromise = this.startPump();
    }
    if (port.writable) {
      this.writer = port.writable.getWriter();
    }
  }

  private notifyWaiters(): void {
    const list = this.waiters;
    this.waiters = [];
    for (const wake of list) wake();
  }

  private async startPump(): Promise<void> {
    const reader = this.reader;
    if (!reader) return;
    try {
      while (!this.closed) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value && value.length > 0) {
          this.queue.push(value.slice());
          this.queuedLength += value.length;
          this.notifyWaiters();
        }
      }
    } catch (err) {
      if (!this.closed) {
        this.readError = err instanceof Error ? err : new Error(String(err));
      }
    } finally {
      this.notifyWaiters();
    }
  }

  private waitForData(timeoutMs: number): Promise<void> {
    if (this.queuedLength > 0 || this.readError || this.closed) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const wake = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== wake);
        reject(new Error(`序列埠讀取逾時（${timeoutMs} ms）`));
      }, timeoutMs);
      this.waiters.push(wake);
    });
  }

  private dequeueBytes(out: Uint8Array, writeOffset: number, count: number): number {
    let copied = 0;
    while (copied < count && this.queue.length > 0) {
      const head = this.queue[0];
      const take = Math.min(head.length, count - copied);
      out.set(head.subarray(0, take), writeOffset + copied);
      copied += take;
      this.queuedLength -= take;
      if (take === head.length) {
        this.queue.shift();
      } else {
        this.queue[0] = head.subarray(take);
      }
    }
    return copied;
  }

  async write(data: Uint8Array): Promise<void> {
    if (!this.writer) {
      throw new Error('序列埠無法寫入（writable stream 不存在）');
    }
    await this.writer.write(data);
  }

  async readExact(count: number, timeoutMs: number): Promise<Uint8Array> {
    const out = new Uint8Array(count);
    let offset = 0;
    const deadline = Date.now() + timeoutMs;

    while (offset < count) {
      if (this.queuedLength > 0) {
        offset += this.dequeueBytes(out, offset, count - offset);
        continue;
      }
      if (this.readError) {
        throw this.readError;
      }
      if (this.closed) {
        throw new Error('序列埠已關閉');
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`序列埠讀取逾時（需要 ${count} bytes，僅收到 ${offset} bytes）`);
      }
      await this.waitForData(remaining);
    }

    return out;
  }

  async drain(quietMs = 80): Promise<void> {
    this.queue.length = 0;
    this.queuedLength = 0;
    const endAt = Date.now() + Math.max(quietMs, 10);
    while (Date.now() < endAt && !this.closed && !this.readError) {
      const slice = Math.min(25, Math.max(1, endAt - Date.now()));
      await sleep(slice);
      if (this.queuedLength > 0) {
        this.queue.length = 0;
        this.queuedLength = 0;
      }
    }
  }

  async setSignals(signals: WebSerialSignals): Promise<void> {
    if (typeof this.port.setSignals === 'function') {
      try {
        await this.port.setSignals(signals);
      } catch {
        // Ignore adapters that do not support DTR/RTS signaling
      }
    }
  }

  async pulseReset(lowMs = 250, highMs = 50): Promise<void> {
    await this.setSignals({ dataTerminalReady: false, requestToSend: false });
    await sleep(lowMs);
    await this.setSignals({ dataTerminalReady: true, requestToSend: true });
    await sleep(highMs);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.notifyWaiters();

    const reader = this.reader;
    this.reader = null;
    if (reader) {
      try {
        await reader.cancel();
      } catch {
        // ignore cancel errors during close
      }
      if (this.pumpPromise) {
        try {
          await this.pumpPromise;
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

    const writer = this.writer;
    this.writer = null;
    if (writer) {
      try {
        writer.releaseLock();
      } catch {
        // ignore
      }
    }

    try {
      await this.port.close();
    } catch {
      // ignore close errors if already disconnected
    }
  }
}

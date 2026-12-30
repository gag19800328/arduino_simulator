// @ts-expect-error - Node built-in used by Vitest runner (no @types/node in project)
import { execFileSync } from 'node:child_process';
// @ts-expect-error - Node built-in used by Vitest runner (no @types/node in project)
import fs from 'node:fs';
// @ts-expect-error - Node built-in used by Vitest runner (no @types/node in project)
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { getWasmBoardConfig, NANO_EIGHT_ANALOG_PINS_H } from '../services/avrWasm/boardConfigs';
import {
  cleanWasmCompileLog,
  formatFlashSizeSummary,
  parseCompileErrors,
  preprocessInoSketch,
} from '../services/avrWasm/inoPreprocessor';
import { decompressIfGzip, readUstar } from '../services/avrWasm/ustar';
import { parseIntelHex } from '../services/webSerial/intelHex';
import { flashStk500v1 } from '../services/webSerial/stk500v1';
import { flashStk500v2 } from '../services/webSerial/stk500v2';
import type { SerialByteStream } from '../services/webSerial/webSerialTypes';

declare const process: { cwd(): string; execPath: string };

function makeHexRecord(addr16: number, type: number, data: number[]): string {
  const bytes = [data.length, (addr16 >>> 8) & 0xff, addr16 & 0xff, type, ...data];
  const sum = bytes.reduce((acc, b) => acc + b, 0);
  const checksum = (-sum) & 0xff;
  return `:${[...bytes, checksum].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('')}`;
}

class MockStk500v1Stream implements SerialByteStream {
  private rxQueue: number[] = [];
  private address = 0;
  private syncCount = 0;
  readonly flash: Uint8Array;
  readonly signature: [number, number, number];
  private readonly noisySyncAttempts: number;
  private readonly corruptVerifyAddr: number | null;
  /** Sync replies held back until a later sync, like a bootloader still starting up. */
  private readonly lateSyncReplies: number;
  private readonly lateReplies: number[] = [];
  /** Times a leftover sync reply shows up only after READ_SIGN was sent. */
  private staleBeforeSignature: number;
  leftProgMode = false;

  constructor(opts: {
    flashSize?: number;
    signature?: [number, number, number];
    noisySyncAttempts?: number;
    lateSyncReplies?: number;
    staleBeforeSignature?: number;
    corruptVerifyAddr?: number | null;
  } = {}) {
    this.flash = new Uint8Array(opts.flashSize ?? 1024).fill(0xff);
    this.signature = opts.signature ?? [0x1e, 0x95, 0x0f];
    this.noisySyncAttempts = opts.noisySyncAttempts ?? 0;
    this.lateSyncReplies = opts.lateSyncReplies ?? 0;
    this.staleBeforeSignature = opts.staleBeforeSignature ?? 0;
    this.corruptVerifyAddr = opts.corruptVerifyAddr ?? null;
  }

  private push(...bytes: number[]) {
    this.rxQueue.push(...bytes);
  }

  async write(data: Uint8Array): Promise<void> {
    const cmd = data[0];
    if (cmd === 0x30) {
      this.syncCount += 1;
      if (this.syncCount <= this.lateSyncReplies) {
        this.lateReplies.push(0x14, 0x10);
        return;
      }
      this.push(...this.lateReplies.splice(0));
      if (this.syncCount <= this.noisySyncAttempts) {
        this.push(0xaa, 0xbb);
        return;
      }
      this.push(0x14, 0x10);
      return;
    }
    if (cmd === 0x75) {
      if (this.staleBeforeSignature > 0) {
        this.staleBeforeSignature -= 1;
        this.push(0x14, 0x10);
      }
      this.push(0x14, this.signature[0], this.signature[1], this.signature[2], 0x10);
      return;
    }
    if (cmd === 0x50) {
      this.push(0x14, 0x10);
      return;
    }
    if (cmd === 0x51) {
      this.leftProgMode = true;
      this.push(0x14, 0x10);
      return;
    }
    if (cmd === 0x55) {
      const wordAddr = data[1] | (data[2] << 8);
      this.address = wordAddr << 1;
      this.push(0x14, 0x10);
      return;
    }
    if (cmd === 0x64) {
      const len = (data[1] << 8) | data[2];
      const page = data.subarray(4, 4 + len);
      this.flash.set(page, this.address);
      this.push(0x14, 0x10);
      return;
    }
    if (cmd === 0x74) {
      const len = (data[1] << 8) | data[2];
      const slice = Array.from(this.flash.subarray(this.address, this.address + len));
      if (
        this.corruptVerifyAddr !== null &&
        this.corruptVerifyAddr >= this.address &&
        this.corruptVerifyAddr < this.address + len
      ) {
        slice[this.corruptVerifyAddr - this.address] ^= 0xff;
      }
      this.push(0x14, ...slice, 0x10);
      return;
    }
    throw new Error(`Unexpected STK500v1 cmd: 0x${cmd.toString(16)}`);
  }

  async readExact(count: number, _timeoutMs: number): Promise<Uint8Array> {
    if (this.rxQueue.length < count) {
      throw new Error(`Mock v1 underflow: wanted ${count}, got ${this.rxQueue.length}`);
    }
    return Uint8Array.from(this.rxQueue.splice(0, count));
  }

  async drain(): Promise<void> {
    this.rxQueue.length = 0;
  }
}

class MockStk500v2Stream implements SerialByteStream {
  private rxQueue: number[] = [];
  private address = 0;
  private eraseAddress = 0;
  private signOnCount = 0;
  readonly flash: Uint8Array;
  readonly writtenOffsets: number[] = [];
  private readonly pageSize = 256;
  private readonly signature: [number, number, number];
  private readonly corruptChecksumOnce: boolean;
  private readonly corruptVerifyAddr: number | null;
  private checksumCorrupted = false;
  leftProgMode = false;

  constructor(opts: {
    flashSize?: number;
    signature?: [number, number, number];
    corruptChecksumOnce?: boolean;
    corruptVerifyAddr?: number | null;
  } = {}) {
    this.flash = new Uint8Array(opts.flashSize ?? 2048).fill(0xff);
    this.signature = opts.signature ?? [0x1e, 0x98, 0x01];
    this.corruptChecksumOnce = opts.corruptChecksumOnce ?? false;
    this.corruptVerifyAddr = opts.corruptVerifyAddr ?? null;
  }

  private pushFrame(seq: number, body: number[]) {
    const frame = [0x1b, seq & 0xff, (body.length >>> 8) & 0xff, body.length & 0xff, 0x0e, ...body];
    let cs = 0;
    for (const b of frame) cs ^= b;
    if (this.corruptChecksumOnce && !this.checksumCorrupted) {
      cs ^= 0x01;
      this.checksumCorrupted = true;
    }
    this.rxQueue.push(...frame, cs & 0xff);
  }

  async write(data: Uint8Array): Promise<void> {
    expect(data[0]).toBe(0x1b);
    const seq = data[1];
    const len = (data[2] << 8) | data[3];
    expect(data[4]).toBe(0x0e);
    let cs = 0;
    for (let i = 0; i < data.length - 1; i += 1) cs ^= data[i];
    expect(data[data.length - 1]).toBe(cs & 0xff);

    const body = data.subarray(5, 5 + len);
    const cmd = body[0];

    if (cmd === 0x01) {
      this.signOnCount += 1;
      this.pushFrame(seq, [0x01, 0x00, 8, ...Array.from(new TextEncoder().encode('AVRISP_2'))]);
      return;
    }
    if (cmd === 0x10) {
      this.pushFrame(seq, [0x10, 0x00]);
      return;
    }
    if (cmd === 0x11) {
      this.leftProgMode = true;
      this.pushFrame(seq, [0x11, 0x00]);
      return;
    }
    if (cmd === 0x1d) {
      const idx = body[6];
      this.pushFrame(seq, [0x1d, 0x00, 0x00, 0x30, 0x00, this.signature[idx], 0x00]);
      return;
    }
    if (cmd === 0x06) {
      const wordAddr =
        (((body[1] & 0x7f) << 24) | (body[2] << 16) | (body[3] << 8) | body[4]) >>> 0;
      this.address = wordAddr << 1;
      this.pushFrame(seq, [0x06, 0x00]);
      return;
    }
    if (cmd === 0x13) {
      const pageLen = (body[1] << 8) | body[2];
      // Simulate Mega 2560 stk500boot.c sequential eraseAddress
      this.flash.fill(0xff, this.eraseAddress, this.eraseAddress + this.pageSize);
      this.eraseAddress += this.pageSize;
      this.writtenOffsets.push(this.address);
      this.flash.set(body.subarray(10, 10 + pageLen), this.address);
      this.address += pageLen;
      this.pushFrame(seq, [0x13, 0x00]);
      return;
    }
    if (cmd === 0x14) {
      const readLen = (body[1] << 8) | body[2];
      const slice = Array.from(this.flash.subarray(this.address, this.address + readLen));
      if (
        this.corruptVerifyAddr !== null &&
        this.corruptVerifyAddr >= this.address &&
        this.corruptVerifyAddr < this.address + readLen
      ) {
        slice[this.corruptVerifyAddr - this.address] ^= 0x5a;
      }
      this.address += readLen;
      this.pushFrame(seq, [0x14, 0x00, ...slice, 0x00]);
      return;
    }
    throw new Error(`Unexpected STK500v2 cmd: 0x${cmd.toString(16)}`);
  }

  async readExact(count: number, _timeoutMs: number): Promise<Uint8Array> {
    if (this.rxQueue.length < count) {
      throw new Error(`Mock v2 underflow: wanted ${count}, got ${this.rxQueue.length}`);
    }
    return Uint8Array.from(this.rxQueue.splice(0, count));
  }

  async drain(): Promise<void> {
    this.rxQueue.length = 0;
  }

  getSignOnAttempts(): number {
    return this.signOnCount;
  }
}

describe('boardConfigs', () => {
  it('resolves supported boards and returns null for Leonardo', () => {
    expect(getWasmBoardConfig('arduino:avr:uno')?.protocol).toBe('stk500v1');
    expect(getWasmBoardConfig('arduino:avr:nano:cpu=atmega328')?.baudRate).toBe(115200);
    expect(getWasmBoardConfig('arduino:avr:nano:cpu=atmega328')?.variant).toBe('eightanaloginputs');
    expect(getWasmBoardConfig('arduino:avr:nano:cpu=atmega328old')?.baudRate).toBe(57600);
    const mega = getWasmBoardConfig('arduino:avr:mega:cpu=atmega2560');
    expect(mega?.protocol).toBe('stk500v2');
    expect(mega?.needsMegaTar).toBe(true);
    expect(mega?.pageSize).toBe(256);
    expect(getWasmBoardConfig('arduino:avr:leonardo')).toBeNull();
  });
});

describe('inoPreprocessor', () => {
  it('adds #include <Arduino.h>, generates forward prototypes, and emits #line 1', () => {
    const code = [
      '// int fakeComment() {',
      '/* float fakeBlock(int x) { */',
      '#define FOO int fakeMacro(void) {',
      'const char* s = "int fakeStr() {";',
      'class MyCls { public: void m() {} };',
      'void MyCls::outOfLine() {}',
      'void setup() {',
      '  int a = helper(3);',
      '  if (a > 0) {',
      '    Serial.println(a);',
      '  }',
      '}',
      'void loop() {}',
      'int helper(int x) {',
      '  return x + 1;',
      '}',
    ].join('\n');

    const out = preprocessInoSketch(code);
    const [preamble] = out.split('#line 1 "sketch.ino"\n');
    expect(preamble.startsWith('#include <Arduino.h>\n')).toBe(true);
    expect(preamble).toContain('int helper(int x);');
    expect(preamble).not.toContain('setup();');
    expect(preamble).not.toContain('loop();');
    expect(preamble).not.toContain('fakeComment');
    expect(preamble).not.toContain('fakeBlock');
    expect(preamble).not.toContain('fakeMacro');
    expect(preamble).not.toContain('fakeStr');
    expect(preamble).not.toContain('outOfLine');
    expect(out).toContain('#line 1 "sketch.ino"\n');
    expect(out).toContain(code);
  });

  it('does not duplicate #include <Arduino.h> when already present', () => {
    const code = '#include <Arduino.h>\nvoid setup() {}\nvoid loop() {}\n';
    const out = preprocessInoSketch(code);
    const matches = out.match(/#include <Arduino\.h>/g) ?? [];
    expect(matches.length).toBe(1);
    expect(out.startsWith('#line 1 "sketch.ino"\n')).toBe(true);
  });

  it('parses compiler errors and formats size summary', () => {
    const rawLog = '\x1b[31m/build/sketch/sketch.ino:12:5: error: \'foo\' was not declared\r\n';
    const cleaned = cleanWasmCompileLog(rawLog);
    expect(cleaned).toBe("sketch.ino:12:5: error: 'foo' was not declared");
    expect(parseCompileErrors(cleaned)).toEqual([
      { line: 12, column: 5, message: "'foo' was not declared" },
    ]);
    expect(formatFlashSizeSummary(16128, 32256)).toBe(
      '草稿碼使用 16128 bytes (50%) 的程式儲存空間。上限為 32256 bytes。',
    );
  });
});

describe('parseIntelHex', () => {
  it('parses standard, extended segment (02), and extended linear (04) records with 0xFF padding', () => {
    const hex = [
      makeHexRecord(0x0000, 0x00, [0x01, 0x02, 0x03, 0x04]),
      makeHexRecord(0x0000, 0x02, [0x00, 0x10]), // base = 0x100
      makeHexRecord(0x0002, 0x00, [0xaa, 0xbb]), // abs = 0x102
      makeHexRecord(0x0000, 0x04, [0x00, 0x00]), // base = 0x00000
      makeHexRecord(0x0008, 0x00, [0x55]), // abs = 0x0008
      makeHexRecord(0x0000, 0x01, []),
    ].join('\n');

    const parsed = parseIntelHex(hex, 128);
    expect(parsed.totalDataBytes).toBe(7);
    expect(parsed.maxAddress).toBe(0x104);
    expect(parsed.pageCount).toBe(3);
    expect(parsed.image.length).toBe(384);
    expect(Array.from(parsed.image.subarray(0, 4))).toEqual([0x01, 0x02, 0x03, 0x04]);
    expect(parsed.image[4]).toBe(0xff);
    expect(parsed.image[8]).toBe(0x55);
    expect(Array.from(parsed.image.subarray(0x102, 0x104))).toEqual([0xaa, 0xbb]);
    expect(parsed.image[0x104]).toBe(0xff);
  });

  it('rejects bad checksum and missing colon', () => {
    const badChecksum = ':020000000102FF';
    expect(() => parseIntelHex(badChecksum, 128)).toThrow(/校驗碼/);
    expect(() => parseIntelHex('020000000102FB', 128)).toThrow(/冒號/);
  });
});

describe('flashStk500v1', () => {
  it('syncs past noisy boot bytes, writes pages, verifies, and leaves progmode', async () => {
    const image = new Uint8Array(256).fill(0xff);
    image[0] = 0x0c;
    image[1] = 0x94;
    image[130] = 0x42;

    const stream = new MockStk500v1Stream({ noisySyncAttempts: 2 });
    await flashStk500v1(stream, image, {
      pageSize: 128,
      expectedSignature: [0x1e, 0x95, 0x0f],
      verify: true,
    });

    expect(stream.leftProgMode).toBe(true);
    expect(stream.flash.subarray(0, 256)).toEqual(image);
  });

  it.each([
    ['replies to earlier syncs arrive late', { lateSyncReplies: 2 }],
    ['a leftover sync reply arrives after the signature request', { staleBeforeSignature: 1 }],
  ])('flashes correctly when %s', async (_name, opts) => {
    const image = new Uint8Array(256).fill(0x5a);
    const stream = new MockStk500v1Stream(opts);
    await flashStk500v1(stream, image, { pageSize: 128, expectedSignature: [0x1e, 0x95, 0x0f] });
    expect(stream.flash.subarray(0, 256)).toEqual(image);
    expect(stream.leftProgMode).toBe(true);
  });

  it('gives up with the received bytes when the signature reply never lines up', async () => {
    const stream = new MockStk500v1Stream({ staleBeforeSignature: 99 });
    await expect(
      flashStk500v1(stream, new Uint8Array(128), { pageSize: 128, expectedSignature: [0x1e, 0x95, 0x0f] }),
    ).rejects.toThrow(/讀取晶片簽名失敗.*0x14, 0x10, 0x14/);
  });

  it('rejects mismatched signature and mismatched readback', async () => {
    const image = new Uint8Array(128).fill(0xab);

    const wrongSig = new MockStk500v1Stream({ signature: [0x1e, 0x98, 0x01] });
    await expect(
      flashStk500v1(wrongSig, image, {
        pageSize: 128,
        expectedSignature: [0x1e, 0x95, 0x0f],
      }),
    ).rejects.toThrow(/晶片簽名不符/);

    const badVerify = new MockStk500v1Stream({ corruptVerifyAddr: 5 });
    await expect(
      flashStk500v1(badVerify, image, {
        pageSize: 128,
        expectedSignature: [0x1e, 0x95, 0x0f],
        verify: true,
      }),
    ).rejects.toThrow(/驗證失敗/);
    expect(badVerify.leftProgMode).toBe(true);
  });
});

describe('flashStk500v2', () => {
  it('signs on, writes contiguous 256-byte pages from 0, verifies, and leaves progmode', async () => {
    const image = new Uint8Array(768).fill(0xff);
    image[0] = 0x12;
    image[520] = 0x99;

    const stream = new MockStk500v2Stream();
    await flashStk500v2(stream, image, {
      pageSize: 256,
      expectedSignature: [0x1e, 0x98, 0x01],
      verify: true,
    });

    expect(stream.writtenOffsets).toEqual([0, 256, 512]);
    expect(stream.leftProgMode).toBe(true);
    expect(stream.flash.subarray(0, 768)).toEqual(image);
  });

  it('retries checksum errors on sign-on and catches verify mismatch', async () => {
    const image = new Uint8Array(256).fill(0x33);

    const checksumRetry = new MockStk500v2Stream({ corruptChecksumOnce: true });
    await flashStk500v2(checksumRetry, image, {
      pageSize: 256,
      expectedSignature: [0x1e, 0x98, 0x01],
      verify: true,
    });
    expect(checksumRetry.getSignOnAttempts()).toBe(2);

    const badVerify = new MockStk500v2Stream({ corruptVerifyAddr: 12 });
    await expect(
      flashStk500v2(badVerify, image, {
        pageSize: 256,
        expectedSignature: [0x1e, 0x98, 0x01],
        verify: true,
      }),
    ).rejects.toThrow(/驗證失敗/);
    expect(badVerify.leftProgMode).toBe(true);
  });
});

describe('decompressIfGzip and readUstar', () => {
  it('decompresses and reads the bundled WASM toolchain archive entries', async () => {
    const archivePath = path.join(process.cwd(), 'public', 'avr-wasm', 'avr-toolchain-wasm-1.1.0.tar.gz');
    const compressed = new Uint8Array(fs.readFileSync(archivePath));
    const tarBytes = await decompressIfGzip(compressed);
    const files = readUstar(tarBytes);

    let prefix = '';
    for (const p of files.keys()) {
      if (p.endsWith('runtime/toolchain.mjs')) {
        prefix = p.slice(0, -'runtime/toolchain.mjs'.length);
        break;
      }
    }

    expect(files.has(`${prefix}runtime/toolchain.mjs`)).toBe(true);
    expect(files.has(`${prefix}tools/cc1plus.wasm`)).toBe(true);
    expect(files.has(`${prefix}install.tar`)).toBe(true);
    expect(files.has(`${prefix}arduino.tar`)).toBe(true);
    expect(files.has(`${prefix}install-atmega2560.tar`)).toBe(true);
    expect(files.has(`${prefix}arduino-atmega2560.tar`)).toBe(true);
  }, 30_000);
});

interface RunnerCompileOutput {
  ok: boolean;
  hex?: string;
  log: string;
  libraries: string[];
}

describe('AVR WASM end-to-end compilation', () => {
  const uno = getWasmBoardConfig('arduino:avr:uno')!;
  const nano = getWasmBoardConfig('arduino:avr:nano:cpu=atmega328')!;
  let results: {
    unoBlink: RunnerCompileOutput;
    nano5016b: RunnerCompileOutput;
    unoError: RunnerCompileOutput;
  };

  beforeAll(() => {
    const repoRoot = process.cwd();
    const archivePath = path.join(repoRoot, 'public', 'avr-wasm', 'avr-toolchain-wasm-1.1.0.tar.gz');
    const libRoot = path.join(repoRoot, 'libraries', 'Board5016B');

    const payload = {
      archivePath,
      nanoPinsH: NANO_EIGHT_ANALOG_PINS_H,
      board5016Files: [
        ['/libraries/Board5016B/library.properties', fs.readFileSync(path.join(libRoot, 'library.properties'), 'utf8')],
        ['/libraries/Board5016B/src/Board5016B.h', fs.readFileSync(path.join(libRoot, 'src', 'Board5016B.h'), 'utf8')],
        ['/libraries/Board5016B/src/Board5016B.cpp', fs.readFileSync(path.join(libRoot, 'src', 'Board5016B.cpp'), 'utf8')],
      ],
      unoBoard: { mcu: uno.mcu, fCpu: uno.fCpu, board: uno.board, variant: uno.variant },
      nanoBoard: { mcu: nano.mcu, fCpu: nano.fCpu, board: nano.board, variant: nano.variant },
      sketches: {
        unoBlink: preprocessInoSketch(
          'void setup() {\n  pinMode(13, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(500);\n}\n',
        ),
        nano5016b: preprocessInoSketch(
          [
            '#include <Board5016B.h>',
            'Board5016B board5016B;',
            'void setup() {',
            '  board5016B.begin();',
            '  board5016B.motorRun(80);',
            '  board5016B.oledClear();',
            '  board5016B.oledPrint(1, "5016B");',
            '}',
            'void loop() {',
            '  delay(helperMs());',
            '}',
            'int helperMs() {',
            '  return 200;',
            '}',
          ].join('\n'),
        ),
        unoError: preprocessInoSketch(
          'void setup() {\n  pinMode(13, OUTPUT);\n  missingSymbol = 42;\n}\nvoid loop() {}\n',
        ),
      },
    };

    const runnerScript = `
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const payload = JSON.parse(fs.readFileSync(0, 'utf8'));
const gz = fs.readFileSync(payload.archivePath);
const tar = zlib.gunzipSync(gz);

function readUstar(bytes) {
  const files = new Map();
  const td = new TextDecoder();
  const txt = (buf, at, len) => {
    const end = buf.indexOf(0, at);
    return td.decode(buf.subarray(at, end === -1 || end > at + len ? at + len : end));
  };
  for (let off = 0; off + 512 <= bytes.length; ) {
    const h = bytes.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const name = txt(h, 0, 100);
    const size = parseInt(txt(h, 124, 12).trim() || '0', 8);
    const type = h[156] === 0 ? '0' : String.fromCharCode(h[156]);
    const prefix = txt(h, 345, 155);
    const rawPath = (prefix ? prefix + '/' + name : name).replace(/^\\.\\//, '');
    const body = off + 512;
    if (type === '0') files.set(rawPath, bytes.subarray(body, body + size));
    off = body + Math.ceil(size / 512) * 512;
  }
  return files;
}

const outerFiles = readUstar(tar);
let prefix = '';
for (const p of outerFiles.keys()) {
  if (p.endsWith('runtime/toolchain.mjs')) {
    prefix = p.slice(0, -'runtime/toolchain.mjs'.length);
    break;
  }
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'avr-wasm-test-'));
try {
  const writeTmp = (rel) => {
    const target = path.join(tmpDir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, outerFiles.get(prefix + rel));
    return target;
  };
  const tarMod = await import(pathToFileURL(writeTmp('runtime/tar.mjs')).href);
  const tcMod = await import(pathToFileURL(writeTmp('runtime/toolchain.mjs')).href);
  const ardMod = await import(pathToFileURL(writeTmp('runtime/arduino.mjs')).href);

  const tools = {};
  for (const name of tcMod.TOOLS) {
    const jsPath = writeTmp('tools/' + name + '.mjs');
    const wasmBytes = outerFiles.get(prefix + 'tools/' + name + '.wasm').slice();
    const mod = await import(pathToFileURL(jsPath).href);
    tools[name] = {
      factory: mod.default,
      module: await WebAssembly.compile(wasmBytes),
    };
  }

  const install328 = tarMod.readTar(outerFiles.get(prefix + 'install.tar').slice(), tcMod.PREFIX);
  const arduino328 = tarMod.readTar(outerFiles.get(prefix + 'arduino.tar').slice(), ardMod.ARDUINO_ROOT);
  const enc = new TextEncoder();
  arduino328.set(ardMod.ARDUINO_ROOT + '/variants/eightanaloginputs/pins_arduino.h', enc.encode(payload.nanoPinsH));

  const toolchain = tcMod.createToolchain({ tools, install: install328 });
  const libraries = new Map(payload.board5016Files.map(([p, content]) => [p, enc.encode(content)]));
  const cache = new Map();

  const unoBlink = ardMod.buildSketch(toolchain, { sketch: payload.sketches.unoBlink, arduino: arduino328, libraries, board: payload.unoBoard, cache });
  const nano5016b = ardMod.buildSketch(toolchain, { sketch: payload.sketches.nano5016b, arduino: arduino328, libraries, board: payload.nanoBoard, cache });
  const unoError = ardMod.buildSketch(toolchain, { sketch: payload.sketches.unoError, arduino: arduino328, libraries, board: payload.unoBoard, cache });

  process.stdout.write(JSON.stringify({ unoBlink, nano5016b, unoError }));
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
`;

    const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', runnerScript], {
      input: JSON.stringify(payload),
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
      timeout: 120_000,
    });
    results = JSON.parse(stdout);
  }, 120_000);

  it('compiles Blink sketch for Uno into valid Intel HEX', () => {
    const res = results.unoBlink;
    expect(res.ok).toBe(true);
    expect(res.hex).toBeTruthy();
    const parsed = parseIntelHex(res.hex!, uno.pageSize);
    expect(parsed.totalDataBytes).toBeGreaterThan(200);
    expect(parsed.totalDataBytes).toBeLessThanOrEqual(uno.maxFlashBytes);
  });

  it('compiles Board5016B sketch for Nano/5016B and links Board5016B, Servo, and Wire', () => {
    const res = results.nano5016b;
    expect(res.ok).toBe(true);
    expect(res.libraries).toEqual(['Board5016B', 'Servo', 'Wire']);
    const parsed = parseIntelHex(res.hex!, nano.pageSize);
    expect(parsed.totalDataBytes).toBeGreaterThan(1000);
    expect(parsed.totalDataBytes).toBeLessThanOrEqual(nano.maxFlashBytes);
  });

  it('reports exact line numbers on syntax/compile errors', () => {
    const res = results.unoError;
    expect(res.ok).toBe(false);
    const errors = parseCompileErrors(cleanWasmCompileLog(res.log));
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].line).toBe(3);
  });
});

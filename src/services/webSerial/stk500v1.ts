import type { SerialByteStream } from './webSerialTypes';

const STK_INSYNC = 0x14;
const STK_OK = 0x10;
const CRC_EOP = 0x20;

const STK_GET_SYNC = 0x30;
const STK_ENTER_PROGMODE = 0x50;
const STK_LEAVE_PROGMODE = 0x51;
const STK_LOAD_ADDRESS = 0x55;
const STK_PROG_PAGE = 0x64;
const STK_READ_PAGE = 0x74;
const STK_READ_SIGN = 0x75;
const MEMTYPE_FLASH = 0x46; // 'F'

export interface Stk500FlashOptions {
  pageSize: number;
  expectedSignature: [number, number, number];
  verify?: boolean;
  maxSyncAttempts?: number;
  onLog?: (line: string) => void;
  onProgress?: (percent: number, message: string) => void;
}

function formatSignature(sig: ArrayLike<number>): string {
  return `0x${[sig[0], sig[1], sig[2]].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

async function expectOk(stream: SerialByteStream, label: string, timeoutMs = 1500): Promise<void> {
  const resp = await stream.readExact(2, timeoutMs);
  if (resp[0] !== STK_INSYNC || resp[1] !== STK_OK) {
    throw new Error(
      `STK500v1 ${label} 失敗：預期 [0x14, 0x10]，收到 [0x${resp[0].toString(16)}, 0x${resp[1].toString(16)}]`,
    );
  }
}

async function loadAddress(stream: SerialByteStream, byteAddr: number): Promise<void> {
  const wordAddr = byteAddr >>> 1;
  await stream.write(new Uint8Array([STK_LOAD_ADDRESS, wordAddr & 0xff, (wordAddr >>> 8) & 0xff, CRC_EOP]));
  await expectOk(stream, 'LOAD_ADDRESS');
}

/**
 * One GET_SYNC exchange. Always drains afterwards, even on success: a bootloader that was still
 * starting up answers earlier syncs late, and those leftover replies would shift every later read.
 */
async function trySync(stream: SerialByteStream): Promise<boolean> {
  let ok = false;
  try {
    await stream.write(new Uint8Array([STK_GET_SYNC, CRC_EOP]));
    const resp = await stream.readExact(2, 250);
    ok = resp[0] === STK_INSYNC && resp[1] === STK_OK;
  } catch {
    // no complete reply yet; the caller retries
  }
  await stream.drain(60);
  return ok;
}

/** Reads the raw 5-byte signature reply, resynchronizing if stray bytes shifted it. */
async function readSignature(stream: SerialByteStream, attempts = 4): Promise<Uint8Array> {
  let detail = '';
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await stream.write(new Uint8Array([STK_READ_SIGN, CRC_EOP]));
      const resp = await stream.readExact(5, 500);
      if (resp[0] === STK_INSYNC && resp[4] === STK_OK) return resp;
      detail = `收到 [${Array.from(resp, (b) => `0x${b.toString(16).padStart(2, '0')}`).join(', ')}]`;
    } catch (err) {
      detail = err instanceof Error ? err.message : String(err);
    }
    await stream.drain(60);
    if (attempt < attempts) await trySync(stream);
  }
  throw new Error(`STK500v1 讀取晶片簽名失敗（${detail}）。請重新插拔 USB 後再試一次。`);
}

/**
 * Flash an AVR page-aligned image over STK500v1 (Arduino Uno, Nano, Nano Old Bootloader / 5016B).
 */
export async function flashStk500v1(
  stream: SerialByteStream,
  image: Uint8Array,
  options: Stk500FlashOptions,
): Promise<void> {
  const { pageSize, expectedSignature, verify = true, maxSyncAttempts = 10, onLog, onProgress } = options;

  let synced = false;
  for (let attempt = 1; attempt <= maxSyncAttempts && !synced; attempt += 1) {
    onProgress?.(5, `正在與 Bootloader 同步（${attempt}/${maxSyncAttempts}）…`);
    synced = await trySync(stream);
  }

  if (!synced) {
    throw new Error('stk500_getsync(): 無法與開發板 Bootloader 同步。請確認開發板型號（例如 Nano 舊版 Bootloader 為 57600 鮑率）與連接線。');
  }
  onLog?.('已與 STK500v1 Bootloader 同步。');

  const sigResp = await readSignature(stream);
  const actualSig: [number, number, number] = [sigResp[1], sigResp[2], sigResp[3]];
  if (
    actualSig[0] !== expectedSignature[0] ||
    actualSig[1] !== expectedSignature[1] ||
    actualSig[2] !== expectedSignature[2]
  ) {
    throw new Error(
      `晶片簽名不符：預期 ${formatSignature(expectedSignature)}，實際讀取 ${formatSignature(actualSig)}。`,
    );
  }
  onLog?.(`晶片簽名驗證成功：${formatSignature(actualSig)}`);

  await stream.write(new Uint8Array([STK_ENTER_PROGMODE, CRC_EOP]));
  await expectOk(stream, 'ENTER_PROGMODE');

  let enteredProgMode = true;
  const pageCount = Math.ceil(image.length / pageSize);

  try {
    for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
      const start = pageIndex * pageSize;
      const page = image.subarray(start, Math.min(start + pageSize, image.length));
      await loadAddress(stream, start);

      const cmd = new Uint8Array(page.length + 5);
      cmd[0] = STK_PROG_PAGE;
      cmd[1] = (page.length >>> 8) & 0xff;
      cmd[2] = page.length & 0xff;
      cmd[3] = MEMTYPE_FLASH;
      cmd.set(page, 4);
      cmd[cmd.length - 1] = CRC_EOP;
      await stream.write(cmd);
      await expectOk(stream, `PROG_PAGE @ 0x${start.toString(16)}`, 2500);

      const writeWeight = verify ? 45 : 85;
      const pct = 10 + Math.round(((pageIndex + 1) / Math.max(pageCount, 1)) * writeWeight);
      onProgress?.(pct, `正在寫入 Flash (${pageIndex + 1}/${pageCount} 頁)…`);
    }
    onLog?.(`已寫入 ${image.length} bytes（${pageCount} 頁）。`);

    if (verify) {
      for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
        const start = pageIndex * pageSize;
        const expected = image.subarray(start, Math.min(start + pageSize, image.length));
        await loadAddress(stream, start);

        await stream.write(
          new Uint8Array([
            STK_READ_PAGE,
            (expected.length >>> 8) & 0xff,
            expected.length & 0xff,
            MEMTYPE_FLASH,
            CRC_EOP,
          ]),
        );
        const resp = await stream.readExact(expected.length + 2, 2500);
        if (resp[0] !== STK_INSYNC || resp[resp.length - 1] !== STK_OK) {
          throw new Error(`STK500v1 讀回驗證框格式錯誤（頁 ${pageIndex + 1}）。`);
        }

        for (let j = 0; j < expected.length; j += 1) {
          const got = resp[j + 1];
          if (got !== expected[j]) {
            throw new Error(
              `驗證失敗（位址 0x${(start + j).toString(16)}）：預期 0x${expected[j].toString(16).padStart(2, '0')}，讀回 0x${got.toString(16).padStart(2, '0')}。`,
            );
          }
        }

        const pct = 55 + Math.round(((pageIndex + 1) / Math.max(pageCount, 1)) * 40);
        onProgress?.(pct, `正在驗證 Flash (${pageIndex + 1}/${pageCount} 頁)…`);
      }
      onLog?.(`Flash 讀回驗證通過（${image.length} bytes）。`);
    }
  } finally {
    if (enteredProgMode) {
      enteredProgMode = false;
      try {
        await stream.write(new Uint8Array([STK_LEAVE_PROGMODE, CRC_EOP]));
        await expectOk(stream, 'LEAVE_PROGMODE', 1000);
      } catch {
        // Best-effort exit
      }
    }
  }

  onProgress?.(100, '上傳完成');
}

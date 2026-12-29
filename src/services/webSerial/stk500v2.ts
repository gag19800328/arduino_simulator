import type { SerialByteStream } from './webSerialTypes';
import type { Stk500FlashOptions } from './stk500v1';

const MESSAGE_START = 0x1b;
const TOKEN = 0x0e;
const STATUS_CMD_OK = 0x00;

const CMD_SIGN_ON = 0x01;
const CMD_LOAD_ADDRESS = 0x06;
const CMD_ENTER_PROGMODE_ISP = 0x10;
const CMD_LEAVE_PROGMODE_ISP = 0x11;
const CMD_PROGRAM_FLASH_ISP = 0x13;
const CMD_READ_FLASH_ISP = 0x14;
const CMD_SPI_MULTI = 0x1d;

function formatSignature(sig: ArrayLike<number>): string {
  return `0x${[sig[0], sig[1], sig[2]].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function xorChecksum(bytes: Uint8Array): number {
  let cs = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    cs ^= bytes[i];
  }
  return cs & 0xff;
}

function buildFrame(seq: number, body: Uint8Array): Uint8Array {
  const frame = new Uint8Array(6 + body.length);
  frame[0] = MESSAGE_START;
  frame[1] = seq & 0xff;
  frame[2] = (body.length >>> 8) & 0xff;
  frame[3] = body.length & 0xff;
  frame[4] = TOKEN;
  frame.set(body, 5);
  frame[frame.length - 1] = xorChecksum(frame.subarray(0, frame.length - 1));
  return frame;
}

async function sendCommand(
  stream: SerialByteStream,
  seqRef: { seq: number },
  body: Uint8Array,
  label: string,
  timeoutMs = 2000,
): Promise<Uint8Array> {
  const seq = seqRef.seq;
  seqRef.seq = seq === 255 ? 1 : seq + 1;

  const frame = buildFrame(seq, body);
  await stream.write(frame);

  const header = await stream.readExact(5, timeoutMs);
  if (header[0] !== MESSAGE_START || header[4] !== TOKEN) {
    throw new Error(`STK500v2 ${label} 回應標頭無效（start=0x${header[0].toString(16)}, token=0x${header[4].toString(16)}）`);
  }
  if (header[1] !== seq) {
    throw new Error(`STK500v2 ${label} 序號不符：預期 ${seq}，收到 ${header[1]}`);
  }

  const length = (header[2] << 8) | header[3];
  const rest = await stream.readExact(length + 1, timeoutMs);
  const respBody = rest.subarray(0, length);
  const receivedChecksum = rest[length];

  let computed = 0;
  for (let i = 0; i < 5; i += 1) computed ^= header[i];
  for (let i = 0; i < length; i += 1) computed ^= respBody[i];
  if ((computed & 0xff) !== receivedChecksum) {
    throw new Error(`STK500v2 ${label} 校驗碼錯誤`);
  }

  if (respBody.length < 2 || respBody[0] !== body[0] || respBody[1] !== STATUS_CMD_OK) {
    const status = respBody.length >= 2 ? `0x${respBody[1].toString(16)}` : 'none';
    throw new Error(`STK500v2 ${label} 指令失敗（status=${status}）`);
  }

  return respBody;
}

/**
 * Flash an AVR page-aligned image over STK500v2 (Arduino Mega 2560).
 * Always writes contiguous pages from address 0 so stk500boot.c's sequential
 * eraseAddress counter remains synchronized.
 */
export async function flashStk500v2(
  stream: SerialByteStream,
  image: Uint8Array,
  options: Stk500FlashOptions,
): Promise<void> {
  const { pageSize, expectedSignature, verify = true, maxSyncAttempts = 10, onLog, onProgress } = options;
  const seqRef = { seq: 1 };

  let signedOn = false;
  for (let attempt = 1; attempt <= maxSyncAttempts; attempt += 1) {
    onProgress?.(5, `正在與 Mega 2560 Bootloader 連線（${attempt}/${maxSyncAttempts}）…`);
    try {
      await sendCommand(stream, seqRef, new Uint8Array([CMD_SIGN_ON]), 'SIGN_ON', 350);
      signedOn = true;
      break;
    } catch {
      // retry after draining stray bytes
    }
    await stream.drain(40);
  }

  if (!signedOn) {
    throw new Error('STK500v2 無法與 Mega 2560 Bootloader 建立連線，請檢查 USB 線與開發板選擇。');
  }
  onLog?.('已與 STK500v2 Bootloader 連線。');

  // Enter programming mode
  await sendCommand(
    stream,
    seqRef,
    new Uint8Array([CMD_ENTER_PROGMODE_ISP, 0xc8, 0x64, 0x19, 0x20, 0x00, 0x53, 0x03, 0xac, 0x53, 0x00, 0x00]),
    'ENTER_PROGMODE',
  );

  let enteredProgMode = true;
  const pageCount = Math.ceil(image.length / pageSize);

  try {
    // Read 3 signature bytes via CMD_SPI_MULTI
    const actualSig: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < 3; i += 1) {
      const resp = await sendCommand(
        stream,
        seqRef,
        new Uint8Array([CMD_SPI_MULTI, 0x04, 0x04, 0x00, 0x30, 0x00, i, 0x00]),
        `READ_SIGNATURE[${i}]`,
      );
      if (resp.length < 6) {
        throw new Error('STK500v2 讀取晶片簽名回應長度不足。');
      }
      actualSig[i] = resp[5];
    }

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

    // Load address 0 with bit 31 set (word address, extended addressing flag)
    await sendCommand(
      stream,
      seqRef,
      new Uint8Array([CMD_LOAD_ADDRESS, 0x80, 0x00, 0x00, 0x00]),
      'LOAD_ADDRESS(0)',
    );

    // Write contiguous pages sequentially from 0
    for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
      const start = pageIndex * pageSize;
      const page = image.subarray(start, Math.min(start + pageSize, image.length));
      const cmd = new Uint8Array(10 + page.length);
      cmd[0] = CMD_PROGRAM_FLASH_ISP;
      cmd[1] = (page.length >>> 8) & 0xff;
      cmd[2] = page.length & 0xff;
      cmd[3] = 0xc1;
      cmd[4] = 0x0a;
      cmd[5] = 0x40;
      cmd[6] = 0x4c;
      cmd[7] = 0x20;
      cmd[8] = 0x00;
      cmd[9] = 0x00;
      cmd.set(page, 10);

      await sendCommand(stream, seqRef, cmd, `PROGRAM_FLASH @ 0x${start.toString(16)}`, 3000);

      const writeWeight = verify ? 45 : 85;
      const pct = 10 + Math.round(((pageIndex + 1) / Math.max(pageCount, 1)) * writeWeight);
      onProgress?.(pct, `正在寫入 Flash (${pageIndex + 1}/${pageCount} 頁)…`);
    }
    onLog?.(`已寫入 ${image.length} bytes（${pageCount} 頁）。`);

    if (verify) {
      await sendCommand(
        stream,
        seqRef,
        new Uint8Array([CMD_LOAD_ADDRESS, 0x80, 0x00, 0x00, 0x00]),
        'LOAD_ADDRESS(0, verify)',
      );

      for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
        const start = pageIndex * pageSize;
        const expected = image.subarray(start, Math.min(start + pageSize, image.length));
        const resp = await sendCommand(
          stream,
          seqRef,
          new Uint8Array([CMD_READ_FLASH_ISP, (expected.length >>> 8) & 0xff, expected.length & 0xff, 0x20]),
          `READ_FLASH @ 0x${start.toString(16)}`,
          3000,
        );
        if (resp.length < 2 + expected.length) {
          throw new Error(`STK500v2 讀回驗證資料長度不足（頁 ${pageIndex + 1}）。`);
        }

        for (let j = 0; j < expected.length; j += 1) {
          const got = resp[2 + j];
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
        await sendCommand(stream, seqRef, new Uint8Array([CMD_LEAVE_PROGMODE_ISP, 0x01, 0x01]), 'LEAVE_PROGMODE', 1000);
      } catch {
        // Best-effort exit
      }
    }
  }

  onProgress?.(100, '上傳完成');
}

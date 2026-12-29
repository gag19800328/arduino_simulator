import type { WasmBoardConfig } from '../avrWasm/boardConfigs';
import { parseIntelHex } from './intelHex';
import { BufferedSerialTransport } from './serialTransport';
import { flashStk500v1 } from './stk500v1';
import { flashStk500v2 } from './stk500v2';
import type { WebSerialPort } from './webSerialTypes';

export interface WebSerialUploadOptions {
  port: WebSerialPort;
  hex: string;
  board: WasmBoardConfig;
  verify?: boolean;
  onLog?: (line: string) => void;
  onProgress?: (percent: number, message: string) => void;
}

function mapUploadErrorMessage(err: unknown, board: WasmBoardConfig): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/already open|Failed to open serial port|busy|Access is denied/i.test(raw)) {
    return `${raw}\n提示：序列埠可能被其他程式（例如 Arduino IDE 或序列埠監控窗）佔用，請關閉後再試。`;
  }
  if (/stk500_getsync|無法與開發板 Bootloader 同步|無法與 Mega 2560 Bootloader/.test(raw)) {
    const nanoHint =
      board.fqbn === 'arduino:avr:nano:cpu=atmega328'
        ? '\n提示：許多相容版 Nano / 5016B 使用舊版 Bootloader，請改選「Arduino Nano / 5016B（舊版 Bootloader）」（57600 鮑率）再試。'
        : board.fqbn === 'arduino:avr:nano:cpu=atmega328old'
          ? '\n提示：若您的板子是新版 Bootloader，請改選「Arduino Nano / 5016B 教具板」（115200 鮑率）再試。'
          : '';
    return `${raw}${nanoHint}\n也請確認已安裝 CH340/FTDI 驅動程式，且沒有接線佔用 D0/D1（RX/TX）。`;
  }
  return raw;
}

/**
 * Open a Web Serial port, pulse DTR/RTS to reset into the bootloader,
 * and upload a compiled Intel HEX image using STK500v1 or STK500v2.
 */
export async function uploadHexViaWebSerial(options: WebSerialUploadOptions): Promise<void> {
  const { port, hex, board, verify = true, onLog, onProgress } = options;
  const parsed = parseIntelHex(hex, board.pageSize);

  if (parsed.totalDataBytes > board.maxFlashBytes) {
    throw new Error(
      `草稿碼太大（${parsed.totalDataBytes} bytes），超過 ${board.label} 的 Flash 上限（${board.maxFlashBytes} bytes）。`,
    );
  }

  onProgress?.(2, `正在開啟序列埠（${board.baudRate} 鮑率）…`);
  onLog?.(`準備使用 Web Serial（${board.protocol.toUpperCase()} / ${board.baudRate} 鮑率）燒錄至 ${board.label}…`);

  let transport: BufferedSerialTransport | null = null;
  let portOpened = false;

  try {
    await port.open({ baudRate: board.baudRate });
    portOpened = true;
    transport = new BufferedSerialTransport(port);

    onProgress?.(4, '正在重置開發板進入 Bootloader…');
    await transport.pulseReset(250, 50);
    await transport.drain(80);

    const flashOpts = {
      pageSize: board.pageSize,
      expectedSignature: board.signature,
      verify,
      onLog,
      onProgress,
    };

    if (board.protocol === 'stk500v2') {
      await flashStk500v2(transport, parsed.image, flashOpts);
    } else {
      await flashStk500v1(transport, parsed.image, flashOpts);
    }
  } catch (err) {
    throw new Error(mapUploadErrorMessage(err, board));
  } finally {
    if (transport) {
      await transport.close();
    } else if (portOpened) {
      try {
        await port.close();
      } catch {
        // ignore close failure
      }
    }
  }
}

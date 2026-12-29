export interface ParsedIntelHex {
  /** Contiguous flash image from address 0, padded with 0xFF to a multiple of pageSize. */
  image: Uint8Array;
  /** Total number of actual data bytes present in type 00 records. */
  totalDataBytes: number;
  /** Exclusive upper bound of written addresses (before page alignment). */
  maxAddress: number;
  /** Number of pages in `image`. */
  pageCount: number;
}

function parseHexByte(line: string, offset: number, lineNum: number): number {
  const pair = line.slice(offset, offset + 2);
  if (pair.length !== 2 || !/^[0-9a-fA-F]{2}$/.test(pair)) {
    throw new Error(`Intel HEX 第 ${lineNum} 行包含無效的十六進位字元：${pair}`);
  }
  return parseInt(pair, 16);
}

/**
 * Parse an Intel HEX string into a contiguous flash image starting at byte 0,
 * padded with 0xFF to an exact multiple of `pageSize`.
 */
export function parseIntelHex(hexText: string, pageSize: number): ParsedIntelHex {
  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    throw new Error(`無效的 pageSize：${pageSize}`);
  }

  const lines = hexText.split(/\r?\n/);
  const segments: Array<{ addr: number; data: Uint8Array }> = [];
  let baseAddress = 0;
  let totalDataBytes = 0;
  let maxAddress = 0;
  let sawEof = false;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i].trim();
    if (!raw) continue;

    const lineNum = i + 1;
    if (!raw.startsWith(':')) {
      throw new Error(`Intel HEX 第 ${lineNum} 行缺少起始冒號`);
    }
    if (raw.length < 11 || (raw.length - 1) % 2 !== 0) {
      throw new Error(`Intel HEX 第 ${lineNum} 行長度不合法`);
    }

    const byteCount = parseHexByte(raw, 1, lineNum);
    const expectedLength = 1 + (byteCount + 5) * 2;
    if (raw.length !== expectedLength) {
      throw new Error(`Intel HEX 第 ${lineNum} 行資料長度與宣告不符`);
    }

    let sum = byteCount;
    const addrHi = parseHexByte(raw, 3, lineNum);
    const addrLo = parseHexByte(raw, 5, lineNum);
    const recordType = parseHexByte(raw, 7, lineNum);
    sum += addrHi + addrLo + recordType;

    const data = new Uint8Array(byteCount);
    for (let b = 0; b < byteCount; b += 1) {
      const value = parseHexByte(raw, 9 + b * 2, lineNum);
      data[b] = value;
      sum += value;
    }

    const checksum = parseHexByte(raw, 9 + byteCount * 2, lineNum);
    const total = (sum + checksum) & 0xff;
    if (total !== 0) {
      throw new Error(`Intel HEX 第 ${lineNum} 行校驗碼錯誤`);
    }

    const addr16 = (addrHi << 8) | addrLo;

    if (recordType === 0x00) {
      const absAddr = baseAddress + addr16;
      if (byteCount > 0) {
        segments.push({ addr: absAddr, data });
        totalDataBytes += byteCount;
        const endAddr = absAddr + byteCount;
        if (endAddr > maxAddress) maxAddress = endAddr;
      }
    } else if (recordType === 0x01) {
      sawEof = true;
      break;
    } else if (recordType === 0x02) {
      if (byteCount !== 2) {
        throw new Error(`Intel HEX 第 ${lineNum} 行 Extended Segment Address 長度必須為 2`);
      }
      baseAddress = (((data[0] << 8) | data[1]) << 4) >>> 0;
    } else if (recordType === 0x04) {
      if (byteCount !== 2) {
        throw new Error(`Intel HEX 第 ${lineNum} 行 Extended Linear Address 長度必須為 2`);
      }
      baseAddress = (((data[0] << 8) | data[1]) << 16) >>> 0;
    } else if (recordType === 0x03 || recordType === 0x05) {
      // Start segment / start linear address records are ignored for AVR flash images.
    } else {
      throw new Error(`Intel HEX 第 ${lineNum} 行包含不支援的記錄類型：0x${recordType.toString(16)}`);
    }
  }

  if (!sawEof && totalDataBytes === 0) {
    throw new Error('Intel HEX 內容為空或缺少 EOF 記錄');
  }

  const pageCount = maxAddress === 0 ? 0 : Math.ceil(maxAddress / pageSize);
  const image = new Uint8Array(pageCount * pageSize);
  image.fill(0xff);

  for (const seg of segments) {
    image.set(seg.data, seg.addr);
  }

  return { image, totalDataBytes, maxAddress, pageCount };
}

const BLOCK_SIZE = 512;
const textDecoder = new TextDecoder();

function readNullTerminatedText(bytes: Uint8Array, start: number, length: number): string {
  const limit = start + length;
  let end = start;
  while (end < limit && bytes[end] !== 0) {
    end += 1;
  }
  return textDecoder.decode(bytes.subarray(start, end));
}

/**
 * Check gzip magic bytes (0x1f 0x8b) and decompress via DecompressionStream when needed.
 * Leaving non-gzip bytes untouched handles servers that transparently apply Content-Encoding: gzip.
 */
export async function decompressIfGzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    return bytes;
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('此瀏覽器不支援 DecompressionStream（請使用新版 Chrome、Edge 或 Firefox）');
  }
  const input = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream();
  const decompressed = input.pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(decompressed).arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Parse a POSIX ustar archive into a map of path -> Uint8Array views.
 * Callers that want to drop the outer buffer should .slice() kept entries.
 */
export function readUstar(tarBytes: Uint8Array, root = ''): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();

  for (let offset = 0; offset + BLOCK_SIZE <= tarBytes.length; ) {
    const header = tarBytes.subarray(offset, offset + BLOCK_SIZE);
    let allZero = true;
    for (let i = 0; i < BLOCK_SIZE; i += 1) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const magic = readNullTerminatedText(header, 257, 6);
    if (!/^ustar/.test(magic)) {
      throw new Error(`無效的 ustar 封存格式（offset ${offset}）`);
    }

    const name = readNullTerminatedText(header, 0, 100);
    const sizeText = readNullTerminatedText(header, 124, 12).trim();
    const size = sizeText ? parseInt(sizeText, 8) : 0;
    const typeFlag = header[156] === 0 ? '0' : String.fromCharCode(header[156]);
    const prefix = readNullTerminatedText(header, 345, 155);

    const rawPath = (prefix ? `${prefix}/${name}` : name).replace(/^\.\//, '');
    const bodyStart = offset + BLOCK_SIZE;
    const bodyEnd = bodyStart + size;

    if (bodyEnd > tarBytes.length) {
      throw new Error(`封存檔案截斷：${rawPath}`);
    }

    if (typeFlag === '0') {
      const fullPath = root ? `${root}/${rawPath}` : rawPath;
      files.set(fullPath, tarBytes.subarray(bodyStart, bodyEnd));
    }

    offset = bodyStart + Math.ceil(size / BLOCK_SIZE) * BLOCK_SIZE;
  }

  return files;
}

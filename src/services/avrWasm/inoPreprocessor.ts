import type { ArduinoCompileError } from '../arduinoCli';

const ANSI_RE = /\x1b\[[0-9;]*m/g;

const CONTROL_KEYWORDS = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'else',
  'do',
  'return',
  'sizeof',
  'alignof',
  'decltype',
  'typedef',
  'namespace',
  'class',
  'struct',
  'enum',
  'union',
]);

/**
 * Strip comments, string literals, character literals, and preprocessor directives
 * while preserving newlines so brace tracking remains accurate.
 */
function stripNoiseForScan(source: string): string {
  let out = '';
  let i = 0;
  const len = source.length;
  let atLineStart = true;

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    // Preprocessor directive line (handle backslash continuations)
    if (atLineStart && ch === '#') {
      while (i < len) {
        if (source[i] === '\\' && source[i + 1] === '\n') {
          out += ' \n';
          i += 2;
          continue;
        }
        if (source[i] === '\\' && source[i + 1] === '\r' && source[i + 2] === '\n') {
          out += ' \n';
          i += 3;
          continue;
        }
        if (source[i] === '\n') {
          out += '\n';
          i += 1;
          atLineStart = true;
          break;
        }
        out += ' ';
        i += 1;
      }
      continue;
    }

    // Line comment
    if (ch === '/' && next === '/') {
      out += '  ';
      i += 2;
      while (i < len && source[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < len) {
        if (source[i] === '*' && source[i + 1] === '/') {
          out += '  ';
          i += 2;
          break;
        }
        out += source[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      continue;
    }

    // String or char literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += ' ';
      i += 1;
      while (i < len) {
        if (source[i] === '\\' && i + 1 < len) {
          out += source[i + 1] === '\n' ? ' \n' : '  ';
          i += 2;
          continue;
        }
        const cur = source[i];
        out += cur === '\n' ? '\n' : ' ';
        i += 1;
        if (cur === quote) break;
      }
      atLineStart = false;
      continue;
    }

    out += ch;
    if (ch === '\n') {
      atLineStart = true;
    } else if (ch !== ' ' && ch !== '\t' && ch !== '\r') {
      atLineStart = false;
    }
    i += 1;
  }

  return out;
}

function hasArduinoInclude(source: string): boolean {
  let i = 0;
  const len = source.length;
  let atLineStart = true;

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len) {
        if (source[i] === '*' && source[i + 1] === '/') {
          i += 2;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i += 1;
      while (i < len) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      atLineStart = false;
      continue;
    }

    if (atLineStart && ch === '#') {
      const lineEnd = source.indexOf('\n', i);
      const line = source.slice(i, lineEnd === -1 ? len : lineEnd);
      if (/^#\s*include\s*[<"]Arduino\.h[>"]/.test(line)) {
        return true;
      }
      i = lineEnd === -1 ? len : lineEnd + 1;
      atLineStart = true;
      continue;
    }

    if (ch === '\n') {
      atLineStart = true;
    } else if (ch !== ' ' && ch !== '\t' && ch !== '\r') {
      atLineStart = false;
    }
    i += 1;
  }

  return false;
}

function extractForwardPrototypes(source: string): string[] {
  const cleaned = stripNoiseForScan(source);
  const prototypes: string[] = [];
  const seen = new Set<string>();

  // Collect brace-depth-0 segments up to each '{'
  let depth = 0;
  let segmentStart = 0;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === ';') {
      if (depth === 0) segmentStart = i + 1;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) {
        const header = cleaned.slice(segmentStart, i).trim();
        const proto = parseFunctionHeader(header);
        if (proto && !seen.has(proto)) {
          seen.add(proto);
          prototypes.push(proto);
        }
      }
      depth += 1;
      continue;
    }
    if (ch === '}') {
      if (depth > 0) depth -= 1;
      if (depth === 0) segmentStart = i + 1;
    }
  }

  return prototypes;
}

function parseFunctionHeader(rawHeader: string): string | null {
  const header = rawHeader.replace(/\s+/g, ' ').trim();
  if (!header || !header.endsWith(')')) return null;
  // Ignore lambdas, extern blocks, classes/structs/namespaces, assignments
  if (header.includes('=') || header.includes('::')) return null;
  if (/^(class|struct|enum|union|namespace|extern|template)\b/.test(header)) return null;

  // Find matching '(' for the trailing ')'
  let parenDepth = 0;
  let openParen = -1;
  for (let i = header.length - 1; i >= 0; i -= 1) {
    if (header[i] === ')') parenDepth += 1;
    else if (header[i] === '(') {
      parenDepth -= 1;
      if (parenDepth === 0) {
        openParen = i;
        break;
      }
    }
  }
  if (openParen <= 0) return null;

  const beforeParen = header.slice(0, openParen).trim();
  const params = header.slice(openParen + 1, -1).trim();

  // Extract trailing function identifier
  const match = beforeParen.match(/^(.*?)([A-Za-z_]\w*)$/);
  if (!match) return null;

  const returnType = match[1].trim();
  const name = match[2];

  if (!returnType) return null;
  if (name === 'setup' || name === 'loop') return null;
  if (CONTROL_KEYWORDS.has(name)) return null;
  if (returnType.startsWith('return ') || CONTROL_KEYWORDS.has(returnType)) return null;
  // Require return type to contain only valid C/C++ type tokens
  if (!/^[A-Za-z_][\w\s\*&<>:,]*$/.test(returnType)) return null;
  // Skip keywords like "new Foo()" or "throw Foo()"
  if (/\b(new|delete|throw|operator|else|case)\b/.test(returnType)) return null;

  return `${returnType} ${name}(${params});`;
}

/**
 * Preprocess an Arduino .ino sketch into a compilable C++ translation unit
 * with #include <Arduino.h>, auto-generated forward prototypes, and #line mapping
 * so compiler error line numbers match the original editor code.
 */
export function preprocessInoSketch(code: string): string {
  const normalized = code.replace(/\r\n/g, '\n');
  const preamble: string[] = [];

  if (!hasArduinoInclude(normalized)) {
    preamble.push('#include <Arduino.h>');
  }

  const prototypes = extractForwardPrototypes(normalized);
  if (prototypes.length > 0) {
    preamble.push(...prototypes);
  }

  preamble.push('#line 1 "sketch.ino"');
  return `${preamble.join('\n')}\n${normalized}`;
}

export function cleanWasmCompileLog(log: string): string {
  return log
    .replace(ANSI_RE, '')
    .replace(/\/build\/sketch\//g, '')
    .replace(/\r\n/g, '\n')
    .trim();
}

export function parseCompileErrors(output: string): ArduinoCompileError[] {
  const errors: ArduinoCompileError[] = [];
  const re = /sketch\.ino(?:\.cpp)?:(\d+):(\d+):\s*(?:fatal\s+)?error:\s*(.+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(output)) !== null) {
    errors.push({
      line: Number(m[1]),
      column: Number(m[2]),
      message: m[3].trim(),
    });
  }
  return errors;
}

export function formatFlashSizeSummary(flashBytes: number, maxFlashBytes: number): string {
  const pct = Math.round((flashBytes / maxFlashBytes) * 100);
  return `草稿碼使用 ${flashBytes} bytes (${pct}%) 的程式儲存空間。上限為 ${maxFlashBytes} bytes。`;
}

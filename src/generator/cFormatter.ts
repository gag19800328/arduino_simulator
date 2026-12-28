/**
 * C / Arduino C++ formatting and identifier sanitization utilities.
 */

const C_RESERVED_KEYWORDS = new Set([
  'alignas', 'alignof', 'and', 'and_eq', 'asm', 'auto', 'bitand', 'bitor',
  'bool', 'break', 'case', 'catch', 'char', 'char16_t', 'char32_t', 'class',
  'compl', 'const', 'constexpr', 'const_cast', 'continue', 'decltype',
  'default', 'delete', 'do', 'double', 'dynamic_cast', 'else', 'enum',
  'explicit', 'export', 'extern', 'false', 'float', 'for', 'friend', 'goto',
  'if', 'inline', 'int', 'long', 'mutable', 'namespace', 'new', 'noexcept',
  'not', 'not_eq', 'nullptr', 'operator', 'or', 'or_eq', 'private',
  'protected', 'public', 'register', 'reinterpret_cast', 'return', 'short',
  'signed', 'sizeof', 'static', 'static_assert', 'static_cast', 'struct',
  'switch', 'template', 'this', 'thread_local', 'throw', 'true', 'try',
  'typedef', 'typeid', 'typename', 'union', 'unsigned', 'using', 'virtual',
  'void', 'volatile', 'wchar_t', 'while', 'xor', 'xor_eq',
  // Arduino reserved / common globals
  'setup', 'loop', 'HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP',
  'LED_BUILTIN', 'Serial', 'String', 'byte', 'word', 'boolean', 'pinMode',
  'digitalWrite', 'digitalRead', 'analogRead', 'analogWrite', 'delay', 'millis',
]);

/**
 * Converts an arbitrary Scratch / Unicode variable or function name
 * into a deterministic, valid C identifier.
 */
export function sanitizeCIdentifier(rawName: string, prefix = 'var'): string {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return `${prefix}_unnamed`;
  }

  // If pure ASCII valid identifier characters, keep readable form
  const asciiCandidate = trimmed.replace(/[^a-zA-Z0-9_]/g, '_').replace(/_+/g, '_');
  const hasMeaningfulAscii = /[a-zA-Z0-9]/.test(asciiCandidate);

  let result: string;
  if (hasMeaningfulAscii && /^[\x20-\x7E]+$/.test(trimmed)) {
    result = asciiCandidate.replace(/^_+|_+$/g, '') || `${prefix}_item`;
    if (/^[0-9]/.test(result)) {
      result = `${prefix}_${result}`;
    }
  } else {
    // Contains CJK or non-ASCII characters: create a readable prefix + stable hex hash
    let hash = 2166136261;
    for (let i = 0; i < trimmed.length; i++) {
      hash ^= trimmed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const hex = (hash >>> 0).toString(16).slice(0, 6);
    const asciiPart = trimmed
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 16);
    result = asciiPart ? `${prefix}_${asciiPart}_${hex}` : `${prefix}_${hex}`;
  }

  if (C_RESERVED_KEYWORDS.has(result)) {
    result = `${prefix}_${result}`;
  }

  return result;
}

/**
 * Escapes a string literal for valid C/C++ double-quoted strings.
 */
export function escapeCString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

/**
 * Indents every non-empty line in a block of code.
 */
export function indentBlock(code: string, spaces = 2): string {
  if (!code.trim()) return '';
  const pad = ' '.repeat(spaces);
  return code
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => (line.trim().length > 0 ? `${pad}${line}` : ''))
    .join('\n')
    .replace(/\n+$/, '');
}

/**
 * Formats a delay in seconds as clean Arduino delay(...) milliseconds.
 */
export function formatSecondsToDelayMs(secExpr: string): string {
  const trimmed = secExpr.trim();
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const ms = Math.max(0, Math.round(Number(trimmed) * 1000));
    return `delay(${ms});`;
  }
  return `delay((unsigned long)((${trimmed}) * 1000));`;
}

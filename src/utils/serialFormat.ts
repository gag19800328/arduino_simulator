/**
 * Serial monitor line buffering and timestamp formatting utilities.
 */

export interface SerialLine {
  id: number;
  ts: number;
  text: string;
  complete: boolean;
}

const MAX_SERIAL_LINES = 2000;

/**
 * Formats a Unix epoch timestamp (ms) into Arduino IDE style `HH:mm:ss.SSS`.
 */
export function formatSerialTimestamp(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

/**
 * Appends an incoming serial text chunk to an array of buffered lines,
 * preserving each line's arrival timestamp so timestamps can be toggled retroactively.
 */
export function appendSerialChunk(
  prevLines: SerialLine[],
  chunk: string,
  ts: number,
  nextIdRef: { current: number },
): SerialLine[] {
  if (!chunk) return prevLines;
  const normalized = chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const parts = normalized.split('\n');
  const next = prevLines.slice();

  for (let i = 0; i < parts.length; i++) {
    const segment = parts[i];
    const hasNewlineAfter = i < parts.length - 1;

    if (i === 0 && next.length > 0 && !next[next.length - 1].complete) {
      const last = next[next.length - 1];
      next[next.length - 1] = {
        ...last,
        text: last.text + segment,
        complete: hasNewlineAfter,
      };
    } else if (segment.length > 0 || hasNewlineAfter) {
      next.push({
        id: nextIdRef.current++,
        ts,
        text: segment,
        complete: hasNewlineAfter,
      });
    }
  }

  if (next.length > MAX_SERIAL_LINES) {
    return next.slice(next.length - MAX_SERIAL_LINES);
  }
  return next;
}

/**
 * Formats a single serial line with optional `HH:mm:ss.SSS -> ` prefix.
 */
export function formatSerialLine(line: SerialLine, showTimestamp: boolean): string {
  return showTimestamp ? `${formatSerialTimestamp(line.ts)} -> ${line.text}` : line.text;
}

/**
 * Formats all buffered serial lines for copy-to-clipboard.
 */
export function formatAllSerialLines(lines: SerialLine[], showTimestamp: boolean): string {
  return lines.map((line) => formatSerialLine(line, showTimestamp)).join('\n');
}

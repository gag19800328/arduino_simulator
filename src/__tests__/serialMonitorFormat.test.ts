import { describe, expect, it } from 'vitest';
import {
  appendSerialChunk,
  formatAllSerialLines,
  formatSerialLine,
  formatSerialTimestamp,
  type SerialLine,
} from '../utils/serialFormat';

describe('serialFormat', () => {
  it('formats timestamps as HH:mm:ss.SSS', () => {
    const dt = new Date(2026, 11, 29, 0, 24, 27, 546);
    expect(formatSerialTimestamp(dt.getTime())).toBe('00:24:27.546');
  });

  it('merges partial chunks across arrives and splits CRLF/LF cleanly', () => {
    const nextId = { current: 1 };
    const ts1 = new Date(2026, 11, 29, 0, 24, 27, 546).getTime();
    const ts2 = new Date(2026, 11, 29, 0, 24, 28, 140).getTime();

    let lines: SerialLine[] = [];
    lines = appendSerialChunk(lines, 'LED ', ts1, nextId);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ text: 'LED ', complete: false, ts: ts1 });

    lines = appendSerialChunk(lines, '閃爍\r\n第二行\n', ts2, nextId);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ text: 'LED 閃爍', complete: true, ts: ts1 });
    expect(lines[1]).toMatchObject({ text: '第二行', complete: true, ts: ts2 });
  });

  it('toggles timestamp formatting retroactively for display and copy', () => {
    const ts = new Date(2026, 11, 29, 0, 24, 27, 546).getTime();
    const lines: SerialLine[] = [
      { id: 1, ts, text: 'LED 閃爍', complete: true },
      { id: 2, ts: ts + 187, text: '距離: 15 cm', complete: true },
    ];

    expect(formatSerialLine(lines[0], true)).toBe('00:24:27.546 -> LED 閃爍');
    expect(formatSerialLine(lines[0], false)).toBe('LED 閃爍');
    expect(formatAllSerialLines(lines, true)).toBe(
      '00:24:27.546 -> LED 閃爍\n00:24:27.733 -> 距離: 15 cm',
    );
    expect(formatAllSerialLines(lines, false)).toBe('LED 閃爍\n距離: 15 cm');
  });
});

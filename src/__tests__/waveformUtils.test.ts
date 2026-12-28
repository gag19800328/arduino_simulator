import { describe, expect, it } from 'vitest';
import {
  collectWaveformChannels,
  computeNumericRange,
  extractWaveformSample,
  pickDefaultColor,
} from '../utils/waveformUtils';
import type { SimSnapshot } from '../simulator/arduinoSimulator';

function makeSnapshot(overrides: Partial<SimSnapshot> = {}): SimSnapshot {
  return {
    phase: 'paused',
    activeBlockId: 'b1',
    activeLines: [10],
    stepCount: 3,
    loopIteration: 1,
    virtualMillis: 1050,
    variables: {
      v1: { id: 'v1', name: 'brightness', cName: 'brightness', cType: 'int', value: 45, prevValue: 40, changedAtStep: 3 },
      v2: { id: 'v2', name: 'label', cName: 'label', cType: 'String', value: 'hi', prevValue: null, changedAtStep: 1 },
    },
    pins: {
      LED_BUILTIN: { pin: 'LED_BUILTIN', mode: 'OUTPUT', value: 1 },
      '9': { pin: '9', mode: 'PWM', value: 128 },
    },
    servos: {},
    buzzer: null,
    serialLines: [],
    statusMessage: '',
    suggestedDelayMs: 0,
    ...overrides,
  };
}

describe('waveformUtils', () => {
  it('discovers digital pins, PWM pins, and numeric variables while skipping String variables', () => {
    const snap = makeSnapshot();
    const channels = collectWaveformChannels(
      [
        { pin: 'LED_BUILTIN', mode: 'OUTPUT', explicit: false },
        { pin: '9', mode: 'OUTPUT', explicit: false },
      ],
      [
        { id: 'v1', name: 'brightness', cName: 'brightness', cType: 'int' },
        { id: 'v2', name: 'label', cName: 'label', cType: 'String' },
      ],
      snap,
    );

    expect(channels.map((c) => ({ id: c.id, kind: c.kind }))).toEqual([
      { id: 'pin:LED_BUILTIN', kind: 'digital' },
      { id: 'pin:9', kind: 'analog' },
      { id: 'var:v1', kind: 'variable' },
    ]);
    expect(channels[0].defaultColor).toBe(pickDefaultColor(0));
    expect(channels[1].defaultColor).toBe(pickDefaultColor(1));
  });

  it('extracts numeric pin & variable values per step and computes Y range cleanly', () => {
    const s1 = extractWaveformSample(makeSnapshot({ stepCount: 1, virtualMillis: 100 }));
    const s2 = extractWaveformSample(
      makeSnapshot({
        stepCount: 2,
        virtualMillis: 200,
        variables: {
          v1: { id: 'v1', name: 'brightness', cName: 'brightness', cType: 'int', value: 255, prevValue: 45, changedAtStep: 2 },
        },
        pins: {
          LED_BUILTIN: { pin: 'LED_BUILTIN', mode: 'OUTPUT', value: 0 },
          '9': { pin: '9', mode: 'PWM', value: 255 },
        },
      }),
    );

    expect(s1.values['pin:LED_BUILTIN']).toBe(1);
    expect(s1.values['var:v1']).toBe(45);
    expect(s1.values['var:v2']).toBeUndefined();
    expect(s2.values['pin:LED_BUILTIN']).toBe(0);

    const range = computeNumericRange([s1, s2], ['var:v1', 'pin:9']);
    expect(range.min).toBeLessThanOrEqual(45);
    expect(range.max).toBeGreaterThanOrEqual(255);
  });
});

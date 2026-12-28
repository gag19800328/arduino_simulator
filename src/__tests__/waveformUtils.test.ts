import { describe, expect, it } from 'vitest';
import {
  collectWaveformChannels,
  computeNumericRange,
  computeSampleXPositions,
  extractWaveformSample,
  findNearestSampleIndex,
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

  it('Improvement #5: spaces samples proportionally in time mode (10:1 for 1000ms vs 100ms)', () => {
    const samples = [
      { step: 1, millis: 0, values: { 'pin:13': 1 } },
      { step: 2, millis: 1000, values: { 'pin:13': 0 } },
      { step: 3, millis: 1100, values: { 'pin:13': 1 } },
    ];

    const stepXs = computeSampleXPositions(samples, 'step', 0, 1100);
    expect(stepXs).toEqual([0, 550, 1100]);

    const timeXs = computeSampleXPositions(samples, 'time', 0, 1100);
    expect(timeXs).toEqual([0, 1000, 1100]);
    expect(findNearestSampleIndex(timeXs, 960)).toBe(1);
    expect(findNearestSampleIndex(timeXs, 1080)).toBe(2);
  });
});

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CIRCUIT_VIEWPORT,
  MAX_CIRCUIT_ZOOM,
  MIN_CIRCUIT_ZOOM,
  zoomCircuitViewport,
} from '../circuit/circuitTypes';
import {
  DEFAULT_WAVEFORM_VIEWPORT,
  MAX_WAVEFORM_ZOOM,
  MIN_WAVEFORM_ZOOM,
  buildHoldPolyline,
  collectWaveformChannels,
  computeNumericRange,
  WAVEFORM_TIME_PER_DIV_MS,
  buildLogicSegments,
  computeSampleXPositions,
  computeWaveformTimeWindow,
  extractWaveformSample,
  findNearestSampleIndex,
  getWaveformZoom,
  panWaveformViewport,
  pickDefaultColor,
  zoomWaveformViewport,
} from '../utils/waveformUtils';
import { createDefaultBoard5016BState, type SimSnapshot } from '../simulator/arduinoSimulator';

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
    board5016B: createDefaultBoard5016BState(),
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
    expect(s1.stringValues?.['var:v2']).toBe('hi');
    expect(s2.values['pin:LED_BUILTIN']).toBe(0);
    expect(s2.stringValues).toBeUndefined();

    const range = computeNumericRange([s1, s2], ['var:v1', 'pin:9']);
    expect(range.min).toBeLessThanOrEqual(45);
    expect(range.max).toBeGreaterThanOrEqual(255);
  });

  it('spaces samples evenly in step mode and proportionally to simulated time in time mode', () => {
    const samples = [
      { step: 1, millis: 0, values: { 'pin:13': 1 } },
      { step: 2, millis: 1000, values: { 'pin:13': 0 } },
      { step: 3, millis: 1100, values: { 'pin:13': 1 } },
    ];

    const stepXs = computeSampleXPositions(samples, 0, 1100);
    expect(stepXs).toEqual([0, 550, 1100]);
    expect(findNearestSampleIndex(stepXs, 500)).toBe(1);

    // 100 ms/div shows 1000 ms: HIGH for the first 1000 ms, then 100 ms LOW.
    const segments = buildLogicSegments(samples, 'pin:13', { startMs: 100, spanMs: 1000 }, 1);
    expect(segments).toEqual([
      { startMs: 100, endMs: 1000, level: 1, duty: 1 },
      { startMs: 1000, endMs: 1100, level: 0, duty: 0 },
    ]);
  });

  describe('PWM in time mode', () => {
    const pwm = (pin: string, step: number, millis: number, value: number) => ({
      step,
      millis,
      values: { [`pin:${pin}`]: value },
      pwmChannels: [`pin:${pin}`],
    });

    it('records which pins are driven by analogWrite', () => {
      const sample = extractWaveformSample(
        makeSnapshot({
          pins: {
            '9': { pin: '9', mode: 'PWM', value: 128 },
            '13': { pin: '13', mode: 'OUTPUT', value: 1 },
          },
        }),
      );
      expect(sample.pwmChannels).toEqual(['pin:9']);
    });

    it('expands PWM into cycles at the pin frequency and duty', () => {
      const samples = [pwm('9', 1, 0, 64), pwm('9', 2, 100, 64)];
      const segs = buildLogicSegments(samples, 'pin:9', { startMs: 0, spanMs: 10 }, 0.01);
      const rises = segs.filter((s) => s.level === 1).map((s) => s.startMs);
      expect(rises[1] - rises[0]).toBeCloseTo(1000 / 490, 6);
      expect(segs[0].endMs).toBeCloseTo((64 / 255) * (1000 / 490), 6);
      // Neighbouring segments share exact edges, which is what draws the vertical transitions.
      segs.slice(1).forEach((s, i) => expect(s.startMs).toBe(segs[i].endMs));

      const fast = buildLogicSegments(
        [pwm('5', 1, 0, 64), pwm('5', 2, 100, 64)], 'pin:5', { startMs: 0, spanMs: 10 }, 0.01);
      expect(fast.filter((s) => s.level === 1)[1].startMs).toBeCloseTo(1000 / 980, 6);
    });

    it('uses steady levels at 0/255 and a band when cycles are denser than the pixels', () => {
      const samples = [pwm('9', 1, 0, 0), pwm('9', 2, 10, 255), pwm('9', 3, 20, 51), pwm('9', 4, 30, 51)];
      expect(buildLogicSegments(samples, 'pin:9', { startMs: 0, spanMs: 1000 }, 5)).toEqual([
        { startMs: 0, endMs: 10, level: 0, duty: 0 },
        { startMs: 10, endMs: 20, level: 1, duty: 1 },
        { startMs: 20, endMs: 30, level: 'band', duty: 0.2 },
      ]);
    });

    it('offers 1 µs to 100 ms per division and keeps a PWM edge in view on short timebases', () => {
      expect([...WAVEFORM_TIME_PER_DIV_MS]).toEqual([0.001, 0.01, 0.1, 1, 10, 100]);
      const samples = [pwm('9', 1, 0, 128), pwm('9', 2, 500, 128)];
      for (const perDiv of WAVEFORM_TIME_PER_DIV_MS) {
        const win = computeWaveformTimeWindow(samples, perDiv, null, ['pin:9']);
        expect(win.spanMs).toBeCloseTo(perDiv * 10, 9);
        const segs = buildLogicSegments(samples, 'pin:9', win, win.spanMs / 200);
        expect(segs.length).toBeGreaterThan(0);
        if (perDiv <= 10) expect(segs.length).toBeGreaterThan(1);
      }
    });

    it('clamps panning to the recorded range', () => {
      const samples = [pwm('9', 1, 100, 128), pwm('9', 2, 500, 128)];
      expect(computeWaveformTimeWindow(samples, 1, -999).startMs).toBe(100);
      expect(computeWaveformTimeWindow(samples, 1, 9999).startMs).toBe(490);
      expect(computeWaveformTimeWindow(samples, 100, 9999).startMs).toBe(100);
    });
  });

  it('zooms waveform viewport around cursor anchor and clamps bounds', () => {
    const zoomed = zoomWaveformViewport(DEFAULT_WAVEFORM_VIEWPORT, 0.3, 2);
    expect(getWaveformZoom(zoomed)).toBeCloseTo(2, 5);
    const anchorBefore = 0.3;
    const anchorAfter = zoomed.start + 0.3 * (zoomed.end - zoomed.start);
    expect(anchorAfter).toBeCloseTo(anchorBefore, 5);

    const maxZoomed = zoomWaveformViewport(DEFAULT_WAVEFORM_VIEWPORT, 0.5, 100);
    expect(getWaveformZoom(maxZoomed)).toBeCloseTo(MAX_WAVEFORM_ZOOM, 5);

    const minZoomed = zoomWaveformViewport(DEFAULT_WAVEFORM_VIEWPORT, 0.5, 0.01);
    expect(getWaveformZoom(minZoomed)).toBeCloseTo(MIN_WAVEFORM_ZOOM, 5);
  });

  it('pans waveform viewport horizontally with clamping in zoomed and unzoomed states', () => {
    const zoomed = { start: 0.25, end: 0.75 }; // span 0.5
    // Dragging right (positive deltaPlotRatio) moves viewport left
    const pannedLeft = panWaveformViewport(zoomed, 0.2);
    expect(pannedLeft.start).toBeCloseTo(0.15, 5);
    expect(pannedLeft.end).toBeCloseTo(0.65, 5);

    const clampedLeft = panWaveformViewport(zoomed, 5);
    expect(clampedLeft.start).toBe(0);
    expect(clampedLeft.end).toBeCloseTo(0.5, 5);

    const clampedRight = panWaveformViewport(zoomed, -5);
    expect(clampedRight.start).toBeCloseTo(0.5, 5);
    expect(clampedRight.end).toBe(1);

    const unzoomedLeft = panWaveformViewport(DEFAULT_WAVEFORM_VIEWPORT, 10);
    expect(unzoomedLeft.start).toBeCloseTo(-0.8, 5);
    expect(unzoomedLeft.end).toBeCloseTo(0.2, 5);

    const unzoomedRight = panWaveformViewport(DEFAULT_WAVEFORM_VIEWPORT, -10);
    expect(unzoomedRight.start).toBeCloseTo(0.8, 5);
    expect(unzoomedRight.end).toBeCloseTo(1.8, 5);
  });

  it('maps sample X positions accurately under zoomed and panned viewport', () => {
    const samples = [
      { step: 1, millis: 0, values: { 'pin:13': 1 } },
      { step: 2, millis: 500, values: { 'pin:13': 0 } },
      { step: 3, millis: 1000, values: { 'pin:13': 1 } },
    ];
    // Viewing [0.25, 0.75] across plotW=500 starting at padLeft=50
    const xs = computeSampleXPositions(samples, 50, 500, { start: 0.25, end: 0.75 });
    expect(xs[0]).toBeCloseTo(-200, 5);
    expect(xs[1]).toBeCloseTo(300, 5);
    expect(xs[2]).toBeCloseTo(800, 5);
  });

  it('zooms circuit viewport keeping world point under cursor fixed and clamping zoom', () => {
    const anchorX = 320;
    const anchorY = 180;
    const initial = { zoom: 1, panX: 40, panY: -20 };
    const worldXBefore = (anchorX - initial.panX) / initial.zoom;
    const worldYBefore = (anchorY - initial.panY) / initial.zoom;

    const zoomed = zoomCircuitViewport(initial, anchorX, anchorY, 1.5);
    const worldXAfter = (anchorX - zoomed.panX) / zoomed.zoom;
    const worldYAfter = (anchorY - zoomed.panY) / zoomed.zoom;
    expect(worldXAfter).toBeCloseTo(worldXBefore, 5);
    expect(worldYAfter).toBeCloseTo(worldYBefore, 5);

    expect(zoomCircuitViewport(DEFAULT_CIRCUIT_VIEWPORT, 0, 0, 10).zoom).toBe(MAX_CIRCUIT_ZOOM);
    expect(zoomCircuitViewport(DEFAULT_CIRCUIT_VIEWPORT, 0, 0, 0.01).zoom).toBe(MIN_CIRCUIT_ZOOM);
  });
});

describe('buildHoldPolyline', () => {
  it('holds each value until the next sample so edges are vertical, never ramps', () => {
    const pts = buildHoldPolyline([0, 10, 20, 30], [0, 5, undefined, 10], (v) => 100 - v);
    expect(pts).toEqual([
      { x: 0, y: 100 },
      { x: 10, y: 100 },
      { x: 10, y: 95 },
      { x: 30, y: 95 },
      { x: 30, y: 90 },
    ]);
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y).toBe(true);
    }
    expect(buildHoldPolyline([], [], (v) => v)).toEqual([]);
  });
});

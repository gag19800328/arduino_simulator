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
  computeSampleXPositions,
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
    const xs = computeSampleXPositions(samples, 'time', 50, 500, { start: 0.25, end: 0.75 });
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

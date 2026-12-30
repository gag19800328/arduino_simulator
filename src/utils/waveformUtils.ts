import type { DeclaredVariableInfo, PinUsage } from '../generator/arduinoGenerator';
import type { SimSnapshot } from '../simulator/arduinoSimulator';

export type WaveformChannelKind = 'digital' | 'analog' | 'variable';
export type WaveformAxisMode = 'step' | 'time';

export interface WaveformViewport {
  start: number;
  end: number;
}

export const DEFAULT_WAVEFORM_VIEWPORT: WaveformViewport = { start: 0, end: 1 };
export const MIN_WAVEFORM_ZOOM = 0.5;
export const MAX_WAVEFORM_ZOOM = 20;

export function getWaveformZoom(viewport: WaveformViewport): number {
  return 1 / Math.max(1e-6, viewport.end - viewport.start);
}

export function zoomWaveformViewport(
  viewport: WaveformViewport,
  anchorRatio: number,
  zoomFactor: number,
): WaveformViewport {
  const clampedAnchor = Math.max(0, Math.min(1, anchorRatio));
  const curSpan = Math.max(1e-6, viewport.end - viewport.start);
  const nextZoom = Math.max(
    MIN_WAVEFORM_ZOOM,
    Math.min(MAX_WAVEFORM_ZOOM, (1 / curSpan) * zoomFactor),
  );
  const nextSpan = 1 / nextZoom;
  const anchorData = viewport.start + clampedAnchor * curSpan;
  let nextStart = anchorData - clampedAnchor * nextSpan;
  if (nextSpan <= 1) {
    nextStart = Math.max(0, Math.min(1 - nextSpan, nextStart));
  } else {
    nextStart = Math.max(0.2 - nextSpan, Math.min(0.8, nextStart));
  }
  return { start: nextStart, end: nextStart + nextSpan };
}

export function panWaveformViewport(
  viewport: WaveformViewport,
  deltaPlotRatio: number,
): WaveformViewport {
  const span = Math.max(1e-6, viewport.end - viewport.start);
  let nextStart = viewport.start - deltaPlotRatio * span;
  if (span < 1 - 1e-6) {
    nextStart = Math.max(0, Math.min(1 - span, nextStart));
  } else {
    nextStart = Math.max(0.2 - span, Math.min(0.8, nextStart));
  }
  return { start: nextStart, end: nextStart + span };
}

export interface WaveformChannel {
  id: string; // e.g. 'pin:LED_BUILTIN', 'pin:9', 'var:var_brightness'
  label: string;
  kind: WaveformChannelKind;
  defaultColor: string;
}

export interface WaveformSample {
  step: number;
  millis: number;
  values: Record<string, number>;
  stringValues?: Record<string, string>;
}

export const DEFAULT_WAVEFORM_COLORS = [
  '#22c55e', // 綠
  '#38bdf8', // 天藍
  '#facc15', // 亮黃
  '#f472b6', // 粉紅
  '#a78bfa', // 紫
  '#fb923c', // 橘
  '#2dd4bf', // 青綠
  '#f87171', // 紅
] as const;

export function pickDefaultColor(index: number): string {
  return DEFAULT_WAVEFORM_COLORS[index % DEFAULT_WAVEFORM_COLORS.length];
}

/**
 * Discovers all available waveform channels from transpiled metadata + live simulator snapshot.
 * - Digital pins (`OUTPUT` / `INPUT` / `INPUT_PULLUP`) -> 'digital' (0/1 square wave)
 * - PWM / Analog / Servo pins -> 'analog' (numeric range)
 * - Numeric variables (`int` / `float`) -> 'variable' (numeric range; Strings excluded)
 */
export function collectWaveformChannels(
  usedPins: PinUsage[],
  variables: DeclaredVariableInfo[],
  snapshot: SimSnapshot,
): WaveformChannel[] {
  const channels: WaveformChannel[] = [];
  const seen = new Set<string>();
  let colorIdx = 0;

  // 1. Pins from static analysis + live simulator pin states
  const pinOrder = new Map<string, WaveformChannelKind>();
  for (const p of usedPins) {
    const livePin = snapshot.pins[p.pin];
    if (p.mode === 'I2C' && !livePin) continue;
    const kind: WaveformChannelKind =
      livePin?.mode === 'PWM' || livePin?.mode === 'SERVO' || p.mode === 'ANALOG_IN' || p.mode === 'SERVO'
        ? 'analog'
        : 'digital';
    pinOrder.set(p.pin, kind);
  }
  for (const [pin, state] of Object.entries(snapshot.pins)) {
    const kind: WaveformChannelKind =
      state.mode === 'PWM' || state.mode === 'SERVO' ? 'analog' : 'digital';
    pinOrder.set(pin, kind);
  }

  for (const [pin, kind] of pinOrder.entries()) {
    const id = `pin:${pin}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const label = pin === 'LED_BUILTIN' ? 'LED_BUILTIN (13)' : `腳位 ${pin}`;
    channels.push({
      id,
      label,
      kind,
      defaultColor: pickDefaultColor(colorIdx++),
    });
  }

  // 2. Numeric global variables
  for (const v of variables) {
    if (v.cType === 'String') continue;
    const id = `var:${v.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    channels.push({
      id,
      label: `變數 ${v.name}`,
      kind: 'variable',
      defaultColor: pickDefaultColor(colorIdx++),
    });
  }

  return channels;
}

/**
 * Extracts a single numeric sample point (plus optional String variable snapshots) from a simulator snapshot.
 */
export function extractWaveformSample(snapshot: SimSnapshot): WaveformSample {
  const values: Record<string, number> = {};
  let stringValues: Record<string, string> | undefined;

  for (const [pin, state] of Object.entries(snapshot.pins)) {
    values[`pin:${pin}`] = state.value;
  }

  for (const [varId, state] of Object.entries(snapshot.variables)) {
    if (state.cType !== 'String') {
      const n = typeof state.value === 'boolean' ? (state.value ? 1 : 0) : Number(state.value);
      values[`var:${varId}`] = Number.isFinite(n) ? n : 0;
    } else {
      if (!stringValues) stringValues = {};
      stringValues[`var:${varId}`] = String(state.value);
    }
  }

  const sample: WaveformSample = {
    step: snapshot.stepCount,
    millis: snapshot.virtualMillis,
    values,
  };
  if (stringValues) {
    sample.stringValues = stringValues;
  }
  return sample;
}

/**
 * Computes nice Y-axis [min, max] bounds across visible analog/variable channels.
 */
export function computeNumericRange(
  samples: WaveformSample[],
  channelIds: string[],
): { min: number; max: number } {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (const sample of samples) {
    for (const id of channelIds) {
      const v = sample.values[id];
      if (typeof v === 'number' && Number.isFinite(v)) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
  }

  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return { min: 0, max: 100 };
  }
  if (min === max) {
    const pad = Math.max(1, Math.abs(min) * 0.2);
    return { min: Math.floor(min - pad), max: Math.ceil(max + pad) };
  }
  const span = max - min;
  const pad = span * 0.1;
  return {
    min: min >= 0 && min - pad < 0 ? 0 : Math.floor((min - pad) * 10) / 10,
    max: Math.ceil((max + pad) * 10) / 10,
  };
}

/**
 * Computes canvas X coordinates for each waveform sample under either
 * equal-spaced Step mode or proportional virtualMillis Time mode (Improvement #5),
 * mapped through the active horizontal viewport [start, end].
 */
export function computeSampleXPositions(
  samples: WaveformSample[],
  axisMode: WaveformAxisMode,
  padLeft: number,
  plotW: number,
  viewport: WaveformViewport = DEFAULT_WAVEFORM_VIEWPORT,
): number[] {
  const count = samples.length;
  if (count === 0) return [];
  const viewSpan = Math.max(1e-6, viewport.end - viewport.start);
  const mapU = (u: number): number => padLeft + ((u - viewport.start) / viewSpan) * plotW;

  if (count === 1) return [mapU(1)];

  if (axisMode === 'time') {
    const tMin = samples[0].millis;
    const tMax = samples[count - 1].millis;
    const span = tMax - tMin;
    if (span > 0) {
      return samples.map((s) => mapU((s.millis - tMin) / span));
    }
  }

  return samples.map((_, idx) => mapU(idx / (count - 1)));
}

/**
 * Sample-and-hold polyline for a numeric channel: each value is held until the next
 * sample, then jumps vertically (pin levels and variables change instantly, never ramp).
 * Samples without a numeric value are skipped; the previous value keeps being held.
 */
export function buildHoldPolyline(
  xPositions: number[],
  values: Array<number | undefined>,
  yForValue: (value: number) => number,
): Array<{ x: number; y: number }> {
  const points: Array<{ x: number; y: number }> = [];
  let prevY: number | null = null;
  for (let i = 0; i < values.length; i++) {
    const val = values[i];
    if (typeof val !== 'number') continue;
    const x = xPositions[i];
    const y = yForValue(val);
    if (prevY === null) {
      points.push({ x, y });
    } else {
      points.push({ x, y: prevY });
      if (y !== prevY) points.push({ x, y });
    }
    prevY = y;
  }
  return points;
}

/**
 * Finds the index of the sample whose rendered X coordinate is closest to targetX.
 */
export function findNearestSampleIndex(xPositions: number[], targetX: number): number {
  if (xPositions.length === 0) return -1;
  let bestIdx = 0;
  let bestDist = Math.abs(xPositions[0] - targetX);
  for (let i = 1; i < xPositions.length; i++) {
    const d = Math.abs(xPositions[i] - targetX);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

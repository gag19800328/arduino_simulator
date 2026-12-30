import type { DeclaredVariableInfo, PinUsage } from '../generator/arduinoGenerator';
import type { SimSnapshot } from '../simulator/arduinoSimulator';
import { getPwmFrequencyHz } from '../circuit/circuitSolver';

export type WaveformChannelKind = 'digital' | 'analog' | 'variable';
export type WaveformAxisMode = 'step' | 'time';

export const WAVEFORM_TIME_DIVS = 10;
/** Selectable timebases in ms per division: 1 µs, 10 µs, 100 µs, 1 ms, 10 ms, 100 ms. */
export const WAVEFORM_TIME_PER_DIV_MS = [0.001, 0.01, 0.1, 1, 10, 100] as const;
export const DEFAULT_WAVEFORM_TIME_PER_DIV_MS = 10;

export interface WaveformTimeWindow {
  startMs: number;
  spanMs: number;
}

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
  /** Channel ids whose pin is driven by analogWrite() at this sample (value = 0..255 duty). */
  pwmChannels?: string[];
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
  const pwmChannels: string[] = [];
  let stringValues: Record<string, string> | undefined;

  for (const [pin, state] of Object.entries(snapshot.pins)) {
    values[`pin:${pin}`] = state.value;
    if (state.mode === 'PWM') pwmChannels.push(`pin:${pin}`);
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
  if (pwmChannels.length > 0) sample.pwmChannels = pwmChannels;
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
 * Computes canvas X coordinates for step mode: samples are equally spaced and mapped
 * through the active horizontal viewport [start, end].
 */
export function computeSampleXPositions(
  samples: WaveformSample[],
  padLeft: number,
  plotW: number,
  viewport: WaveformViewport = DEFAULT_WAVEFORM_VIEWPORT,
): number[] {
  const count = samples.length;
  const viewSpan = Math.max(1e-6, viewport.end - viewport.start);
  return samples.map((_, idx) => {
    const u = count === 1 ? 1 : idx / (count - 1);
    return padLeft + ((u - viewport.start) / viewSpan) * plotW;
  });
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

export function formatWaveformTimePerDiv(ms: number): string {
  return ms < 1 ? `${Math.round(ms * 1000)} µs/div` : `${ms} ms/div`;
}

/** Formats an absolute simulated time with enough decimals for the selected timebase. */
export function formatWaveformTime(ms: number, timePerDivMs: number): string {
  const decimals = timePerDivMs >= 1 ? 0 : timePerDivMs >= 0.1 ? 1 : timePerDivMs >= 0.01 ? 2 : 3;
  return `${ms.toFixed(decimals)} ms`;
}

/** Index of the sample whose values are in effect at `tMs`, or -1 before the first sample. */
export function findHeldSampleIndex(samples: WaveformSample[], tMs: number): number {
  let lo = 0;
  let hi = samples.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].millis <= tMs) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

export function isPwmChannel(samples: WaveformSample[], channelId: string): boolean {
  return samples.some((s) => s.pwmChannels?.includes(channelId));
}

export function getPwmChannelFrequencyHz(channelId: string): number {
  return getPwmFrequencyHz(channelId.replace(/^pin:/, ''));
}

/**
 * Chooses which slice of the recording a timebase shows. `requestedStartMs` is set once the user
 * pans; otherwise the window follows the newest data. A window too short to hold a PWM cycle
 * is lined up on the latest PWM rising edge, like a scope trigger, so an edge is always visible.
 */
export function computeWaveformTimeWindow(
  samples: WaveformSample[],
  timePerDivMs: number,
  requestedStartMs: number | null,
  pwmChannelIds: string[] = [],
): WaveformTimeWindow {
  const spanMs = timePerDivMs * WAVEFORM_TIME_DIVS;
  if (samples.length === 0) return { startMs: 0, spanMs };
  const first = samples[0].millis;
  const last = samples[samples.length - 1].millis;
  const maxStart = Math.max(first, last - spanMs);
  if (requestedStartMs !== null) {
    return { startMs: Math.max(first, Math.min(maxStart, requestedStartMs)), spanMs };
  }
  const beforeEdge = spanMs * 0.2;
  for (const id of pwmChannelIds) {
    const periodMs = 1000 / getPwmChannelFrequencyHz(id);
    if (spanMs >= periodMs * 2) continue;
    const latestEdge = Math.floor((maxStart + beforeEdge) / periodMs) * periodMs;
    for (let edge = latestEdge; edge - beforeEdge >= first; edge -= periodMs) {
      const held = samples[findHeldSampleIndex(samples, edge)];
      const value = held?.values[id] ?? 0;
      if (held?.pwmChannels?.includes(id) && value > 0 && value < 255) {
        return { startMs: edge - beforeEdge, spanMs };
      }
    }
  }
  return { startMs: maxStart, spanMs };
}

export interface LogicSegment {
  startMs: number;
  endMs: number;
  /** 0 / 1 for a steady level; 'band' where PWM cycles are too dense to draw individually. */
  level: 0 | 1 | 'band';
  duty: number;
}

/**
 * Turns the samples of one pin into HIGH/LOW stretches inside a time window. PWM samples expand
 * into their real carrier cycles (phase-locked to t = 0) at the pin's analogWrite() frequency.
 */
export function buildLogicSegments(
  samples: WaveformSample[],
  channelId: string,
  window: WaveformTimeWindow,
  minCycleMs: number,
): LogicSegment[] {
  const segments: LogicSegment[] = [];
  const push = (startMs: number, endMs: number, level: LogicSegment['level'], duty: number) => {
    if (endMs <= startMs) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.level === level && prev.endMs === startMs && (level !== 'band' || prev.duty === duty)) {
      prev.endMs = endMs;
    } else {
      segments.push({ startMs, endMs, level, duty });
    }
  };
  const windowEnd = window.startMs + window.spanMs;
  const periodMs = 1000 / getPwmChannelFrequencyHz(channelId);

  for (let i = Math.max(0, findHeldSampleIndex(samples, window.startMs)); i < samples.length - 1; i++) {
    const from = Math.max(window.startMs, samples[i].millis);
    const to = Math.min(windowEnd, samples[i + 1].millis);
    if (samples[i].millis >= windowEnd) break;
    const value = samples[i].values[channelId];
    if (typeof value !== 'number' || to <= from) continue;
    const duty = Math.max(0, Math.min(1, value / 255));
    if (!samples[i].pwmChannels?.includes(channelId) || duty === 0 || duty === 1) {
      push(from, to, value > 0 ? 1 : 0, value > 0 ? 1 : 0);
    } else if (periodMs < minCycleMs) {
      push(from, to, 'band', duty);
    } else {
      for (let cycle = Math.floor(from / periodMs); cycle * periodMs < to; cycle++) {
        const rise = cycle * periodMs;
        const fall = rise + duty * periodMs;
        push(Math.max(from, rise), Math.min(to, fall), 1, duty);
        // Same expression as the next cycle's rise, so neighbouring segments share an exact edge.
        push(Math.max(from, fall), Math.min(to, (cycle + 1) * periodMs), 0, duty);
      }
    }
  }
  return segments;
}

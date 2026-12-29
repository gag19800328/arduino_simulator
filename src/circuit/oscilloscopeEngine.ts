import type { NetSignalInfo } from './circuitSolver';

export const SCOPE_H_DIVS = 10;
export const SCOPE_V_DIVS = 8;

export const SCOPE_VOLTS_PER_DIV = [0.1, 0.2, 0.5, 1, 2, 5] as const;
export const SCOPE_TIME_PER_DIV_MS = [
  0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000,
] as const;

export type ScopeCoupling = 'DC' | 'AC' | 'GND';
export type ScopeTriggerMode = 'auto' | 'normal' | 'single';
export type ScopeTriggerSlope = 'rising' | 'falling';
export type ScopeTriggerStatus = 'AUTO' | 'TRIG' | 'WAIT' | 'STOP';
export type ScopeCursorMode = 'off' | 'time' | 'voltage';
export type ScopeChannelKey = 'ch1' | 'ch2';

export interface ScopeChannelSettings {
  enabled: boolean;
  coupling: ScopeCoupling;
  voltsPerDiv: number;
  offsetDiv: number;
  probeAttn: 1 | 10;
}

export interface ScopeSettings {
  ch1: ScopeChannelSettings;
  ch2: ScopeChannelSettings;
  timePerDivMs: number;
  horizOffsetDiv: number;
  triggerSource: ScopeChannelKey;
  triggerSlope: ScopeTriggerSlope;
  triggerLevelV: number;
  triggerMode: ScopeTriggerMode;
  running: boolean;
  cursorMode: ScopeCursorMode;
  cursorChannel: ScopeChannelKey;
  cursorX1: number; // 0..1 across horizontal plot
  cursorX2: number; // 0..1 across horizontal plot
  cursorY1: number; // 0..1 top-to-bottom across vertical plot
  cursorY2: number; // 0..1 top-to-bottom across vertical plot
}

export const DEFAULT_SCOPE_SETTINGS: ScopeSettings = {
  ch1: {
    enabled: true,
    coupling: 'DC',
    voltsPerDiv: 2,
    offsetDiv: -1,
    probeAttn: 1,
  },
  ch2: {
    enabled: true,
    coupling: 'DC',
    voltsPerDiv: 2,
    offsetDiv: -3,
    probeAttn: 1,
  },
  timePerDivMs: 5,
  horizOffsetDiv: 0,
  triggerSource: 'ch1',
  triggerSlope: 'rising',
  triggerLevelV: 2.5,
  triggerMode: 'auto',
  running: true,
  cursorMode: 'off',
  cursorChannel: 'ch1',
  cursorX1: 0.25,
  cursorX2: 0.75,
  cursorY1: 0.25,
  cursorY2: 0.75,
};

export interface ScopeHistoryEvent {
  tMs: number;
  ch1: NetSignalInfo | null;
  ch2: NetSignalInfo | null;
  gndVoltage: number;
  gndConnected: boolean;
}

export interface ScopeFrame {
  ch1: Float64Array;
  ch2: Float64Array;
  tStartMs: number;
  tEndMs: number;
  totalSpanMs: number;
  trigFrac: number;
  status: ScopeTriggerStatus;
  triggered: boolean;
  triggerTimeMs: number | null;
  singleCompleted: boolean;
}

export interface ScopeChannelMeasurements {
  vMax: number;
  vMin: number;
  vpp: number;
  vAvg: number;
  vRms: number;
  frequencyHz: number | null;
  periodMs: number | null;
  dutyPercent: number | null;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Evaluates a solved net signal relative to the scope GND reference at timestamp `tMs`.
 */
export function evaluateSignalAt(
  signal: NetSignalInfo | null,
  gndVoltage: number,
  tMs: number,
): number {
  if (!signal) return 0;
  if (signal.kind === 'dc' || signal.frequencyHz <= 0) {
    return signal.dcVoltage - gndVoltage;
  }
  const periodMs = 1000 / signal.frequencyHz;
  const phase = (((tMs % periodMs) + periodMs) % periodMs) / periodMs;
  const instantaneous = phase < signal.dutyCycle ? signal.highVoltage : signal.lowVoltage;
  return instantaneous - gndVoltage;
}

function applyCoupling(raw: Float64Array, coupling: ScopeCoupling, probeAttn: 1 | 10): Float64Array {
  const n = raw.length;
  const out = new Float64Array(n);
  if (coupling === 'GND' || n === 0) return out;

  if (coupling === 'AC') {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += raw[i];
    const mean = sum / n;
    for (let i = 0; i < n; i++) out[i] = (raw[i] - mean) * probeAttn;
    return out;
  }

  for (let i = 0; i < n; i++) out[i] = raw[i] * probeAttn;
  return out;
}

function crossingTime(
  tPrev: number,
  vPrev: number,
  tCurr: number,
  vCurr: number,
  level: number,
  slope: ScopeTriggerSlope,
): number | null {
  if (slope === 'rising') {
    if (vPrev < level && vCurr >= level) {
      const dv = vCurr - vPrev;
      const frac = dv > 1e-9 ? (level - vPrev) / dv : 0.5;
      return tPrev + frac * (tCurr - tPrev);
    }
  } else {
    if (vPrev > level && vCurr <= level) {
      const dv = vPrev - vCurr;
      const frac = dv > 1e-9 ? (vPrev - level) / dv : 0.5;
      return tPrev + frac * (tCurr - tPrev);
    }
  }
  return null;
}

const HISTORY_RETENTION_MS = 15000;

/**
 * Stateful Digital Storage Oscilloscope acquisition engine supporting:
 * - History ring buffer with exact event-timestamp retention (captures 4 ms button bounce!)
 * - DC / AC / GND coupling & 1× / 10× probe attenuation
 * - Auto / Normal / Single trigger modes with rising/falling edge detection
 */
export class OscilloscopeAcquisition {
  private events: ScopeHistoryEvent[] = [];
  private lastCapturedFrame: ScopeFrame | null = null;
  private lastTriggeredFrame: ScopeFrame | null = null;
  private singleArmedAtMs: number | null = null;
  private pendingSingleTriggerMs: number | null = null;
  private frozenSingleFrame: ScopeFrame | null = null;

  clear(): void {
    this.events = [];
    this.lastCapturedFrame = null;
    this.lastTriggeredFrame = null;
    this.singleArmedAtMs = null;
    this.pendingSingleTriggerMs = null;
    this.frozenSingleFrame = null;
  }

  getLatestEvent(): ScopeHistoryEvent | null {
    return this.events.length > 0 ? this.events[this.events.length - 1] : null;
  }

  pushEvent(event: ScopeHistoryEvent): void {
    if (this.events.length > 0 && event.tMs < this.events[this.events.length - 1].tMs) {
      // Guard against non-monotonic timestamps by clamping
      this.events.push({ ...event, tMs: this.events[this.events.length - 1].tMs });
    } else {
      this.events.push(event);
    }

    const cutoff = event.tMs - HISTORY_RETENTION_MS;
    if (this.events.length > 2) {
      let keepFrom = 0;
      for (let i = 0; i < this.events.length - 1; i++) {
        if (this.events[i + 1].tMs <= cutoff) {
          keepFrom = i + 1;
        } else {
          break;
        }
      }
      if (keepFrom > 0) {
        this.events = this.events.slice(keepFrom);
      }
    }
  }

  armSingle(nowMs: number): void {
    this.singleArmedAtMs = nowMs;
    this.pendingSingleTriggerMs = null;
    this.frozenSingleFrame = null;
  }

  resetSingle(): void {
    this.singleArmedAtMs = null;
    this.pendingSingleTriggerMs = null;
    this.frozenSingleFrame = null;
  }

  private getEventAt(tMs: number): ScopeHistoryEvent | null {
    const list = this.events;
    if (list.length === 0) return null;
    if (tMs < list[0].tMs) return list[0];
    let lo = 0;
    let hi = list.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (list[mid].tMs <= tMs) lo = mid;
      else hi = mid - 1;
    }
    return list[lo];
  }

  private evaluateRaw(channel: ScopeChannelKey, tMs: number): number {
    const ev = this.getEventAt(tMs);
    if (!ev) return 0;
    const sig = channel === 'ch1' ? ev.ch1 : ev.ch2;
    return evaluateSignalAt(sig, ev.gndVoltage, tMs);
  }

  private sampleWindow(
    tStartMs: number,
    tEndMs: number,
    settings: ScopeSettings,
    sampleCount: number,
  ): { ch1: Float64Array; ch2: Float64Array } {
    const n = Math.max(2, sampleCount);
    const ch1Raw = new Float64Array(n);
    const ch2Raw = new Float64Array(n);
    const span = tEndMs - tStartMs;
    for (let i = 0; i < n; i++) {
      const t = tStartMs + (span * i) / (n - 1);
      ch1Raw[i] = this.evaluateRaw('ch1', t);
      ch2Raw[i] = this.evaluateRaw('ch2', t);
    }
    return {
      ch1: applyCoupling(ch1Raw, settings.ch1.coupling, settings.ch1.probeAttn),
      ch2: applyCoupling(ch2Raw, settings.ch2.coupling, settings.ch2.probeAttn),
    };
  }

  /**
   * Builds a dense sorted list of probe timestamps combining a uniform grid
   * with exact history event boundaries so ultra-short switch bounces are never skipped.
   */
  private buildSearchTimestamps(searchStartMs: number, searchEndMs: number, gridSteps: number): number[] {
    if (searchEndMs <= searchStartMs) return [searchStartMs];
    const ts: number[] = [];
    const step = (searchEndMs - searchStartMs) / gridSteps;
    for (let i = 0; i <= gridSteps; i++) {
      ts.push(searchStartMs + i * step);
    }
    const eps = 0.002;
    for (const ev of this.events) {
      if (ev.tMs >= searchStartMs && ev.tMs <= searchEndMs) {
        if (ev.tMs - eps >= searchStartMs) ts.push(ev.tMs - eps);
        ts.push(ev.tMs);
        if (ev.tMs + eps <= searchEndMs) ts.push(ev.tMs + eps);
      }
    }
    ts.sort((a, b) => a - b);
    const dedup: number[] = [];
    for (const t of ts) {
      if (dedup.length === 0 || t - dedup[dedup.length - 1] > 0.0005) {
        dedup.push(t);
      }
    }
    return dedup;
  }

  private findTriggerCrossing(
    searchStartMs: number,
    searchEndMs: number,
    settings: ScopeSettings,
    preferLatest: boolean,
  ): number | null {
    const chKey = settings.triggerSource;
    const chCfg = settings[chKey];
    if (chCfg.coupling === 'GND') return null;

    // For AC coupling, approximate DC mean across the search window for trigger comparison
    let dcOffset = 0;
    const times = this.buildSearchTimestamps(searchStartMs, searchEndMs, 360);
    if (times.length < 2) return null;

    const vals = new Float64Array(times.length);
    for (let i = 0; i < times.length; i++) {
      vals[i] = this.evaluateRaw(chKey, times[i]);
    }
    if (chCfg.coupling === 'AC') {
      let sum = 0;
      for (let i = 0; i < vals.length; i++) sum += vals[i];
      dcOffset = sum / vals.length;
    }

    const level = settings.triggerLevelV;
    const attn = chCfg.probeAttn;

    if (preferLatest) {
      for (let i = times.length - 1; i >= 1; i--) {
        const vPrev = (vals[i - 1] - dcOffset) * attn;
        const vCurr = (vals[i] - dcOffset) * attn;
        const hit = crossingTime(times[i - 1], vPrev, times[i], vCurr, level, settings.triggerSlope);
        if (hit !== null) return hit;
      }
      return null;
    }

    for (let i = 1; i < times.length; i++) {
      const vPrev = (vals[i - 1] - dcOffset) * attn;
      const vCurr = (vals[i] - dcOffset) * attn;
      const hit = crossingTime(times[i - 1], vPrev, times[i], vCurr, level, settings.triggerSlope);
      if (hit !== null) return hit;
    }
    return null;
  }

  sampleFrame(nowMs: number, settings: ScopeSettings, sampleCount = 500): ScopeFrame {
    const totalSpanMs = settings.timePerDivMs * SCOPE_H_DIVS;
    const trigFrac = clamp(0.5 + settings.horizOffsetDiv / SCOPE_H_DIVS, 0.05, 0.95);
    const preSpanMs = totalSpanMs * trigFrac;
    const postSpanMs = totalSpanMs * (1 - trigFrac);

    if (!settings.running) {
      if (this.frozenSingleFrame) {
        return { ...this.frozenSingleFrame, status: 'STOP', singleCompleted: false };
      }
      if (this.lastCapturedFrame) {
        return { ...this.lastCapturedFrame, status: 'STOP', singleCompleted: false };
      }
      const empty = new Float64Array(sampleCount);
      return {
        ch1: empty,
        ch2: empty.slice(),
        tStartMs: nowMs - preSpanMs,
        tEndMs: nowMs + postSpanMs,
        totalSpanMs,
        trigFrac,
        status: 'STOP',
        triggered: false,
        triggerTimeMs: null,
        singleCompleted: false,
      };
    }

    // SINGLE mode: arm -> capture first qualifying edge -> wait for post-trigger window -> freeze
    if (settings.triggerMode === 'single') {
      if (this.frozenSingleFrame) {
        return { ...this.frozenSingleFrame, status: 'STOP', singleCompleted: false };
      }
      if (this.singleArmedAtMs === null) {
        this.armSingle(nowMs);
      }

      if (this.pendingSingleTriggerMs === null) {
        const hit = this.findTriggerCrossing(this.singleArmedAtMs!, nowMs, settings, false);
        if (hit === null) {
          if (this.lastCapturedFrame) {
            return { ...this.lastCapturedFrame, status: 'WAIT', singleCompleted: false };
          }
          const empty = new Float64Array(sampleCount);
          return {
            ch1: empty,
            ch2: empty.slice(),
            tStartMs: nowMs - preSpanMs,
            tEndMs: nowMs + postSpanMs,
            totalSpanMs,
            trigFrac,
            status: 'WAIT',
            triggered: false,
            triggerTimeMs: null,
            singleCompleted: false,
          };
        }
        this.pendingSingleTriggerMs = hit;
      }

      const trigT = this.pendingSingleTriggerMs;
      const tStartMs = trigT - preSpanMs;
      const tEndMs = trigT + postSpanMs;
      const { ch1, ch2 } = this.sampleWindow(tStartMs, tEndMs, settings, sampleCount);

      if (nowMs >= tEndMs) {
        const frame: ScopeFrame = {
          ch1,
          ch2,
          tStartMs,
          tEndMs,
          totalSpanMs,
          trigFrac,
          status: 'STOP',
          triggered: true,
          triggerTimeMs: trigT,
          singleCompleted: true,
        };
        this.frozenSingleFrame = frame;
        this.lastCapturedFrame = frame;
        this.lastTriggeredFrame = frame;
        return frame;
      }

      const livePartial: ScopeFrame = {
        ch1,
        ch2,
        tStartMs,
        tEndMs,
        totalSpanMs,
        trigFrac,
        status: 'TRIG',
        triggered: true,
        triggerTimeMs: trigT,
        singleCompleted: false,
      };
      this.lastCapturedFrame = livePartial;
      return livePartial;
    }

    // AUTO / NORMAL trigger search
    const searchLookback =
      settings.triggerMode === 'normal'
        ? Math.max(totalSpanMs * 2, 1500)
        : Math.max(totalSpanMs * 2, 600);
    const searchEndMs = nowMs - postSpanMs;
    const searchStartMs = searchEndMs - searchLookback;

    // Limit periodic fast search window if signal is DC/event-based while keeping events covered
    const hit =
      searchEndMs > searchStartMs
        ? this.findTriggerCrossing(searchStartMs, searchEndMs, settings, true)
        : null;

    if (hit !== null) {
      const tStartMs = hit - preSpanMs;
      const tEndMs = hit + postSpanMs;
      const { ch1, ch2 } = this.sampleWindow(tStartMs, tEndMs, settings, sampleCount);
      const frame: ScopeFrame = {
        ch1,
        ch2,
        tStartMs,
        tEndMs,
        totalSpanMs,
        trigFrac,
        status: 'TRIG',
        triggered: true,
        triggerTimeMs: hit,
        singleCompleted: false,
      };
      this.lastCapturedFrame = frame;
      this.lastTriggeredFrame = frame;
      return frame;
    }

    if (settings.triggerMode === 'normal') {
      if (this.lastTriggeredFrame) {
        return { ...this.lastTriggeredFrame, status: 'WAIT', singleCompleted: false };
      }
      const empty = new Float64Array(sampleCount);
      return {
        ch1: empty,
        ch2: empty.slice(),
        tStartMs: nowMs - totalSpanMs,
        tEndMs: nowMs,
        totalSpanMs,
        trigFrac,
        status: 'WAIT',
        triggered: false,
        triggerTimeMs: null,
        singleCompleted: false,
      };
    }

    // AUTO free-run fallback
    const tStartMs = nowMs - totalSpanMs;
    const tEndMs = nowMs;
    const { ch1, ch2 } = this.sampleWindow(tStartMs, tEndMs, settings, sampleCount);
    const frame: ScopeFrame = {
      ch1,
      ch2,
      tStartMs,
      tEndMs,
      totalSpanMs,
      trigFrac,
      status: 'AUTO',
      triggered: false,
      triggerTimeMs: null,
      singleCompleted: false,
    };
    this.lastCapturedFrame = frame;
    return frame;
  }
}

/**
 * Computes classic oscilloscope automatic measurements from a captured sample array.
 */
export function computeChannelMeasurements(
  values: Float64Array,
  totalSpanMs: number,
): ScopeChannelMeasurements {
  const n = values.length;
  if (n === 0) {
    return {
      vMax: 0,
      vMin: 0,
      vpp: 0,
      vAvg: 0,
      vRms: 0,
      frequencyHz: null,
      periodMs: null,
      dutyPercent: null,
    };
  }

  let vMax = Number.NEGATIVE_INFINITY;
  let vMin = Number.POSITIVE_INFINITY;
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (v > vMax) vMax = v;
    if (v < vMin) vMin = v;
    sum += v;
    sumSq += v * v;
  }
  const vpp = vMax - vMin;
  const vAvg = sum / n;
  const vRms = Math.sqrt(sumSq / n);

  let frequencyHz: number | null = null;
  let periodMs: number | null = null;
  let dutyPercent: number | null = null;

  if (vpp >= 0.2 && n >= 4 && totalSpanMs > 0) {
    const mid = (vMax + vMin) / 2;
    const hyst = Math.max(0.02, vpp * 0.1);
    const highThr = mid + hyst;
    const lowThr = mid - hyst;
    const dt = totalSpanMs / (n - 1);

    let state: 'high' | 'low' = values[0] >= mid ? 'high' : 'low';
    const risingTimes: number[] = [];
    const fallingTimes: number[] = [];
    let highSamples = 0;

    for (let i = 0; i < n; i++) {
      if (values[i] >= mid) highSamples += 1;
      if (i === 0) continue;
      const vPrev = values[i - 1];
      const vCurr = values[i];
      if (state === 'low' && vCurr >= highThr) {
        const hit = crossingTime((i - 1) * dt, vPrev, i * dt, vCurr, mid, 'rising');
        risingTimes.push(hit ?? i * dt);
        state = 'high';
      } else if (state === 'high' && vCurr <= lowThr) {
        const hit = crossingTime((i - 1) * dt, vPrev, i * dt, vCurr, mid, 'falling');
        fallingTimes.push(hit ?? i * dt);
        state = 'low';
      }
    }

    if (risingTimes.length >= 2) {
      const totalPeriod = risingTimes[risingTimes.length - 1] - risingTimes[0];
      const cycles = risingTimes.length - 1;
      const avgPeriod = totalPeriod / cycles;
      if (avgPeriod > 0) {
        periodMs = avgPeriod;
        frequencyHz = 1000 / avgPeriod;
        // Measure duty across complete rising->falling->rising cycles when available
        let highSum = 0;
        let cycleCount = 0;
        for (let r = 0; r < risingTimes.length - 1; r++) {
          const rStart = risingTimes[r];
          const rEnd = risingTimes[r + 1];
          const fBetween = fallingTimes.find((ft) => ft > rStart && ft < rEnd);
          if (fBetween !== undefined) {
            highSum += (fBetween - rStart) / (rEnd - rStart);
            cycleCount += 1;
          }
        }
        dutyPercent =
          cycleCount > 0 ? (highSum / cycleCount) * 100 : (highSamples / n) * 100;
      }
    } else if (fallingTimes.length >= 2) {
      const totalPeriod = fallingTimes[fallingTimes.length - 1] - fallingTimes[0];
      const cycles = fallingTimes.length - 1;
      const avgPeriod = totalPeriod / cycles;
      if (avgPeriod > 0) {
        periodMs = avgPeriod;
        frequencyHz = 1000 / avgPeriod;
        dutyPercent = (highSamples / n) * 100;
      }
    }
  }

  return { vMax, vMin, vpp, vAvg, vRms, frequencyHz, periodMs, dutyPercent };
}

function pickNearestScale(target: number, scales: readonly number[]): number {
  for (const s of scales) {
    if (s >= target) return s;
  }
  return scales[scales.length - 1];
}

/**
 * Automatically tunes vertical scale, horizontal timebase, and trigger level
 * to frame the currently connected signals neatly on the DSO graticule.
 */
export function computeAutoSet(
  latestEvent: ScopeHistoryEvent | null,
  current: ScopeSettings,
): ScopeSettings {
  const ch1Sig = current.ch1.enabled ? latestEvent?.ch1 ?? null : null;
  const ch2Sig = current.ch2.enabled ? latestEvent?.ch2 ?? null : null;
  const gndV = latestEvent?.gndVoltage ?? 0;

  const primary =
    ch1Sig && ch1Sig.kind !== 'dc'
      ? { key: 'ch1' as const, sig: ch1Sig }
      : ch2Sig && ch2Sig.kind !== 'dc'
        ? { key: 'ch2' as const, sig: ch2Sig }
        : ch1Sig
          ? { key: 'ch1' as const, sig: ch1Sig }
          : ch2Sig
            ? { key: 'ch2' as const, sig: ch2Sig }
            : null;

  let timePerDivMs = 10;
  let triggerLevelV = 2.5;
  const triggerSource: ScopeChannelKey = primary?.key ?? current.triggerSource;

  if (primary && primary.sig.kind !== 'dc' && primary.sig.frequencyHz > 0) {
    const periodMs = 1000 / primary.sig.frequencyHz;
    // Target ~3 periods across 10 horizontal divisions
    timePerDivMs = pickNearestScale(periodMs * 0.25, SCOPE_TIME_PER_DIV_MS);
    const hi = primary.sig.highVoltage - gndV;
    const lo = primary.sig.lowVoltage - gndV;
    triggerLevelV = Math.round(((hi + lo) / 2) * 10) / 10;
  } else if (primary) {
    const v = primary.sig.dcVoltage - gndV;
    triggerLevelV = v >= 2.5 ? 2.5 : Math.round((v / 2) * 10) / 10;
  }

  const pickVoltsPerDiv = (sig: NetSignalInfo | null, fallback: number): number => {
    if (!sig) return fallback;
    const hi = Math.abs(sig.highVoltage - gndV);
    const lo = Math.abs(sig.lowVoltage - gndV);
    const peak = Math.max(hi, lo, Math.abs(sig.dcVoltage - gndV), 0.5);
    return pickNearestScale(peak / 2.6, SCOPE_VOLTS_PER_DIV);
  };

  const ch1V = pickVoltsPerDiv(ch1Sig, current.ch1.voltsPerDiv);
  const ch2V = pickVoltsPerDiv(ch2Sig, current.ch2.voltsPerDiv);

  return {
    ...current,
    ch1: {
      ...current.ch1,
      voltsPerDiv: ch1V,
      offsetDiv: current.ch1.enabled && current.ch2.enabled ? -0.5 : -2,
    },
    ch2: {
      ...current.ch2,
      voltsPerDiv: ch2V,
      offsetDiv: current.ch1.enabled && current.ch2.enabled ? -3 : -2,
    },
    timePerDivMs,
    horizOffsetDiv: 0,
    triggerSource,
    triggerLevelV,
    triggerMode: 'auto',
    running: true,
  };
}

export function formatTimePerDiv(ms: number): string {
  if (ms < 1) return `${Math.round(ms * 1000)} µs/div`;
  if (ms >= 1000) return `${(ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1)} s/div`;
  return `${ms} ms/div`;
}

export function formatTimeValue(ms: number): string {
  const abs = Math.abs(ms);
  if (abs < 1) return `${(ms * 1000).toFixed(1)} µs`;
  if (abs >= 1000) return `${(ms / 1000).toFixed(3)} s`;
  return `${ms.toFixed(2)} ms`;
}

export function formatFrequency(hz: number | null): string {
  if (hz === null || !Number.isFinite(hz) || hz <= 0) return '--';
  if (hz >= 1_000_000) return `${(hz / 1_000_000).toFixed(2)} MHz`;
  if (hz >= 1000) return `${(hz / 1000).toFixed(2)} kHz`;
  return `${hz >= 100 ? hz.toFixed(1) : hz.toFixed(2)} Hz`;
}

export function formatVoltage(v: number): string {
  if (!Number.isFinite(v)) return '--';
  return `${v.toFixed(2)} V`;
}

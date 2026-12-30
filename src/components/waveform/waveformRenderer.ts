import {
  DEFAULT_WAVEFORM_VIEWPORT,
  WAVEFORM_TIME_DIVS,
  buildHoldPolyline,
  buildLogicSegments,
  computeNumericRange,
  computeSampleXPositions,
  findHeldSampleIndex,
  formatWaveformTime,
  getPwmChannelFrequencyHz,
  type LogicSegment,
  type WaveformChannel,
  type WaveformSample,
  type WaveformTimeWindow,
  type WaveformViewport,
} from '../../utils/waveformUtils';

export interface RenderWaveformOptions {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  samples: WaveformSample[];
  /** Time mode when set; otherwise samples are drawn as evenly spaced steps through `viewport`. */
  timeWindow: WaveformTimeWindow | null;
  viewport?: WaveformViewport;
  activeChannels: WaveformChannel[];
  digitalChannels: WaveformChannel[];
  numericChannels: WaveformChannel[];
  getChannelColor: (ch: WaveformChannel) => string;
  hoverX: number | null;
}

export const WAVEFORM_PAD_LEFT = 58;
export const WAVEFORM_PAD_RIGHT = 14;

/** X position of an absolute time, kept near the plot so extreme zoom never yields huge coordinates. */
function timeToX(tMs: number, window: WaveformTimeWindow, padLeft: number, plotW: number): number {
  const x = padLeft + ((tMs - window.startMs) / window.spanMs) * plotW;
  return Math.max(padLeft - 10, Math.min(padLeft + plotW + 10, x));
}

/** Square wave for one logic lane, with a shaded band where PWM cycles are denser than the pixels. */
function drawLogicSegments(
  ctx: CanvasRenderingContext2D,
  segments: LogicSegment[],
  toX: (tMs: number) => number,
  yHigh: number,
  yLow: number,
  color: string,
): void {
  let prevY: number | null = null;
  let prevEnd = Number.NaN;
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = color;
  for (const seg of segments) {
    const x0 = toX(seg.startMs);
    const x1 = toX(seg.endMs);
    if (seg.level === 'band') {
      const yAvg = yLow - seg.duty * (yLow - yHigh);
      ctx.fillStyle = `${color}40`;
      ctx.fillRect(x0, yHigh, x1 - x0, yLow - yHigh);
      ctx.fillStyle = `${color}40`;
      ctx.fillRect(x0, yAvg, x1 - x0, yLow - yAvg);
      ctx.fillStyle = color;
      ctx.fillRect(x0, yAvg - 1, Math.max(1, x1 - x0), 2);
      prevY = null;
    } else {
      const y = seg.level === 1 ? yHigh : yLow;
      ctx.beginPath();
      if (prevY !== null && prevEnd === seg.startMs) {
        ctx.moveTo(x0, prevY);
        ctx.lineTo(x0, y);
      } else {
        ctx.moveTo(x0, y);
      }
      ctx.lineTo(x1, y);
      ctx.stroke();
      if (seg.level === 1) {
        ctx.fillStyle = `${color}24`;
        ctx.fillRect(x0, yHigh, x1 - x0, yLow - yHigh);
      }
      prevY = y;
    }
    prevEnd = seg.endMs;
  }
}

/**
 * High-DPI oscilloscope & logic analyzer Canvas renderer.
 * Step mode plots recorded values at equal spacing; Time mode plots a time/div window in which
 * PWM pins appear as their real square wave.
 */
export function renderWaveformCanvas({
  canvas,
  width: W,
  height: H,
  samples,
  timeWindow,
  viewport = DEFAULT_WAVEFORM_VIEWPORT,
  activeChannels,
  digitalChannels,
  numericChannels,
  getChannelColor,
  hoverX,
}: RenderWaveformOptions): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(W * dpr));
  canvas.height = Math.max(1, Math.floor(H * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Background
  ctx.fillStyle = '#060c18';
  ctx.fillRect(0, 0, W, H);

  const padLeft = WAVEFORM_PAD_LEFT;
  const padRight = WAVEFORM_PAD_RIGHT;
  const padTop = 12;
  const padBottom = 22;
  const plotW = Math.max(40, W - padLeft - padRight);
  const plotH = Math.max(40, H - padTop - padBottom);

  if (activeChannels.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '13px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('請在上方勾選至少一個腳位或變數通道以顯示波形', W / 2, H / 2);
    return;
  }

  // Vertical gridlines
  const vDivs = timeWindow ? WAVEFORM_TIME_DIVS : 6;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 4]);
  for (let i = 0; i <= vDivs; i++) {
    const gx = padLeft + (plotW * i) / vDivs;
    ctx.beginPath();
    ctx.moveTo(gx, padTop);
    ctx.lineTo(gx, padTop + plotH);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const hasDigital = digitalChannels.length > 0;
  const hasNumeric = numericChannels.length > 0;
  const gapBetween = hasDigital && hasNumeric ? 14 : 0;
  const digitalAreaH = hasDigital
    ? hasNumeric
      ? Math.min(
          Math.max(54, digitalChannels.length * (timeWindow ? 96 : 46)),
          Math.floor(plotH * (timeWindow ? 0.6 : 0.48)),
        )
      : plotH
    : 0;
  const numericAreaTop = padTop + digitalAreaH + gapBetween;
  const numericAreaH = hasNumeric ? Math.max(40, plotH - digitalAreaH - gapBetween) : 0;

  const count = samples.length;
  const viewSpan = Math.max(1e-6, viewport.end - viewport.start);
  const toX = (tMs: number) => (timeWindow ? timeToX(tMs, timeWindow, padLeft, plotW) : 0);
  const xPositions = timeWindow
    ? samples.map((s) => toX(s.millis))
    : computeSampleXPositions(samples, padLeft, plotW, viewport);

  // 1. Digital Logic Analyzer Lanes
  if (hasDigital) {
    const laneH = digitalAreaH / digitalChannels.length;
    digitalChannels.forEach((ch, laneIdx) => {
      const color = getChannelColor(ch);
      const top = padTop + laneIdx * laneH + 6;
      const bottom = padTop + (laneIdx + 1) * laneH - 6;
      const yHigh = top + (timeWindow ? 12 : 4);
      const yLow = Math.max(yHigh + 10, bottom - 2);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, yLow);
      ctx.lineTo(padLeft + plotW, yLow);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.font = 'bold 11px "Cascadia Code", Consolas, monospace';
      ctx.textAlign = 'right';
      const shortLabel = ch.label.replace('LED_BUILTIN (13)', 'LED13').replace('腳位 ', 'D');
      ctx.fillText(shortLabel, padLeft - 8, (yHigh + yLow) / 2 + 4);

      ctx.fillStyle = '#475569';
      ctx.font = '9px Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.fillText('H', padLeft + 3, yHigh + 3);
      ctx.fillText('L', padLeft + 3, yLow - 2);

      if (count === 0) return;

      const heldIdx = timeWindow ? findHeldSampleIndex(samples, timeWindow.startMs + timeWindow.spanMs) : -1;
      const held = samples[heldIdx];

      ctx.save();
      ctx.beginPath();
      ctx.rect(padLeft, padTop, plotW, plotH);
      ctx.clip();

      if (timeWindow) {
        const minCycleMs = (timeWindow.spanMs / plotW) * 4;
        drawLogicSegments(
          ctx,
          buildLogicSegments(samples, ch.id, timeWindow, minCycleMs),
          toX,
          yHigh,
          yLow,
          color,
        );
        if (held?.pwmChannels?.includes(ch.id)) {
          const value = held.values[ch.id] ?? 0;
          ctx.fillStyle = color;
          ctx.font = 'bold 10px Consolas, monospace';
          ctx.textAlign = 'right';
          ctx.fillText(
            `PWM ${getPwmChannelFrequencyHz(ch.id)} Hz · ${value}/255（${Math.round((value / 255) * 100)}%）`,
            padLeft + plotW - 6,
            yHigh - 4,
          );
        }
        ctx.restore();
        return;
      }

      ctx.beginPath();
      let prevY = (samples[0].values[ch.id] ?? 0) > 0 ? yHigh : yLow;
      ctx.moveTo(xPositions[0], prevY);
      for (let i = 1; i < count; i++) {
        const x = xPositions[i];
        const y = (samples[i].values[ch.id] ?? 0) > 0 ? yHigh : yLow;
        ctx.lineTo(x, prevY);
        if (y !== prevY) {
          ctx.lineTo(x, y);
          prevY = y;
        }
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.lineTo(xPositions[count - 1], yLow);
      ctx.lineTo(xPositions[0], yLow);
      ctx.closePath();
      ctx.fillStyle = `${color}24`;
      ctx.fill();
      ctx.restore();
    });
  }

  // 2. Analog / Variable Scope
  if (hasNumeric) {
    const visible = timeWindow
      ? samples.slice(
          Math.max(0, findHeldSampleIndex(samples, timeWindow.startMs)),
          findHeldSampleIndex(samples, timeWindow.startMs + timeWindow.spanMs) + 1,
        )
      : samples;
    const range = computeNumericRange(
      visible,
      numericChannels.map((c) => c.id),
    );
    const yForVal = (val: number): number => {
      const ratio = (val - range.min) / (range.max - range.min || 1);
      return numericAreaTop + numericAreaH - ratio * numericAreaH;
    };

    const hDivs = 4;
    ctx.font = '10px Consolas, monospace';
    ctx.textAlign = 'right';
    for (let i = 0; i <= hDivs; i++) {
      const gy = numericAreaTop + (numericAreaH * i) / hDivs;
      const tickVal = range.max - ((range.max - range.min) * i) / hDivs;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, gy);
      ctx.lineTo(padLeft + plotW, gy);
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.fillText(
        Number.isInteger(tickVal) ? String(tickVal) : tickVal.toFixed(1),
        padLeft - 8,
        gy + 3,
      );
    }

    if (count > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(padLeft, padTop, plotW, plotH);
      ctx.clip();

      for (const ch of numericChannels) {
        const color = getChannelColor(ch);
        ctx.beginPath();
        const points = buildHoldPolyline(
          xPositions,
          samples.map((sample) => sample.values[ch.id]),
          yForVal,
        );
        points.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        ctx.stroke();

        if (!timeWindow && (count <= 60 || viewSpan <= 0.5)) {
          ctx.fillStyle = color;
          for (let i = 0; i < count; i++) {
            const val = samples[i].values[ch.id];
            if (typeof val !== 'number') continue;
            const px = xPositions[i];
            if (px < padLeft - 4 || px > padLeft + plotW + 4) continue;
            ctx.beginPath();
            ctx.arc(px, yForVal(val), 2.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.restore();
    }
  }

  // 3. X-axis Labels (Step mode vs real simulated Time mode)
  ctx.fillStyle = '#64748b';
  ctx.font = '10px Consolas, monospace';
  if (count > 0) {
    if (timeWindow) {
      const perDiv = timeWindow.spanMs / WAVEFORM_TIME_DIVS;
      for (let i = 0; i <= WAVEFORM_TIME_DIVS; i += 2) {
        ctx.textAlign = i === 0 ? 'left' : i === WAVEFORM_TIME_DIVS ? 'right' : 'center';
        ctx.fillText(
          formatWaveformTime(timeWindow.startMs + i * perDiv, perDiv),
          padLeft + (plotW * i) / WAVEFORM_TIME_DIVS,
          H - 6,
        );
      }
    } else {
      const clampedStart = Math.max(0, Math.min(1, viewport.start));
      const clampedEnd = Math.max(0, Math.min(1, viewport.end));
      const idxLeft = Math.round(clampedStart * (count - 1));
      const idxRight = Math.round(clampedEnd * (count - 1));
      const leftSample = samples[idxLeft];
      const rightSample = samples[idxRight];
      ctx.textAlign = 'left';
      ctx.fillText(`#${leftSample.step} (${leftSample.millis}ms)`, padLeft, H - 6);
      ctx.textAlign = 'right';
      ctx.fillText(`#${rightSample.step} (${rightSample.millis}ms)`, padLeft + plotW, H - 6);
    }
  } else {
    ctx.textAlign = 'center';
    ctx.fillText('點擊「執行」或「單步執行」開始記錄波形', padLeft + plotW / 2, H - 6);
  }

  // 4. Hover crosshair
  if (hoverX !== null && count > 0) {
    const hx = hoverX;
    if (hx >= padLeft && hx <= padLeft + plotW) {
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.75)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

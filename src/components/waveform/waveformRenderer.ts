import {
  DEFAULT_WAVEFORM_VIEWPORT,
  computeNumericRange,
  computeSampleXPositions,
  type WaveformAxisMode,
  type WaveformChannel,
  type WaveformSample,
  type WaveformViewport,
} from '../../utils/waveformUtils';

export interface RenderWaveformOptions {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  samples: WaveformSample[];
  axisMode: WaveformAxisMode;
  viewport?: WaveformViewport;
  activeChannels: WaveformChannel[];
  digitalChannels: WaveformChannel[];
  numericChannels: WaveformChannel[];
  getChannelColor: (ch: WaveformChannel) => string;
  hoverIdx: number | null;
}

export const WAVEFORM_PAD_LEFT = 58;
export const WAVEFORM_PAD_RIGHT = 14;

/**
 * High-DPI oscilloscope & logic analyzer Canvas renderer.
 * Supports both equal-spaced Step mode and real virtualMillis Time mode.
 */
export function renderWaveformCanvas({
  canvas,
  width: W,
  height: H,
  samples,
  axisMode,
  viewport = DEFAULT_WAVEFORM_VIEWPORT,
  activeChannels,
  digitalChannels,
  numericChannels,
  getChannelColor,
  hoverIdx,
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
  const vDivs = 6;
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
      ? Math.min(Math.max(54, digitalChannels.length * 46), Math.floor(plotH * 0.48))
      : plotH
    : 0;
  const numericAreaTop = padTop + digitalAreaH + gapBetween;
  const numericAreaH = hasNumeric ? Math.max(40, plotH - digitalAreaH - gapBetween) : 0;

  const count = samples.length;
  const viewSpan = Math.max(1e-6, viewport.end - viewport.start);
  const xPositions = computeSampleXPositions(samples, axisMode, padLeft, plotW, viewport);

  // 1. Digital Logic Analyzer Lanes
  if (hasDigital) {
    const laneH = digitalAreaH / digitalChannels.length;
    digitalChannels.forEach((ch, laneIdx) => {
      const color = getChannelColor(ch);
      const top = padTop + laneIdx * laneH + 6;
      const bottom = padTop + (laneIdx + 1) * laneH - 6;
      const yHigh = top + 4;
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

      ctx.save();
      ctx.beginPath();
      ctx.rect(padLeft, padTop, plotW, plotH);
      ctx.clip();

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
    const range = computeNumericRange(
      samples,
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
        let started = false;
        for (let i = 0; i < count; i++) {
          const val = samples[i].values[ch.id];
          if (typeof val !== 'number') continue;
          const x = xPositions[i];
          const y = yForVal(val);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        ctx.stroke();

        if (count <= 60 || viewSpan <= 0.5) {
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
    const first = samples[0];
    const last = samples[count - 1];
    if (axisMode === 'time' && last.millis > first.millis) {
      const span = last.millis - first.millis;
      for (let i = 0; i <= 4; i++) {
        const tx = padLeft + (plotW * i) / 4;
        const u = viewport.start + (viewSpan * i) / 4;
        const ms = Math.round(first.millis + span * u);
        if (ms < 0) continue;
        ctx.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
        ctx.fillText(`${ms}ms`, tx, H - 6);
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
  if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < count) {
    const hx = xPositions[hoverIdx];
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

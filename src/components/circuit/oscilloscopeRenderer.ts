import {
  SCOPE_H_DIVS,
  SCOPE_V_DIVS,
  formatFrequency,
  formatTimePerDiv,
  formatTimeValue,
  formatVoltage,
  type ScopeFrame,
  type ScopeSettings,
} from '../../circuit/oscilloscopeEngine';

export const DSO_PAD_LEFT = 32;
/** Room for the trigger marker plus the selected channel's voltage scale. */
export const DSO_PAD_RIGHT = 84;
const DSO_SCALE_X = 32; // scale position, measured from the right edge of the graticule
export const DSO_PAD_TOP = 24;
export const DSO_PAD_BOTTOM = 24;

// CH1 yellow and CH2 cyan follow benchtop convention; further channels stay clear of the
// orange trigger and pink/green cursor colors.
export const DSO_CHANNEL_COLORS = [
  '#facc15',
  '#38bdf8',
  '#e879f9',
  '#60a5fa',
  '#4ade80',
  '#f87171',
  '#a78bfa',
  '#e2e8f0',
] as const;
export const DSO_CH1_COLOR = DSO_CHANNEL_COLORS[0];

export function dsoChannelColor(index: number): string {
  return DSO_CHANNEL_COLORS[index % DSO_CHANNEL_COLORS.length];
}

function dimColor(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
export const DSO_TRIG_COLOR = '#fb923c';
export const DSO_CURSOR_COLOR_1 = '#f472b6';
export const DSO_CURSOR_COLOR_2 = '#a3e635';

export interface DsoLayout {
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
  plotW: number;
  plotH: number;
  centerY: number;
  divW: number;
  divH: number;
}

export function getDsoLayout(width: number, height: number): DsoLayout {
  const plotW = Math.max(80, width - DSO_PAD_LEFT - DSO_PAD_RIGHT);
  const plotH = Math.max(80, height - DSO_PAD_TOP - DSO_PAD_BOTTOM);
  return {
    padLeft: DSO_PAD_LEFT,
    padRight: DSO_PAD_RIGHT,
    padTop: DSO_PAD_TOP,
    padBottom: DSO_PAD_BOTTOM,
    plotW,
    plotH,
    centerY: DSO_PAD_TOP + plotH / 2,
    divW: plotW / SCOPE_H_DIVS,
    divH: plotH / SCOPE_V_DIVS,
  };
}

export function voltageToDsoY(
  voltage: number,
  voltsPerDiv: number,
  offsetDiv: number,
  layout: DsoLayout,
): number {
  const baselineY = layout.centerY - offsetDiv * layout.divH;
  return baselineY - (voltage / Math.max(1e-6, voltsPerDiv)) * layout.divH;
}

export function dsoYToVoltage(
  y: number,
  voltsPerDiv: number,
  offsetDiv: number,
  layout: DsoLayout,
): number {
  const baselineY = layout.centerY - offsetDiv * layout.divH;
  return ((baselineY - y) / Math.max(1e-6, layout.divH)) * voltsPerDiv;
}

export interface RenderDsoOptions {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  frame: ScopeFrame;
  settings: ScopeSettings;
  connected: boolean[];
  selectedChannel: number;
}

/** Y of a channel's 0 V marker on the left bezel, kept on screen when the baseline is outside. */
export function dsoBaselineMarkerY(offsetDiv: number, layout: DsoLayout): number {
  return Math.max(
    layout.padTop,
    Math.min(layout.padTop + layout.plotH, layout.centerY - offsetDiv * layout.divH),
  );
}

/** Channel offset (in divisions) after dragging it vertically by `dy` pixels. */
export function dragOffsetDiv(origOffsetDiv: number, dy: number, layout: DsoLayout): number {
  const next = Math.round((origOffsetDiv - dy / layout.divH) * 20) / 20;
  return Math.max(-SCOPE_V_DIVS / 2, Math.min(SCOPE_V_DIVS / 2, next));
}

/** Channel under the pointer: its left-bezel marker, or the trace itself inside the graticule. */
export function hitTestDsoChannel(
  x: number,
  y: number,
  frame: ScopeFrame | null,
  settings: ScopeSettings,
  selectedChannel: number,
  layout: DsoLayout,
): number | null {
  const onMarker = x < layout.padLeft;
  if (!onMarker && (!frame || x > layout.padLeft + layout.plotW)) return null;
  let best: number | null = null;
  let bestDist = 9;
  settings.channels.forEach((cfg, i) => {
    if (!cfg.enabled) return;
    let dist = Infinity;
    if (onMarker) {
      dist = Math.abs(y - dsoBaselineMarkerY(cfg.offsetDiv, layout));
    } else {
      const samples = frame?.channels[i];
      if (!samples || samples.length < 2) return;
      // Cover the vertical stretch the trace spans around the pointer so edges can be grabbed too.
      const at = ((x - layout.padLeft) / layout.plotW) * (samples.length - 1);
      const from = Math.max(0, Math.floor(at) - 2);
      const to = Math.min(samples.length - 1, Math.ceil(at) + 2);
      let top = Infinity;
      let bottom = -Infinity;
      for (let k = from; k <= to; k++) {
        const ty = voltageToDsoY(samples[k], cfg.voltsPerDiv, cfg.offsetDiv, layout);
        top = Math.min(top, ty);
        bottom = Math.max(bottom, ty);
      }
      dist = y < top ? top - y : y > bottom ? y - bottom : 0;
    }
    // Overlapping channels: the selected one wins ties.
    if (dist < bestDist || (dist === bestDist && i === selectedChannel)) {
      best = i;
      bestDist = dist;
    }
  });
  return best;
}

/** Voltage scale of the selected channel at the far right, one label per V/div. */
function drawVoltageScale(
  ctx: CanvasRenderingContext2D,
  channel: number,
  voltsPerDiv: number,
  offsetDiv: number,
  layout: DsoLayout,
): void {
  const color = dsoChannelColor(channel);
  const x = layout.padLeft + layout.plotW + DSO_SCALE_X;
  const bottom = layout.padTop + layout.plotH;
  const decimals = voltsPerDiv >= 1 ? 0 : voltsPerDiv >= 0.1 ? 1 : 2;

  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 0.5, layout.padTop);
  ctx.lineTo(x + 0.5, bottom);
  const first = Math.ceil(-SCOPE_V_DIVS / 2 - offsetDiv - 1e-9);
  const last = Math.floor(SCOPE_V_DIVS / 2 - offsetDiv + 1e-9);
  ctx.font = 'bold 9.5px Consolas, monospace';
  ctx.textAlign = 'left';
  for (let k = first; k <= last; k++) {
    const y = voltageToDsoY(k * voltsPerDiv, voltsPerDiv, offsetDiv, layout);
    ctx.moveTo(x, y);
    ctx.lineTo(x + (k === 0 ? 8 : 5), y);
    if (layout.divH >= 11 || k % 2 === 0) {
      ctx.fillText(`${(k * voltsPerDiv).toFixed(decimals)}V`, x + 10, y + 3);
    }
  }
  ctx.stroke();
  ctx.fillText(`CH${channel + 1}`, x + 10, layout.padTop - 10);
}

function drawTrace(
  ctx: CanvasRenderingContext2D,
  samples: Float64Array,
  voltsPerDiv: number,
  offsetDiv: number,
  color: string,
  layout: DsoLayout,
): void {
  const n = samples.length;
  if (n < 2) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(layout.padLeft, layout.padTop, layout.plotW, layout.plotH);
  ctx.clip();

  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = layout.padLeft + (layout.plotW * i) / (n - 1);
    const y = voltageToDsoY(samples[i], voltsPerDiv, offsetDiv, layout);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.shadowColor = color;
  ctx.shadowBlur = 4;
  ctx.stroke();
  ctx.restore();
}

export function renderOscilloscopeCanvas({
  canvas,
  width: W,
  height: H,
  frame,
  settings,
  connected,
  selectedChannel,
}: RenderDsoOptions): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(W * dpr));
  canvas.height = Math.max(1, Math.floor(H * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const layout = getDsoLayout(W, H);

  // CRT screen frame
  ctx.fillStyle = '#050b14';
  ctx.fillRect(0, 0, W, H);

  // Subtle recessed screen surface
  ctx.fillStyle = '#07111e';
  ctx.fillRect(layout.padLeft, layout.padTop, layout.plotW, layout.plotH);

  // 10×8 division grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= SCOPE_H_DIVS; i++) {
    const gx = Math.round(layout.padLeft + i * layout.divW) + 0.5;
    ctx.beginPath();
    ctx.moveTo(gx, layout.padTop);
    ctx.lineTo(gx, layout.padTop + layout.plotH);
    ctx.stroke();
  }
  for (let j = 0; j <= SCOPE_V_DIVS; j++) {
    const gy = Math.round(layout.padTop + j * layout.divH) + 0.5;
    ctx.beginPath();
    ctx.moveTo(layout.padLeft, gy);
    ctx.lineTo(layout.padLeft + layout.plotW, gy);
    ctx.stroke();
  }

  // Center axes with 5 minor subdivisions per division
  const centerX = layout.padLeft + layout.plotW / 2;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
  ctx.beginPath();
  ctx.moveTo(centerX, layout.padTop);
  ctx.lineTo(centerX, layout.padTop + layout.plotH);
  ctx.moveTo(layout.padLeft, layout.centerY);
  ctx.lineTo(layout.padLeft + layout.plotW, layout.centerY);
  for (let i = 0; i < SCOPE_H_DIVS * 5; i++) {
    const tx = layout.padLeft + (layout.plotW * i) / (SCOPE_H_DIVS * 5);
    ctx.moveTo(tx, layout.centerY - 3);
    ctx.lineTo(tx, layout.centerY + 3);
  }
  for (let j = 0; j < SCOPE_V_DIVS * 5; j++) {
    const ty = layout.padTop + (layout.plotH * j) / (SCOPE_V_DIVS * 5);
    ctx.moveTo(centerX - 3, ty);
    ctx.lineTo(centerX + 3, ty);
  }
  ctx.stroke();

  // Trigger horizontal reticle marker (▼T)
  const trigX = layout.padLeft + frame.trigFrac * layout.plotW;
  ctx.strokeStyle = 'rgba(251, 146, 60, 0.35)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(trigX, layout.padTop);
  ctx.lineTo(trigX, layout.padTop + layout.plotH);
  ctx.stroke();

  // Trigger level guide line
  const trigCh = settings.channels[settings.triggerSource] ?? settings.channels[0];
  const trigY = voltageToDsoY(
    settings.triggerLevelV,
    trigCh.voltsPerDiv,
    trigCh.offsetDiv,
    layout,
  );
  if (trigY >= layout.padTop && trigY <= layout.padTop + layout.plotH) {
    ctx.beginPath();
    ctx.moveTo(layout.padLeft, trigY);
    ctx.lineTo(layout.padLeft + layout.plotW, trigY);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Traces
  settings.channels.forEach((cfg, i) => {
    const samples = frame.channels[i];
    if (!cfg.enabled || !samples) return;
    const color = dsoChannelColor(i);
    drawTrace(
      ctx,
      samples,
      cfg.voltsPerDiv,
      cfg.offsetDiv,
      connected[i] ? color : dimColor(color, 0.35),
      layout,
    );
  });

  // Interactive Cursors
  if (settings.cursorMode === 'time') {
    const x1 = layout.padLeft + settings.cursorX1 * layout.plotW;
    const x2 = layout.padLeft + settings.cursorX2 * layout.plotW;
    ctx.setLineDash([5, 3]);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = DSO_CURSOR_COLOR_1;
    ctx.beginPath();
    ctx.moveTo(x1, layout.padTop);
    ctx.lineTo(x1, layout.padTop + layout.plotH);
    ctx.stroke();
    ctx.strokeStyle = DSO_CURSOR_COLOR_2;
    ctx.beginPath();
    ctx.moveTo(x2, layout.padTop);
    ctx.lineTo(x2, layout.padTop + layout.plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = 'bold 9px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = DSO_CURSOR_COLOR_1;
    ctx.fillText('X1', x1, layout.padTop + 10);
    ctx.fillStyle = DSO_CURSOR_COLOR_2;
    ctx.fillText('X2', x2, layout.padTop + 10);

    const dtMs = Math.abs(settings.cursorX2 - settings.cursorX1) * frame.totalSpanMs;
    const invHz = dtMs > 1e-4 ? 1000 / dtMs : null;
    const badge = `Δt=${formatTimeValue(dtMs)}  1/Δt=${formatFrequency(invHz)}`;
    ctx.font = 'bold 10px Consolas, monospace';
    const bw = ctx.measureText(badge).width + 12;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fillRect(layout.padLeft + 6, layout.padTop + 6, bw, 18);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.strokeRect(layout.padLeft + 6, layout.padTop + 6, bw, 18);
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.fillText(badge, layout.padLeft + 12, layout.padTop + 18);
  } else if (settings.cursorMode === 'voltage') {
    const y1 = layout.padTop + settings.cursorY1 * layout.plotH;
    const y2 = layout.padTop + settings.cursorY2 * layout.plotH;
    ctx.setLineDash([5, 3]);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = DSO_CURSOR_COLOR_1;
    ctx.beginPath();
    ctx.moveTo(layout.padLeft, y1);
    ctx.lineTo(layout.padLeft + layout.plotW, y1);
    ctx.stroke();
    ctx.strokeStyle = DSO_CURSOR_COLOR_2;
    ctx.beginPath();
    ctx.moveTo(layout.padLeft, y2);
    ctx.lineTo(layout.padLeft + layout.plotW, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = 'bold 9px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = DSO_CURSOR_COLOR_1;
    ctx.fillText('Y1', layout.padLeft + 4, Math.max(layout.padTop + 10, y1 - 3));
    ctx.fillStyle = DSO_CURSOR_COLOR_2;
    ctx.fillText('Y2', layout.padLeft + 4, Math.max(layout.padTop + 10, y2 - 3));

    const cCh = settings.channels[settings.cursorChannel] ?? settings.channels[0];
    const v1 = dsoYToVoltage(y1, cCh.voltsPerDiv, cCh.offsetDiv, layout);
    const v2 = dsoYToVoltage(y2, cCh.voltsPerDiv, cCh.offsetDiv, layout);
    const badge = `CH${settings.cursorChannel + 1} ΔV=${formatVoltage(Math.abs(v2 - v1))}`;
    ctx.font = 'bold 10px Consolas, monospace';
    const bw = ctx.measureText(badge).width + 12;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fillRect(layout.padLeft + 6, layout.padTop + 6, bw, 18);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.strokeRect(layout.padLeft + 6, layout.padTop + 6, bw, 18);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(badge, layout.padLeft + 12, layout.padTop + 18);
  }

  // Left bezel channel baseline markers (1▶, 2▶, …)
  const drawLeftMarker = (index: number, offsetDiv: number) => {
    const color = dsoChannelColor(index);
    const my = dsoBaselineMarkerY(offsetDiv, layout);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(layout.padLeft - 2, my);
    ctx.lineTo(layout.padLeft - 14, my - 6);
    ctx.lineTo(layout.padLeft - 26, my - 6);
    ctx.lineTo(layout.padLeft - 26, my + 6);
    ctx.lineTo(layout.padLeft - 14, my + 6);
    ctx.closePath();
    ctx.fill();
    if (index === selectedChannel) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 9px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(index + 1), layout.padLeft - 19, my + 3);
  };
  settings.channels.forEach((cfg, i) => {
    if (cfg.enabled && i !== selectedChannel) drawLeftMarker(i, cfg.offsetDiv);
  });
  const selected = settings.channels[selectedChannel];
  if (selected?.enabled) {
    drawLeftMarker(selectedChannel, selected.offsetDiv); // last, so it stays on top
    drawVoltageScale(ctx, selectedChannel, selected.voltsPerDiv, selected.offsetDiv, layout);
  }

  // Right bezel trigger marker (◀T)
  const clampedTrigY = Math.max(layout.padTop, Math.min(layout.padTop + layout.plotH, trigY));
  ctx.fillStyle = DSO_TRIG_COLOR;
  ctx.beginPath();
  ctx.moveTo(layout.padLeft + layout.plotW + 2, clampedTrigY);
  ctx.lineTo(layout.padLeft + layout.plotW + 12, clampedTrigY - 6);
  ctx.lineTo(layout.padLeft + layout.plotW + 26, clampedTrigY - 6);
  ctx.lineTo(layout.padLeft + layout.plotW + 26, clampedTrigY + 6);
  ctx.lineTo(layout.padLeft + layout.plotW + 12, clampedTrigY + 6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 9px Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('T', layout.padLeft + layout.plotW + 18, clampedTrigY + 3);

  // Top bezel trigger time marker (▼T)
  ctx.fillStyle = DSO_TRIG_COLOR;
  ctx.beginPath();
  ctx.moveTo(trigX, layout.padTop - 1);
  ctx.lineTo(trigX - 5, layout.padTop - 8);
  ctx.lineTo(trigX + 5, layout.padTop - 8);
  ctx.closePath();
  ctx.fill();

  // Graticule border
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(layout.padLeft, layout.padTop, layout.plotW, layout.plotH);

  // Top HUD bar
  const statusColor =
    frame.status === 'TRIG'
      ? '#22c55e'
      : frame.status === 'AUTO'
        ? '#38bdf8'
        : frame.status === 'WAIT'
          ? '#f59e0b'
          : '#ef4444';
  const statusLabel =
    frame.status === 'TRIG'
      ? "TRIG'D"
      : frame.status === 'STOP' && frame.triggered
        ? "STOP (TRIG'D)"
        : frame.status;
  ctx.fillStyle = statusColor;
  ctx.fillRect(layout.padLeft, 4, 82, 15);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 9.5px Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(statusLabel, layout.padLeft + 41, 14.5);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 10px Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`H ${formatTimePerDiv(settings.timePerDivMs)}`, layout.padLeft + 92, 14.5);

  ctx.textAlign = 'right';
  ctx.fillStyle = DSO_TRIG_COLOR;
  const slopeGlyph = settings.triggerSlope === 'rising' ? '↑' : '↓';
  ctx.fillText(
    `TRIG CH${settings.triggerSource + 1} ${slopeGlyph} ${formatVoltage(settings.triggerLevelV)} (${settings.triggerMode.toUpperCase()})`,
    layout.padLeft + layout.plotW,
    14.5,
  );

  // Bottom bezel channel readout bar: one evenly spaced slot per channel
  const bottomY = H - 7;
  const count = settings.channels.length;
  const showHint = count <= 2;
  const readoutW = showHint ? 370 : layout.plotW;
  const slotW = readoutW / Math.max(1, count);
  const compact = slotW < 150;
  ctx.font = `bold ${compact ? 9 : 10}px Consolas, monospace`;
  ctx.textAlign = 'left';
  settings.channels.forEach((cfg, i) => {
    ctx.fillStyle = cfg.enabled ? dsoChannelColor(i) : '#475569';
    const probe = cfg.probeAttn === 10 ? ' 10X' : '';
    const unlinked = connected[i] ? '' : compact ? '·未接' : ' [未接]';
    const text = compact
      ? `${i + 1}:${cfg.voltsPerDiv}V ${cfg.coupling}${probe}${unlinked}`
      : `CH${i + 1} ${cfg.voltsPerDiv}V/ ${cfg.coupling}${probe}${unlinked}`;
    ctx.fillText(text, layout.padLeft + i * slotW, bottomY, slotW - 6);
  });
  if (showHint) {
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'right';
    ctx.fillText('滾輪調整 Time/div · 拖曳波形或左側標記可位移', layout.padLeft + layout.plotW, bottomY);
  }
}

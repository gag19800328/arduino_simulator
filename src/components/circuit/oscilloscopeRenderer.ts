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
export const DSO_PAD_RIGHT = 32;
export const DSO_PAD_TOP = 24;
export const DSO_PAD_BOTTOM = 24;

export const DSO_CH1_COLOR = '#facc15';
export const DSO_CH2_COLOR = '#38bdf8';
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
  ch1Connected: boolean;
  ch2Connected: boolean;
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
  ch1Connected,
  ch2Connected,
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
  const trigCh = settings[settings.triggerSource];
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
  if (settings.ch1.enabled) {
    drawTrace(
      ctx,
      frame.ch1,
      settings.ch1.voltsPerDiv,
      settings.ch1.offsetDiv,
      ch1Connected ? DSO_CH1_COLOR : 'rgba(250, 204, 21, 0.35)',
      layout,
    );
  }
  if (settings.ch2.enabled) {
    drawTrace(
      ctx,
      frame.ch2,
      settings.ch2.voltsPerDiv,
      settings.ch2.offsetDiv,
      ch2Connected ? DSO_CH2_COLOR : 'rgba(56, 189, 248, 0.35)',
      layout,
    );
  }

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

    const cCh = settings[settings.cursorChannel];
    const v1 = dsoYToVoltage(y1, cCh.voltsPerDiv, cCh.offsetDiv, layout);
    const v2 = dsoYToVoltage(y2, cCh.voltsPerDiv, cCh.offsetDiv, layout);
    const badge = `${settings.cursorChannel.toUpperCase()} ΔV=${formatVoltage(Math.abs(v2 - v1))}`;
    ctx.font = 'bold 10px Consolas, monospace';
    const bw = ctx.measureText(badge).width + 12;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fillRect(layout.padLeft + 6, layout.padTop + 6, bw, 18);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.strokeRect(layout.padLeft + 6, layout.padTop + 6, bw, 18);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(badge, layout.padLeft + 12, layout.padTop + 18);
  }

  // Left bezel channel baseline markers (1▶, 2▶)
  const drawLeftMarker = (label: string, offsetDiv: number, color: string) => {
    const my = Math.max(
      layout.padTop,
      Math.min(layout.padTop + layout.plotH, layout.centerY - offsetDiv * layout.divH),
    );
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(layout.padLeft - 2, my);
    ctx.lineTo(layout.padLeft - 14, my - 6);
    ctx.lineTo(layout.padLeft - 26, my - 6);
    ctx.lineTo(layout.padLeft - 26, my + 6);
    ctx.lineTo(layout.padLeft - 14, my + 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 9px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, layout.padLeft - 19, my + 3);
  };
  if (settings.ch1.enabled) drawLeftMarker('1', settings.ch1.offsetDiv, DSO_CH1_COLOR);
  if (settings.ch2.enabled) drawLeftMarker('2', settings.ch2.offsetDiv, DSO_CH2_COLOR);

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
    `TRIG ${settings.triggerSource.toUpperCase()} ${slopeGlyph} ${formatVoltage(settings.triggerLevelV)} (${settings.triggerMode.toUpperCase()})`,
    layout.padLeft + layout.plotW,
    14.5,
  );

  // Bottom bezel channel readout bar
  const bottomY = H - 7;
  ctx.font = 'bold 10px Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = settings.ch1.enabled ? DSO_CH1_COLOR : '#475569';
  ctx.fillText(
    `CH1 ${settings.ch1.voltsPerDiv}V/ ${settings.ch1.coupling}${settings.ch1.probeAttn === 10 ? ' 10X' : ''}${ch1Connected ? '' : ' [未接]'}`,
    layout.padLeft,
    bottomY,
  );
  ctx.fillStyle = settings.ch2.enabled ? DSO_CH2_COLOR : '#475569';
  ctx.fillText(
    `CH2 ${settings.ch2.voltsPerDiv}V/ ${settings.ch2.coupling}${settings.ch2.probeAttn === 10 ? ' 10X' : ''}${ch2Connected ? '' : ' [未接]'}`,
    layout.padLeft + 185,
    bottomY,
  );
  ctx.fillStyle = '#64748b';
  ctx.textAlign = 'right';
  ctx.fillText('滾輪調整 Time/div · 拖曳游標或橘色 T 箭頭', layout.padLeft + layout.plotW, bottomY);
}

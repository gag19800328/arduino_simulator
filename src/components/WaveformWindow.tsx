import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  Snowflake,
  StepForward,
  Trash2,
  X,
} from 'lucide-react';
import type { DeclaredVariableInfo, PinUsage } from '../generator/arduinoGenerator';
import type { useArduinoSimulator } from '../hooks/useArduinoSimulator';
import {
  collectWaveformChannels,
  computeNumericRange,
  type WaveformChannel,
  type WaveformSample,
} from '../utils/waveformUtils';

type SimulatorState = ReturnType<typeof useArduinoSimulator>;

const STORAGE_COLORS = 'arduino_scratch_waveform_colors_v1';
const MIN_WIDTH = 460;
const MIN_HEIGHT = 310;

function loadSavedColors(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_COLORS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as Record<string, string>;
    }
  } catch {
    // ignore
  }
  return {};
}

interface WaveformWindowProps {
  open: boolean;
  onClose: () => void;
  simulator: SimulatorState;
  usedPins: PinUsage[];
  variables: DeclaredVariableInfo[];
}

export const WaveformWindow: React.FC<WaveformWindowProps> = ({
  open,
  onClose,
  simulator,
  usedPins,
  variables,
}) => {
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: Math.max(24, Math.min(window.innerWidth - 680, Math.round(window.innerWidth * 0.42))),
    y: 78,
  }));
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 640, h: 430 });
  const [minimized, setMinimized] = useState(false);
  const [frozen, setFrozen] = useState(false);
  const [frozenSamples, setFrozenSamples] = useState<WaveformSample[] | null>(null);
  const [windowPoints, setWindowPoints] = useState<number>(120);
  const [customColors, setCustomColors] = useState<Record<string, string>>(loadSavedColors);
  const [enabledMap, setEnabledMap] = useState<Record<string, boolean>>({});
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const [canvasBox, setCanvasBox] = useState<{ w: number; h: number }>({ w: 580, h: 220 });

  const dragRef = useRef<{
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const channels = useMemo(
    () => collectWaveformChannels(usedPins, variables, simulator.snapshot),
    [usedPins, variables, simulator.snapshot],
  );

  // Auto-enable newly discovered channels by default so user sees traces immediately
  useEffect(() => {
    setEnabledMap((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const ch of channels) {
        if (next[ch.id] === undefined) {
          next[ch.id] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [channels]);

  const getChannelColor = (ch: WaveformChannel): string =>
    customColors[ch.id] || ch.defaultColor;

  const handleColorChange = (channelId: string, color: string) => {
    setCustomColors((prev) => {
      const next = { ...prev, [channelId]: color };
      try {
        localStorage.setItem(STORAGE_COLORS, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleChannel = (channelId: string) => {
    setEnabledMap((prev) => ({ ...prev, [channelId]: !prev[channelId] }));
  };

  const toggleFreeze = () => {
    if (!frozen) {
      setFrozenSamples(simulator.waveformSamples.slice());
      setFrozen(true);
    } else {
      setFrozenSamples(null);
      setFrozen(false);
    }
  };

  // Drag & resize pointer handling
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (drag.mode === 'move') {
        const nextX = Math.max(8, Math.min(window.innerWidth - 160, drag.origX + (e.clientX - drag.startX)));
        const nextY = Math.max(8, Math.min(window.innerHeight - 48, drag.origY + (e.clientY - drag.startY)));
        setPos({ x: nextX, y: nextY });
      } else {
        const maxW = Math.max(MIN_WIDTH, window.innerWidth - drag.origX - 12);
        const maxH = Math.max(MIN_HEIGHT, window.innerHeight - drag.origY - 12);
        const nextW = Math.max(MIN_WIDTH, Math.min(maxW, drag.origW + (e.clientX - drag.startX)));
        const nextH = Math.max(MIN_HEIGHT, Math.min(maxH, drag.origH + (e.clientY - drag.startY)));
        setSize({ w: nextW, h: nextH });
      }
    };

    const handleMouseUp = () => {
      dragRef.current = null;
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  // Track canvas container size
  useEffect(() => {
    if (!open || minimized) return;
    const wrap = canvasWrapRef.current;
    if (!wrap) return;
    const update = () => {
      const rect = wrap.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCanvasBox({ w: Math.floor(rect.width), h: Math.floor(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [open, minimized, size.w, size.h]);

  const activeSamples = useMemo(() => {
    const src = frozen && frozenSamples ? frozenSamples : simulator.waveformSamples;
    return src.length > windowPoints ? src.slice(src.length - windowPoints) : src;
  }, [frozen, frozenSamples, simulator.waveformSamples, windowPoints]);

  const activeChannels = useMemo(
    () => channels.filter((ch) => enabledMap[ch.id] !== false),
    [channels, enabledMap],
  );
  const digitalChannels = useMemo(
    () => activeChannels.filter((ch) => ch.kind === 'digital'),
    [activeChannels],
  );
  const numericChannels = useMemo(
    () => activeChannels.filter((ch) => ch.kind !== 'digital'),
    [activeChannels],
  );

  // Render high-DPI oscilloscope & logic analyzer canvas
  useEffect(() => {
    if (!open || minimized) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const W = canvasBox.w;
    const H = canvasBox.h;
    canvas.width = Math.max(1, Math.floor(W * dpr));
    canvas.height = Math.max(1, Math.floor(H * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background
    ctx.fillStyle = '#060c18';
    ctx.fillRect(0, 0, W, H);

    const padLeft = 58;
    const padRight = 14;
    const padTop = 12;
    const padBottom = 22;
    const plotW = Math.max(40, W - padLeft - padRight);
    const plotH = Math.max(40, H - padTop - padBottom);

    // Empty state
    if (activeChannels.length === 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = '13px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('請在上方勾選至少一個腳位或變數通道以顯示波形', W / 2, H / 2);
      return;
    }

    // Vertical grid lines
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

    // Split vertical height between digital lanes & analog/variable scope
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

    const count = activeSamples.length;
    const xForIndex = (idx: number): number => {
      if (count <= 1) return padLeft + plotW;
      return padLeft + (idx / (count - 1)) * plotW;
    };

    // 1. Render Digital Logic Analyzer Lanes
    if (hasDigital) {
      const laneH = digitalAreaH / digitalChannels.length;
      digitalChannels.forEach((ch, laneIdx) => {
        const color = getChannelColor(ch);
        const top = padTop + laneIdx * laneH + 6;
        const bottom = padTop + (laneIdx + 1) * laneH - 6;
        const yHigh = top + 4;
        const yLow = Math.max(yHigh + 10, bottom - 2);

        // Lane H/L baseline
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, yLow);
        ctx.lineTo(padLeft + plotW, yLow);
        ctx.stroke();

        // Channel label + H/L markers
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

        // Stepped square wave + translucent fill under HIGH
        ctx.beginPath();
        let prevY = (activeSamples[0].values[ch.id] ?? 0) > 0 ? yHigh : yLow;
        ctx.moveTo(xForIndex(0), prevY);
        for (let i = 1; i < count; i++) {
          const x = xForIndex(i);
          const y = (activeSamples[i].values[ch.id] ?? 0) > 0 ? yHigh : yLow;
          ctx.lineTo(x, prevY);
          if (y !== prevY) {
            ctx.lineTo(x, y);
            prevY = y;
          }
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        ctx.stroke();

        // Fill under wave to yLow
        ctx.lineTo(xForIndex(count - 1), yLow);
        ctx.lineTo(xForIndex(0), yLow);
        ctx.closePath();
        ctx.fillStyle = `${color}24`;
        ctx.fill();
      });
    }

    // 2. Render Analog / Variable Scope
    if (hasNumeric) {
      const range = computeNumericRange(
        activeSamples,
        numericChannels.map((c) => c.id),
      );
      const yForVal = (val: number): number => {
        const ratio = (val - range.min) / (range.max - range.min || 1);
        return numericAreaTop + numericAreaH - ratio * numericAreaH;
      };

      // Horizontal Y-axis gridlines & labels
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
        for (const ch of numericChannels) {
          const color = getChannelColor(ch);
          ctx.beginPath();
          let started = false;
          for (let i = 0; i < count; i++) {
            const val = activeSamples[i].values[ch.id];
            if (typeof val !== 'number') continue;
            const x = xForIndex(i);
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

          if (count <= 60) {
            ctx.fillStyle = color;
            for (let i = 0; i < count; i++) {
              const val = activeSamples[i].values[ch.id];
              if (typeof val !== 'number') continue;
              ctx.beginPath();
              ctx.arc(xForIndex(i), yForVal(val), 2.8, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
    }

    // X-axis step labels
    ctx.fillStyle = '#64748b';
    ctx.font = '10px Consolas, monospace';
    ctx.textAlign = 'center';
    if (count > 0) {
      const first = activeSamples[0];
      const last = activeSamples[count - 1];
      ctx.textAlign = 'left';
      ctx.fillText(`#${first.step} (${first.millis}ms)`, padLeft, H - 6);
      ctx.textAlign = 'right';
      ctx.fillText(`#${last.step} (${last.millis}ms)`, padLeft + plotW, H - 6);
    } else {
      ctx.fillText('點擊「執行」或「單步執行」開始記錄波形', padLeft + plotW / 2, H - 6);
    }

    // Hover crosshair
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < count) {
      const hx = xForIndex(hoverIdx);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.75)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [
    open,
    minimized,
    canvasBox,
    activeChannels,
    digitalChannels,
    numericChannels,
    activeSamples,
    customColors,
    hoverIdx,
  ]);

  if (!open) return null;

  const latestSample = activeSamples.length > 0 ? activeSamples[activeSamples.length - 1] : null;
  const hoveredSample =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < activeSamples.length
      ? activeSamples[hoverIdx]
      : null;

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (activeSamples.length === 0) {
      setHoverIdx(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const padLeft = 58;
    const padRight = 14;
    const plotW = Math.max(40, rect.width - padLeft - padRight);
    const relX = e.clientX - rect.left - padLeft;
    if (relX < 0 || relX > plotW) {
      setHoverIdx(null);
      return;
    }
    const idx =
      activeSamples.length <= 1
        ? 0
        : Math.round((relX / plotW) * (activeSamples.length - 1));
    setHoverIdx(Math.max(0, Math.min(activeSamples.length - 1, idx)));
  };

  const simRunning = simulator.snapshot.phase === 'running';

  return (
    <div
      className={`waveform-window ${minimized ? 'minimized' : ''}`}
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${size.w}px`,
        height: minimized ? 'auto' : `${size.h}px`,
      }}
      role="dialog"
      aria-label="波形顯示視窗"
    >
      {/* Draggable Title Bar */}
      <div
        className="waveform-titlebar"
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest('button, select, input')) return;
          e.preventDefault();
          dragRef.current = {
            mode: 'move',
            startX: e.clientX,
            startY: e.clientY,
            origX: pos.x,
            origY: pos.y,
            origW: size.w,
            origH: size.h,
          };
        }}
      >
        <div className="waveform-title">
          <Activity size={15} color="#38bdf8" />
          <span>波形顯示器</span>
          <span className="waveform-sample-badge">
            {activeSamples.length} 點{frozen ? ' · 已凍結' : ''}
          </span>
        </div>

        <div className="waveform-title-actions">
          {simRunning ? (
            <button
              type="button"
              className="dock-icon-btn active"
              onClick={simulator.pause}
              title="暫停模擬"
              aria-label="暫停模擬"
            >
              <Pause size={13} />
            </button>
          ) : (
            <button
              type="button"
              className="dock-icon-btn"
              onClick={simulator.run}
              title="模擬執行"
              aria-label="模擬執行"
            >
              <Play size={13} />
            </button>
          )}
          <button
            type="button"
            className="dock-icon-btn"
            onClick={simulator.step}
            title="單步執行"
            aria-label="單步執行"
          >
            <StepForward size={13} />
          </button>

          <select
            className="waveform-points-select"
            value={windowPoints}
            onChange={(e) => setWindowPoints(Number(e.target.value))}
            aria-label="顯示步數範圍"
            title="顯示步數範圍"
          >
            <option value={50}>50 步</option>
            <option value={120}>120 步</option>
            <option value={300}>300 步</option>
          </select>

          <button
            type="button"
            className={`dock-icon-btn ${frozen ? 'active' : ''}`}
            onClick={toggleFreeze}
            title={frozen ? '取消凍結畫面' : '凍結畫面以便檢視'}
            aria-label="切換凍結畫面"
            aria-pressed={frozen}
          >
            <Snowflake size={13} />
          </button>

          <button
            type="button"
            className="dock-icon-btn"
            onClick={() => {
              simulator.clearWaveform();
              setFrozenSamples(null);
            }}
            title="清除波形紀錄"
            aria-label="清除波形紀錄"
          >
            <Trash2 size={13} />
          </button>

          <button
            type="button"
            className="dock-icon-btn"
            onClick={() => setMinimized((m) => !m)}
            title={minimized ? '展開波形視窗' : '縮小波形視窗'}
            aria-label={minimized ? '展開波形視窗' : '縮小波形視窗'}
          >
            {minimized ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>

          <button
            type="button"
            className="dock-icon-btn"
            onClick={onClose}
            title="關閉波形視窗"
            aria-label="關閉波形視窗"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          {/* Channel Selector + Per-Channel Color Picker */}
          <div className="waveform-channels-bar">
            {channels.length === 0 ? (
              <span className="waveform-no-channels">
                尚無可顯示的數位腳位或數值變數（請加入腳位控制或數值變數積木）
              </span>
            ) : (
              channels.map((ch) => {
                const enabled = enabledMap[ch.id] !== false;
                const color = getChannelColor(ch);
                const val = latestSample?.values[ch.id];
                const formattedVal =
                  val === undefined
                    ? '--'
                    : ch.kind === 'digital'
                      ? val > 0
                        ? 'HIGH'
                        : 'LOW'
                      : Number.isInteger(val)
                        ? String(val)
                        : val.toFixed(1);

                return (
                  <div
                    key={ch.id}
                    className={`waveform-ch-pill ${enabled ? 'enabled' : 'disabled'}`}
                    style={enabled ? { borderColor: `${color}88` } : undefined}
                  >
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={() => toggleChannel(ch.id)}
                      aria-label={`顯示通道 ${ch.label}`}
                    />
                    <input
                      type="color"
                      className="waveform-color-input"
                      value={color}
                      onChange={(e) => handleColorChange(ch.id, e.target.value)}
                      title={`自訂「${ch.label}」波形顏色`}
                      aria-label={`自訂 ${ch.label} 波形顏色`}
                    />
                    <span className="waveform-ch-label">{ch.label}</span>
                    <span className="waveform-ch-val" style={{ color: enabled ? color : '#64748b' }}>
                      {formattedVal}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          {/* Oscilloscope Canvas */}
          <div className="waveform-canvas-wrap" ref={canvasWrapRef}>
            <canvas
              ref={canvasRef}
              className="waveform-canvas"
              onMouseMove={handleCanvasMouseMove}
              onMouseLeave={() => setHoverIdx(null)}
            />
            {hoveredSample && (
              <div className="waveform-tooltip">
                <div className="waveform-tooltip-head">
                  第 {hoveredSample.step} 步 · {hoveredSample.millis} ms
                </div>
                {activeChannels.map((ch) => {
                  const v = hoveredSample.values[ch.id];
                  const txt =
                    v === undefined
                      ? '--'
                      : ch.kind === 'digital'
                        ? v > 0
                          ? 'HIGH (1)'
                          : 'LOW (0)'
                        : String(v);
                  return (
                    <div key={ch.id} className="waveform-tooltip-row">
                      <span
                        className="waveform-tooltip-dot"
                        style={{ background: getChannelColor(ch) }}
                      />
                      <span>{ch.label}:</span>
                      <strong>{txt}</strong>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Corner Resize Handle */}
          <div
            className="waveform-resize-handle"
            onMouseDown={(e) => {
              e.preventDefault();
              dragRef.current = {
                mode: 'resize',
                startX: e.clientX,
                startY: e.clientY,
                origX: pos.x,
                origY: pos.y,
                origW: size.w,
                origH: size.h,
              };
            }}
            title="拖曳調整波形視窗大小"
            aria-label="調整波形視窗大小"
          />
        </>
      )}
    </div>
  );
};

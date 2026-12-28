import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  RotateCcw,
  Snowflake,
  StepForward,
  Trash2,
  X,
} from 'lucide-react';
import type { DeclaredVariableInfo, PinUsage } from '../generator/arduinoGenerator';
import type { useArduinoSimulator } from '../hooks/useArduinoSimulator';
import {
  DEFAULT_WAVEFORM_VIEWPORT,
  collectWaveformChannels,
  computeSampleXPositions,
  findNearestSampleIndex,
  getWaveformZoom,
  panWaveformViewport,
  zoomWaveformViewport,
  type WaveformAxisMode,
  type WaveformChannel,
  type WaveformSample,
  type WaveformViewport,
} from '../utils/waveformUtils';
import {
  renderWaveformCanvas,
  WAVEFORM_PAD_LEFT,
  WAVEFORM_PAD_RIGHT,
} from './waveform/waveformRenderer';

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
  const [axisMode, setAxisMode] = useState<WaveformAxisMode>('time');
  const [viewport, setViewport] = useState<WaveformViewport>(DEFAULT_WAVEFORM_VIEWPORT);
  const [isPanning, setIsPanning] = useState(false);
  const [customColors, setCustomColors] = useState<Record<string, string>>(loadSavedColors);
  const [enabledMap, setEnabledMap] = useState<Record<string, boolean>>({});
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const [canvasBox, setCanvasBox] = useState<{ w: number; h: number }>({ w: 580, h: 220 });

  const panRef = useRef<{
    startClientX: number;
    origViewport: WaveformViewport;
    plotW: number;
  } | null>(null);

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

  // Drag, resize & waveform horizontal pan pointer handling
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      if (drag) {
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
        return;
      }

      const pr = panRef.current;
      if (pr) {
        const deltaPlotRatio = (e.clientX - pr.startClientX) / pr.plotW;
        setViewport(panWaveformViewport(pr.origViewport, deltaPlotRatio));
      }
    };

    const handleMouseUp = () => {
      dragRef.current = null;
      if (panRef.current) {
        panRef.current = null;
        setIsPanning(false);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  // Mouse wheel focal zoom (non-passive so scrolling stays inside the oscilloscope)
  useEffect(() => {
    if (!open || minimized) return;
    const wrap = canvasWrapRef.current;
    if (!wrap) return;
    const handleWheel = (e: WheelEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const plotW = Math.max(40, rect.width - WAVEFORM_PAD_LEFT - WAVEFORM_PAD_RIGHT);
      const anchorRatio = (e.clientX - rect.left - WAVEFORM_PAD_LEFT) / plotW;
      const zoomFactor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
      setViewport((prev) => zoomWaveformViewport(prev, anchorRatio, zoomFactor));
    };
    wrap.addEventListener('wheel', handleWheel, { passive: false });
    return () => wrap.removeEventListener('wheel', handleWheel);
  }, [open, minimized]);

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

  // Render high-DPI oscilloscope & logic analyzer canvas via extracted renderer
  useEffect(() => {
    if (!open || minimized) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderWaveformCanvas({
      canvas,
      width: canvasBox.w,
      height: canvasBox.h,
      samples: activeSamples,
      axisMode,
      viewport,
      activeChannels,
      digitalChannels,
      numericChannels,
      getChannelColor,
      hoverIdx,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    open,
    minimized,
    canvasBox,
    activeChannels,
    digitalChannels,
    numericChannels,
    activeSamples,
    axisMode,
    viewport,
    customColors,
    hoverIdx,
  ]);

  if (!open) return null;

  const latestSample = activeSamples.length > 0 ? activeSamples[activeSamples.length - 1] : null;
  const hoveredSample =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < activeSamples.length
      ? activeSamples[hoverIdx]
      : null;

  const zoomPercent = Math.round(getWaveformZoom(viewport) * 100);
  const isDefaultViewport =
    Math.abs(viewport.start) < 1e-4 && Math.abs(viewport.end - 1) < 1e-4;

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const plotW = Math.max(40, rect.width - WAVEFORM_PAD_LEFT - WAVEFORM_PAD_RIGHT);
    panRef.current = {
      startClientX: e.clientX,
      origViewport: viewport,
      plotW,
    };
    setIsPanning(true);
    setHoverIdx(null);
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isPanning || panRef.current) return;
    if (activeSamples.length === 0) {
      setHoverIdx(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const plotW = Math.max(40, rect.width - WAVEFORM_PAD_LEFT - WAVEFORM_PAD_RIGHT);
    const cursorX = e.clientX - rect.left;
    if (cursorX < WAVEFORM_PAD_LEFT || cursorX > WAVEFORM_PAD_LEFT + plotW) {
      setHoverIdx(null);
      return;
    }
    const xPositions = computeSampleXPositions(
      activeSamples,
      axisMode,
      WAVEFORM_PAD_LEFT,
      plotW,
      viewport,
    );
    const idx = findNearestSampleIndex(xPositions, cursorX);
    if (
      idx >= 0 &&
      xPositions[idx] >= WAVEFORM_PAD_LEFT - 2 &&
      xPositions[idx] <= WAVEFORM_PAD_LEFT + plotW + 2
    ) {
      setHoverIdx(idx);
    } else {
      setHoverIdx(null);
    }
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

          <div className="waveform-axis-toggle" role="group" aria-label="波形橫軸模式">
            <button
              type="button"
              className={`waveform-axis-btn ${axisMode === 'step' ? 'active' : ''}`}
              aria-pressed={axisMode === 'step'}
              onClick={() => setAxisMode('step')}
              title="步驟模式：每個積木取樣等距排列，方便觀察執行順序"
            >
              步驟
            </button>
            <button
              type="button"
              className={`waveform-axis-btn ${axisMode === 'time' ? 'active' : ''}`}
              aria-pressed={axisMode === 'time'}
              onClick={() => setAxisMode('time')}
              title="時間模式：依真實模擬毫秒數比例繪製，可觀察 delay 週期與工作週期"
            >
              時間
            </button>
          </div>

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
            className={`waveform-zoom-btn ${!isDefaultViewport ? 'zoomed' : ''}`}
            onClick={() => setViewport(DEFAULT_WAVEFORM_VIEWPORT)}
            title="滾輪縮放波形、左鍵拖曳平移，點擊重置視角"
            aria-label="重置波形縮放與焦點"
          >
            <RotateCcw size={11} />
            <span>{zoomPercent}%</span>
          </button>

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
              setViewport(DEFAULT_WAVEFORM_VIEWPORT);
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
              className={`waveform-canvas ${isPanning ? 'panning' : ''}`}
              onMouseDown={handleCanvasMouseDown}
              onMouseMove={handleCanvasMouseMove}
              onMouseLeave={() => setHoverIdx(null)}
              onDoubleClick={() => setViewport(DEFAULT_WAVEFORM_VIEWPORT)}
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

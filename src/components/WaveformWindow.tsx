import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ExternalLink,
  Eye,
  Pause,
  Play,
  RotateCcw,
  Snowflake,
  Square,
  StepForward,
  Trash2,
} from 'lucide-react';
import type { DeclaredVariableInfo, PinUsage } from '../generator/arduinoGenerator';
import type { SimSnapshot } from '../simulator/simTypes';
import {
  DEFAULT_WAVEFORM_TIME_PER_DIV_MS,
  DEFAULT_WAVEFORM_VIEWPORT,
  WAVEFORM_TIME_DIVS,
  WAVEFORM_TIME_PER_DIV_MS,
  collectWaveformChannels,
  computeSampleXPositions,
  computeWaveformTimeWindow,
  findHeldSampleIndex,
  findNearestSampleIndex,
  formatWaveformTime,
  formatWaveformTimePerDiv,
  getWaveformZoom,
  isPwmChannel,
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

export interface WaveformSimControls {
  snapshot: SimSnapshot;
  waveformSamples: WaveformSample[];
  run: () => void;
  pause: () => void;
  step: () => void;
  stop: () => void;
  clearWaveform: () => void;
}

const STORAGE_COLORS = 'arduino_scratch_waveform_colors_v1';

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

function formatNumericValue(val: number): string {
  return Number.isInteger(val) ? String(val) : val.toFixed(1);
}

interface WaveformWindowProps {
  active: boolean;
  mode?: 'tab' | 'standalone';
  onPopOut?: () => void;
  syncConnected?: boolean;
  projectName?: string;
  simulator: WaveformSimControls;
  usedPins: PinUsage[];
  variables: DeclaredVariableInfo[];
}

export const WaveformWindow: React.FC<WaveformWindowProps> = ({
  active,
  mode = 'tab',
  onPopOut,
  syncConnected = false,
  projectName,
  simulator,
  usedPins,
  variables,
}) => {
  const [frozen, setFrozen] = useState(false);
  const [frozenSamples, setFrozenSamples] = useState<WaveformSample[] | null>(null);
  const [windowPoints, setWindowPoints] = useState<number>(120);
  const [axisMode, setAxisMode] = useState<WaveformAxisMode>('time');
  const [timePerDivMs, setTimePerDivMs] = useState<number>(DEFAULT_WAVEFORM_TIME_PER_DIV_MS);
  // Left edge of the time window once the user pans; null follows the newest data.
  const [timeStartMs, setTimeStartMs] = useState<number | null>(null);
  const [viewport, setViewport] = useState<WaveformViewport>(DEFAULT_WAVEFORM_VIEWPORT);
  const [isPanning, setIsPanning] = useState(false);
  const [customColors, setCustomColors] = useState<Record<string, string>>(loadSavedColors);
  const [enabledMap, setEnabledMap] = useState<Record<string, boolean>>({});
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [showVarsPanel, setShowVarsPanel] = useState<boolean>(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const [canvasBox, setCanvasBox] = useState<{ w: number; h: number }>({ w: 580, h: 260 });

  const panRef = useRef<{
    startClientX: number;
    origViewport: WaveformViewport;
    origTimeStartMs: number | null;
    plotW: number;
  } | null>(null);

  const channels = useMemo(
    () => collectWaveformChannels(usedPins, variables, simulator.snapshot),
    [usedPins, variables, simulator.snapshot],
  );

  const channelById = useMemo(() => {
    const map = new Map<string, WaveformChannel>();
    for (const ch of channels) map.set(ch.id, ch);
    return map;
  }, [channels]);

  const pinChannelList = useMemo(
    () => channels.filter((ch) => ch.kind !== 'variable'),
    [channels],
  );
  const varChannelList = useMemo(
    () => channels.filter((ch) => ch.kind === 'variable'),
    [channels],
  );
  const stringVariables = useMemo(
    () => variables.filter((v) => v.cType === 'String'),
    [variables],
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

  // Waveform horizontal pan pointer handling
  useEffect(() => {
    if (!active) return;
    const handleMouseMove = (e: MouseEvent) => {
      const pr = panRef.current;
      if (pr) {
        const deltaPlotRatio = (e.clientX - pr.startClientX) / pr.plotW;
        if (pr.origTimeStartMs !== null) {
          setTimeStartMs(pr.origTimeStartMs - deltaPlotRatio * timePerDivMs * WAVEFORM_TIME_DIVS);
        } else {
          setViewport(panWaveformViewport(pr.origViewport, deltaPlotRatio));
        }
      }
    };

    const handleMouseUp = () => {
      if (panRef.current) {
        panRef.current = null;
        setIsPanning(false);
      }
    };

    window.addEventListener('pointermove', handleMouseMove);
    window.addEventListener('pointerup', handleMouseUp);
    window.addEventListener('pointercancel', handleMouseUp);
    return () => {
      window.removeEventListener('pointermove', handleMouseMove);
      window.removeEventListener('pointerup', handleMouseUp);
      window.removeEventListener('pointercancel', handleMouseUp);
    };
  }, [active, timePerDivMs]);

  // Mouse wheel: time/div in time mode, focal zoom in step mode (non-passive so scrolling stays inside the waveform plot)
  useEffect(() => {
    if (!active) return;
    const wrap = canvasWrapRef.current;
    if (!wrap) return;
    const handleWheel = (e: WheelEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const plotW = Math.max(40, rect.width - WAVEFORM_PAD_LEFT - WAVEFORM_PAD_RIGHT);
      const anchorRatio = (e.clientX - rect.left - WAVEFORM_PAD_LEFT) / plotW;
      if (axisMode === 'time') {
        const idx = WAVEFORM_TIME_PER_DIV_MS.findIndex((ms) => ms === timePerDivMs);
        const next =
          WAVEFORM_TIME_PER_DIV_MS[
            Math.max(0, Math.min(WAVEFORM_TIME_PER_DIV_MS.length - 1, idx + (e.deltaY < 0 ? -1 : 1)))
          ];
        if (next === timePerDivMs) return;
        // Once panned, keep the time under the cursor in place.
        setTimeStartMs((start) =>
          start === null
            ? null
            : start + anchorRatio * (timePerDivMs - next) * WAVEFORM_TIME_DIVS,
        );
        setTimePerDivMs(next);
        return;
      }
      const zoomFactor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
      setViewport((prev) => zoomWaveformViewport(prev, anchorRatio, zoomFactor));
    };
    wrap.addEventListener('wheel', handleWheel, { passive: false });
    return () => wrap.removeEventListener('wheel', handleWheel);
  }, [active, axisMode, timePerDivMs]);

  // Track canvas container size
  useEffect(() => {
    if (!active) return;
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
  }, [active, showVarsPanel]);

  const activeSamples = useMemo(() => {
    const src = frozen && frozenSamples ? frozenSamples : simulator.waveformSamples;
    if (axisMode === 'time') return src;
    return src.length > windowPoints ? src.slice(src.length - windowPoints) : src;
  }, [frozen, frozenSamples, simulator.waveformSamples, windowPoints, axisMode]);

  const activeChannels = useMemo(
    () => channels.filter((ch) => enabledMap[ch.id] !== false),
    [channels, enabledMap],
  );
  // PWM pins are drawn as a real square wave in time mode and as their 0..255 value in step mode.
  const isLogicChannel = (ch: WaveformChannel): boolean =>
    ch.kind === 'digital' || (axisMode === 'time' && isPwmChannel(activeSamples, ch.id));
  const digitalChannels = activeChannels.filter(isLogicChannel);
  const numericChannels = activeChannels.filter((ch) => !isLogicChannel(ch));

  const timeWindow =
    axisMode === 'time'
      ? computeWaveformTimeWindow(
          activeSamples,
          timePerDivMs,
          timeStartMs,
          digitalChannels.filter((ch) => ch.kind !== 'digital').map((ch) => ch.id),
        )
      : null;

  // Sample under the cursor: the held one in time mode, the nearest one in step mode.
  const hover = (() => {
    if (hoverX === null || activeSamples.length === 0) return null;
    const plotW = Math.max(40, canvasBox.w - WAVEFORM_PAD_LEFT - WAVEFORM_PAD_RIGHT);
    if (hoverX < WAVEFORM_PAD_LEFT || hoverX > WAVEFORM_PAD_LEFT + plotW) return null;
    if (timeWindow) {
      const tMs = timeWindow.startMs + ((hoverX - WAVEFORM_PAD_LEFT) / plotW) * timeWindow.spanMs;
      const lastMs = activeSamples[activeSamples.length - 1].millis;
      const idx = tMs > lastMs ? -1 : findHeldSampleIndex(activeSamples, tMs);
      return idx < 0 ? null : { idx, x: hoverX, tMs };
    }
    const xs = computeSampleXPositions(activeSamples, WAVEFORM_PAD_LEFT, plotW, viewport);
    const idx = findNearestSampleIndex(xs, hoverX);
    if (xs[idx] < WAVEFORM_PAD_LEFT - 2 || xs[idx] > WAVEFORM_PAD_LEFT + plotW + 2) return null;
    return { idx, x: xs[idx], tMs: activeSamples[idx].millis };
  })();

  // Render high-DPI program-execution waveform Canvas via extracted renderer
  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderWaveformCanvas({
      canvas,
      width: canvasBox.w,
      height: canvasBox.h,
      samples: activeSamples,
      timeWindow,
      viewport,
      activeChannels,
      digitalChannels,
      numericChannels,
      getChannelColor,
      hoverX: hover?.x ?? null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    active,
    canvasBox,
    activeChannels,
    activeSamples,
    axisMode,
    timePerDivMs,
    timeStartMs,
    viewport,
    customColors,
    hoverX,
  ]);

  const latestSample = activeSamples.length > 0 ? activeSamples[activeSamples.length - 1] : null;
  const hoveredSample = hover ? activeSamples[hover.idx] : null;

  const zoomPercent = Math.round(getWaveformZoom(viewport) * 100);
  const isDefaultViewport =
    axisMode === 'time'
      ? timeStartMs === null
      : Math.abs(viewport.start) < 1e-4 && Math.abs(viewport.end - 1) < 1e-4;
  const resetView = () => {
    setViewport(DEFAULT_WAVEFORM_VIEWPORT);
    setTimeStartMs(null);
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const plotW = Math.max(40, rect.width - WAVEFORM_PAD_LEFT - WAVEFORM_PAD_RIGHT);
    panRef.current = {
      startClientX: e.clientX,
      origViewport: viewport,
      origTimeStartMs: timeWindow?.startMs ?? null,
      plotW,
    };
    setIsPanning(true);
    setHoverX(null);
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isPanning || panRef.current) return;
    setHoverX(e.clientX - e.currentTarget.getBoundingClientRect().left);
  };

  const renderChannelPill = (ch: WaveformChannel) => {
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
          : formatNumericValue(val);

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
  };

  const simRunning = simulator.snapshot.phase === 'running';
  const simIdle = simulator.snapshot.phase === 'idle';

  return (
    <div
      className="waveform-page"
      style={active ? undefined : { display: 'none' }}
      role="region"
      aria-label="程式執行波形與變數視窗"
    >
      {/* Toolbar Header */}
      <div className="waveform-titlebar page-titlebar">
        <div className="waveform-title">
          <Activity size={15} color="#38bdf8" />
          <span>程式執行波形與變數</span>
          {mode === 'standalone' && projectName && (
            <span className="waveform-sample-badge">{projectName}</span>
          )}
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
          <button
            type="button"
            className="dock-icon-btn"
            onClick={simulator.stop}
            disabled={simIdle}
            title="停止模擬"
            aria-label="停止模擬"
          >
            <Square size={12} />
          </button>

          <div className="waveform-axis-toggle" role="group" aria-label="波形橫軸模式">
            <button
              type="button"
              className={`waveform-axis-btn ${axisMode === 'step' ? 'active' : ''}`}
              aria-pressed={axisMode === 'step'}
              onClick={() => setAxisMode('step')}
              title="步驟模式：每個積木取樣等距排列，PWM 與變數以數值呈現"
            >
              步驟
            </button>
            <button
              type="button"
              className={`waveform-axis-btn ${axisMode === 'time' ? 'active' : ''}`}
              aria-pressed={axisMode === 'time'}
              onClick={() => setAxisMode('time')}
              title="時間模式：依時間刻度（time/div）繪製，PWM 以實際方波呈現"
            >
              時間
            </button>
          </div>

          {axisMode === 'time' ? (
            <select
              className="waveform-points-select"
              value={timePerDivMs}
              onChange={(e) => setTimePerDivMs(Number(e.target.value))}
              aria-label="時間刻度"
              title="時間刻度（畫面橫向共 10 格）"
            >
              {WAVEFORM_TIME_PER_DIV_MS.map((ms) => (
                <option key={ms} value={ms}>
                  {formatWaveformTimePerDiv(ms)}
                </option>
              ))}
            </select>
          ) : (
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
          )}

          <button
            type="button"
            className={`waveform-zoom-btn ${!isDefaultViewport ? 'zoomed' : ''}`}
            onClick={resetView}
            title={
              axisMode === 'time'
                ? '滾輪切換時間刻度、左鍵拖曳平移，點擊回到最新波形'
                : '滾輪縮放波形、左鍵拖曳平移，點擊重置視角'
            }
            aria-label="重置波形縮放與焦點"
          >
            <RotateCcw size={11} />
            <span>{axisMode === 'time' ? (timeStartMs === null ? '最新' : '回到最新') : `${zoomPercent}%`}</span>
          </button>

          <button
            type="button"
            className={`waveform-zoom-btn waveform-vars-toggle ${showVarsPanel ? 'active' : ''}`}
            onClick={() => setShowVarsPanel((prev) => !prev)}
            title={showVarsPanel ? '隱藏右側程式變數面板' : '顯示右側程式變數面板'}
            aria-label="切換程式變數面板"
            aria-pressed={showVarsPanel}
          >
            <Eye size={12} />
            <span>變數</span>
            <span className="waveform-vars-count">{variables.length}</span>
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
              resetView();
            }}
            title="清除波形紀錄"
            aria-label="清除波形紀錄"
          >
            <Trash2 size={13} />
          </button>

          {mode === 'standalone' && (
            <span
              className={`sync-status-pill ${syncConnected ? 'connected' : 'disconnected'}`}
            >
              {syncConnected ? '已與主視窗同步' : '等待主視窗連線…'}
            </span>
          )}

          {mode === 'tab' && onPopOut && (
            <button
              type="button"
              className="circuit-tool-btn popout-btn"
              onClick={onPopOut}
              title="在獨立瀏覽器分頁中開啟程式執行波形視窗（與主視窗即時同步）"
            >
              <ExternalLink size={13} />
              <span>新分頁開啟</span>
            </button>
          )}
        </div>
      </div>

      {/* Grouped Channel Selector (程式腳位 vs 變數曲線) */}
      <div className="waveform-channels-bar">
        {channels.length === 0 ? (
          <span className="waveform-no-channels">
            尚無可顯示的數位腳位或數值變數（請加入腳位控制或數值變數積木）
          </span>
        ) : (
          <>
            {pinChannelList.length > 0 && (
              <div className="waveform-ch-group">
                <span className="waveform-ch-group-label">程式腳位</span>
                {pinChannelList.map(renderChannelPill)}
              </div>
            )}
            {varChannelList.length > 0 && (
              <div className="waveform-ch-group">
                <span className="waveform-ch-group-label vars">變數曲線</span>
                {varChannelList.map(renderChannelPill)}
              </div>
            )}
          </>
        )}
      </div>

      {/* Main Split: Waveform Plot + Live/Cursor Program Variables Panel */}
      <div className="waveform-main-split">
        <div className="waveform-canvas-wrap" ref={canvasWrapRef}>
          <canvas
            ref={canvasRef}
            className={`waveform-canvas ${isPanning ? 'panning' : ''}`}
            onPointerDown={handleCanvasMouseDown}
            onPointerMove={handleCanvasMouseMove}
            onPointerLeave={() => setHoverX(null)}
            onDoubleClick={resetView}
          />
          {hover && hoveredSample && (
            <div className="waveform-tooltip">
              <div className="waveform-tooltip-head">
                第 {hoveredSample.step} 步 ·{' '}
                {timeWindow ? formatWaveformTime(hover.tMs, timePerDivMs) : `${hoveredSample.millis} ms`}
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
                      : formatNumericValue(v);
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
              {stringVariables.map((v) => {
                const strVal = hoveredSample.stringValues?.[`var:${v.id}`];
                if (strVal === undefined) return null;
                return (
                  <div key={`str-${v.id}`} className="waveform-tooltip-row">
                    <span
                      className="waveform-tooltip-dot"
                      style={{ background: '#94a3b8' }}
                    />
                    <span>變數 {v.name}:</span>
                    <strong>{`"${strVal}"`}</strong>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {showVarsPanel && (
          <aside className="waveform-vars-panel" aria-label="程式變數監看面板">
            <div className="waveform-vars-header">
              <span className="waveform-vars-title">程式變數</span>
              <span className={`waveform-vars-badge ${hoveredSample ? 'cursor' : ''}`}>
                {hoveredSample
                  ? `游標 · 第 ${hoveredSample.step} 步`
                  : `即時 · 第 ${simulator.snapshot.stepCount} 步`}
              </span>
            </div>

            <div className="waveform-vars-body">
              {variables.length === 0 ? (
                <div className="waveform-vars-empty">
                  目前專案尚未建立變數（可從左側「變數」分類新增）
                </div>
              ) : (
                variables.map((v) => {
                  const isString = v.cType === 'String';
                  const chId = `var:${v.id}`;
                  const ch = channelById.get(chId);
                  const plotted = ch ? enabledMap[chId] !== false : false;
                  const color = ch ? getChannelColor(ch) : '#94a3b8';

                  const live = simulator.snapshot.variables[v.id];
                  const justChanged =
                    !hoveredSample &&
                    live !== undefined &&
                    live.changedAtStep > 0 &&
                    live.changedAtStep === simulator.snapshot.stepCount;

                  let displayVal: string;
                  let prevDisplay: string | null = null;

                  if (hoveredSample) {
                    if (isString) {
                      const sv = hoveredSample.stringValues?.[chId];
                      displayVal = sv !== undefined ? `"${sv}"` : '--';
                    } else {
                      const nv = hoveredSample.values[chId];
                      displayVal = nv !== undefined ? formatNumericValue(nv) : '--';
                    }
                  } else if (live) {
                    displayVal = isString
                      ? `"${String(live.value)}"`
                      : typeof live.value === 'number'
                        ? formatNumericValue(live.value)
                        : String(live.value);
                    if (justChanged && live.prevValue !== null && live.prevValue !== live.value) {
                      prevDisplay = isString
                        ? `"${String(live.prevValue)}"`
                        : typeof live.prevValue === 'number'
                          ? formatNumericValue(live.prevValue)
                          : String(live.prevValue);
                    }
                  } else {
                    displayVal = isString ? '""' : '0';
                  }

                  return (
                    <div
                      key={v.id}
                      className={`waveform-var-row ${justChanged ? 'changed' : ''}`}
                    >
                      <div className="waveform-var-meta">
                        <div className="waveform-var-name-row">
                          {isString ? (
                            <span className="waveform-var-text-tag">文字</span>
                          ) : (
                            <input
                              type="checkbox"
                              checked={plotted}
                              onChange={() => toggleChannel(chId)}
                              title={`於波形圖中${plotted ? '隱藏' : '顯示'}變數 ${v.name}`}
                              aria-label={`繪製變數 ${v.name}`}
                            />
                          )}
                          {!isString && (
                            <span
                              className="waveform-var-color-dot"
                              style={{ background: plotted ? color : '#475569' }}
                            />
                          )}
                          <span className="waveform-var-name" title={v.name}>
                            {v.name}
                          </span>
                          <span className="waveform-var-type">{v.cType}</span>
                        </div>
                        {v.cName !== v.name && (
                          <div className="waveform-var-cname">{v.cName}</div>
                        )}
                      </div>

                      <div className="waveform-var-val-wrap">
                        {prevDisplay !== null && (
                          <span className="waveform-var-prev">{prevDisplay} →</span>
                        )}
                        <span
                          className="waveform-var-val"
                          style={!isString && plotted ? { color } : undefined}
                        >
                          {displayVal}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};

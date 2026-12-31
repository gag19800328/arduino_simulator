import React, { useEffect, useRef, useState } from 'react';
import { Activity, ChevronDown, Minus, Plus, RotateCcw, X } from 'lucide-react';
import type { NetSignalInfo } from '../../circuit/circuitSolver';
import { SCOPE_MAX_CHANNELS, SCOPE_MIN_CHANNELS } from '../../circuit/circuitTypes';
import {
  OscilloscopeAcquisition,
  SCOPE_TIME_PER_DIV_MS,
  SCOPE_V_DIVS,
  SCOPE_VOLTS_PER_DIV,
  computeAutoSet,
  computeChannelMeasurements,
  createScopeSettings,
  formatFrequency,
  formatTimePerDiv,
  formatTimeValue,
  formatVoltage,
  resizeScopeSettings,
  type ScopeChannelIndex,
  type ScopeChannelMeasurements,
  type ScopeChannelSettings,
  type ScopeCoupling,
  type ScopeCursorMode,
  type ScopeFrame,
  type ScopeSettings,
  type ScopeTriggerMode,
  type ScopeTriggerStatus,
} from '../../circuit/oscilloscopeEngine';
import {
  DSO_CH1_COLOR,
  dsoChannelColor,
  dragOffsetDiv,
  dsoYToVoltage,
  getDsoLayout,
  hitTestDsoChannel,
  renderOscilloscopeCanvas,
  voltageToDsoY,
} from './oscilloscopeRenderer';

export interface ScopeChannelProbe {
  signal: NetSignalInfo | null;
  connected: boolean;
  sourceLabel: string;
}

export interface ScopeProbeInfo {
  scopeId: string;
  label: string;
  channels: ScopeChannelProbe[];
  gndVoltage: number;
  gndConnected: boolean;
  gndSourceLabel: string;
}

interface OscilloscopePanelProps {
  active: boolean;
  scopes: ScopeProbeInfo[];
  selectedScopeId: string | null;
  onSelectScope: (scopeId: string) => void;
  onChangeChannelCount?: (scopeId: string, count: number) => void;
  onClose: () => void;
}

const EMPTY_MEAS: ScopeChannelMeasurements = {
  vMax: 0,
  vMin: 0,
  vpp: 0,
  vAvg: 0,
  vRms: 0,
  frequencyHz: null,
  periodMs: null,
  dutyPercent: null,
};

function signalsEqual(a: (NetSignalInfo | null)[], b: (NetSignalInfo | null)[]): boolean {
  return a.length === b.length && a.every((sig, i) => signalEqual(sig, b[i]));
}

function signalEqual(a: NetSignalInfo | null, b: NetSignalInfo | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.kind === b.kind &&
    Math.abs(a.dcVoltage - b.dcVoltage) < 0.001 &&
    Math.abs(a.highVoltage - b.highVoltage) < 0.001 &&
    Math.abs(a.lowVoltage - b.lowVoltage) < 0.001 &&
    Math.abs(a.frequencyHz - b.frequencyHz) < 0.01 &&
    Math.abs(a.dutyCycle - b.dutyCycle) < 0.0005
  );
}

type DragTarget =
  | 'cursor1'
  | 'cursor2'
  | 'trigger'
  | { channel: ScopeChannelIndex; startY: number; origOffsetDiv: number }
  | null;

const STORAGE_KEY_HEIGHT = 'arduino_scratch_scope_height_v1';
const DEFAULT_BODY_HEIGHT = 256;
const MIN_BODY_HEIGHT = 150;
/** Leaves part of the window to the circuit canvas; also applied in CSS when the window shrinks. */
const MAX_BODY_VH = 60;

function clampBodyHeight(px: number): number {
  const max = Math.max(MIN_BODY_HEIGHT, (window.innerHeight * MAX_BODY_VH) / 100);
  return Math.round(Math.max(MIN_BODY_HEIGHT, Math.min(max, px)));
}

function loadBodyHeight(): number {
  try {
    const saved = Number(localStorage.getItem(STORAGE_KEY_HEIGHT));
    return Number.isFinite(saved) && saved >= MIN_BODY_HEIGHT ? saved : DEFAULT_BODY_HEIGHT;
  } catch {
    return DEFAULT_BODY_HEIGHT;
  }
}

export const OscilloscopePanel: React.FC<OscilloscopePanelProps> = ({
  active,
  scopes,
  selectedScopeId,
  onSelectScope,
  onChangeChannelCount,
  onClose,
}) => {
  const currentScope =
    scopes.find((s) => s.scopeId === selectedScopeId) ?? scopes[0] ?? null;
  const channelCount = currentScope?.channels.length ?? 0;

  const [rawSettings, setSettings] = useState<ScopeSettings>(() =>
    createScopeSettings(Math.max(SCOPE_MIN_CHANNELS, channelCount)),
  );
  // The scope component owns the channel count; the panel settings follow it.
  const settings = resizeScopeSettings(rawSettings, Math.max(SCOPE_MIN_CHANNELS, channelCount));
  const [selectedChannelRaw, setSelectedChannelRaw] = useState<ScopeChannelIndex>(0);
  const selectedChannel = Math.min(selectedChannelRaw, settings.channels.length - 1);
  const selectedChannelRef = useRef(selectedChannel);
  selectedChannelRef.current = selectedChannel;
  const [bodyHeight, setBodyHeight] = useState<number>(loadBodyHeight);
  const resizeRef = useRef<{ startY: number; origHeight: number } | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [triggerStatus, setTriggerStatus] = useState<ScopeTriggerStatus>('AUTO');
  const [measurements, setMeasurements] = useState<ScopeChannelMeasurements[]>([]);
  const [totalSpanMs, setTotalSpanMs] = useState<number>(rawSettings.timePerDivMs * 10);
  const [canvasBox, setCanvasBox] = useState<{ w: number; h: number }>({ w: 560, h: 250 });

  const acqRef = useRef<OscilloscopeAcquisition>(new OscilloscopeAcquisition());
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const currentScopeRef = useRef(currentScope);
  currentScopeRef.current = currentScope;
  const lastPushedRef = useRef<{
    scopeId: string;
    signals: (NetSignalInfo | null)[];
    gndVoltage: number;
    gndConnected: boolean;
  } | null>(null);
  const lastMeasUpdateRef = useRef(0);
  const lastFrameRef = useRef<ScopeFrame | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenWrapRef = useRef<HTMLDivElement | null>(null);
  const dragTargetRef = useRef<DragTarget>(null);

  useEffect(() => {
    if (settings !== rawSettings) setSettings(settings);
  }, [settings, rawSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_HEIGHT, String(bodyHeight));
    } catch {
      // ignore storage quota errors
    }
  }, [bodyHeight]);

  // Clear history when switching to a different oscilloscope instance
  useEffect(() => {
    const scopeId = currentScope?.scopeId ?? '';
    if (lastPushedRef.current && lastPushedRef.current.scopeId !== scopeId) {
      acqRef.current.clear();
      lastPushedRef.current = null;
    }
  }, [currentScope?.scopeId]);

  // Push signal transitions immediately with high-resolution performance.now() timestamp
  useEffect(() => {
    if (!currentScope) return;
    const prev = lastPushedRef.current;
    const signals = currentScope.channels.map((ch) => ch.signal);
    const changed =
      !prev ||
      prev.scopeId !== currentScope.scopeId ||
      !signalsEqual(prev.signals, signals) ||
      Math.abs(prev.gndVoltage - currentScope.gndVoltage) >= 0.001 ||
      prev.gndConnected !== currentScope.gndConnected;

    if (changed) {
      acqRef.current.pushEvent({
        tMs: performance.now(),
        signals,
        gndVoltage: currentScope.gndVoltage,
        gndConnected: currentScope.gndConnected,
      });
      lastPushedRef.current = {
        scopeId: currentScope.scopeId,
        signals,
        gndVoltage: currentScope.gndVoltage,
        gndConnected: currentScope.gndConnected,
      };
    }
  }, [currentScope]);

  // Track CRT screen size via ResizeObserver
  useEffect(() => {
    if (!active || collapsed) return;
    const wrap = screenWrapRef.current;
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
  }, [active, collapsed]);

  // High-FPS animation loop (canvas renders at 60 FPS; React measurements throttled to ~8 Hz)
  useEffect(() => {
    if (!active || collapsed) return;
    let rafId = 0;

    const tick = () => {
      const now = performance.now();
      const s = settingsRef.current;
      const scope = currentScopeRef.current;
      const frame = acqRef.current.sampleFrame(now, s, 500);
      lastFrameRef.current = frame;

      const canvas = canvasRef.current;
      if (canvas) {
        renderOscilloscopeCanvas({
          canvas,
          width: canvasBox.w,
          height: canvasBox.h,
          frame,
          settings: s,
          connected: s.channels.map((_, i) => Boolean(scope?.channels[i]?.connected)),
          selectedChannel: selectedChannelRef.current,
        });
      }

      if (frame.singleCompleted || now - lastMeasUpdateRef.current >= 120) {
        lastMeasUpdateRef.current = now;
        setTriggerStatus(frame.status);
        setTotalSpanMs(frame.totalSpanMs);
        setMeasurements(
          frame.channels.map((samples) => computeChannelMeasurements(samples, frame.totalSpanMs)),
        );
      }

      if (frame.singleCompleted) {
        setSettings((prev) => (prev.running ? { ...prev, running: false } : prev));
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [active, collapsed, canvasBox]);

  // Wheel zoom for Time/div directly on CRT screen
  useEffect(() => {
    if (!active || collapsed) return;
    const wrap = screenWrapRef.current;
    if (!wrap) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setSettings((prev) => {
        const idx = SCOPE_TIME_PER_DIV_MS.indexOf(
          prev.timePerDivMs as (typeof SCOPE_TIME_PER_DIV_MS)[number],
        );
        const cur = idx >= 0 ? idx : 5;
        const nextIdx = e.deltaY < 0 ? Math.max(0, cur - 1) : Math.min(SCOPE_TIME_PER_DIV_MS.length - 1, cur + 1);
        return { ...prev, timePerDivMs: SCOPE_TIME_PER_DIV_MS[nextIdx] };
      });
    };
    wrap.addEventListener('wheel', onWheel, { passive: false });
    return () => wrap.removeEventListener('wheel', onWheel);
  }, [active, collapsed]);

  // Dragging channel offsets, cursors or the trigger level marker directly on the CRT screen
  useEffect(() => {
    if (!active) return;
    const onMove = (e: MouseEvent) => {
      const target = dragTargetRef.current;
      const canvas = canvasRef.current;
      if (!target || !canvas) return;
      const rect = canvas.getBoundingClientRect();
      const layout = getDsoLayout(rect.width, rect.height);
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;

      if (typeof target === 'object') {
        const offsetDiv = dragOffsetDiv(target.origOffsetDiv, localY - target.startY, layout);
        setSettings((prev) => ({
          ...prev,
          channels: prev.channels.map((ch, i) => (i === target.channel ? { ...ch, offsetDiv } : ch)),
        }));
        return;
      }

      if (target === 'trigger') {
        setSettings((prev) => {
          const ch = prev.channels[prev.triggerSource] ?? prev.channels[0];
          const v = dsoYToVoltage(localY, ch.voltsPerDiv, ch.offsetDiv, layout);
          const clamped = Math.max(-10, Math.min(10, Math.round(v * 20) / 20));
          return { ...prev, triggerLevelV: clamped };
        });
        return;
      }

      setSettings((prev) => {
        if (prev.cursorMode === 'time') {
          const frac = Math.max(0, Math.min(1, (localX - layout.padLeft) / layout.plotW));
          return target === 'cursor1' ? { ...prev, cursorX1: frac } : { ...prev, cursorX2: frac };
        }
        if (prev.cursorMode === 'voltage') {
          const frac = Math.max(0, Math.min(1, (localY - layout.padTop) / layout.plotH));
          return target === 'cursor1' ? { ...prev, cursorY1: frac } : { ...prev, cursorY2: frac };
        }
        return prev;
      });
    };
    const onUp = () => {
      dragTargetRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [active]);

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const layout = getDsoLayout(rect.width, rect.height);
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;

    // Right bezel trigger arrow hit area
    const trigCh = settings.channels[settings.triggerSource] ?? settings.channels[0];
    const trigY = voltageToDsoY(settings.triggerLevelV, trigCh.voltsPerDiv, trigCh.offsetDiv, layout);
    if (lx >= layout.padLeft + layout.plotW - 10 && lx <= layout.padLeft + layout.plotW + 28 && Math.abs(ly - trigY) <= 14) {
      e.preventDefault();
      dragTargetRef.current = 'trigger';
      return;
    }

    // A cursor line under the pointer comes first, then a channel marker or trace;
    // elsewhere in cursor mode the nearest cursor jumps to the pointer.
    let cursor: { target: 'cursor1' | 'cursor2'; dist: number } | null = null;
    if (settings.cursorMode !== 'off' && lx >= layout.padLeft) {
      const byTime = settings.cursorMode === 'time';
      const at = byTime ? lx - layout.padLeft : ly - layout.padTop;
      const size = byTime ? layout.plotW : layout.plotH;
      const d1 = Math.abs(at - (byTime ? settings.cursorX1 : settings.cursorY1) * size);
      const d2 = Math.abs(at - (byTime ? settings.cursorX2 : settings.cursorY2) * size);
      cursor = { target: d1 <= d2 ? 'cursor1' : 'cursor2', dist: Math.min(d1, d2) };
    }
    const channel = hitTestDsoChannel(lx, ly, lastFrameRef.current, settings, selectedChannel, layout);
    if (channel !== null && !(cursor && cursor.dist <= 6)) {
      e.preventDefault();
      setSelectedChannelRaw(channel);
      dragTargetRef.current = {
        channel,
        startY: ly,
        origOffsetDiv: settings.channels[channel].offsetDiv,
      };
    } else if (cursor) {
      e.preventDefault();
      dragTargetRef.current = cursor.target;
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragTargetRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = hitTestDsoChannel(
      e.clientX - rect.left,
      e.clientY - rect.top,
      lastFrameRef.current,
      settings,
      selectedChannel,
      getDsoLayout(rect.width, rect.height),
    );
    e.currentTarget.style.cursor = hit === null ? '' : 'ns-resize';
  };

  const handleResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeRef.current = { startY: e.clientY, origHeight: clampBodyHeight(bodyHeight) };
  };
  const handleResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeRef.current;
    if (drag) setBodyHeight(clampBodyHeight(drag.origHeight + drag.startY - e.clientY));
  };
  const handleResizeEnd = () => {
    resizeRef.current = null;
  };

  const updateChannel = (index: ScopeChannelIndex, patch: Partial<ScopeChannelSettings>) => {
    setSettings((prev) => ({
      ...prev,
      channels: prev.channels.map((ch, i) => (i === index ? { ...ch, ...patch } : ch)),
    }));
  };

  const changeChannelCount = (delta: -1 | 1) => {
    if (!currentScope || !onChangeChannelCount) return;
    const next = channelCount + delta;
    if (next < SCOPE_MIN_CHANNELS || next > SCOPE_MAX_CHANNELS) return;
    onChangeChannelCount(currentScope.scopeId, next);
  };

  const handleRunStop = () => {
    setSettings((prev) => {
      if (prev.running) {
        return { ...prev, running: false };
      }
      if (prev.triggerMode === 'single') {
        acqRef.current.armSingle(performance.now());
      } else {
        acqRef.current.resetSingle();
      }
      return { ...prev, running: true };
    });
  };

  const handleSingle = () => {
    acqRef.current.armSingle(performance.now());
    setSettings((prev) => ({ ...prev, triggerMode: 'single', running: true }));
  };

  const handleAutoSet = () => {
    const latest = acqRef.current.getLatestEvent();
    acqRef.current.resetSingle();
    setSettings((prev) => computeAutoSet(latest, prev));
  };

  const stepTimebase = (delta: -1 | 1) => {
    setSettings((prev) => {
      const idx = SCOPE_TIME_PER_DIV_MS.indexOf(
        prev.timePerDivMs as (typeof SCOPE_TIME_PER_DIV_MS)[number],
      );
      const cur = idx >= 0 ? idx : 5;
      const nextIdx = Math.max(0, Math.min(SCOPE_TIME_PER_DIV_MS.length - 1, cur + delta));
      return { ...prev, timePerDivMs: SCOPE_TIME_PER_DIV_MS[nextIdx] };
    });
  };

  const cursorSummary = (() => {
    if (settings.cursorMode === 'time') {
      const x1Ms = settings.cursorX1 * totalSpanMs;
      const x2Ms = settings.cursorX2 * totalSpanMs;
      const dtMs = Math.abs(x2Ms - x1Ms);
      return `X1 ${formatTimeValue(x1Ms)} · X2 ${formatTimeValue(x2Ms)} · Δt ${formatTimeValue(dtMs)} · 1/Δt ${formatFrequency(dtMs > 1e-4 ? 1000 / dtMs : null)}`;
    }
    if (settings.cursorMode === 'voltage') {
      const layout = getDsoLayout(canvasBox.w, canvasBox.h);
      const cCh = settings.channels[settings.cursorChannel] ?? settings.channels[0];
      const v1 = dsoYToVoltage(layout.padTop + settings.cursorY1 * layout.plotH, cCh.voltsPerDiv, cCh.offsetDiv, layout);
      const v2 = dsoYToVoltage(layout.padTop + settings.cursorY2 * layout.plotH, cCh.voltsPerDiv, cCh.offsetDiv, layout);
      return `CH${settings.cursorChannel + 1} Y1 ${formatVoltage(v1)} · Y2 ${formatVoltage(v2)} · ΔV ${formatVoltage(Math.abs(v2 - v1))}`;
    }
    return null;
  })();

  const renderChannelControls = (key: ScopeChannelIndex) => {
    const ch = settings.channels[key];
    const label = `CH${key + 1}`;
    const color = dsoChannelColor(key);
    return (
      <div
        key={key}
        className={`dso-section ${key === selectedChannel ? 'selected' : ''}`}
        style={{ borderLeftColor: ch.enabled ? color : '#334155' }}
        onPointerDown={() => setSelectedChannelRaw(key)}
        onFocus={() => setSelectedChannelRaw(key)}
      >
        <div className="dso-section-head">
          <button
            type="button"
            className={`dso-ch-toggle ${ch.enabled ? 'active' : ''}`}
            style={ch.enabled ? { background: color, color: '#0f172a' } : undefined}
            onClick={() => updateChannel(key, { enabled: !ch.enabled })}
          >
            {label}
          </button>
          <div className="dso-seg-group" role="group" aria-label={`${label} 耦合方式`}>
            {(['DC', 'AC', 'GND'] as ScopeCoupling[]).map((coup) => (
              <button
                key={coup}
                type="button"
                className={`dso-seg-btn ${ch.coupling === coup ? 'active' : ''}`}
                onClick={() => updateChannel(key, { coupling: coup })}
              >
                {coup}
              </button>
            ))}
          </div>
          <select
            className="dso-mini-select"
            value={ch.probeAttn}
            onChange={(e) => updateChannel(key, { probeAttn: Number(e.target.value) as 1 | 10 })}
            aria-label={`${label} 探棒倍率`}
            title={`${label} 探棒倍率`}
          >
            <option value={1}>1×</option>
            <option value={10}>10×</option>
          </select>
        </div>
        <div className="dso-control-row">
          <label className="dso-field">
            <span>V/div</span>
            <select
              className="dso-mini-select"
              value={ch.voltsPerDiv}
              onChange={(e) => updateChannel(key, { voltsPerDiv: Number(e.target.value) })}
              aria-label={`${label} 電壓刻度`}
            >
              {SCOPE_VOLTS_PER_DIV.map((v) => (
                <option key={v} value={v}>
                  {v < 1 ? `${v * 1000} mV` : `${v} V`}
                </option>
              ))}
            </select>
          </label>
          <label className="dso-field grow">
            <span>位移 {ch.offsetDiv.toFixed(2)}d</span>
            <input
              type="range"
              min={-SCOPE_V_DIVS / 2}
              max={SCOPE_V_DIVS / 2}
              step={0.05}
              value={ch.offsetDiv}
              onChange={(e) => updateChannel(key, { offsetDiv: Number(e.target.value) })}
              aria-label={`${label} 垂直位移`}
            />
          </label>
        </div>
      </div>
    );
  };

  return (
    <section
      className={`dso-panel ${collapsed ? 'collapsed' : ''}`}
      aria-label="數位儲存示波器面板"
    >
      {!collapsed && (
        <div
          className="dso-resizer"
          role="separator"
          aria-orientation="horizontal"
          aria-label="調整示波器高度"
          aria-valuenow={bodyHeight}
          aria-valuemin={MIN_BODY_HEIGHT}
          tabIndex={0}
          title="上下拖曳調整示波器高度，雙擊還原"
          onPointerDown={handleResizeStart}
          onPointerMove={handleResizeMove}
          onPointerUp={handleResizeEnd}
          onPointerCancel={handleResizeEnd}
          onDoubleClick={() => setBodyHeight(DEFAULT_BODY_HEIGHT)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            setBodyHeight((h) => clampBodyHeight(h + (e.key === 'ArrowUp' ? 20 : -20)));
          }}
        />
      )}
      {/* Instrument Header Bar */}
      <div className="dso-header">
        <div className="dso-header-left">
          <Activity size={14} color={DSO_CH1_COLOR} />
          <span className="dso-title">數位示波器 (DSO)</span>
          {scopes.length > 1 && (
            <select
              className="dso-mini-select"
              value={currentScope?.scopeId ?? ''}
              onChange={(e) => onSelectScope(e.target.value)}
              aria-label="選擇示波器"
            >
              {scopes.map((s) => (
                <option key={s.scopeId} value={s.scopeId}>
                  {s.label}
                </option>
              ))}
            </select>
          )}
          <span className={`dso-status-badge ${triggerStatus.toLowerCase()}`}>
            {triggerStatus}
          </span>
          {currentScope && onChangeChannelCount && (
            <div className="dso-step-group" role="group" aria-label="示波器通道數">
              <button
                type="button"
                className="dso-step-btn"
                onClick={() => changeChannelCount(-1)}
                disabled={channelCount <= SCOPE_MIN_CHANNELS}
                title="減少一個通道（移除最後一個通道與其探棒接線）"
                aria-label="減少通道"
              >
                <Minus size={11} />
              </button>
              <span className="dso-ch-count">{channelCount}CH</span>
              <button
                type="button"
                className="dso-step-btn"
                onClick={() => changeChannelCount(1)}
                disabled={channelCount >= SCOPE_MAX_CHANNELS}
                title="增加一個通道"
                aria-label="增加通道"
              >
                <Plus size={11} />
              </button>
            </div>
          )}
          {currentScope && (
            <span className="dso-probe-summary">
              {currentScope.channels.map((ch, i) => (
                <React.Fragment key={i}>
                  <span style={{ color: ch.connected ? dsoChannelColor(i) : '#64748b' }}>
                    CH{i + 1}: {ch.sourceLabel}
                  </span>
                  {' · '}
                </React.Fragment>
              ))}
              <span style={{ color: currentScope.gndConnected ? '#cbd5e1' : '#f59e0b' }}>
                GND: {currentScope.gndSourceLabel}
              </span>
            </span>
          )}
        </div>

        <div className="dso-header-actions">
          <button
            type="button"
            className={`dso-action-btn ${settings.running ? 'run' : 'stop'}`}
            onClick={handleRunStop}
            title="切換即時擷取 / 停止凍結"
          >
            {settings.running ? 'RUN' : 'STOP'}
          </button>
          <button
            type="button"
            className={`dso-action-btn ${settings.triggerMode === 'single' && settings.running ? 'single-armed' : ''}`}
            onClick={handleSingle}
            title="單次觸發擷取（適合抓按鈕彈跳或單一脈波）"
          >
            SINGLE
          </button>
          <button
            type="button"
            className="dso-action-btn"
            onClick={handleAutoSet}
            title="自動調整垂直刻度、時基與觸發準位"
          >
            <RotateCcw size={11} />
            AUTO SET
          </button>
          <select
            className="dso-mini-select"
            value={settings.cursorMode}
            onChange={(e) =>
              setSettings((prev) => ({ ...prev, cursorMode: e.target.value as ScopeCursorMode }))
            }
            aria-label="游標量測模式"
            title="游標量測模式"
          >
            <option value="off">游標: 關</option>
            <option value="time">游標: 時間 (Δt)</option>
            <option value="voltage">游標: 電壓 (ΔV)</option>
          </select>
          {settings.cursorMode === 'voltage' && (
            <select
              className="dso-mini-select"
              value={settings.cursorChannel}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, cursorChannel: Number(e.target.value) }))
              }
              aria-label="電壓游標參考通道"
            >
              {settings.channels.map((_, i) => (
                <option key={i} value={i}>
                  CH{i + 1}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="dock-icon-btn"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? '展開示波器面板' : '收合示波器面板'}
            aria-label={collapsed ? '展開示波器面板' : '收合示波器面板'}
          >
            <ChevronDown size={14} style={collapsed ? { transform: 'rotate(180deg)' } : undefined} />
          </button>
          <button
            type="button"
            className="dock-icon-btn"
            onClick={onClose}
            title="隱藏示波器面板（畫布元件會保留）"
            aria-label="關閉示波器面板"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          <div className="dso-body" style={{ height: `min(${bodyHeight}px, ${MAX_BODY_VH}vh)` }}>
            {/* Left: CRT Screen */}
            <div className="dso-screen-wrap" ref={screenWrapRef}>
              <canvas
                ref={canvasRef}
                className="dso-canvas"
                onPointerDown={handleCanvasMouseDown}
                onPointerMove={handleCanvasMouseMove}
              />
            </div>

            {/* Right: Benchtop Front-Panel Controls */}
            <div className="dso-controls">
              {settings.channels.map((_, i) => renderChannelControls(i))}

              {/* Horizontal Timebase */}
              <div className="dso-section" style={{ borderLeftColor: '#94a3b8' }}>
                <div className="dso-section-head">
                  <span className="dso-sec-label">時基 (Horizontal)</span>
                  <div className="dso-step-group">
                    <button
                      type="button"
                      className="dso-step-btn"
                      onClick={() => stepTimebase(-1)}
                      title="縮小時間刻度（放大波形）"
                      aria-label="縮小 Time/div"
                    >
                      <Minus size={11} />
                    </button>
                    <select
                      className="dso-mini-select"
                      value={settings.timePerDivMs}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, timePerDivMs: Number(e.target.value) }))
                      }
                      aria-label="水平時間刻度"
                    >
                      {SCOPE_TIME_PER_DIV_MS.map((ms) => (
                        <option key={ms} value={ms}>
                          {formatTimePerDiv(ms)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="dso-step-btn"
                      onClick={() => stepTimebase(1)}
                      title="放大時間刻度（檢視更長時間）"
                      aria-label="放大 Time/div"
                    >
                      <Plus size={11} />
                    </button>
                  </div>
                </div>
                <div className="dso-control-row">
                  <label className="dso-field grow">
                    <span>水平位移 {settings.horizOffsetDiv.toFixed(1)}d</span>
                    <input
                      type="range"
                      min={-4.5}
                      max={4.5}
                      step={0.5}
                      value={settings.horizOffsetDiv}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, horizOffsetDiv: Number(e.target.value) }))
                      }
                      aria-label="水平位移"
                    />
                  </label>
                </div>
              </div>

              {/* Trigger */}
              <div className="dso-section" style={{ borderLeftColor: '#fb923c' }}>
                <div className="dso-section-head">
                  <span className="dso-sec-label" style={{ color: '#fdba74' }}>
                    觸發 (Trigger)
                  </span>
                  {settings.channels.length <= 4 ? (
                    <div className="dso-seg-group" role="group" aria-label="觸發來源">
                      {settings.channels.map((_, src) => (
                        <button
                          key={src}
                          type="button"
                          className={`dso-seg-btn ${settings.triggerSource === src ? 'active' : ''}`}
                          onClick={() => setSettings((prev) => ({ ...prev, triggerSource: src }))}
                        >
                          CH{src + 1}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <select
                      className="dso-mini-select"
                      value={settings.triggerSource}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, triggerSource: Number(e.target.value) }))
                      }
                      aria-label="觸發來源"
                    >
                      {settings.channels.map((_, src) => (
                        <option key={src} value={src}>
                          CH{src + 1}
                        </option>
                      ))}
                    </select>
                  )}
                  <div className="dso-seg-group">
                    <button
                      type="button"
                      className={`dso-seg-btn ${settings.triggerSlope === 'rising' ? 'active' : ''}`}
                      onClick={() => setSettings((prev) => ({ ...prev, triggerSlope: 'rising' }))}
                      title="上升緣觸發"
                    >
                      ↑ 上升
                    </button>
                    <button
                      type="button"
                      className={`dso-seg-btn ${settings.triggerSlope === 'falling' ? 'active' : ''}`}
                      onClick={() => setSettings((prev) => ({ ...prev, triggerSlope: 'falling' }))}
                      title="下降緣觸發"
                    >
                      ↓ 下降
                    </button>
                  </div>
                </div>
                <div className="dso-control-row">
                  <select
                    className="dso-mini-select"
                    value={settings.triggerMode}
                    onChange={(e) => {
                      const mode = e.target.value as ScopeTriggerMode;
                      if (mode === 'single') {
                        acqRef.current.armSingle(performance.now());
                      } else {
                        acqRef.current.resetSingle();
                      }
                      setSettings((prev) => ({ ...prev, triggerMode: mode, running: true }));
                    }}
                    aria-label="觸發模式"
                  >
                    <option value="auto">Auto</option>
                    <option value="normal">Normal</option>
                    <option value="single">Single</option>
                  </select>
                  <label className="dso-field grow">
                    <span>準位 {formatVoltage(settings.triggerLevelV)}</span>
                    <input
                      type="range"
                      min={-5}
                      max={6}
                      step={0.1}
                      value={settings.triggerLevelV}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, triggerLevelV: Number(e.target.value) }))
                      }
                      aria-label="觸發準位"
                    />
                  </label>
                  <button
                    type="button"
                    className="dso-seg-btn"
                    onClick={() => {
                      const meas = measurements[settings.triggerSource] ?? EMPTY_MEAS;
                      const mid =
                        meas.vpp >= 0.2
                          ? Math.round(((meas.vMax + meas.vMin) / 2) * 20) / 20
                          : 2.5;
                      setSettings((prev) => ({ ...prev, triggerLevelV: mid }));
                    }}
                    title="將觸發準位設為波形 50% 中點"
                  >
                    50%
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Automatic Measurements & Cursor Readout Strip */}
          <div className="dso-measurements">
            {settings.channels.map((cfg, i) => {
              if (!cfg.enabled) return null;
              const meas = measurements[i] ?? EMPTY_MEAS;
              const color = dsoChannelColor(i);
              return (
                <div key={i} className="dso-meas-group" style={{ borderLeftColor: color }}>
                  <span className="dso-meas-ch" style={{ color }}>CH{i + 1}</span>
                  <span>Vpp <b>{formatVoltage(meas.vpp)}</b></span>
                  <span>Vmax <b>{formatVoltage(meas.vMax)}</b></span>
                  <span>Vmin <b>{formatVoltage(meas.vMin)}</b></span>
                  <span>Vavg <b>{formatVoltage(meas.vAvg)}</b></span>
                  <span>Vrms <b>{formatVoltage(meas.vRms)}</b></span>
                  <span>Freq <b>{formatFrequency(meas.frequencyHz)}</b></span>
                  <span>Duty <b>{meas.dutyPercent !== null ? `${meas.dutyPercent.toFixed(1)}%` : '--'}</b></span>
                </div>
              );
            })}
            {cursorSummary && <div className="dso-cursor-readout">{cursorSummary}</div>}
          </div>
        </>
      )}
    </section>
  );
};

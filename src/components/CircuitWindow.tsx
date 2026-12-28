import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  CircuitBoard,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import { CIRCUIT_PRESETS } from '../circuit/circuitPresets';
import type { CircuitSolveResult } from '../circuit/circuitSolver';
import {
  COMPONENT_SPECS,
  WIRE_COLOR_PRESETS,
  getPinWorldPos,
  type CircuitComponent,
  type CircuitComponentType,
  type CircuitState,
  type CircuitWire,
  type LedColorName,
  type WireEndpoint,
} from '../circuit/circuitTypes';
import type { useArduinoSimulator } from '../hooks/useArduinoSimulator';
import { CircuitComponentSvg, type HoveredPinInfo } from './circuit/CircuitComponentSvg';
import { CircuitToolbar } from './circuit/CircuitToolbar';

type SimulatorState = ReturnType<typeof useArduinoSimulator>;

interface CircuitWindowProps {
  open: boolean;
  onClose: () => void;
  circuit: CircuitState;
  onChangeCircuit: React.Dispatch<React.SetStateAction<CircuitState>>;
  simulator: SimulatorState;
  solved: CircuitSolveResult;
}

const MIN_WIDTH = 640;
const MIN_HEIGHT = 420;
const CANVAS_W = 860;
const CANVAS_H = 500;

const PALETTE_ITEMS: Array<{ type: CircuitComponentType; label: string; desc: string }> = [
  { type: 'arduino_uno', label: 'Arduino Uno', desc: '標準開發板' },
  { type: 'arduino_nano', label: 'Arduino Nano', desc: '迷你開發板' },
  { type: 'breadboard', label: '麵包板', desc: '免焊測試板' },
  { type: 'resistor', label: '電阻', desc: '限流保護' },
  { type: 'led', label: 'LED 燈', desc: '發光二極體' },
  { type: 'button', label: '按鈕開關', desc: '微動開關' },
];

type Selection =
  | { kind: 'component'; id: string }
  | { kind: 'wire'; id: string }
  | null;

function buildWirePath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.abs(x2 - x1);
  const dy = Math.abs(y2 - y1);
  if (dx < 8 && dy < 8) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  const bend = Math.min(56, Math.max(18, Math.hypot(dx, dy) * 0.28));
  const c1y = y1 < y2 ? y1 - bend * 0.35 : y1 + bend * 0.35;
  const c2y = y2 < y1 ? y2 - bend * 0.35 : y2 + bend * 0.35;
  if (dy < 36) {
    const midY = Math.min(y1, y2) - Math.min(34, dx * 0.16);
    return `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
  }
  return `M ${x1} ${y1} C ${x1} ${c1y}, ${x2} ${c2y}, ${x2} ${y2}`;
}

export const CircuitWindow: React.FC<CircuitWindowProps> = ({
  open,
  onClose,
  circuit,
  onChangeCircuit,
  simulator,
  solved,
}) => {
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: Math.max(24, Math.round((window.innerWidth - 960) / 2)),
    y: 66,
  }));
  const [size, setSize] = useState<{ w: number; h: number }>({
    w: Math.min(1040, Math.max(760, window.innerWidth - 100)),
    h: Math.min(640, Math.max(480, window.innerHeight - 110)),
  });
  const [maximized, setMaximized] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [zoom, setZoom] = useState(1);

  const [activeWireColor, setActiveWireColor] = useState<string>(WIRE_COLOR_PRESETS[0].hex);
  const [selection, setSelection] = useState<Selection>(null);
  const [pendingWireFrom, setPendingWireFrom] = useState<WireEndpoint | null>(null);
  const [cursorSvg, setCursorSvg] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [hoveredPin, setHoveredPin] = useState<HoveredPinInfo | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const idCounterRef = useRef(1);
  const windowDragRef = useRef<{
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);
  const compDragRef = useRef<{
    compId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const clientToSvg = (clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: Math.round((clientX - rect.left) / zoom),
      y: Math.round((clientY - rect.top) / zoom),
    };
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const wd = windowDragRef.current;
      if (wd) {
        if (wd.mode === 'move') {
          setPos({
            x: Math.max(8, Math.min(window.innerWidth - 180, wd.origX + (e.clientX - wd.startX))),
            y: Math.max(8, Math.min(window.innerHeight - 48, wd.origY + (e.clientY - wd.startY))),
          });
        } else {
          const maxW = Math.max(MIN_WIDTH, window.innerWidth - wd.origX - 10);
          const maxH = Math.max(MIN_HEIGHT, window.innerHeight - wd.origY - 10);
          setSize({
            w: Math.max(MIN_WIDTH, Math.min(maxW, wd.origW + (e.clientX - wd.startX))),
            h: Math.max(MIN_HEIGHT, Math.min(maxH, wd.origH + (e.clientY - wd.startY))),
          });
        }
        return;
      }

      const cd = compDragRef.current;
      if (cd) {
        const dx = (e.clientX - cd.startClientX) / zoom;
        const dy = (e.clientY - cd.startClientY) / zoom;
        onChangeCircuit((prev) => ({
          ...prev,
          components: prev.components.map((c) =>
            c.id === cd.compId
              ? {
                  ...c,
                  x: Math.max(0, Math.min(CANVAS_W - 40, Math.round(cd.origX + dx))),
                  y: Math.max(0, Math.min(CANVAS_H - 30, Math.round(cd.origY + dy))),
                }
              : c,
          ),
        }));
      }
    };

    const onUp = () => {
      windowDragRef.current = null;
      compDragRef.current = null;
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [zoom, onChangeCircuit]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;

      if (e.key === 'Escape') {
        setPendingWireFrom(null);
        setSelection(null);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!selection) return;
        e.preventDefault();
        if (selection.kind === 'wire') {
          onChangeCircuit((prev) => ({
            ...prev,
            wires: prev.wires.filter((w) => w.id !== selection.id),
          }));
        } else {
          onChangeCircuit((prev) => ({
            components: prev.components.filter((c) => c.id !== selection.id),
            wires: prev.wires.filter(
              (w) => w.from.componentId !== selection.id && w.to.componentId !== selection.id,
            ),
          }));
        }
        setSelection(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, selection, onChangeCircuit]);

  if (!open) return null;

  const selectedComp =
    selection?.kind === 'component'
      ? circuit.components.find((c) => c.id === selection.id) ?? null
      : null;
  const selectedWire =
    selection?.kind === 'wire'
      ? circuit.wires.find((w) => w.id === selection.id) ?? null
      : null;

  const addComponent = (type: CircuitComponentType) => {
    const seq = Date.now().toString(36) + '_' + idCounterRef.current++;
    const offset = (circuit.components.length % 6) * 26;
    const base: CircuitComponent = {
      id: `${type}_${seq}`,
      type,
      x: 120 + offset,
      y: 80 + offset,
      rotation: 0,
    };
    if (type === 'resistor') base.resistance = 220;
    if (type === 'led') base.ledColor = 'red';
    if (type === 'button') base.pressed = false;
    onChangeCircuit((prev) => ({ ...prev, components: [...prev.components, base] }));
    setSelection({ kind: 'component', id: base.id });
  };

  const handleLoadPreset = (presetId: string) => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onChangeCircuit({
      components: preset.state.components.map((c) => ({ ...c })),
      wires: preset.state.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
    });
    setSelection(null);
    setPendingWireFrom(null);
  };

  const handleApplyWireColor = (hex: string) => {
    setActiveWireColor(hex);
    if (selection?.kind === 'wire') {
      onChangeCircuit((prev) => ({
        ...prev,
        wires: prev.wires.map((w) => (w.id === selection.id ? { ...w, color: hex } : w)),
      }));
    }
  };

  const handleDeleteSelected = () => {
    if (!selection) return;
    if (selection.kind === 'wire') {
      onChangeCircuit((prev) => ({
        ...prev,
        wires: prev.wires.filter((w) => w.id !== selection.id),
      }));
    } else {
      onChangeCircuit((prev) => ({
        components: prev.components.filter((c) => c.id !== selection.id),
        wires: prev.wires.filter(
          (w) => w.from.componentId !== selection.id && w.to.componentId !== selection.id,
        ),
      }));
    }
    setSelection(null);
  };

  const handleRotateSelected = () => {
    if (!selectedComp) return;
    onChangeCircuit((prev) => ({
      ...prev,
      components: prev.components.map((c) =>
        c.id === selectedComp.id
          ? { ...c, rotation: (((c.rotation ?? 0) + 90) % 360) as 0 | 90 | 180 | 270 }
          : c,
      ),
    }));
  };

  const handlePinClick = (e: React.MouseEvent, componentId: string, pinId: string) => {
    e.stopPropagation();
    if (!pendingWireFrom) {
      setPendingWireFrom({ componentId, pinId });
      setSelection(null);
      return;
    }
    if (pendingWireFrom.componentId === componentId && pendingWireFrom.pinId === pinId) {
      setPendingWireFrom(null);
      return;
    }
    const newWire: CircuitWire = {
      id: `wire_${Date.now().toString(36)}_${idCounterRef.current++}`,
      from: pendingWireFrom,
      to: { componentId, pinId },
      color: activeWireColor,
    };
    onChangeCircuit((prev) => ({ ...prev, wires: [...prev.wires, newWire] }));
    setPendingWireFrom(null);
    setSelection({ kind: 'wire', id: newWire.id });
  };

  const handleToggleButton = (e: React.MouseEvent, compId: string) => {
    e.stopPropagation();
    onChangeCircuit((prev) => ({
      ...prev,
      components: prev.components.map((c) =>
        c.id === compId ? { ...c, pressed: !c.pressed } : c,
      ),
    }));
  };

  const handleSelectAndStartDrag = (e: React.MouseEvent, comp: CircuitComponent) => {
    e.stopPropagation();
    setSelection({ kind: 'component', id: comp.id });
    if (pendingWireFrom) return;
    compDragRef.current = {
      compId: comp.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: comp.x,
      origY: comp.y,
    };
  };

  const pendingFromPos = (() => {
    if (!pendingWireFrom) return null;
    const comp = circuit.components.find((c) => c.id === pendingWireFrom.componentId);
    return comp ? getPinWorldPos(comp, pendingWireFrom.pinId) : null;
  })();

  const hoveredVoltage = hoveredPin
    ? solved.netVoltages[`${hoveredPin.componentId}:${hoveredPin.pinId}`]
    : undefined;

  const windowStyle: React.CSSProperties = maximized
    ? { left: 10, top: 64, width: window.innerWidth - 20, height: window.innerHeight - 74 }
    : {
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${size.w}px`,
        height: minimized ? 'auto' : `${size.h}px`,
      };

  return (
    <div
      className={`circuit-window ${minimized ? 'minimized' : ''}`}
      style={windowStyle}
      role="dialog"
      aria-label="Tinkercad 電路模擬器視窗"
    >
      <div
        className="circuit-titlebar"
        onMouseDown={(e) => {
          if (maximized) return;
          if ((e.target as HTMLElement).closest('button, select, input')) return;
          e.preventDefault();
          windowDragRef.current = {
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
        <div className="circuit-title">
          <CircuitBoard size={16} color="#34d399" />
          <span>電路模擬器（Tinkercad 風格）</span>
          <span className="waveform-sample-badge">
            元件 {circuit.components.length} · 接線 {circuit.wires.length}
          </span>
          {solved.warnings.length > 0 && (
            <span className="circuit-warn-count" title="電路偵測到短路、衝突或過電流警示">
              <AlertTriangle size={12} />
              {solved.warnings.length} 項警告
            </span>
          )}
        </div>

        <div className="waveform-title-actions">
          <button
            type="button"
            className="dock-icon-btn"
            onClick={() => setMinimized((m) => !m)}
            title={minimized ? '展開視窗' : '縮小視窗'}
            aria-label={minimized ? '展開電路視窗' : '縮小電路視窗'}
          >
            {minimized ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
          <button
            type="button"
            className="dock-icon-btn"
            onClick={() => {
              setMinimized(false);
              setMaximized((m) => !m);
            }}
            title={maximized ? '還原視窗大小' : '最大化'}
            aria-label={maximized ? '還原電路視窗' : '最大化電路視窗'}
          >
            {maximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button
            type="button"
            className="dock-icon-btn"
            onClick={onClose}
            title="關閉電路模擬視窗"
            aria-label="關閉電路模擬視窗"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          <CircuitToolbar
            activeWireColor={activeWireColor}
            selectedComp={selectedComp}
            selectedWire={selectedWire}
            simRunning={simulator.snapshot.phase === 'running'}
            simIdle={simulator.snapshot.phase === 'idle'}
            onLoadPreset={handleLoadPreset}
            onApplyWireColor={handleApplyWireColor}
            onRunSim={simulator.run}
            onPauseSim={simulator.pause}
            onStepSim={simulator.step}
            onStopSim={simulator.stop}
            onChangeResistance={(compId, ohms) =>
              onChangeCircuit((prev) => ({
                ...prev,
                components: prev.components.map((c) =>
                  c.id === compId ? { ...c, resistance: ohms } : c,
                ),
              }))
            }
            onChangeLedColor={(compId, color: LedColorName) =>
              onChangeCircuit((prev) => ({
                ...prev,
                components: prev.components.map((c) =>
                  c.id === compId ? { ...c, ledColor: color } : c,
                ),
              }))
            }
            onRotateSelected={handleRotateSelected}
            onDeleteSelected={handleDeleteSelected}
          />

          {/* Hazard Warning Banner (Short Circuit / Output Contention / Overcurrent) */}
          {solved.warnings.length > 0 && (
            <div className="circuit-warnings-banner" role="alert">
              {solved.warnings.map((w, idx) => (
                <div key={`${w.code}-${idx}`} className={`circuit-warning-item ${w.severity}`}>
                  <AlertTriangle size={13} style={{ flexShrink: 0 }} />
                  <span>{w.message}</span>
                </div>
              ))}
            </div>
          )}

          <div className="circuit-body">
            <aside className="circuit-palette" aria-label="元件庫">
              <div className="circuit-palette-title">元件庫（點擊新增）</div>
              {PALETTE_ITEMS.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  className="circuit-palette-item"
                  onClick={() => addComponent(item.type)}
                >
                  <span className="palette-item-name">{item.label}</span>
                  <span className="palette-item-desc">{item.desc}</span>
                </button>
              ))}
              <div className="circuit-palette-tip">
                <strong>操作提示</strong>
                <br />• 拖曳元件自由擺放
                <br />• 點擊任兩支腳位接線
                <br />• 點擊接線可改色／刪除
                <br />• 點擊按鈕圓帽切換按壓
              </div>
            </aside>

            <div className="circuit-canvas-wrap">
              <div className="circuit-zoom-controls">
                <button
                  type="button"
                  className="dock-icon-btn"
                  onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.1) * 10) / 10))}
                  title="縮小畫布"
                >
                  <Minus size={13} />
                </button>
                <span className="circuit-zoom-text">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  className="dock-icon-btn"
                  onClick={() => setZoom((z) => Math.min(1.6, Math.round((z + 0.1) * 10) / 10))}
                  title="放大畫布"
                >
                  <Plus size={13} />
                </button>
              </div>

              <svg
                ref={svgRef}
                className="circuit-svg"
                width={CANVAS_W * zoom}
                height={CANVAS_H * zoom}
                viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
                onMouseMove={(e) => {
                  if (pendingWireFrom) {
                    setCursorSvg(clientToSvg(e.clientX, e.clientY));
                  }
                }}
                onClick={() => {
                  setPendingWireFrom(null);
                  setSelection(null);
                }}
              >
                <defs>
                  <pattern
                    id="circuit-dot-grid"
                    width="18"
                    height="18"
                    patternUnits="userSpaceOnUse"
                  >
                    <circle cx="2" cy="2" r="1" fill="rgba(148,163,184,0.22)" />
                  </pattern>
                </defs>
                <rect width={CANVAS_W} height={CANVAS_H} fill="url(#circuit-dot-grid)" />

                {circuit.components.map((comp) => (
                  <CircuitComponentSvg
                    key={comp.id}
                    comp={comp}
                    isSelected={selection?.kind === 'component' && selection.id === comp.id}
                    solved={solved}
                    pendingWireFrom={pendingWireFrom}
                    hoveredPin={hoveredPin}
                    onSelectAndStartDrag={handleSelectAndStartDrag}
                    onPinClick={handlePinClick}
                    onHoverPin={setHoveredPin}
                    onToggleButton={handleToggleButton}
                  />
                ))}

                {circuit.wires.map((wire) => {
                  const fromComp = circuit.components.find((c) => c.id === wire.from.componentId);
                  const toComp = circuit.components.find((c) => c.id === wire.to.componentId);
                  if (!fromComp || !toComp) return null;
                  const p1 = getPinWorldPos(fromComp, wire.from.pinId);
                  const p2 = getPinWorldPos(toComp, wire.to.pinId);
                  if (!p1 || !p2) return null;

                  const d = buildWirePath(p1.x, p1.y, p2.x, p2.y);
                  const isSelected = selection?.kind === 'wire' && selection.id === wire.id;

                  return (
                    <g
                      key={wire.id}
                      data-wire-id={wire.id}
                      className="circuit-wire-group"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPendingWireFrom(null);
                        setSelection({ kind: 'wire', id: wire.id });
                      }}
                    >
                      <path d={d} stroke="transparent" strokeWidth={12} fill="none" />
                      {isSelected && (
                        <path
                          d={d}
                          stroke="#38bdf8"
                          strokeWidth={8.5}
                          strokeLinecap="round"
                          fill="none"
                          opacity={0.7}
                        />
                      )}
                      <path
                        d={d}
                        stroke="rgba(2, 6, 23, 0.85)"
                        strokeWidth={5.2}
                        strokeLinecap="round"
                        fill="none"
                      />
                      <path
                        d={d}
                        stroke={wire.color}
                        strokeWidth={3.2}
                        strokeLinecap="round"
                        fill="none"
                      />
                      <circle cx={p1.x} cy={p1.y} r={3} fill={wire.color} stroke="#0f172a" strokeWidth={0.8} />
                      <circle cx={p2.x} cy={p2.y} r={3} fill={wire.color} stroke="#0f172a" strokeWidth={0.8} />
                    </g>
                  );
                })}

                {pendingFromPos && (
                  <path
                    d={buildWirePath(pendingFromPos.x, pendingFromPos.y, cursorSvg.x, cursorSvg.y)}
                    stroke={activeWireColor}
                    strokeWidth={3}
                    strokeDasharray="6 4"
                    fill="none"
                    style={{ pointerEvents: 'none' }}
                  />
                )}
              </svg>
            </div>
          </div>

          <div className="circuit-statusbar">
            <span>
              {pendingWireFrom
                ? '接線中：請點擊另一支腳位完成連線（按 Esc 取消）'
                : hoveredPin
                  ? `${hoveredPin.label}${hoveredVoltage !== undefined ? ` · ${hoveredVoltage} V` : ''}`
                  : selectedWire
                    ? `已選取接線（顏色 ${selectedWire.color}）— 點擊上方線色即可更換，按 Delete 刪除`
                    : selectedComp
                      ? `已選取元件：${COMPONENT_SPECS[selectedComp.type]?.name ?? selectedComp.type}${
                          selectedComp.type === 'led' && solved.leds[selectedComp.id]?.overcurrent
                            ? ' ⚠️ 警告：LED 未串聯限流電阻！'
                            : selectedComp.type === 'led' && solved.leds[selectedComp.id]?.lit
                              ? `（亮起 · 約 ${solved.leds[selectedComp.id].currentMa} mA）`
                              : ''
                        }`
                      : `模擬狀態：${simulator.snapshot.statusMessage}`}
            </span>
            <span className="circuit-status-meta">
              步驟 {simulator.snapshot.stepCount} · {simulator.snapshot.virtualMillis} ms
            </span>
          </div>

          {!maximized && (
            <div
              className="waveform-resize-handle"
              onMouseDown={(e) => {
                e.preventDefault();
                windowDragRef.current = {
                  mode: 'resize',
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: pos.x,
                  origY: pos.y,
                  origW: size.w,
                  origH: size.h,
                };
              }}
              title="拖曳調整電路視窗大小"
              aria-label="調整電路視窗大小"
            />
          )}
        </>
      )}
    </div>
  );
};

export default CircuitWindow;

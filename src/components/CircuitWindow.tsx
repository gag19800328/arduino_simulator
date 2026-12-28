import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CircuitBoard,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCw,
  Square,
  StepForward,
  Trash2,
  X,
} from 'lucide-react';
import { CIRCUIT_PRESETS } from '../circuit/circuitPresets';
import { solveCircuit, type CircuitSolveResult } from '../circuit/circuitSolver';
import {
  COMPONENT_SPECS,
  LED_COLOR_MAP,
  RESISTOR_PRESETS,
  WIRE_COLOR_PRESETS,
  formatResistance,
  getPinWorldPos,
  getResistorBandColors,
  type CircuitComponent,
  type CircuitComponentType,
  type CircuitState,
  type CircuitWire,
  type LedColorName,
  type WireEndpoint,
} from '../circuit/circuitTypes';
import type { useArduinoSimulator } from '../hooks/useArduinoSimulator';

type SimulatorState = ReturnType<typeof useArduinoSimulator>;

interface CircuitWindowProps {
  open: boolean;
  onClose: () => void;
  circuit: CircuitState;
  onChangeCircuit: React.Dispatch<React.SetStateAction<CircuitState>>;
  simulator: SimulatorState;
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

interface HoveredPinInfo {
  componentId: string;
  pinId: string;
  label: string;
  breadboardGroup?: string;
}

function buildWirePath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.abs(x2 - x1);
  const dy = Math.abs(y2 - y1);
  if (dx < 8 && dy < 8) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  // Smooth Tinkercad-like curved jumper wire
  const bend = Math.min(56, Math.max(18, Math.hypot(dx, dy) * 0.28));
  const c1x = x1;
  const c1y = y1 < y2 ? y1 - bend * 0.35 : y1 + bend * 0.35;
  const c2x = x2;
  const c2y = y2 < y1 ? y2 - bend * 0.35 : y2 + bend * 0.35;
  if (dy < 36) {
    const midY = Math.min(y1, y2) - Math.min(34, dx * 0.16);
    return `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
  }
  return `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`;
}

export const CircuitWindow: React.FC<CircuitWindowProps> = ({
  open,
  onClose,
  circuit,
  onChangeCircuit,
  simulator,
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

  const simActive =
    simulator.snapshot.phase === 'running' || simulator.snapshot.phase === 'paused';

  const solved: CircuitSolveResult = useMemo(
    () => solveCircuit(circuit, simulator.snapshot.pins, simActive),
    [circuit, simulator.snapshot.pins, simActive],
  );

  const clientToSvg = (clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: Math.round((clientX - rect.left) / zoom),
      y: Math.round((clientY - rect.top) / zoom),
    };
  };

  // Global mouse move/up for window drag, resize, and component drag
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

  // Keyboard shortcuts: Escape cancels wiring, Delete/Backspace removes selected item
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
    const offset = ((circuit.components.length % 6) * 26);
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
    onChangeCircuit((prev) => ({
      ...prev,
      components: [...prev.components, base],
    }));
    setSelection({ kind: 'component', id: base.id });
  };

  const handleLoadPreset = (presetId: string) => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onChangeCircuit({
      components: preset.state.components.map((c) => ({ ...c })),
      wires: preset.state.wires.map((w) => ({
        ...w,
        from: { ...w.from },
        to: { ...w.to },
      })),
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
    if (selectedComp.type === 'arduino_uno' || selectedComp.type === 'arduino_nano' || selectedComp.type === 'breadboard') {
      return;
    }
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
    onChangeCircuit((prev) => ({
      ...prev,
      wires: [...prev.wires, newWire],
    }));
    setPendingWireFrom(null);
    setSelection({ kind: 'wire', id: newWire.id });
  };

  const toggleButtonPressed = (e: React.MouseEvent, compId: string) => {
    e.stopPropagation();
    onChangeCircuit((prev) => ({
      ...prev,
      components: prev.components.map((c) =>
        c.id === compId ? { ...c, pressed: !c.pressed } : c,
      ),
    }));
  };

  const renderComponentVisual = (comp: CircuitComponent) => {
    const spec = COMPONENT_SPECS[comp.type];
    const isSelected = selection?.kind === 'component' && selection.id === comp.id;

    const pinNodes = spec.pins.map((pin) => {
      const isPending =
        pendingWireFrom?.componentId === comp.id && pendingWireFrom.pinId === pin.id;
      const isSameBbGroup =
        Boolean(pin.breadboardGroup) &&
        hoveredPin?.componentId === comp.id &&
        hoveredPin.breadboardGroup === pin.breadboardGroup;
      const isHovered = hoveredPin?.componentId === comp.id && hoveredPin.pinId === pin.id;

      const r =
        comp.type === 'breadboard'
          ? isPending || isHovered
            ? 5.2
            : 3.6
          : isPending || isHovered
            ? 6
            : 4.5;

      const fill = isPending
        ? '#facc15'
        : isSameBbGroup
          ? '#22c55e'
          : comp.type === 'breadboard'
            ? '#0f172a'
            : '#f8fafc';

      const stroke = isPending
        ? '#ffffff'
        : isSameBbGroup
          ? '#86efac'
          : isHovered
            ? '#38bdf8'
            : comp.type === 'breadboard'
              ? '#64748b'
              : '#0f172a';

      return (
        <circle
          key={pin.id}
          cx={pin.x}
          cy={pin.y}
          r={r}
          fill={fill}
          stroke={stroke}
          strokeWidth={isPending || isHovered || isSameBbGroup ? 2 : 1.2}
          className="circuit-pin-dot"
          data-comp-id={comp.id}
          data-pin-id={pin.id}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => handlePinClick(e, comp.id, pin.id)}
          onMouseEnter={() =>
            setHoveredPin({
              componentId: comp.id,
              pinId: pin.id,
              label: `${spec.name} · ${pin.label}`,
              breadboardGroup: pin.breadboardGroup,
            })
          }
          onMouseLeave={() => setHoveredPin(null)}
        />
      );
    });

    let body: React.ReactNode = null;

    if (comp.type === 'arduino_uno') {
      const lAlpha = solved.boardLedBrightness;
      body = (
        <g>
          {/* Teal Uno PCB */}
          <rect
            x={10}
            y={4}
            width={286}
            height={202}
            rx={8}
            fill="#007c82"
            stroke={isSelected ? '#38bdf8' : '#004e52'}
            strokeWidth={isSelected ? 3 : 2}
          />
          {/* USB-B port */}
          <rect x={0} y={32} width={38} height={46} rx={3} fill="#cbd5e1" stroke="#475569" strokeWidth={1.5} />
          <rect x={8} y={38} width={22} height={34} fill="#94a3b8" />
          {/* DC Barrel Jack */}
          <rect x={0} y={136} width={44} height={42} rx={3} fill="#1e293b" stroke="#0f172a" strokeWidth={1.5} />
          {/* Reset button */}
          <rect x={28} y={8} width={22} height={18} rx={3} fill="#e2e8f0" stroke="#64748b" />
          <circle cx={39} cy={17} r={6} fill="#ef4444" />
          {/* Silkscreen brand */}
          <text x={122} y={76} fill="#f8fafc" fontSize={18} fontWeight={800} fontFamily="sans-serif">
            ARDUINO
          </text>
          <text x={156} y={96} fill="#bae6fd" fontSize={14} fontWeight={700} fontFamily="sans-serif">
            UNO
          </text>
          {/* ATmega328P DIP Chip */}
          <rect x={118} y={128} width={144} height={34} rx={3} fill="#1e293b" stroke="#0f172a" strokeWidth={1.5} />
          <circle cx={126} cy={145} r={3} fill="#475569" />
          <text x={148} y={149} fill="#94a3b8" fontSize={10} fontFamily="monospace">
            ATmega328P
          </text>
          {/* Header plastics */}
          <rect x={70} y={6} width={104} height={16} rx={2} fill="#0f172a" />
          <rect x={178} y={6} width={118} height={16} rx={2} fill="#0f172a" />
          <rect x={110} y={188} width={58} height={16} rx={2} fill="#0f172a" />
          <rect x={196} y={188} width={86} height={16} rx={2} fill="#0f172a" />
          {/* Pin labels top */}
          {spec.pins
            .filter((p) => p.y < 100)
            .map((p) => (
              <text
                key={`lbl-${p.id}`}
                x={p.x}
                y={33}
                fill="#f1f5f9"
                fontSize={7}
                fontWeight={700}
                textAnchor="middle"
                fontFamily="monospace"
              >
                {p.arduinoPin === 'GND' ? 'G' : p.arduinoPin}
              </text>
            ))}
          {/* Pin labels bottom */}
          {spec.pins
            .filter((p) => p.y > 100)
            .map((p) => (
              <text
                key={`lbl-${p.id}`}
                x={p.x}
                y={182}
                fill="#f1f5f9"
                fontSize={7}
                fontWeight={700}
                textAnchor="middle"
                fontFamily="monospace"
              >
                {p.arduinoPin === 'GND' ? 'G' : p.arduinoPin === '3V3' ? '3V' : p.arduinoPin}
              </text>
            ))}
          {/* On-board PWR LED */}
          <circle cx={268} cy={104} r={4.5} fill="#22c55e" />
          <text x={268} y={118} fill="#e2e8f0" fontSize={7} textAnchor="middle">
            ON
          </text>
          {/* On-board L (D13) LED */}
          {lAlpha > 0.02 && (
            <circle cx={78} cy={92} r={14} fill={`rgba(250, 204, 21, ${0.75 * lAlpha})`} />
          )}
          <circle
            cx={78}
            cy={92}
            r={5}
            fill={lAlpha > 0.02 ? '#fde047' : '#713f12'}
            stroke="#fef9c3"
            strokeWidth={0.8}
          />
          <text x={92} y={95} fill="#f8fafc" fontSize={8} fontWeight={700}>
            L
          </text>
        </g>
      );
    } else if (comp.type === 'arduino_nano') {
      const lAlpha = solved.boardLedBrightness;
      body = (
        <g>
          {/* Nano PCB */}
          <rect
            x={10}
            y={4}
            width={228}
            height={88}
            rx={6}
            fill="#007c82"
            stroke={isSelected ? '#38bdf8' : '#004e52'}
            strokeWidth={isSelected ? 3 : 2}
          />
          {/* Mini USB */}
          <rect x={0} y={30} width={28} height={36} rx={3} fill="#cbd5e1" stroke="#475569" strokeWidth={1.5} />
          {/* Header strips */}
          <rect x={30} y={6} width={198} height={12} rx={2} fill="#0f172a" />
          <rect x={30} y={78} width={142} height={12} rx={2} fill="#0f172a" />
          {/* QFP ATmega328P */}
          <rect
            x={100}
            y={34}
            width={28}
            height={28}
            rx={2}
            transform="rotate(45 114 48)"
            fill="#1e293b"
            stroke="#0f172a"
          />
          {/* Reset button */}
          <circle cx={158} cy={48} r={8} fill="#e2e8f0" stroke="#475569" />
          <circle cx={158} cy={48} r={4.5} fill="#94a3b8" />
          <text x={182} y={45} fill="#f8fafc" fontSize={9} fontWeight={800}>
            NANO
          </text>
          {/* PWR LED */}
          <circle cx={196} cy={58} r={3.8} fill="#22c55e" />
          {/* L (D13) LED */}
          {lAlpha > 0.02 && (
            <circle cx={68} cy={48} r={11} fill={`rgba(250, 204, 21, ${0.75 * lAlpha})`} />
          )}
          <circle cx={68} cy={48} r={4} fill={lAlpha > 0.02 ? '#fde047' : '#713f12'} />
          <text x={78} y={51} fill="#f8fafc" fontSize={7} fontWeight={700}>
            L
          </text>
          {/* Pin Labels */}
          {spec.pins
            .filter((p) => p.y < 48)
            .map((p) => (
              <text
                key={`lbl-${p.id}`}
                x={p.x}
                y={26}
                fill="#f1f5f9"
                fontSize={6.5}
                fontWeight={700}
                textAnchor="middle"
                fontFamily="monospace"
              >
                {p.arduinoPin === 'GND' ? 'G' : p.arduinoPin}
              </text>
            ))}
          {spec.pins
            .filter((p) => p.y > 48)
            .map((p) => (
              <text
                key={`lbl-${p.id}`}
                x={p.x}
                y={73}
                fill="#f1f5f9"
                fontSize={6.5}
                fontWeight={700}
                textAnchor="middle"
                fontFamily="monospace"
              >
                {p.arduinoPin === 'GND' ? 'G' : p.arduinoPin === '3V3' ? '3V' : p.arduinoPin}
              </text>
            ))}
        </g>
      );
    } else if (comp.type === 'breadboard') {
      body = (
        <g>
          <rect
            x={0}
            y={0}
            width={spec.width}
            height={spec.height}
            rx={8}
            fill="#f8fafc"
            stroke={isSelected ? '#38bdf8' : '#cbd5e1'}
            strokeWidth={isSelected ? 3 : 2}
          />
          {/* Power rail stripes */}
          <line x1={22} y1={10} x2={298} y2={10} stroke="#ef4444" strokeWidth={2} />
          <line x1={22} y1={34} x2={298} y2={34} stroke="#3b82f6" strokeWidth={2} />
          <line x1={22} y1={152} x2={298} y2={152} stroke="#ef4444" strokeWidth={2} />
          <line x1={22} y1={176} x2={298} y2={176} stroke="#3b82f6" strokeWidth={2} />
          <text x={11} y={20} fill="#ef4444" fontSize={12} fontWeight={800}>+</text>
          <text x={12} y={32} fill="#3b82f6" fontSize={12} fontWeight={800}>-</text>
          <text x={11} y={162} fill="#ef4444" fontSize={12} fontWeight={800}>+</text>
          <text x={12} y={174} fill="#3b82f6" fontSize={12} fontWeight={800}>-</text>
          {/* Center DIP trough */}
          <rect x={14} y={91} width={292} height={7} rx={2} fill="#e2e8f0" />
          {/* Column numbers */}
          {Array.from({ length: 15 }).map((_, c) => (
            <text
              key={`c-${c}`}
              x={34 + c * 18}
              y={149}
              fill="#64748b"
              fontSize={7}
              textAnchor="middle"
              fontFamily="monospace"
            >
              {c + 1}
            </text>
          ))}
        </g>
      );
    } else if (comp.type === 'resistor') {
      const ohms = comp.resistance ?? 220;
      const [b1, b2, b3, b4] = getResistorBandColors(ohms);
      body = (
        <g>
          {/* Wire leads */}
          <line x1={4} y1={14} x2={74} y2={14} stroke="#94a3b8" strokeWidth={3.5} />
          {/* Tan resistor body */}
          <rect
            x={16}
            y={5}
            width={46}
            height={18}
            rx={6}
            fill="#e7cba0"
            stroke={isSelected ? '#38bdf8' : '#a16207'}
            strokeWidth={isSelected ? 2.5 : 1.2}
          />
          <rect x={24} y={5.5} width={4.5} height={17} fill={b1} />
          <rect x={32} y={5.5} width={4.5} height={17} fill={b2} />
          <rect x={40} y={5.5} width={4.5} height={17} fill={b3} />
          <rect x={51} y={5.5} width={4.5} height={17} fill={b4} />
          <text
            x={39}
            y={-3}
            fill="#e2e8f0"
            fontSize={9}
            fontWeight={700}
            textAnchor="middle"
            fontFamily="monospace"
          >
            {formatResistance(ohms)}
          </text>
        </g>
      );
    } else if (comp.type === 'led') {
      const colorCfg = LED_COLOR_MAP[comp.ledColor ?? 'red'];
      const ledState = solved.leds[comp.id];
      const lit = !!ledState?.lit;
      const brightness = ledState?.brightness ?? 0;

      body = (
        <g>
          {/* Legs: cathode (-) straight, anode (+) bent */}
          <line x1={13} y1={34} x2={13} y2={50} stroke="#cbd5e1" strokeWidth={3} />
          <path d="M 27 34 L 27 42 L 27 50" stroke="#cbd5e1" strokeWidth={3} fill="none" />
          {/* Glow halo when lit */}
          {lit && (
            <circle
              cx={20}
              cy={18}
              r={16 + brightness * 14}
              fill={colorCfg.glow}
              opacity={0.28 + brightness * 0.6}
              style={{ filter: 'blur(6px)', pointerEvents: 'none' }}
            />
          )}
          {/* LED Dome */}
          <path
            d="M 8 32 L 8 18 A 12 12 0 0 1 32 18 L 32 32 Z"
            fill={lit ? colorCfg.on : colorCfg.off}
            stroke={isSelected ? '#38bdf8' : '#e2e8f0'}
            strokeWidth={isSelected ? 2.5 : 1.2}
          />
          <rect
            x={6}
            y={31}
            width={28}
            height={5}
            rx={1.5}
            fill={lit ? colorCfg.on : colorCfg.off}
            stroke="#cbd5e1"
            strokeWidth={0.8}
          />
          {/* Specular highlight */}
          <ellipse cx={16} cy={14} rx={3} ry={5} fill="rgba(255,255,255,0.45)" />
          {/* Polarity markers */}
          <text x={9} y={47} fill="#94a3b8" fontSize={8} fontWeight={800}>-</text>
          <text x={30} y={47} fill="#fca5a5" fontSize={8} fontWeight={800}>+</text>
          {/* Overcurrent warning badge (no resistor!) */}
          {ledState?.overcurrent && (
            <g transform="translate(24, -2)">
              <circle cx={8} cy={8} r={8} fill="#f59e0b" stroke="#0f172a" strokeWidth={1.2} />
              <text x={8} y={12} fill="#0f172a" fontSize={11} fontWeight={900} textAnchor="middle">
                !
              </text>
            </g>
          )}
        </g>
      );
    } else if (comp.type === 'button') {
      const pressed = !!comp.pressed;
      body = (
        <g>
          {/* Metal pins */}
          <rect x={2} y={9} width={10} height={6} fill="#cbd5e1" />
          <rect x={40} y={9} width={10} height={6} fill="#cbd5e1" />
          <rect x={2} y={37} width={10} height={6} fill="#cbd5e1" />
          <rect x={40} y={37} width={10} height={6} fill="#cbd5e1" />
          {/* Body frame */}
          <rect
            x={8}
            y={6}
            width={36}
            height={40}
            rx={4}
            fill="#cbd5e1"
            stroke={isSelected ? '#38bdf8' : '#334155'}
            strokeWidth={isSelected ? 2.5 : 1.5}
          />
          <rect x={12} y={10} width={28} height={32} rx={3} fill="#334155" />
          {/* Interactive Tactile Cap — click toggles pressed state */}
          <circle
            cx={26}
            cy={26}
            r={pressed ? 10 : 11}
            fill={pressed ? '#38bdf8' : '#1e293b'}
            stroke={pressed ? '#e0f2fe' : '#64748b'}
            strokeWidth={2}
            style={{ cursor: 'pointer' }}
            data-button-cap={comp.id}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => toggleButtonPressed(e, comp.id)}
          />
          <text
            x={26}
            y={-3}
            fill={pressed ? '#38bdf8' : '#94a3b8'}
            fontSize={9}
            fontWeight={700}
            textAnchor="middle"
          >
            {pressed ? '已按下' : '點擊按鈕'}
          </text>
        </g>
      );
    }

    const rot = comp.rotation ?? 0;
    const cx = spec.width / 2;
    const cy = spec.height / 2;

    return (
      <g
        key={comp.id}
        transform={`translate(${comp.x}, ${comp.y}) rotate(${rot} ${cx} ${cy})`}
        className="circuit-component-group"
        data-comp-id={comp.id}
        onMouseDown={(e) => {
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
        }}
      >
        {body}
        {pinNodes}
      </g>
    );
  };

  const pendingFromPos = (() => {
    if (!pendingWireFrom) return null;
    const comp = circuit.components.find((c) => c.id === pendingWireFrom.componentId);
    return comp ? getPinWorldPos(comp, pendingWireFrom.pinId) : null;
  })();

  const hoveredVoltage = hoveredPin
    ? solved.netVoltages[`${hoveredPin.componentId}:${hoveredPin.pinId}`]
    : undefined;

  const simRunning = simulator.snapshot.phase === 'running';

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
      {/* Title Bar */}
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
          {/* Toolbar: Presets, Wire Color Picker, Sim Controls, Selected Item Props */}
          <div className="circuit-toolbar">
            <select
              className="circuit-select"
              defaultValue=""
              aria-label="載入電路範本"
              onChange={(e) => {
                if (e.target.value) {
                  handleLoadPreset(e.target.value);
                  e.target.value = '';
                }
              }}
            >
              <option value="" disabled>
                電路範本…
              </option>
              {CIRCUIT_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <div className="circuit-divider" />

            {/* Wire Color Selector */}
            <div className="wire-color-group" role="group" aria-label="接線顏色">
              <span className="circuit-mini-label">線色</span>
              {WIRE_COLOR_PRESETS.map((c) => {
                const isActive = (selectedWire?.color ?? activeWireColor).toLowerCase() === c.hex.toLowerCase();
                return (
                  <button
                    key={c.hex}
                    type="button"
                    className={`wire-color-swatch ${isActive ? 'active' : ''}`}
                    style={{ background: c.hex }}
                    title={`接線顏色：${c.name}${selectedWire ? '（套用至選取接線）' : ''}`}
                    aria-label={`選擇${c.name}色接線`}
                    onClick={() => handleApplyWireColor(c.hex)}
                  />
                );
              })}
              <input
                type="color"
                className="waveform-color-input"
                value={selectedWire?.color ?? activeWireColor}
                onChange={(e) => handleApplyWireColor(e.target.value)}
                title="自訂接線顏色"
                aria-label="自訂接線顏色"
              />
            </div>

            <div className="circuit-divider" />

            {/* Quick Simulator Controls right inside Circuit Window */}
            <div className="circuit-sim-group">
              {simRunning ? (
                <button
                  type="button"
                  className="sim-c-btn pause"
                  onClick={simulator.pause}
                  title="暫停模擬"
                >
                  <Pause size={12} />
                  暫停
                </button>
              ) : (
                <button
                  type="button"
                  className="sim-c-btn run"
                  onClick={simulator.run}
                  title="執行模擬（同步驅動電路與積木／程式碼）"
                >
                  <Play size={12} />
                  執行
                </button>
              )}
              <button
                type="button"
                className="sim-c-btn step"
                onClick={simulator.step}
                title="單步執行（同步觀察 LED、按鈕與高亮）"
              >
                <StepForward size={12} />
                單步
              </button>
              <button
                type="button"
                className="sim-c-btn stop"
                onClick={simulator.stop}
                disabled={simulator.snapshot.phase === 'idle'}
                title="停止模擬"
              >
                <Square size={10} />
                停止
              </button>
            </div>

            {/* Contextual Selected Component / Wire Properties */}
            {(selectedComp || selectedWire) && (
              <>
                <div className="circuit-divider" />
                <div className="circuit-props-group">
                  {selectedComp?.type === 'resistor' && (
                    <select
                      className="circuit-select small"
                      value={selectedComp.resistance ?? 220}
                      aria-label="電阻值"
                      onChange={(e) => {
                        const r = Number(e.target.value);
                        onChangeCircuit((prev) => ({
                          ...prev,
                          components: prev.components.map((c) =>
                            c.id === selectedComp.id ? { ...c, resistance: r } : c,
                          ),
                        }));
                      }}
                    >
                      {RESISTOR_PRESETS.map((r) => (
                        <option key={r} value={r}>
                          {formatResistance(r)}
                        </option>
                      ))}
                    </select>
                  )}

                  {selectedComp?.type === 'led' && (
                    <select
                      className="circuit-select small"
                      value={selectedComp.ledColor ?? 'red'}
                      aria-label="LED 顏色"
                      onChange={(e) => {
                        const ledColor = e.target.value as LedColorName;
                        onChangeCircuit((prev) => ({
                          ...prev,
                          components: prev.components.map((c) =>
                            c.id === selectedComp.id ? { ...c, ledColor } : c,
                          ),
                        }));
                      }}
                    >
                      {Object.entries(LED_COLOR_MAP).map(([k, cfg]) => (
                        <option key={k} value={k}>
                          {cfg.name}
                        </option>
                      ))}
                    </select>
                  )}

                  {selectedComp &&
                    selectedComp.type !== 'arduino_uno' &&
                    selectedComp.type !== 'arduino_nano' &&
                    selectedComp.type !== 'breadboard' && (
                      <button
                        type="button"
                        className="circuit-tool-btn"
                        onClick={handleRotateSelected}
                        title="旋轉 90°"
                      >
                        <RotateCw size={13} />
                        旋轉
                      </button>
                    )}

                  <button
                    type="button"
                    className="circuit-tool-btn danger"
                    onClick={handleDeleteSelected}
                    title="刪除選取項目 (Delete)"
                  >
                    <Trash2 size={13} />
                    {selectedWire ? '刪線' : '刪除'}
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="circuit-body">
            {/* Left Component Palette */}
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

            {/* Main Interactive SVG Canvas */}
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

                {/* Components layer */}
                {circuit.components.map(renderComponentVisual)}

                {/* Wires layer (on top of components so jumpers stay visible) */}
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
                      {/* Wide transparent hit target */}
                      <path d={d} stroke="transparent" strokeWidth={12} fill="none" />
                      {/* Selection glow */}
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
                      {/* Dark outline for contrast */}
                      <path
                        d={d}
                        stroke="rgba(2, 6, 23, 0.85)"
                        strokeWidth={5.2}
                        strokeLinecap="round"
                        fill="none"
                      />
                      {/* Colored wire core */}
                      <path
                        d={d}
                        stroke={wire.color}
                        strokeWidth={3.2}
                        strokeLinecap="round"
                        fill="none"
                      />
                      {/* Endpoint dots */}
                      <circle cx={p1.x} cy={p1.y} r={3} fill={wire.color} stroke="#0f172a" strokeWidth={0.8} />
                      <circle cx={p2.x} cy={p2.y} r={3} fill={wire.color} stroke="#0f172a" strokeWidth={0.8} />
                    </g>
                  );
                })}

                {/* Active in-progress wire preview */}
                {pendingFromPos && (
                  <path
                    d={buildWirePath(
                      pendingFromPos.x,
                      pendingFromPos.y,
                      cursorSvg.x,
                      cursorSvg.y,
                    )}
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

          {/* Bottom Status Bar */}
          <div className="circuit-statusbar">
            <span>
              {pendingWireFrom
                ? `接線中：請點擊另一支腳位完成連線（按 Esc 取消）`
                : hoveredPin
                  ? `${hoveredPin.label}${hoveredVoltage !== undefined ? ` · ${hoveredVoltage} V` : ''}`
                  : selectedWire
                    ? `已選取接線（顏色 ${selectedWire.color}）— 點擊上方線色即可更換，按 Delete 刪除`
                    : selectedComp
                      ? `已選取元件：${COMPONENT_SPECS[selectedComp.type].name}${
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

          {/* Resize Handle */}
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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CircuitBoard,
  ExternalLink,
  Minus,
  Plus,
  RotateCcw,
  X,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { getPartsOnBoard, getPluggedContacts, settleOnBreadboard, unplug } from '../circuit/breadboardPlug';
import { CIRCUIT_PRESETS } from '../circuit/circuitPresets';
import type { CircuitSolveResult } from '../circuit/circuitSolver';
import {
  BREADBOARD_DEFAULT_SIZE,
  DEFAULT_CIRCUIT_VIEWPORT,
  POT_DEFAULT_POSITION,
  POT_DEFAULT_RESISTANCE,
  SCOPE_DEFAULT_CHANNELS,
  SCOPE_MAX_CHANNELS,
  SCOPE_MIN_CHANNELS,
  WIRE_COLOR_PRESETS,
  buildWireSvgPath,
  findNearestPin,
  findWireInsertSegmentIndex,
  generateButtonBounceSequence,
  getComponentSpec,
  getPinWorldPos,
  getPotPosition,
  getScopeChannelCount,
  reconnectWire,
  scopeChannelPinId,
  snapToBreadboard,
  sortForDrawing,
  snapWirePoint,
  stepPotPosition,
  zoomCircuitViewport,
  type BreadboardSize,
  type CircuitComponent,
  type CircuitComponentType,
  type CircuitState,
  type CircuitViewport,
  type CircuitWire,
  type LedColorName,
  type WireEndpoint,
  type WirePoint,
} from '../circuit/circuitTypes';
import { blocksOfPins, formatPins, type PinBlocks, type PinLink } from '../utils/pinLinks';
import { buildCircuitTopology } from '../circuit/circuitSolver';
import { checkWiring } from '../circuit/wiringCheck';
import type { PinUsage } from '../generator/arduinoGenerator';
import { useCircuitHistory } from '../hooks/useCircuitHistory';
import type { SimSnapshot } from '../simulator/simTypes';
import { CircuitComponentSvg, type HoveredPinInfo } from './circuit/CircuitComponentSvg';
import { CircuitToolbar } from './circuit/CircuitToolbar';
import { OscilloscopePanel, type ScopeProbeInfo } from './circuit/OscilloscopePanel';

export interface CircuitSimControls {
  snapshot: SimSnapshot;
  run: () => void;
  pause: () => void;
  step: () => void;
  stop: () => void;
}

interface CircuitWindowProps {
  active: boolean;
  mode?: 'tab' | 'standalone';
  onPopOut?: () => void;
  syncConnected?: boolean;
  projectName?: string;
  circuit: CircuitState;
  onChangeCircuit: React.Dispatch<React.SetStateAction<CircuitState>>;
  simulator: CircuitSimControls;
  solved: CircuitSolveResult;
  /** Pins used by the program, for the wiring check. */
  usedPins: PinUsage[];
  /** Changes when another project is opened; undo does not reach back across it. */
  projectKey?: number;
  pinBlocks: PinBlocks;
  pinLink: PinLink | null;
  /** Lights up the blocks using these board pins; an empty list ends it. */
  onPickPins: (pins: string[]) => void;
  /** Switches to the blocks; absent in a pop-out tab, where the main window shows them. */
  onShowBlocks?: () => void;
  /** Increases when the user asks to see the linked pins here. */
  revealPins?: number;
}

const PALETTE_KEY = 'arduino_scratch_palette_open_v1';
/** On phones the palette covers the canvas while open. Keep in step with app.css. */
const PHONE = '(max-width: 700px)';

function loadPaletteOpen(): boolean {
  if (window.matchMedia(PHONE).matches) return false;
  try {
    return localStorage.getItem(PALETTE_KEY) !== '0';
  } catch {
    return true;
  }
}

const CANVAS_W = 860;
const CANVAS_H = 500;

/** Finger taps are imprecise: pins this many screen pixels away count as touched. */
const TOUCH_PIN_RADIUS = 14;
const TOUCH_PIN_RADIUS_WIRING = 26;

const COMPACT_TOOLBAR = '(max-width: 1500px), (pointer: coarse)';

const PALETTE_ITEMS: Array<{ type: CircuitComponentType; label: string; desc: string }> = [
  { type: 'arduino_uno', label: 'Arduino Uno', desc: '標準開發板' },
  { type: 'arduino_nano', label: 'Arduino Nano', desc: '迷你開發板' },
  { type: 'breadboard', label: '麵包板', desc: '4 種尺寸 · 選取後切換' },
  { type: 'resistor', label: '電阻', desc: '限流保護' },
  { type: 'potentiometer', label: '可變電阻', desc: '3 腳 · 滾輪調整阻值' },
  { type: 'led', label: 'LED 燈', desc: '發光二極體' },
  { type: 'button', label: '按鈕開關', desc: '微動開關' },
  { type: 'oscilloscope', label: '示波器 (DSO)', desc: `多通道真實示波器（預設 ${SCOPE_DEFAULT_CHANNELS}CH）` },
  // 5016B 教具板專屬元件
  { type: 'dc_motor', label: '減速馬達', desc: '5016B · D2,D3~' },
  { type: 'servo_sg90', label: '伺服馬達 SG90', desc: '5016B · D6~' },
  { type: 'ultrasonic_hcsr04', label: '超音波測距', desc: '5016B · A2,A3' },
  { type: 'buzzer_low', label: '低電位蜂鳴器', desc: '5016B · D8' },
  { type: 'led_strip8', label: '8 顆 RGB 燈條', desc: '5016B · D4' },
  { type: 'led_matrix_8x8', label: '8×8 LED 矩陣', desc: '5016B · D10~12' },
  { type: 'oled_ssd1306', label: 'OLED 螢幕', desc: '5016B · I2C A4,A5' },
  { type: 'hall_sensor', label: '霍爾感測器', desc: '5016B · A6' },
  { type: 'light_bh1750', label: '光照度 GY-30', desc: '5016B · I2C A4,A5' },
  { type: 'dht11', label: '溫濕度 DHT11', desc: '5016B · D5~' },
  { type: 'joystick', label: '搖桿 KY-023', desc: '5016B · D7,A0,A1' },
];

type Selection =
  | { kind: 'component'; id: string }
  | { kind: 'wire'; id: string }
  | null;

export const CircuitWindow: React.FC<CircuitWindowProps> = ({
  active,
  mode = 'tab',
  onPopOut,
  syncConnected = false,
  projectName,
  circuit,
  onChangeCircuit,
  simulator,
  solved,
  usedPins,
  projectKey = 0,
  pinBlocks,
  pinLink,
  onPickPins,
  onShowBlocks,
  revealPins = 0,
}) => {
  const [paletteOpen, setPaletteOpen] = useState(loadPaletteOpen);
  const history = useCircuitHistory(circuit, onChangeCircuit, projectKey);
  const wiringIssues = useMemo(() => checkWiring(circuit, usedPins), [circuit, usedPins]);
  const problemCount = wiringIssues.filter((i) => i.severity !== 'info').length;
  const [checkOpen, setCheckOpen] = useState(false);

  // Checks the wiring by itself when the program starts while this view is on screen, or when the
  // user comes to it during a run. Steps within a run do not reopen a list the user has closed.
  const [pageVisible, setPageVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const onChange = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  const { phase, stepCount } = simulator.snapshot;
  const checking = active && pageVisible && phase !== 'idle';
  const lastRunRef = useRef({ checking: false, phase, stepCount });
  useEffect(() => {
    const last = lastRunRef.current;
    lastRunRef.current = { checking, phase, stepCount };
    if (!checking) return;
    const restarted = stepCount < last.stepCount || (phase === 'running' && last.phase !== 'running');
    if ((!last.checking || restarted) && problemCount > 0) setCheckOpen(true);
  }, [checking, phase, stepCount, problemCount]);
  // A toolbar that wraps when a part is selected would move the canvas away from under the pointer,
  // so on narrow or touch screens the part's settings float over the canvas instead.
  const [selectionHost, setSelectionHost] = useState<HTMLDivElement | null>(null);
  const [compactToolbar, setCompactToolbar] = useState(() => window.matchMedia(COMPACT_TOOLBAR).matches);
  useEffect(() => {
    const query = window.matchMedia(COMPACT_TOOLBAR);
    const onChange = () => setCompactToolbar(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  const [view, setView] = useState<CircuitViewport>(DEFAULT_CIRCUIT_VIEWPORT);
  const [isPanning, setIsPanning] = useState(false);

  const [activeWireColor, setActiveWireColor] = useState<string>(WIRE_COLOR_PRESETS[0].hex);
  const [selection, setSelection] = useState<Selection>(null);
  const [pendingWireFrom, setPendingWireFrom] = useState<WireEndpoint | null>(null);
  const [pendingWaypoints, setPendingWaypoints] = useState<WirePoint[]>([]);
  const [cursorSvg, setCursorSvg] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [hoveredPin, setHoveredPin] = useState<HoveredPinInfo | null>(null);
  const [scopePanelOpen, setScopePanelOpen] = useState(false);
  const [selectedScopeId, setSelectedScopeId] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  // Selected potentiometer id, read by the native wheel listener without re-binding it.
  const selectedPotIdRef = useRef<string | null>(null);
  const onChangeCircuitRef = useRef(onChangeCircuit);
  onChangeCircuitRef.current = onChangeCircuit;
  const wheelAccumRef = useRef(0);
  const suppressNextBgClickRef = useRef(false);
  const idCounterRef = useRef(1);
  const compDragRef = useRef<{
    compId: string;
    startClientX: number;
    startClientY: number;
    started: boolean;
    /** The dragged component first, then the parts plugged into it when it is a breadboard. */
    items: CircuitComponent[];
  } | null>(null);
  // Pointer that owns the current drag, and fingers on the canvas for two-finger zoom
  const dragPointerRef = useRef<number | null>(null);
  const pointerTypeRef = useRef('mouse');
  const touchesRef = useRef(new Map<number, WirePoint>());
  const tapStartRef = useRef<{ id: number; x: number; y: number; at: number } | null>(null);
  const handledTapRef = useRef<{ x: number; y: number; at: number } | null>(null);
  const pinchRef = useRef<{ dist: number; mid: WirePoint } | null>(null);
  const panDragRef = useRef<{
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
    moved: boolean;
  } | null>(null);
  const waypointDragRef = useRef<{
    wireId: string;
    index: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  // Dragging one end of an existing wire to another pin
  const wireEndDragRef = useRef<{
    wireId: string;
    end: 'from' | 'to';
    startClientX: number;
    startClientY: number;
    started: boolean;
  } | null>(null);
  const [wireEndDrag, setWireEndDrag] = useState<{
    wireId: string;
    end: 'from' | 'to';
    pos: WirePoint;
    target: WireEndpoint | null;
  } | null>(null);
  const circuitRef = useRef(circuit);
  circuitRef.current = circuit;
  // Set while the click that follows a wire-end drag is being dispatched
  const suppressDragClickRef = useRef(false);

  const ignoreNextClick = () => {
    suppressDragClickRef.current = true;
    window.setTimeout(() => {
      suppressDragClickRef.current = false;
    }, 0);
  };

  const measureTouches = (): { dist: number; mid: WirePoint } | null => {
    const [a, b] = [...touchesRef.current.values()];
    if (!a || !b) return null;
    return {
      dist: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  };

  /** Gives up the current drag, e.g. when a second finger turns it into a zoom gesture. */
  const abortDrags = () => {
    const drag = compDragRef.current;
    if (drag?.started) {
      const originals = new Map(drag.items.map((c) => [c.id, c]));
      onChangeCircuit((prev) => ({
        ...prev,
        components: prev.components.map((c) => {
          const orig = originals.get(c.id);
          if (!orig) return c;
          const back = { ...unplug(c), x: orig.x, y: orig.y };
          return orig.plugged ? { ...back, plugged: true } : back;
        }),
      }));
    }
    compDragRef.current = null;
    waypointDragRef.current = null;
    wireEndDragRef.current = null;
    panDragRef.current = null;
    setWireEndDrag(null);
    setIsPanning(false);
  };
  const abortDragsRef = useRef(abortDrags);
  abortDragsRef.current = abortDrags;

  const handleCanvasPointerDownCapture = (e: React.PointerEvent) => {
    pointerTypeRef.current = e.pointerType;
    tapStartRef.current = null;
    handledTapRef.current = null;
    suppressNextBgClickRef.current = false;
    // Buttons can be held with one finger while another works on the canvas.
    if (e.target instanceof Element && e.target.closest('[data-button-cap]')) return;
    if (e.pointerType === 'touch') {
      touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchesRef.current.size > 1) {
        e.stopPropagation();
        abortDrags();
        dragPointerRef.current = null;
        pinchRef.current = measureTouches();
        return;
      }
      tapStartRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now() };
    }
    dragPointerRef.current = e.pointerId;
  };

  /**
   * Finger taps land beside the small pins, so pick the nearest one within reach. This runs when the
   * finger lifts, because browsers may leave out the click of a tap that follows a drag.
   */
  const handleTouchTap = (e: PointerEvent) => {
    if (!(e.target instanceof Element) || !svgRef.current?.contains(e.target)) return;
    if (e.target.closest('[data-button-cap], [data-joystick-cap], .circuit-wire-waypoint, .circuit-wire-midpoint')) return;
    const radius = pendingWireFrom
      ? TOUCH_PIN_RADIUS_WIRING
      : e.target.closest('.circuit-wire-group')
        ? 10
        : TOUCH_PIN_RADIUS;
    const hit = findNearestPin(circuit.components, clientToSvg(e.clientX, e.clientY), radius / view.zoom);
    if (!hit) return;
    handlePinClick(e, hit.endpoint.componentId, hit.endpoint.pinId);
    handledTapRef.current = { x: e.clientX, y: e.clientY, at: performance.now() };
  };
  const handleTouchTapRef = useRef(handleTouchTap);
  handleTouchTapRef.current = handleTouchTap;

  /** Drops the click belonging to a tap that was already handled above. */
  const handleCanvasClickCapture = (e: React.MouseEvent) => {
    const tap = handledTapRef.current;
    handledTapRef.current = null;
    if (!tap || performance.now() - tap.at > 500) return;
    if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 20) e.stopPropagation();
  };

  const undoRedo = (direction: 'undo' | 'redo') => {
    if (compDragRef.current?.started || waypointDragRef.current || wireEndDragRef.current?.started) return;
    setPendingWireFrom(null);
    setPendingWaypoints([]);
    history[direction]();
  };
  const undoRedoRef = useRef(undoRedo);
  undoRedoRef.current = undoRedo;

  const isCanvasBg = (target: EventTarget | null): boolean =>
    target === svgRef.current ||
    (target instanceof Element && target.getAttribute('data-circuit-bg') === 'true');

  const clientToSvg = (clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const v = viewRef.current;
    return {
      x: Math.round((clientX - rect.left - v.panX) / v.zoom),
      y: Math.round((clientY - rect.top - v.panY) / v.zoom),
    };
  };

  // Mouse wheel focal zoom around cursor
  useEffect(() => {
    if (!active) return;
    const wrap = canvasWrapRef.current;
    if (!wrap) return;
    const handleWheel = (e: WheelEvent) => {
      const svg = svgRef.current;
      if (!svg) return;
      e.preventDefault();

      // Wheel over the selected potentiometer turns its knob: up = clockwise.
      // Anywhere else (or with Ctrl/⌘ held) the wheel zooms as usual.
      const potId = selectedPotIdRef.current;
      const hoveredCompId =
        e.target instanceof Element
          ? e.target.closest('.circuit-component-group')?.getAttribute('data-comp-id') ?? null
          : null;
      if (potId && hoveredCompId === potId && !e.ctrlKey && !e.metaKey) {
        let steps = 0;
        if (e.deltaMode !== 0 || Math.abs(e.deltaY) >= 50) {
          wheelAccumRef.current = 0;
          steps = e.deltaY < 0 ? 1 : e.deltaY > 0 ? -1 : 0;
        } else {
          // Touchpads send many small pixel deltas: turn one step per 50px of scrolling.
          wheelAccumRef.current -= e.deltaY;
          steps = Math.trunc(wheelAccumRef.current / 50);
          wheelAccumRef.current -= steps * 50;
        }
        if (steps !== 0) {
          onChangeCircuitRef.current((prev) => ({
            ...prev,
            components: prev.components.map((c) =>
              c.id === potId ? { ...c, potPosition: stepPotPosition(getPotPosition(c), steps) } : c,
            ),
          }));
        }
        return;
      }

      const rect = svg.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      setView((prev) => zoomCircuitViewport(prev, localX, localY, factor));
    };
    wrap.addEventListener('wheel', handleWheel, { passive: false });
    return () => wrap.removeEventListener('wheel', handleWheel);
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const onMove = (e: PointerEvent) => {
      if (touchesRef.current.has(e.pointerId)) {
        touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pinch = pinchRef.current;
        const rect = svgRef.current?.getBoundingClientRect();
        if (pinch && rect) {
          const next = measureTouches();
          if (!next) return;
          pinchRef.current = next;
          setView((prev) => {
            const zoomed = zoomCircuitViewport(
              prev,
              pinch.mid.x - rect.left,
              pinch.mid.y - rect.top,
              next.dist / pinch.dist,
            );
            return {
              ...zoomed,
              panX: zoomed.panX + next.mid.x - pinch.mid.x,
              panY: zoomed.panY + next.mid.y - pinch.mid.y,
            };
          });
          return;
        }
      }
      if (e.pointerId !== dragPointerRef.current) return;

      const pd = panDragRef.current;
      if (pd) {
        const dx = e.clientX - pd.startClientX;
        const dy = e.clientY - pd.startClientY;
        if (Math.hypot(dx, dy) > 3) pd.moved = true;
        setView((prev) => ({
          ...prev,
          panX: pd.origPanX + dx,
          panY: pd.origPanY + dy,
        }));
        return;
      }

      const endDrag = wireEndDragRef.current;
      if (endDrag) {
        if (!endDrag.started) {
          if (Math.hypot(e.clientX - endDrag.startClientX, e.clientY - endDrag.startClientY) < 4) return;
          endDrag.started = true;
          setSelection({ kind: 'wire', id: endDrag.wireId });
          setHoveredPin(null);
        }
        const { pos, target } = locateWireEnd(e);
        setWireEndDrag({ wireId: endDrag.wireId, end: endDrag.end, pos, target });
        return;
      }

      const wpDrag = waypointDragRef.current;
      if (wpDrag) {
        const z = viewRef.current.zoom;
        const raw: WirePoint = {
          x: Math.round(wpDrag.origX + (e.clientX - wpDrag.startClientX) / z),
          y: Math.round(wpDrag.origY + (e.clientY - wpDrag.startClientY) / z),
        };
        onChangeCircuit((prev) => ({
          ...prev,
          wires: prev.wires.map((w) => {
            if (w.id !== wpDrag.wireId || !w.waypoints || !w.waypoints[wpDrag.index]) return w;
            const fromComp = prev.components.find((c) => c.id === w.from.componentId);
            const toComp = prev.components.find((c) => c.id === w.to.componentId);
            const p1 = fromComp ? getPinWorldPos(fromComp, w.from.pinId) : null;
            const p2 = toComp ? getPinWorldPos(toComp, w.to.pinId) : null;
            const neighbors: WirePoint[] = [];
            if (p1 && p2) {
              const pts = [p1, ...w.waypoints, p2];
              neighbors.push(pts[wpDrag.index], pts[wpDrag.index + 2]);
            }
            const snapped = neighbors.length > 0 ? snapWirePoint(raw, neighbors, 8) : raw;
            const nextWaypoints = w.waypoints.map((pt, i) => (i === wpDrag.index ? snapped : pt));
            return { ...w, waypoints: nextWaypoints };
          }),
        }));
        return;
      }

      const cd = compDragRef.current;
      if (cd) {
        const z = viewRef.current.zoom;
        const dx = (e.clientX - cd.startClientX) / z;
        const dy = (e.clientY - cd.startClientY) / z;
        if (!cd.started) {
          if (Math.hypot(dx, dy) * z < (e.pointerType === 'mouse' ? 3 : 8)) return;
          cd.started = true;
        }
        const [orig, ...carried] = cd.items;
        onChangeCircuit((prev) => ({
          ...prev,
          components: prev.components.map((c) => {
            const x = Math.max(-400, Math.min(1600, Math.round(orig.x + dx)));
            const y = Math.max(-300, Math.min(1200, Math.round(orig.y + dy)));
            if (c.id === cd.compId) {
              // Lifted out of the holes while it moves; plugged in again when it is let go.
              const moved = unplug({ ...c, x, y });
              return { ...moved, ...snapToBreadboard(moved, prev.components) };
            }
            const part = carried.find((p) => p.id === c.id);
            return part ? { ...c, x: part.x + x - orig.x, y: part.y + y - orig.y } : c;
          }),
        }));
      }
    };

    const locateWireEnd = (e: PointerEvent) => {
      const cursor = clientToSvg(e.clientX, e.clientY);
      const hit = findNearestPin(circuitRef.current.components, cursor, (e.pointerType === 'mouse' ? 12 : 22) / viewRef.current.zoom);
      return { pos: hit?.pos ?? cursor, target: hit?.endpoint ?? null };
    };

    const onUp = (e: PointerEvent) => {
      const tap = tapStartRef.current;
      if (tap?.id === e.pointerId) {
        tapStartRef.current = null;
        const isTap =
          e.type === 'pointerup' &&
          performance.now() - tap.at < 600 &&
          Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 8;
        if (isTap) handleTouchTapRef.current(e);
      }
      if (touchesRef.current.delete(e.pointerId) && pinchRef.current) {
        if (touchesRef.current.size === 0) pinchRef.current = null;
        else pinchRef.current = measureTouches() ?? pinchRef.current;
        ignoreNextClick();
      }
      if (e.pointerId !== dragPointerRef.current) return;
      dragPointerRef.current = null;
      if (e.type === 'pointercancel') {
        abortDragsRef.current();
        return;
      }
      const endDrag = wireEndDragRef.current;
      wireEndDragRef.current = null;
      if (endDrag?.started) {
        const { target } = locateWireEnd(e);
        if (target) {
          onChangeCircuit((prev) => ({
            ...prev,
            wires: prev.wires.map((w) => (w.id === endDrag.wireId ? reconnectWire(w, endDrag.end, target) : w)),
          }));
        }
        setWireEndDrag(null);
        ignoreNextClick();
      }
      const compDrag = compDragRef.current;
      if (compDrag?.started) {
        onChangeCircuit((prev) => ({
          ...prev,
          components: prev.components.map((c) =>
            c.id === compDrag.compId && c.type !== 'breadboard' ? settleOnBreadboard(c, prev.components) : c,
          ),
        }));
        ignoreNextClick();
      }
      if (panDragRef.current?.moved) {
        suppressNextBgClickRef.current = true;
      }
      if (panDragRef.current) {
        panDragRef.current = null;
        setIsPanning(false);
      }
      compDragRef.current = null;
      waypointDragRef.current = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [active, onChangeCircuit]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === 'z' || key === 'y')) {
        // Text fields keep their own undo; sliders and menus have none.
        const isText =
          target?.tagName === 'TEXTAREA' ||
          (target instanceof HTMLInputElement && !['range', 'color', 'checkbox'].includes(target.type));
        if (isText) return;
        e.preventDefault();
        e.stopImmediatePropagation(); // the hidden block editor listens for the same keys
        undoRedoRef.current(key === 'y' || e.shiftKey ? 'redo' : 'undo');
        return;
      }
      if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;

      if (e.key === 'Escape') {
        wireEndDragRef.current = null;
        setWireEndDrag(null);
        setPendingWireFrom(null);
        setPendingWaypoints([]);
        setSelection(null);
      } else if (e.key === 'Backspace' && pendingWireFrom) {
        e.preventDefault();
        setPendingWaypoints((prev) => {
          if (prev.length > 0) return prev.slice(0, -1);
          setPendingWireFrom(null);
          return [];
        });
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.stopImmediatePropagation();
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
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active, selection, pendingWireFrom, onChangeCircuit]);

  const selectedComp =
    selection?.kind === 'component'
      ? circuit.components.find((c) => c.id === selection.id) ?? null
      : null;
  selectedPotIdRef.current = selectedComp?.type === 'potentiometer' ? selectedComp.id : null;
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
    if (type === 'breadboard') base.breadboardSize = BREADBOARD_DEFAULT_SIZE;
    if (type === 'resistor') base.resistance = 220;
    if (type === 'potentiometer') {
      base.resistance = POT_DEFAULT_RESISTANCE;
      base.potPosition = POT_DEFAULT_POSITION;
    }
    if (type === 'led') base.ledColor = 'red';
    if (type === 'button') base.pressed = false;
    if (type === 'ultrasonic_hcsr04') base.distanceCm = 25;
    if (type === 'hall_sensor') base.hallValue = 512;
    if (type === 'light_bh1750') base.lux = 350;
    if (type === 'dht11') {
      base.temperature = 25;
      base.humidity = 60;
    }
    if (type === 'joystick') {
      base.joyX = 512;
      base.joyY = 512;
      base.pressed = false;
    }
    if (type === 'oscilloscope') {
      base.scopeChannels = SCOPE_DEFAULT_CHANNELS;
      const existingScopes = circuit.components.filter((c) => c.type === 'oscilloscope').length;
      base.x = 520 + (existingScopes % 3) * 32;
      base.y = 40 + (existingScopes % 3) * 28;
    }
    onChangeCircuit((prev) => ({ ...prev, components: [...prev.components, base] }));
    setSelection({ kind: 'component', id: base.id });
    if (type === 'oscilloscope') {
      setSelectedScopeId(base.id);
      setScopePanelOpen(true);
    }
  };

  const handleToggleScope = () => {
    const scopes = circuit.components.filter((c) => c.type === 'oscilloscope');
    if (scopes.length === 0) {
      addComponent('oscilloscope');
      return;
    }
    if (!scopePanelOpen) {
      if (!selectedScopeId || !scopes.some((s) => s.id === selectedScopeId)) {
        setSelectedScopeId(scopes[0].id);
      }
      setScopePanelOpen(true);
    } else {
      setScopePanelOpen(false);
    }
  };

  /** Applies a property that changes a component's pins, dropping wires on pins that no longer exist. */
  const changeComponentPins = (compId: string, patch: Partial<CircuitComponent>) => {
    onChangeCircuit((prev) => {
      const comp = prev.components.find((c) => c.id === compId);
      if (!comp) return prev;
      const nextComp = { ...comp, ...patch };
      const keptPins = new Set(getComponentSpec(nextComp).pins.map((p) => p.id));
      const onRemovedPin = (ep: WireEndpoint) => ep.componentId === compId && !keptPins.has(ep.pinId);
      return {
        components: prev.components.map((c) => (c.id === compId ? nextComp : c)),
        wires: prev.wires.filter((w) => !onRemovedPin(w.from) && !onRemovedPin(w.to)),
      };
    });
    if (pendingWireFrom?.componentId === compId) setPendingWireFrom(null);
  };

  const handleChangeScopeChannels = (scopeId: string, count: number) => {
    const scopeChannels = Math.max(SCOPE_MIN_CHANNELS, Math.min(SCOPE_MAX_CHANNELS, Math.round(count)));
    changeComponentPins(scopeId, { scopeChannels });
  };

  const handleChangeBreadboardSize = (compId: string, breadboardSize: BreadboardSize) => {
    changeComponentPins(compId, { breadboardSize });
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
        ...(w.waypoints ? { waypoints: w.waypoints.map((pt) => ({ ...pt })) } : {}),
      })),
    });
    setSelection(null);
    setPendingWireFrom(null);
    setPendingWaypoints([]);
  };

  const handleResetWireRoute = () => {
    if (selection?.kind !== 'wire') return;
    onChangeCircuit((prev) => ({
      ...prev,
      wires: prev.wires.map((w) =>
        w.id === selection.id ? { ...w, waypoints: undefined } : w,
      ),
    }));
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
      components: prev.components.map((c) => {
        if (c.id !== selectedComp.id) return c;
        const turned = { ...c, rotation: (((c.rotation ?? 0) + 90) % 360) as 0 | 90 | 180 | 270 };
        return settleOnBreadboard(turned, prev.components);
      }),
    }));
  };

  const handleFlipSelected = (axis: 'horizontal' | 'vertical') => {
    if (!selectedComp) return;
    onChangeCircuit((prev) => ({
      ...prev,
      components: prev.components.map((c) => {
        if (c.id !== selectedComp.id) return c;
        const rot = c.rotation ?? 0;
        const swapAxes = rot === 90 || rot === 270;
        const flipLocalX = axis === 'horizontal' ? !swapAxes : swapAxes;
        const flipped = flipLocalX ? { ...c, flipX: !c.flipX } : { ...c, flipY: !c.flipY };
        return settleOnBreadboard(flipped, prev.components);
      }),
    }));
  };

  const bounceTimersRef = useRef<Map<string, number[]>>(new Map());
  const activeButtonIdRef = useRef<string | null>(null);

  const clearButtonBounceTimers = (compId: string) => {
    const timers = bounceTimersRef.current.get(compId);
    if (timers) {
      for (const tid of timers) window.clearTimeout(tid);
      bounceTimersRef.current.delete(compId);
    }
  };

  const triggerButtonWithBounce = (compId: string, targetPressed: boolean) => {
    clearButtonBounceTimers(compId);
    const seq = generateButtonBounceSequence(targetPressed);
    const setCompPressed = (pressed: boolean) => {
      onChangeCircuit((prev) => ({
        ...prev,
        components: prev.components.map((c) =>
          c.id === compId ? { ...c, pressed } : c,
        ),
      }));
    };

    const scheduled: number[] = [];
    for (const step of seq) {
      if (step.delayMs === 0) {
        setCompPressed(step.pressed);
      } else {
        const tid = window.setTimeout(() => {
          setCompPressed(step.pressed);
        }, step.delayMs);
        scheduled.push(tid);
      }
    }
    bounceTimersRef.current.set(compId, scheduled);
  };

  const handleButtonPressEnd = () => {
    const compId = activeButtonIdRef.current;
    if (!compId) return;
    activeButtonIdRef.current = null;
    triggerButtonWithBounce(compId, false);
  };

  const handleButtonPressStart = (e: React.MouseEvent, compId: string) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    if (activeButtonIdRef.current && activeButtonIdRef.current !== compId) {
      handleButtonPressEnd();
    }
    activeButtonIdRef.current = compId;
    triggerButtonWithBounce(compId, true);
  };

  useEffect(() => {
    const releaseIfHolding = () => {
      if (!activeButtonIdRef.current) return;
      const compId = activeButtonIdRef.current;
      activeButtonIdRef.current = null;
      triggerButtonWithBounce(compId, false);
    };
    window.addEventListener('pointerup', releaseIfHolding);
    window.addEventListener('pointercancel', releaseIfHolding);
    window.addEventListener('blur', releaseIfHolding);
    return () => {
      window.removeEventListener('pointerup', releaseIfHolding);
      window.removeEventListener('pointercancel', releaseIfHolding);
      window.removeEventListener('blur', releaseIfHolding);
      for (const timers of bounceTimersRef.current.values()) {
        for (const tid of timers) window.clearTimeout(tid);
      }
      bounceTimersRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startWireEndDrag = (e: React.MouseEvent, wireId: string, end: 'from' | 'to') => {
    e.stopPropagation();
    if (e.button !== 0 || pendingWireFrom) return;
    e.preventDefault();
    wireEndDragRef.current = {
      wireId,
      end,
      startClientX: e.clientX,
      startClientY: e.clientY,
      started: false,
    };
  };

  // Pressing a pin that already has a wire arms a drag of that wire's end; a plain click still starts a new wire.
  const handlePinMouseDown = (e: React.MouseEvent, componentId: string, pinId: string) => {
    e.stopPropagation();
    const endAtPin = (w: CircuitWire): 'from' | 'to' | null =>
      w.from.componentId === componentId && w.from.pinId === pinId
        ? 'from'
        : w.to.componentId === componentId && w.to.pinId === pinId
          ? 'to'
          : null;
    const wire =
      selectedWire && endAtPin(selectedWire)
        ? selectedWire
        : [...circuit.wires].reverse().find((w) => endAtPin(w) !== null);
    if (wire) {
      startWireEndDrag(e, wire.id, endAtPin(wire)!);
      return;
    }
    // Fingers cover many pins at once, so dragging from a pin still pans or moves the part.
    if (pointerTypeRef.current !== 'touch') return;
    const comp = circuit.components.find((c) => c.id === componentId);
    if (!comp) return;
    if (comp.type === 'breadboard' && selectedComp?.id !== comp.id) startPan(e);
    else handleSelectAndStartDrag(e, comp);
  };

  const startPan = (e: React.MouseEvent) => {
    panDragRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: viewRef.current.panX,
      origPanY: viewRef.current.panY,
      moved: false,
    };
    setIsPanning(true);
  };

  /** Finds the board pins a clicked pin or hole is connected to and links them with the blocks. */
  const pickNode = (componentId: string, pinId: string) => {
    const topo = buildCircuitTopology(circuit);
    const net = topo.nodeToNet.get(`${componentId}:${pinId}`);
    const pins = topo.arduinoPins
      .filter((ref) => ref.net === net && /^A?\d+$/.test(ref.arduinoPin))
      .map((ref) => ref.arduinoPin);
    if (pins.length > 0 || pinLink) onPickPins([...new Set(pins)]);
  };

  const togglePalette = () => {
    const next = !paletteOpen;
    setPaletteOpen(next);
    if (window.matchMedia(PHONE).matches) return;
    try {
      localStorage.setItem(PALETTE_KEY, next ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  };

  const linkedPins = circuit.components
    .filter((c) => pinLink && (c.type === 'arduino_uno' || c.type === 'arduino_nano'))
    .flatMap((c) =>
      getComponentSpec(c)
        .pins.filter((p) => p.arduinoPin && pinLink!.pins.includes(p.arduinoPin))
        .map((p) => ({ key: `${c.id}:${p.id}`, pos: getPinWorldPos(c, p.id, p)! })),
    );
  const linkedBlockCount = pinLink ? blocksOfPins(pinBlocks, pinLink.pins).length : 0;
  const linkedPinsRef = useRef(linkedPins);
  linkedPinsRef.current = linkedPins;

  // Coming here to see the linked pins: move the canvas only if they are out of sight.
  useEffect(() => {
    const rect = svgRef.current?.getBoundingClientRect();
    const first = linkedPinsRef.current[0];
    if (!active || revealPins === 0 || !rect || rect.width === 0 || !first) return;
    setView((prev) => {
      const x = first.pos.x * prev.zoom + prev.panX;
      const y = first.pos.y * prev.zoom + prev.panY;
      if (x > 20 && y > 60 && x < rect.width - 20 && y < rect.height - 20) return prev;
      return { ...prev, panX: prev.panX + rect.width / 2 - x, panY: prev.panY + rect.height / 2 - y };
    });
  }, [active, revealPins]);

  const handlePinClick = (e: Pick<Event, 'stopPropagation'>, componentId: string, pinId: string) => {
    e.stopPropagation();
    if (suppressDragClickRef.current) return;
    if (!pendingWireFrom) {
      pickNode(componentId, pinId);
      const startComp = circuit.components.find((c) => c.id === componentId);
      const pinPos = startComp ? getPinWorldPos(startComp, pinId) : null;
      setPendingWireFrom({ componentId, pinId });
      setPendingWaypoints([]);
      setSelection(null);
      if (pinPos) setCursorSvg(pinPos);
      return;
    }
    if (pendingWireFrom.componentId === componentId && pendingWireFrom.pinId === pinId) {
      setPendingWireFrom(null);
      setPendingWaypoints([]);
      return;
    }
    const newWire: CircuitWire = {
      id: `wire_${Date.now().toString(36)}_${idCounterRef.current++}`,
      from: pendingWireFrom,
      to: { componentId, pinId },
      color: activeWireColor,
      ...(pendingWaypoints.length > 0 ? { waypoints: pendingWaypoints } : {}),
    };
    onChangeCircuit((prev) => ({ ...prev, wires: [...prev.wires, newWire] }));
    setPendingWireFrom(null);
    setPendingWaypoints([]);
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
    if (pendingWireFrom || e.button !== 0) return;
    compDragRef.current = {
      compId: comp.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      started: false,
      items: [comp, ...(comp.type === 'breadboard' ? getPartsOnBoard(comp.id, circuit.components) : [])],
    };
  };

  const pluggedByComp = useMemo(
    () => new Map(circuit.components.map((c) => [c.id, getPluggedContacts(c, circuit.components)])),
    [circuit.components],
  );
  const pluggedPinsByComp = useMemo(
    () => new Map([...pluggedByComp].map(([id, contacts]) => [id, new Set(contacts.map((c) => c.pinId))])),
    [pluggedByComp],
  );

  /** Selects the part an advice is about and brings it into view. */
  const showComponent = (compId: string) => {
    const comp = circuit.components.find((c) => c.id === compId);
    const rect = svgRef.current?.getBoundingClientRect();
    if (!comp || !rect) return;
    setSelection({ kind: 'component', id: compId });
    const spec = getComponentSpec(comp);
    setView((prev) => ({
      ...prev,
      panX: rect.width / 2 - (comp.x + spec.width / 2) * prev.zoom,
      panY: rect.height / 2 - (comp.y + spec.height / 2) * prev.zoom,
    }));
  };

  const pendingFromPos = (() => {
    if (!pendingWireFrom) return null;
    const comp = circuit.components.find((c) => c.id === pendingWireFrom.componentId);
    return comp ? getPinWorldPos(comp, pendingWireFrom.pinId) : null;
  })();

  const hoveredVoltage = hoveredPin
    ? solved.netVoltages[`${hoveredPin.componentId}:${hoveredPin.pinId}`]
    : undefined;

  const scopeProbes: ScopeProbeInfo[] = (() => {
    const scopeComps = circuit.components.filter((c) => c.type === 'oscilloscope');
    if (scopeComps.length === 0) return [];

    const compMap = new Map(circuit.components.map((c) => [c.id, c]));
    const pinWires = new Map<string, WireEndpoint[]>();
    for (const w of circuit.wires) {
      const k1 = `${w.from.componentId}:${w.from.pinId}`;
      const k2 = `${w.to.componentId}:${w.to.pinId}`;
      if (!pinWires.has(k1)) pinWires.set(k1, []);
      if (!pinWires.has(k2)) pinWires.set(k2, []);
      pinWires.get(k1)!.push(w.to);
      pinWires.get(k2)!.push(w.from);
    }
    for (const [compId, contacts] of pluggedByComp) {
      for (const { pinId, hole } of contacts) {
        const k1 = `${compId}:${pinId}`;
        const k2 = `${hole.componentId}:${hole.pinId}`;
        pinWires.set(k1, [...(pinWires.get(k1) ?? []), hole]);
        pinWires.set(k2, [...(pinWires.get(k2) ?? []), { componentId: compId, pinId }]);
      }
    }

    const resolvePinInfo = (
      scopeId: string,
      pinId: string,
    ): { connected: boolean; label: string } => {
      const startKey = `${scopeId}:${pinId}`;
      const directNeighbors = pinWires.get(startKey);
      if (!directNeighbors || directNeighbors.length === 0) {
        return { connected: false, label: pinId === 'GND' ? '未接 (預設 0V)' : '未接' };
      }

      const visited = new Set<string>([startKey]);
      const queue: WireEndpoint[] = [...directNeighbors];
      let fallbackLabel: string | null = null;

      while (queue.length > 0 && visited.size < 64) {
        const ep = queue.shift()!;
        const k = `${ep.componentId}:${ep.pinId}`;
        if (visited.has(k)) continue;
        visited.add(k);

        const comp = compMap.get(ep.componentId);
        if (!comp) continue;
        const spec = getComponentSpec(comp);
        const pinDef = spec?.pins.find((p) => p.id === ep.pinId);
        const label = `${spec?.name ?? comp.type} · ${pinDef?.label ?? ep.pinId}`;

        if (comp.type !== 'breadboard' && comp.type !== 'oscilloscope') {
          if (comp.type === 'arduino_uno' || comp.type === 'arduino_nano') {
            return { connected: true, label };
          }
          if (!fallbackLabel) fallbackLabel = label;
        }

        const nexts = pinWires.get(k);
        if (nexts) {
          for (const n of nexts) queue.push(n);
        }

        if (comp.type === 'breadboard' && pinDef?.breadboardGroup) {
          for (const bp of spec.pins) {
            if (bp.breadboardGroup === pinDef.breadboardGroup && bp.id !== pinDef.id) {
              const bk = `${comp.id}:${bp.id}`;
              if (!visited.has(bk) && pinWires.has(bk)) {
                queue.push({ componentId: comp.id, pinId: bp.id });
              }
            }
          }
        }
      }

      return { connected: true, label: fallbackLabel ?? '已連接' };
    };

    return scopeComps.map((sc, idx) => {
      const gndInfo = resolvePinInfo(sc.id, 'GND');
      const channels = Array.from({ length: getScopeChannelCount(sc) }, (_, i) => {
        const pinId = scopeChannelPinId(i);
        const info = resolvePinInfo(sc.id, pinId);
        return {
          signal: info.connected ? solved.netSignals?.[`${sc.id}:${pinId}`] ?? null : null,
          connected: info.connected,
          sourceLabel: info.label,
        };
      });
      return {
        scopeId: sc.id,
        label: scopeComps.length > 1 ? `DSO #${idx + 1}` : 'DSO',
        channels,
        gndVoltage: gndInfo.connected ? solved.netVoltages[`${sc.id}:GND`] ?? 0 : 0,
        gndConnected: gndInfo.connected,
        gndSourceLabel: gndInfo.label,
      };
    });
  })();

  const effectiveScopePanelOpen = scopePanelOpen && scopeProbes.length > 0;

  return (
    <div
      className="circuit-page"
      style={active ? undefined : { display: 'none' }}
      role="region"
      aria-label="電路模擬器視窗"
    >
      <div className="circuit-titlebar page-titlebar">
        <div className="circuit-title">
          <CircuitBoard size={16} color="#34d399" />
          <span>電路模擬器</span>
          {mode === 'standalone' && projectName && (
            <span className="waveform-sample-badge">{projectName}</span>
          )}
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
              title="在獨立瀏覽器分頁中開啟電路模擬器（與主視窗即時同步）"
            >
              <ExternalLink size={13} />
              <span>新分頁開啟</span>
            </button>
          )}
        </div>
      </div>

      <CircuitToolbar
            activeWireColor={activeWireColor}
            selectedComp={selectedComp}
            selectedWire={selectedWire}
            simRunning={simulator.snapshot.phase === 'running'}
            simIdle={simulator.snapshot.phase === 'idle'}
            scopeOpen={effectiveScopePanelOpen}
            hasScope={scopeProbes.length > 0}
            onToggleScope={handleToggleScope}
            canUndo={history.canUndo}
            canRedo={history.canRedo}
            onUndo={() => undoRedo('undo')}
            onRedo={() => undoRedo('redo')}
            checkOpen={checkOpen}
            checkCount={problemCount}
            checkPassed={checking && problemCount === 0 && solved.warnings.length === 0}
            selectionHost={compactToolbar ? selectionHost : null}
            onToggleCheck={() => setCheckOpen((open) => !open)}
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
            onUpdateComponentProp={(compId, patch) =>
              onChangeCircuit((prev) => ({
                ...prev,
                components: prev.components.map((c) => (c.id === compId ? { ...c, ...patch } : c)),
              }))
            }
            onChangeScopeChannels={handleChangeScopeChannels}
            onChangeBreadboardSize={handleChangeBreadboardSize}
            onRotateSelected={handleRotateSelected}
            onFlipHorizontal={() => handleFlipSelected('horizontal')}
            onFlipVertical={() => handleFlipSelected('vertical')}
            onResetWireRoute={handleResetWireRoute}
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

          {checkOpen && (
            <section className="wiring-check" aria-label="接線檢查結果">
              <div className="wiring-check-head">
                <strong>接線檢查</strong>
                <span>依目前的電路與程式即時更新，點選項目可找到元件</span>
                <button type="button" className="dock-icon-btn" onClick={() => setCheckOpen(false)} aria-label="關閉接線檢查">
                  <X size={14} />
                </button>
              </div>
              {wiringIssues.length === 0 ? (
                <div className="wiring-check-ok">
                  <CheckCircle2 size={14} />
                  {solved.warnings.length > 0 ? '沒有其他問題，請先處理上方的警告' : '沒有發現接線問題'}
                </div>
              ) : (
                <ul>
                  {wiringIssues.map((issue) => (
                    <li key={issue.message}>
                      <button
                        type="button"
                        className={`wiring-check-item ${issue.severity}`}
                        disabled={!issue.componentId}
                        onClick={() => issue.componentId && showComponent(issue.componentId)}
                      >
                        <b>{{ error: '錯誤', warning: '注意', info: '提示' }[issue.severity]}</b>
                        {issue.message}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <div className="circuit-body">
            {!paletteOpen && (
              <button
                type="button"
                className="circuit-palette-rail"
                onClick={togglePalette}
                aria-expanded={false}
                title="展開元件庫"
              >
                <PanelLeftOpen size={16} />
                <span>元件庫</span>
              </button>
            )}
            {paletteOpen && (
            <aside className="circuit-palette" aria-label="元件庫">
              <div className="circuit-palette-title">
                元件庫（點擊新增）
                <button
                  type="button"
                  className="circuit-palette-toggle"
                  onClick={togglePalette}
                  aria-expanded
                  title="收合元件庫"
                  aria-label="收合元件庫"
                >
                  <PanelLeftClose size={15} />
                </button>
              </div>
              {PALETTE_ITEMS.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  className="circuit-palette-item"
                  onClick={() => {
                    addComponent(item.type);
                    if (window.matchMedia(PHONE).matches) setPaletteOpen(false);
                  }}
                >
                  <span className="palette-item-name">{item.label}</span>
                  <span className="palette-item-desc">{item.desc}</span>
                </button>
              ))}
              <div className="circuit-palette-tip">
                <strong>操作提示</strong>
                <br />• 滾輪縮放、空白處左鍵拖曳平移
                <br />• 拖曳元件到麵包板上放開即插上，接腳變綠色表示已導通
                <br />• 點腳位接線，途中點空白處加折點
                <br />• 按住接線端點拖到其他腳位即可改接
                <br />• 點選接線後可拖曳中點／折點改走線
                <br />• 雙擊折點刪除、雙擊接線新增折點
                <br />• 按住按鈕圓帽即按下，放開即釋放（含機械彈跳）
                <br />• 新增或雙擊示波器開啟真實示波器面板
                <br />• 點開發板腳位或接線，可查看哪些積木使用它
                <br />• Ctrl+Z 復原、Ctrl+Y 重做
                <br />• 觸控：單指拖曳、雙指縮放、點腳位附近即可接線
              </div>
            </aside>
            )}

            <div className="circuit-workspace-col">
            <div
              className="circuit-canvas-wrap"
              ref={canvasWrapRef}
              onPointerDownCapture={handleCanvasPointerDownCapture}
              onClickCapture={handleCanvasClickCapture}
              onContextMenu={(e) => {
                if (pointerTypeRef.current === 'touch') e.preventDefault(); // long press
              }}
            >
              <div className="circuit-selection-host" ref={setSelectionHost} />
              {pendingWireFrom && pointerTypeRef.current !== 'mouse' && (
                <div className="circuit-touch-actions" role="group" aria-label="接線操作">
                  <span>點選另一個腳位完成接線</span>
                  {pendingWaypoints.length > 0 && (
                    <button type="button" className="circuit-tool-btn" onClick={() => setPendingWaypoints((prev) => prev.slice(0, -1))}>
                      退回折點
                    </button>
                  )}
                  <button
                    type="button"
                    className="circuit-tool-btn"
                    onClick={() => {
                      setPendingWireFrom(null);
                      setPendingWaypoints([]);
                    }}
                  >
                    取消接線
                  </button>
                </div>
              )}
              {pinLink && (
                <div className="pin-link-chip" role="status">
                  <span>
                    {pinLink.source === 'block' ? '選取的積木使用 ' : ''}
                    <b>{formatPins(pinLink.pins)}</b>
                    {pinLink.source === 'pin' &&
                      (linkedBlockCount > 0
                        ? onShowBlocks
                          ? ` 有 ${linkedBlockCount} 個積木使用`
                          : ` 有 ${linkedBlockCount} 個積木使用，已在主視窗標示`
                        : ' 沒有積木使用')}
                  </span>
                  {onShowBlocks && linkedBlockCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPendingWireFrom(null);
                        setPendingWaypoints([]);
                        onShowBlocks();
                      }}
                    >
                      看積木
                    </button>
                  )}
                  <button type="button" className="pin-link-close" onClick={() => onPickPins([])} aria-label="取消對照">
                    <X size={13} />
                  </button>
                </div>
              )}
              <div className="circuit-zoom-controls">
                <button
                  type="button"
                  className="dock-icon-btn"
                  onClick={() => {
                    const rect = svgRef.current?.getBoundingClientRect();
                    const cx = rect ? rect.width / 2 : CANVAS_W / 2;
                    const cy = rect ? rect.height / 2 : CANVAS_H / 2;
                    setView((prev) => zoomCircuitViewport(prev, cx, cy, 1 / 1.15));
                  }}
                  title="縮小畫布"
                  aria-label="縮小畫布"
                >
                  <Minus size={13} />
                </button>
                <span className="circuit-zoom-text">{Math.round(view.zoom * 100)}%</span>
                <button
                  type="button"
                  className="dock-icon-btn"
                  onClick={() => {
                    const rect = svgRef.current?.getBoundingClientRect();
                    const cx = rect ? rect.width / 2 : CANVAS_W / 2;
                    const cy = rect ? rect.height / 2 : CANVAS_H / 2;
                    setView((prev) => zoomCircuitViewport(prev, cx, cy, 1.15));
                  }}
                  title="放大畫布"
                  aria-label="放大畫布"
                >
                  <Plus size={13} />
                </button>
                <button
                  type="button"
                  className="dock-icon-btn"
                  onClick={() => setView(DEFAULT_CIRCUIT_VIEWPORT)}
                  title="重置縮放與焦點位置"
                  aria-label="重置畫布視角"
                >
                  <RotateCcw size={12} />
                </button>
              </div>

              <svg
                ref={svgRef}
                className={`circuit-svg ${isPanning ? 'panning' : ''} ${pendingWireFrom ? 'wiring' : ''}`}
                width="100%"
                height="100%"
                onPointerDown={(e) => {
                  if (e.button !== 0 || !isCanvasBg(e.target)) return;
                  startPan(e);
                }}
                onPointerMove={(e) => {
                  if (pendingWireFrom) {
                    setCursorSvg(clientToSvg(e.clientX, e.clientY));
                  }
                }}
                onContextMenu={(e) => {
                  if (pendingWireFrom && pointerTypeRef.current === 'mouse') {
                    e.preventDefault();
                    setPendingWireFrom(null);
                    setPendingWaypoints([]);
                  }
                }}
                onClick={(e) => {
                  if (suppressDragClickRef.current || !isCanvasBg(e.target)) return;
                  if (suppressNextBgClickRef.current) {
                    suppressNextBgClickRef.current = false;
                    return;
                  }
                  if (pendingWireFrom && pendingFromPos) {
                    const lastAnchor =
                      pendingWaypoints.length > 0
                        ? pendingWaypoints[pendingWaypoints.length - 1]
                        : pendingFromPos;
                    const pt = snapWirePoint(clientToSvg(e.clientX, e.clientY), [lastAnchor], 8);
                    if (pt.x !== lastAnchor.x || pt.y !== lastAnchor.y) {
                      setPendingWaypoints((prev) => [...prev, pt]);
                    }
                    return;
                  }
                  setSelection(null);
                  if (pinLink?.source === 'pin') onPickPins([]);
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

                <g
                  data-circuit-viewport="true"
                  transform={`translate(${view.panX}, ${view.panY}) scale(${view.zoom})`}
                >
                  <rect
                    data-circuit-bg="true"
                    x={-2000}
                    y={-2000}
                    width={5000}
                    height={4000}
                    fill="url(#circuit-dot-grid)"
                  />
                  <rect
                    x={0}
                    y={0}
                    width={CANVAS_W}
                    height={CANVAS_H}
                    fill="none"
                    stroke="rgba(148,163,184,0.18)"
                    strokeDasharray="6 6"
                    rx={8}
                    style={{ pointerEvents: 'none' }}
                  />

                  {sortForDrawing(circuit.components).map((comp) => (
                    <CircuitComponentSvg
                      key={comp.id}
                      comp={comp}
                      isSelected={selection?.kind === 'component' && selection.id === comp.id}
                      solved={solved}
                      board5016B={simulator.snapshot.board5016B}
                      simActive={
                        simulator.snapshot.phase === 'running' ||
                        simulator.snapshot.phase === 'paused'
                      }
                      pendingWireFrom={pendingWireFrom}
                      hoveredPin={hoveredPin}
                      pluggedPins={pluggedPinsByComp.get(comp.id)}
                      onSelectAndStartDrag={handleSelectAndStartDrag}
                      onPinClick={handlePinClick}
                      onPinMouseDown={handlePinMouseDown}
                      onHoverPin={setHoveredPin}
                      onToggleButton={handleToggleButton}
                      onButtonPressStart={handleButtonPressStart}
                      onButtonPressEnd={handleButtonPressEnd}
                      onOpenScope={(id) => {
                        setSelectedScopeId(id);
                        setScopePanelOpen(true);
                      }}
                    />
                  ))}

                  {circuit.wires.map((wire) => {
                    const fromComp = circuit.components.find((c) => c.id === wire.from.componentId);
                    const toComp = circuit.components.find((c) => c.id === wire.to.componentId);
                    if (!fromComp || !toComp) return null;
                    const dragging = wireEndDrag?.wireId === wire.id ? wireEndDrag : null;
                    const p1 = dragging?.end === 'from' ? dragging.pos : getPinWorldPos(fromComp, wire.from.pinId);
                    const p2 = dragging?.end === 'to' ? dragging.pos : getPinWorldPos(toComp, wire.to.pinId);
                    if (!p1 || !p2) return null;

                    const waypoints = wire.waypoints ?? [];
                    const pts: WirePoint[] = [p1, ...waypoints, p2];
                    const d = buildWireSvgPath(p1, p2, waypoints);
                    const isSelected = selection?.kind === 'wire' && selection.id === wire.id;

                    return (
                      <g
                        key={wire.id}
                        data-wire-id={wire.id}
                        className="circuit-wire-group"
                        style={pendingWireFrom || dragging ? { pointerEvents: 'none' } : undefined}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (pendingWireFrom) return;
                          setSelection({ kind: 'wire', id: wire.id });
                          // Wires are painted over pins, so a press on a wire's end lands here.
                          const pt = clientToSvg(e.clientX, e.clientY);
                          const fromDist = Math.hypot(pt.x - p1.x, pt.y - p1.y);
                          const toDist = Math.hypot(pt.x - p2.x, pt.y - p2.y);
                          if (Math.min(fromDist, toDist) <= 8) {
                            startWireEndDrag(e, wire.id, fromDist <= toDist ? 'from' : 'to');
                          }
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!pendingWireFrom && !suppressDragClickRef.current) {
                            setSelection({ kind: 'wire', id: wire.id });
                            // Pins lie under the wires, so a click right on a pin means that pin.
                            const at = clientToSvg(e.clientX, e.clientY);
                            const node = findNearestPin(circuit.components, at, 6)?.endpoint ?? wire.from;
                            pickNode(node.componentId, node.pinId);
                          }
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          if (pendingWireFrom) return;
                          const clickPt = clientToSvg(e.clientX, e.clientY);
                          const segIdx = findWireInsertSegmentIndex(pts, clickPt);
                          const snapped = snapWirePoint(clickPt, [pts[segIdx], pts[segIdx + 1]], 8);
                          onChangeCircuit((prev) => ({
                            ...prev,
                            wires: prev.wires.map((w) => {
                              if (w.id !== wire.id) return w;
                              const next = (w.waypoints ?? []).slice();
                              next.splice(segIdx, 0, snapped);
                              return { ...w, waypoints: next };
                            }),
                          }));
                          setSelection({ kind: 'wire', id: wire.id });
                        }}
                      >
                        <path d={d} className="circuit-wire-hit" stroke="transparent" strokeWidth={12} fill="none" />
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
                        <circle
                          cx={p1.x}
                          cy={p1.y}
                          r={3}
                          fill={wire.color}
                          stroke="#0f172a"
                          strokeWidth={0.8}
                          style={{ pointerEvents: 'none' }}
                        />
                        <circle
                          cx={p2.x}
                          cy={p2.y}
                          r={3}
                          fill={wire.color}
                          stroke="#0f172a"
                          strokeWidth={0.8}
                          style={{ pointerEvents: 'none' }}
                        />

                        {isSelected &&
                          ([['from', p1], ['to', p2]] as const).map(([end, pt]) => (
                            <circle
                              key={`end-${wire.id}-${end}`}
                              cx={pt.x}
                              cy={pt.y}
                              r={dragging?.end === end ? 8 : 6}
                              fill={dragging?.end === end && dragging.target ? 'rgba(34,197,94,0.45)' : 'rgba(56,189,248,0.25)'}
                              stroke={dragging?.end === end && dragging.target ? '#22c55e' : '#38bdf8'}
                              strokeWidth={2}
                              className="circuit-wire-end"
                              data-wire-end={`${wire.id}:${end}`}
                              onPointerDown={(e) => startWireEndDrag(e, wire.id, end)}
                              onClick={(e) => handlePinClick(e, wire[end].componentId, wire[end].pinId)}
                              onDoubleClick={(e) => e.stopPropagation()}
                            />
                          ))}

                        {isSelected &&
                          pts.slice(0, -1).map((a, segIdx) => {
                            const b = pts[segIdx + 1];
                            if (Math.hypot(b.x - a.x, b.y - a.y) < 24) return null;
                            const midX = Math.round((a.x + b.x) / 2);
                            const midY = Math.round((a.y + b.y) / 2);
                            return (
                              <circle
                                key={`mid-${wire.id}-${segIdx}`}
                                cx={midX}
                                cy={midY}
                                r={4.2}
                                fill="#0ea5e9"
                                stroke="#0f172a"
                                strokeWidth={1.2}
                                className="circuit-wire-midpoint"
                                data-wire-insert={`${wire.id}:${segIdx}`}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  if (e.button !== 0) return;
                                  e.preventDefault();
                                  onChangeCircuit((prev) => ({
                                    ...prev,
                                    wires: prev.wires.map((w) => {
                                      if (w.id !== wire.id) return w;
                                      const next = (w.waypoints ?? []).slice();
                                      next.splice(segIdx, 0, { x: midX, y: midY });
                                      return { ...w, waypoints: next };
                                    }),
                                  }));
                                  waypointDragRef.current = {
                                    wireId: wire.id,
                                    index: segIdx,
                                    startClientX: e.clientX,
                                    startClientY: e.clientY,
                                    origX: midX,
                                    origY: midY,
                                  };
                                }}
                                onClick={(e) => e.stopPropagation()}
                              />
                            );
                          })}

                        {isSelected &&
                          waypoints.map((wp, wpIdx) => (
                            <circle
                              key={`wp-${wire.id}-${wpIdx}`}
                              cx={wp.x}
                              cy={wp.y}
                              r={5.5}
                              fill="#f8fafc"
                              stroke="#38bdf8"
                              strokeWidth={2}
                              className="circuit-wire-waypoint"
                              data-wire-waypoint={`${wire.id}:${wpIdx}`}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                if (e.button !== 0) return;
                                e.preventDefault();
                                waypointDragRef.current = {
                                  wireId: wire.id,
                                  index: wpIdx,
                                  startClientX: e.clientX,
                                  startClientY: e.clientY,
                                  origX: wp.x,
                                  origY: wp.y,
                                };
                              }}
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                onChangeCircuit((prev) => ({
                                  ...prev,
                                  wires: prev.wires.map((w) => {
                                    if (w.id !== wire.id || !w.waypoints) return w;
                                    const next = w.waypoints.filter((_, i) => i !== wpIdx);
                                    return {
                                      ...w,
                                      waypoints: next.length > 0 ? next : undefined,
                                    };
                                  }),
                                }));
                              }}
                            />
                          ))}
                      </g>
                    );
                  })}

                  {pendingFromPos &&
                    (() => {
                      const lastAnchor =
                        pendingWaypoints.length > 0
                          ? pendingWaypoints[pendingWaypoints.length - 1]
                          : pendingFromPos;
                      const snappedCursor = snapWirePoint(cursorSvg, [lastAnchor], 8);
                      return (
                        <g style={{ pointerEvents: 'none' }}>
                          <path
                            d={buildWireSvgPath(pendingFromPos, snappedCursor, pendingWaypoints)}
                            stroke={activeWireColor}
                            strokeWidth={3}
                            strokeDasharray="6 4"
                            fill="none"
                          />
                          {pendingWaypoints.map((pt, idx) => (
                            <circle
                              key={`pending-wp-${idx}`}
                              cx={pt.x}
                              cy={pt.y}
                              r={4}
                              fill="#facc15"
                              stroke="#0f172a"
                              strokeWidth={1.2}
                            />
                          ))}
                        </g>
                      );
                    })()}
                  {linkedPins.map(({ key, pos }) => (
                    <circle key={key} className="pin-link-ring" data-linked-pin={key} cx={pos.x} cy={pos.y} r={9} />
                  ))}
                </g>
              </svg>
            </div>
            {effectiveScopePanelOpen && (
              <OscilloscopePanel
                active={active}
                scopes={scopeProbes}
                selectedScopeId={selectedScopeId}
                onSelectScope={setSelectedScopeId}
                onChangeChannelCount={handleChangeScopeChannels}
                onClose={() => setScopePanelOpen(false)}
              />
            )}
            </div>
          </div>

          <div className="circuit-statusbar">
            <span>
              {wireEndDrag
                ? (() => {
                    const comp = circuit.components.find((c) => c.id === wireEndDrag.target?.componentId);
                    const spec = comp && getComponentSpec(comp);
                    const pin = spec?.pins.find((p) => p.id === wireEndDrag.target?.pinId);
                    return pin
                      ? `改接到：${spec!.name} · ${pin.label}（放開完成）`
                      : '改接線中：拖到目標腳位後放開；在空白處放開或按 Esc 則維持原接線';
                  })()
                : pendingWireFrom
                ? '接線中：點空白處新增折點、點目標腳位完成（Backspace 退回折點，右鍵／Esc 取消）'
                : hoveredPin
                  ? `${hoveredPin.label}${hoveredVoltage !== undefined ? ` · ${hoveredVoltage} V` : ''}`
                  : selectedWire
                    ? `已選取接線（顏色 ${selectedWire.color}）— 拖曳兩端圓圈改接腳位、拖曳藍點新增折點、雙擊白點刪除折點、按 Delete 刪線`
                    : selectedComp
                      ? (() => {
                          const base = `已選取元件：${getComponentSpec(selectedComp).name}`;
                          if (selectedComp.type === 'oscilloscope') {
                            const info = scopeProbes.find((s) => s.scopeId === selectedComp.id);
                            return info
                              ? `${base}（${info.channels
                                  .map((ch, i) => `CH${i + 1}: ${ch.sourceLabel}`)
                                  .join(' · ')} · 雙擊開啟面板）`
                              : base;
                          }
                          if (selectedComp.type === 'led') {
                            if (solved.leds[selectedComp.id]?.overcurrent) {
                              return `${base} ⚠️ 警告：LED 未串聯限流電阻！`;
                            }
                            if (solved.leds[selectedComp.id]?.lit) {
                              return `${base}（亮起 · 約 ${solved.leds[selectedComp.id].currentMa} mA）`;
                            }
                            return base;
                          }
                          const mod = solved.modules[selectedComp.id];
                          if (mod) {
                            return mod.issue ? `${base} ⚠️ ${mod.issue}` : `${base} ✓ 已供電且接線正常`;
                          }
                          return base;
                        })()
                      : `模擬狀態：${simulator.snapshot.statusMessage}`}
            </span>
            <span className="circuit-status-meta">
              步驟 {simulator.snapshot.stepCount} · {simulator.snapshot.virtualMillis} ms
            </span>
          </div>
    </div>
  );
};

export default CircuitWindow;

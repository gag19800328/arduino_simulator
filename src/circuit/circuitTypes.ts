/**
 * Circuit Simulator data model & component pin geometry.
 */

export type CircuitComponentType =
  | 'arduino_uno'
  | 'arduino_nano'
  | 'breadboard'
  | 'resistor'
  | 'potentiometer'
  | 'led'
  | 'button'
  | 'dc_motor'
  | 'servo_sg90'
  | 'ultrasonic_hcsr04'
  | 'buzzer_low'
  | 'led_strip8'
  | 'led_matrix_8x8'
  | 'oled_ssd1306'
  | 'hall_sensor'
  | 'light_bh1750'
  | 'dht11'
  | 'joystick'
  | 'oscilloscope';

export type LedColorName = 'red' | 'green' | 'yellow' | 'blue' | 'white';

export interface PinDef {
  id: string;
  label: string;
  x: number; // local X relative to component origin (before rotation/flip)
  y: number; // local Y relative to component origin (before rotation/flip)
  arduinoPin?: string; // e.g. '13', '2', 'A0', '5V', '3V3', 'GND'
  breadboardGroup?: string; // internally connected strip group id on breadboard
}

export interface CircuitComponent {
  id: string;
  type: CircuitComponentType;
  x: number;
  y: number;
  rotation?: 0 | 90 | 180 | 270;
  flipX?: boolean; // horizontal mirror in component local space
  flipY?: boolean; // vertical mirror in component local space
  // Component-specific properties
  resistance?: number; // ohms for resistor (default 220) / potentiometer total track resistance (default 10k)
  potPosition?: number; // potentiometer wiper position 0..1 (0 = fully counter-clockwise, at pin 1)
  ledColor?: LedColorName; // for led (default 'red')
  pressed?: boolean; // for button (momentary) / joystick SW (interactive toggle)
  label?: string;
  // 5016B sensor properties
  distanceCm?: number; // ultrasonic_hcsr04 (2..400)
  hallValue?: number; // hall_sensor (0..1023)
  lux?: number; // light_bh1750 (0..2000)
  temperature?: number; // dht11 (0..50 C)
  humidity?: number; // dht11 (20..90 %)
  joyX?: number; // joystick X (0..1023)
  joyY?: number; // joystick Y (0..1023)
  scopeChannels?: number; // oscilloscope probe channels (SCOPE_MIN_CHANNELS..SCOPE_MAX_CHANNELS)
}

export const SCOPE_MIN_CHANNELS = 1;
export const SCOPE_MAX_CHANNELS = 8;
export const SCOPE_DEFAULT_CHANNELS = 4;
const SCOPE_PIN_PITCH = 28;
const SCOPE_MIN_WIDTH = 152;

export function getScopeChannelCount(comp: Pick<CircuitComponent, 'scopeChannels'>): number {
  const n = comp.scopeChannels;
  if (typeof n !== 'number' || !Number.isInteger(n)) return SCOPE_DEFAULT_CHANNELS;
  return Math.max(SCOPE_MIN_CHANNELS, Math.min(SCOPE_MAX_CHANNELS, n));
}

export function scopeChannelPinId(index: number): string {
  return `CH${index + 1}`;
}

/** Potentiometer: total track resistance between pins 1 and 3, wiper on pin 2. */
export const POT_PRESETS = [1000, 5000, 10000, 50000, 100000] as const;
export const POT_DEFAULT_RESISTANCE = 10000;
export const POT_DEFAULT_POSITION = 0.5;
/** Wiper travel per mouse-wheel notch (fraction of the full 270° rotation). */
export const POT_WHEEL_STEP = 0.02;
/** Mechanical rotation range of the knob in degrees. */
export const POT_ROTATION_DEG = 270;

export function getPotTotalResistance(comp: Pick<CircuitComponent, 'resistance'>): number {
  const r = comp.resistance;
  return typeof r === 'number' && Number.isFinite(r) && r > 0 ? r : POT_DEFAULT_RESISTANCE;
}

export function getPotPosition(comp: Pick<CircuitComponent, 'potPosition'>): number {
  const p = comp.potPosition;
  if (typeof p !== 'number' || !Number.isFinite(p)) return POT_DEFAULT_POSITION;
  return Math.max(0, Math.min(1, p));
}

/** Resistance between the left pin (1) and the wiper (2); grows as the knob turns clockwise. */
export function getPotWiperResistance(comp: Pick<CircuitComponent, 'resistance' | 'potPosition'>): number {
  return getPotTotalResistance(comp) * getPotPosition(comp);
}

/** Moves the wiper; positive steps turn the knob clockwise. */
export function stepPotPosition(position: number, steps: number): number {
  const next = Math.max(0, Math.min(1, position + steps * POT_WHEEL_STEP));
  return Math.round(next * 10000) / 10000;
}

export interface WireEndpoint {
  componentId: string;
  pinId: string;
}

export interface WirePoint {
  x: number;
  y: number;
}

export interface CircuitWire {
  id: string;
  from: WireEndpoint;
  to: WireEndpoint;
  color: string;
  waypoints?: WirePoint[];
}

export interface CircuitViewport {
  zoom: number;
  panX: number;
  panY: number;
}

export const DEFAULT_CIRCUIT_VIEWPORT: CircuitViewport = { zoom: 1, panX: 0, panY: 0 };
export const MIN_CIRCUIT_ZOOM = 0.4;
export const MAX_CIRCUIT_ZOOM = 2.5;

export function zoomCircuitViewport(
  view: CircuitViewport,
  anchorX: number,
  anchorY: number,
  zoomFactor: number,
): CircuitViewport {
  const nextZoom = Math.max(MIN_CIRCUIT_ZOOM, Math.min(MAX_CIRCUIT_ZOOM, view.zoom * zoomFactor));
  const ratio = nextZoom / view.zoom;
  return {
    zoom: nextZoom,
    panX: anchorX - (anchorX - view.panX) * ratio,
    panY: anchorY - (anchorY - view.panY) * ratio,
  };
}

/**
 * Snaps a wire point's X and/or Y coordinate to align orthogonally with nearby anchor points.
 */
export function snapWirePoint(raw: WirePoint, anchors: WirePoint[], threshold = 8): WirePoint {
  let x = Math.round(raw.x);
  let y = Math.round(raw.y);
  let bestDx = threshold + 1;
  let bestDy = threshold + 1;
  for (const a of anchors) {
    const dx = Math.abs(x - a.x);
    if (dx <= threshold && dx < bestDx) {
      bestDx = dx;
      x = Math.round(a.x);
    }
    const dy = Math.abs(y - a.y);
    if (dy <= threshold && dy < bestDy) {
      bestDy = dy;
      y = Math.round(a.y);
    }
  }
  return { x, y };
}

/**
 * Returns the segment index i (0..points.length - 2) closest to clickPt
 * so a new waypoint can be inserted cleanly into `waypoints` at index i.
 */
export function findWireInsertSegmentIndex(points: WirePoint[], clickPt: WirePoint): number {
  if (points.length < 2) return 0;
  let bestIdx = 0;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const lenSq = abx * abx + aby * aby;
    let t = 0;
    if (lenSq > 0) {
      t = ((clickPt.x - a.x) * abx + (clickPt.y - a.y) * aby) / lenSq;
      t = Math.max(0, Math.min(1, t));
    }
    const px = a.x + t * abx;
    const py = a.y + t * aby;
    const dx = clickPt.x - px;
    const dy = clickPt.y - py;
    const distSq = dx * dx + dy * dy;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Builds an SVG path string for a wire. Uses smooth Bezier curves when no waypoints
 * are set, and a rounded-corner polyline when the user specifies custom bend points.
 */
export function buildWireSvgPath(p1: WirePoint, p2: WirePoint, waypoints?: WirePoint[]): string {
  if (!waypoints || waypoints.length === 0) {
    const x1 = p1.x;
    const y1 = p1.y;
    const x2 = p2.x;
    const y2 = p2.y;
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

  const pts = [p1, ...waypoints, p2];
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    const r = Math.min(10, len1 * 0.35, len2 * 0.35);
    if (r < 1 || len1 === 0 || len2 === 0) {
      d += ` L ${curr.x} ${curr.y}`;
    } else {
      const pbx = curr.x + (v1x / len1) * r;
      const pby = curr.y + (v1y / len1) * r;
      const pax = curr.x + (v2x / len2) * r;
      const pay = curr.y + (v2y / len2) * r;
      d += ` L ${pbx.toFixed(1)} ${pby.toFixed(1)} Q ${curr.x} ${curr.y} ${pax.toFixed(1)} ${pay.toFixed(1)}`;
    }
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

export interface CircuitState {
  components: CircuitComponent[];
  wires: CircuitWire[];
}

export interface ComponentSpec {
  type: CircuitComponentType;
  name: string;
  width: number;
  height: number;
  pins: PinDef[];
}

export const WIRE_COLOR_PRESETS = [
  { name: '紅', hex: '#ef4444' },
  { name: '黑', hex: '#1e293b' },
  { name: '綠', hex: '#22c55e' },
  { name: '藍', hex: '#3b82f6' },
  { name: '黃', hex: '#eab308' },
  { name: '橘', hex: '#f97316' },
  { name: '紫', hex: '#a855f7' },
  { name: '白', hex: '#e2e8f0' },
] as const;

export const LED_COLOR_MAP: Record<
  LedColorName,
  { name: string; off: string; on: string; glow: string; vf: number }
> = {
  red: { name: '紅光', off: '#7f1d1d', on: '#ff3b3b', glow: 'rgba(255, 59, 59, 0.85)', vf: 1.8 },
  green: { name: '綠光', off: '#14532d', on: '#22ff66', glow: 'rgba(34, 255, 102, 0.85)', vf: 2.1 },
  yellow: { name: '黃光', off: '#713f12', on: '#fde047', glow: 'rgba(253, 224, 71, 0.85)', vf: 2.0 },
  blue: { name: '藍光', off: '#1e3a8a', on: '#38bdf8', glow: 'rgba(56, 189, 248, 0.88)', vf: 3.0 },
  white: { name: '白光', off: '#475569', on: '#f8fafc', glow: 'rgba(248, 250, 252, 0.9)', vf: 3.2 },
};

export const RESISTOR_PRESETS = [220, 330, 1000, 4700, 10000] as const;

function buildUnoPins(): PinDef[] {
  const pins: PinDef[] = [];
  // Top row: GND, D13..D8 (gap) D7..D0
  const topHigh: Array<{ id: string; label: string; ap: string }> = [
    { id: 'GND_TOP', label: 'GND', ap: 'GND' },
    { id: 'D13', label: 'D13 (LED)', ap: '13' },
    { id: 'D12', label: 'D12', ap: '12' },
    { id: 'D11', label: 'D11 (~PWM)', ap: '11' },
    { id: 'D10', label: 'D10 (~PWM)', ap: '10' },
    { id: 'D9', label: 'D9 (~PWM)', ap: '9' },
    { id: 'D8', label: 'D8', ap: '8' },
  ];
  topHigh.forEach((p, idx) => {
    pins.push({ id: p.id, label: p.label, x: 78 + idx * 14, y: 14, arduinoPin: p.ap });
  });

  const topLow: Array<{ id: string; label: string; ap: string }> = [
    { id: 'D7', label: 'D7', ap: '7' },
    { id: 'D6', label: 'D6 (~PWM)', ap: '6' },
    { id: 'D5', label: 'D5 (~PWM)', ap: '5' },
    { id: 'D4', label: 'D4', ap: '4' },
    { id: 'D3', label: 'D3 (~PWM)', ap: '3' },
    { id: 'D2', label: 'D2', ap: '2' },
    { id: 'D1', label: 'D1 (TX)', ap: '1' },
    { id: 'D0', label: 'D0 (RX)', ap: '0' },
  ];
  topLow.forEach((p, idx) => {
    pins.push({ id: p.id, label: p.label, x: 186 + idx * 14, y: 14, arduinoPin: p.ap });
  });

  // Bottom row: Power (3.3V, 5V, GND, GND) + Analog (A0..A5)
  const powerPins: Array<{ id: string; label: string; ap: string }> = [
    { id: '3V3', label: '3.3V', ap: '3V3' },
    { id: '5V', label: '5V', ap: '5V' },
    { id: 'GND_1', label: 'GND', ap: 'GND' },
    { id: 'GND_2', label: 'GND', ap: 'GND' },
  ];
  powerPins.forEach((p, idx) => {
    pins.push({ id: p.id, label: p.label, x: 118 + idx * 14, y: 196, arduinoPin: p.ap });
  });

  for (let i = 0; i < 6; i++) {
    pins.push({
      id: `A${i}`,
      label: `A${i}`,
      x: 204 + i * 14,
      y: 196,
      arduinoPin: `A${i}`,
    });
  }
  return pins;
}

function buildNanoPins(): PinDef[] {
  const pins: PinDef[] = [];
  // Top row (left to right): D12..D2, GND, D0, D1
  const topOrder: Array<{ id: string; label: string; ap: string }> = [
    { id: 'D12', label: 'D12', ap: '12' },
    { id: 'D11', label: 'D11 (~PWM)', ap: '11' },
    { id: 'D10', label: 'D10 (~PWM)', ap: '10' },
    { id: 'D9', label: 'D9 (~PWM)', ap: '9' },
    { id: 'D8', label: 'D8', ap: '8' },
    { id: 'D7', label: 'D7', ap: '7' },
    { id: 'D6', label: 'D6 (~PWM)', ap: '6' },
    { id: 'D5', label: 'D5 (~PWM)', ap: '5' },
    { id: 'D4', label: 'D4', ap: '4' },
    { id: 'D3', label: 'D3 (~PWM)', ap: '3' },
    { id: 'D2', label: 'D2', ap: '2' },
    { id: 'GND_TOP', label: 'GND', ap: 'GND' },
    { id: 'D0', label: 'D0 (RX)', ap: '0' },
    { id: 'D1', label: 'D1 (TX)', ap: '1' },
  ];
  topOrder.forEach((p, idx) => {
    pins.push({ id: p.id, label: p.label, x: 38 + idx * 14, y: 12, arduinoPin: p.ap });
  });

  // Bottom row (left to right): D13, 3V3, A0..A7, 5V, GND
  const botOrder: Array<{ id: string; label: string; ap: string }> = [
    { id: 'D13', label: 'D13 (LED)', ap: '13' },
    { id: '3V3', label: '3.3V', ap: '3V3' },
    { id: 'A0', label: 'A0', ap: 'A0' },
    { id: 'A1', label: 'A1', ap: 'A1' },
    { id: 'A2', label: 'A2', ap: 'A2' },
    { id: 'A3', label: 'A3', ap: 'A3' },
    { id: 'A4', label: 'A4 (SDA)', ap: 'A4' },
    { id: 'A5', label: 'A5 (SCL)', ap: 'A5' },
    { id: 'A6', label: 'A6', ap: 'A6' },
    { id: 'A7', label: 'A7', ap: 'A7' },
    { id: '5V', label: '5V', ap: '5V' },
    { id: 'GND_BOT', label: 'GND', ap: 'GND' },
  ];
  botOrder.forEach((p, idx) => {
    pins.push({ id: p.id, label: p.label, x: 38 + idx * 14, y: 84, arduinoPin: p.ap });
  });
  return pins;
}

function buildBreadboardPins(): PinDef[] {
  const pins: PinDef[] = [];
  const cols = 15;
  const startX = 34;
  const colStep = 18;

  // Top power rails: + (y=16), - (y=28)
  for (let c = 0; c < cols; c++) {
    const x = startX + c * colStep;
    pins.push({
      id: `tp_${c}`,
      label: `電源軌 + (第 ${c + 1} 格)`,
      x,
      y: 16,
      breadboardGroup: 'rail_top_plus',
    });
    pins.push({
      id: `tm_${c}`,
      label: `接地軌 - (第 ${c + 1} 格)`,
      x,
      y: 28,
      breadboardGroup: 'rail_top_minus',
    });
  }

  // Upper matrix: rows a..d (4 rows for crisp visual spacing, connected vertically per column)
  const upperRows = ['a', 'b', 'c', 'd'];
  for (let r = 0; r < upperRows.length; r++) {
    const y = 48 + r * 12;
    for (let c = 0; c < cols; c++) {
      pins.push({
        id: `${upperRows[r]}${c + 1}`,
        label: `麵包板 ${upperRows[r].toUpperCase()}${c + 1}（同欄導通）`,
        x: startX + c * colStep,
        y,
        breadboardGroup: `col_top_${c}`,
      });
    }
  }

  // Lower matrix: rows e..h (connected vertically per column)
  const lowerRows = ['e', 'f', 'g', 'h'];
  for (let r = 0; r < lowerRows.length; r++) {
    const y = 104 + r * 12;
    for (let c = 0; c < cols; c++) {
      pins.push({
        id: `${lowerRows[r]}${c + 1}`,
        label: `麵包板 ${lowerRows[r].toUpperCase()}${c + 1}（同欄導通）`,
        x: startX + c * colStep,
        y,
        breadboardGroup: `col_bot_${c}`,
      });
    }
  }

  // Bottom power rails: + (y=158), - (y=170)
  for (let c = 0; c < cols; c++) {
    const x = startX + c * colStep;
    pins.push({
      id: `bp_${c}`,
      label: `下電源軌 + (第 ${c + 1} 格)`,
      x,
      y: 158,
      breadboardGroup: 'rail_bot_plus',
    });
    pins.push({
      id: `bm_${c}`,
      label: `下接地軌 - (第 ${c + 1} 格)`,
      x,
      y: 170,
      breadboardGroup: 'rail_bot_minus',
    });
  }

  return pins;
}

export const COMPONENT_SPECS: Record<CircuitComponentType, ComponentSpec> = {
  arduino_uno: {
    type: 'arduino_uno',
    name: 'Arduino Uno',
    width: 306,
    height: 210,
    pins: buildUnoPins(),
  },
  arduino_nano: {
    type: 'arduino_nano',
    name: 'Arduino Nano',
    width: 244,
    height: 96,
    pins: buildNanoPins(),
  },
  breadboard: {
    type: 'breadboard',
    name: '麵包板',
    width: 320,
    height: 186,
    pins: buildBreadboardPins(),
  },
  resistor: {
    type: 'resistor',
    name: '電阻',
    width: 78,
    height: 28,
    pins: [
      { id: 't1', label: '電阻端點 1', x: 4, y: 14 },
      { id: 't2', label: '電阻端點 2', x: 74, y: 14 },
    ],
  },
  potentiometer: {
    type: 'potentiometer',
    name: '可變電阻',
    width: 60,
    height: 66,
    pins: [
      { id: '1', label: '左腳 (1)', x: 12, y: 60 },
      { id: '2', label: '中間腳 / 滑動端 (2)', x: 30, y: 60 },
      { id: '3', label: '右腳 (3)', x: 48, y: 60 },
    ],
  },
  led: {
    type: 'led',
    name: 'LED 燈',
    width: 40,
    height: 68,
    pins: [
      { id: 'cathode', label: 'LED 陰極 (- 短腳)', x: 13, y: 50 },
      { id: 'anode', label: 'LED 陽極 (+ 長腳)', x: 27, y: 64 },
    ],
  },
  button: {
    type: 'button',
    name: '按鈕開關',
    width: 52,
    height: 52,
    pins: [
      { id: '1a', label: '按鈕 1A（左側）', x: 6, y: 12 },
      { id: '2a', label: '按鈕 2A（右側）', x: 46, y: 12 },
      { id: '1b', label: '按鈕 1B（左側）', x: 6, y: 40 },
      { id: '2b', label: '按鈕 2B（右側）', x: 46, y: 40 },
    ],
  },
  dc_motor: {
    type: 'dc_motor',
    name: '減速馬達 (5016B)',
    width: 112,
    height: 112,
    pins: [
      { id: 'INA', label: 'INA (D2)', x: 88, y: 106 },
      { id: 'INB', label: 'INB (D3~)', x: 102, y: 106 },
    ],
  },
  servo_sg90: {
    type: 'servo_sg90',
    name: '伺服馬達 SG90 (5016B)',
    width: 110,
    height: 76,
    pins: [
      { id: 'SIG', label: 'SIG (D6~)', x: 6, y: 24 },
      { id: 'VCC', label: 'VCC (5V)', x: 6, y: 38 },
      { id: 'GND', label: 'GND', x: 6, y: 52 },
    ],
  },
  ultrasonic_hcsr04: {
    type: 'ultrasonic_hcsr04',
    name: '超音波 HC-SR04 (5016B)',
    width: 116,
    height: 76,
    pins: [
      { id: 'VCC', label: 'VCC (5V)', x: 34, y: 70 },
      { id: 'TRIG', label: 'TRIG (A2)', x: 50, y: 70 },
      { id: 'ECHO', label: 'ECHO (A3)', x: 66, y: 70 },
      { id: 'GND', label: 'GND', x: 82, y: 70 },
    ],
  },
  buzzer_low: {
    type: 'buzzer_low',
    name: '低電位蜂鳴器 (5016B)',
    width: 96,
    height: 54,
    pins: [
      { id: 'VCC', label: 'VCC (5V)', x: 6, y: 14 },
      { id: 'IO', label: 'I/O (D8 低電位)', x: 6, y: 27 },
      { id: 'GND', label: 'GND', x: 6, y: 40 },
    ],
  },
  led_strip8: {
    type: 'led_strip8',
    name: '8 顆 RGB 燈條 (5016B)',
    width: 176,
    height: 36,
    pins: [
      { id: 'VCC', label: '5V', x: 6, y: 8 },
      { id: 'DIN', label: 'DIN (D4)', x: 6, y: 18 },
      { id: 'GND', label: 'GND', x: 6, y: 28 },
    ],
  },
  led_matrix_8x8: {
    type: 'led_matrix_8x8',
    name: '8×8 LED 矩陣 (5016B)',
    width: 132,
    height: 102,
    pins: [
      { id: 'VCC', label: 'VCC (5V)', x: 6, y: 20 },
      { id: 'GND', label: 'GND', x: 6, y: 36 },
      { id: 'DIN', label: 'DIN (D12)', x: 6, y: 52 },
      { id: 'CS', label: 'CS (D10~)', x: 6, y: 68 },
      { id: 'CLK', label: 'CLK (D11~)', x: 6, y: 84 },
    ],
  },
  oled_ssd1306: {
    type: 'oled_ssd1306',
    name: 'OLED SSD1306 (5016B)',
    width: 118,
    height: 82,
    pins: [
      { id: 'GND', label: 'GND', x: 32, y: 6 },
      { id: 'VCC', label: 'VCC (5V)', x: 50, y: 6 },
      { id: 'SCL', label: 'SCL (A5)', x: 68, y: 6 },
      { id: 'SDA', label: 'SDA (A4)', x: 86, y: 6 },
    ],
  },
  hall_sensor: {
    type: 'hall_sensor',
    name: '霍爾感測器 HW-484 (5016B)',
    width: 116,
    height: 54,
    pins: [
      { id: 'AO', label: 'AO (A6)', x: 6, y: 12 },
      { id: 'GND', label: 'GND', x: 6, y: 24 },
      { id: 'VCC', label: 'VCC (5V)', x: 6, y: 36 },
      { id: 'DO', label: 'DO', x: 6, y: 46 },
    ],
  },
  light_bh1750: {
    type: 'light_bh1750',
    name: '光照度 GY-30/BH1750 (5016B)',
    width: 116,
    height: 56,
    pins: [
      { id: 'VCC', label: 'VCC (5V)', x: 6, y: 12 },
      { id: 'GND', label: 'GND', x: 6, y: 23 },
      { id: 'SCL', label: 'SCL (A5)', x: 6, y: 34 },
      { id: 'SDA', label: 'SDA (A4)', x: 6, y: 45 },
    ],
  },
  dht11: {
    type: 'dht11',
    name: '溫濕度 DHT11 (5016B)',
    width: 112,
    height: 56,
    pins: [
      { id: 'DATA', label: 'DATA (D5~)', x: 6, y: 14 },
      { id: 'VCC', label: 'VCC (5V)', x: 6, y: 28 },
      { id: 'GND', label: 'GND', x: 6, y: 42 },
    ],
  },
  joystick: {
    type: 'joystick',
    name: '搖桿 KY-023 (5016B)',
    width: 108,
    height: 82,
    pins: [
      { id: 'GND', label: 'GND', x: 6, y: 14 },
      { id: 'VCC', label: '5V', x: 6, y: 28 },
      { id: 'VRX', label: 'VRX (A0)', x: 6, y: 42 },
      { id: 'VRY', label: 'VRY (A1)', x: 6, y: 56 },
      { id: 'SW', label: 'SW (D7)', x: 6, y: 70 },
    ],
  },
  oscilloscope: buildOscilloscopeSpec(SCOPE_DEFAULT_CHANNELS),
};

function buildOscilloscopeSpec(channels: number): ComponentSpec {
  const pinCount = channels + 1;
  const width = Math.max(SCOPE_MIN_WIDTH, 40 + channels * SCOPE_PIN_PITCH);
  const startX = (width - (pinCount - 1) * SCOPE_PIN_PITCH) / 2;
  const pins: PinDef[] = [];
  for (let i = 0; i < channels; i++) {
    pins.push({
      id: scopeChannelPinId(i),
      label: `CH${i + 1} 探棒（通道 ${i + 1}）`,
      x: startX + i * SCOPE_PIN_PITCH,
      y: 96,
    });
  }
  pins.push({ id: 'GND', label: 'GND 接地參考夾', x: startX + channels * SCOPE_PIN_PITCH, y: 96 });
  return { type: 'oscilloscope', name: '示波器 (DSO)', width, height: 102, pins };
}

const oscilloscopeSpecCache = new Map<number, ComponentSpec>();

/** Spec for a placed component: the oscilloscope's pins and width follow its channel count. */
export function getComponentSpec(comp: Pick<CircuitComponent, 'type' | 'scopeChannels'>): ComponentSpec {
  if (comp.type !== 'oscilloscope') return COMPONENT_SPECS[comp.type];
  const n = getScopeChannelCount(comp);
  let spec = oscilloscopeSpecCache.get(n);
  if (!spec) {
    spec = buildOscilloscopeSpec(n);
    oscilloscopeSpecCache.set(n, spec);
  }
  return spec;
}

/**
 * Computes the world (canvas SVG) coordinates of a pin on a component, accounting for mirror flips and rotation.
 */
export function getPinWorldPos(
  comp: CircuitComponent,
  pinId: string,
): { x: number; y: number } | null {
  const spec = getComponentSpec(comp);
  const pin = spec.pins.find((p) => p.id === pinId);
  if (!pin) return null;

  const rot = comp.rotation ?? 0;
  const cx = spec.width / 2;
  const cy = spec.height / 2;
  let dx = pin.x - cx;
  let dy = pin.y - cy;
  if (comp.flipX) dx = -dx;
  if (comp.flipY) dy = -dy;

  let rx = dx;
  let ry = dy;
  if (rot === 90) {
    rx = -dy;
    ry = dx;
  } else if (rot === 180) {
    rx = -dx;
    ry = -dy;
  } else if (rot === 270) {
    rx = dy;
    ry = -dx;
  }

  return {
    x: Math.round(comp.x + cx + rx),
    y: Math.round(comp.y + cy + ry),
  };
}

export interface ButtonBounceStep {
  delayMs: number;
  pressed: boolean;
}

/**
 * Generates a realistic random mechanical switch bounce sequence on press or release.
 * Always begins with an immediate contact/break transition and settles deterministically on `targetPressed`.
 */
export function generateButtonBounceSequence(
  targetPressed: boolean,
  rng: () => number = Math.random,
): ButtonBounceStep[] {
  const bouncePairs = 1 + Math.floor(rng() * 3); // 1..3 bounce cycles (2..6 extra edges)
  const steps: ButtonBounceStep[] = [{ delayMs: 0, pressed: targetPressed }];
  let elapsed = 0;

  for (let i = 0; i < bouncePairs; i++) {
    elapsed += 4 + Math.floor(rng() * 9); // 4..12 ms
    steps.push({ delayMs: elapsed, pressed: !targetPressed });
    elapsed += 4 + Math.floor(rng() * 9); // 4..12 ms
    steps.push({ delayMs: elapsed, pressed: targetPressed });
  }

  return steps;
}

/**
 * Computes the 4-band resistor color stripes for display.
 */
export function getResistorBandColors(ohms: number): [string, string, string, string] {
  const digits = [
    '#111827', // 0 black
    '#92400e', // 1 brown
    '#dc2626', // 2 red
    '#f97316', // 3 orange
    '#eab308', // 4 yellow
    '#16a34a', // 5 green
    '#2563eb', // 6 blue
    '#7c3aed', // 7 violet
    '#64748b', // 8 gray
    '#f8fafc', // 9 white
  ];
  const safe = Math.max(10, Math.round(ohms));
  const str = String(safe);
  const d1 = Number(str[0]) || 0;
  const d2 = Number(str[1]) || 0;
  const mult = Math.min(9, Math.max(0, str.length - 2));
  return [digits[d1], digits[d2], digits[mult], '#d97706']; // gold tolerance
}

export function formatResistance(ohms: number): string {
  if (ohms >= 1000) {
    const k = ohms / 1000;
    const rounded = Math.round(k * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} kΩ`;
  }
  return `${Math.round(ohms)} Ω`;
}

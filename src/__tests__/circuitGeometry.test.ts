import { describe, expect, it } from 'vitest';
import {
  BREADBOARD_SIZES,
  COMPONENT_SPECS,
  PIN_PITCH,
  findNearestPin,
  getComponentSpec,
  getPinWorldPos,
  reconnectWire,
  snapToBreadboard,
  type BreadboardSize,
  type CircuitComponent,
  type CircuitComponentType,
} from '../circuit/circuitTypes';
import { CIRCUIT_PRESETS } from '../circuit/circuitPresets';
import { validateCircuitState } from '../circuit/circuitValidator';
import { getDsoLayout, dragOffsetDiv } from '../components/circuit/oscilloscopeRenderer';

const SIZES = Object.keys(BREADBOARD_SIZES) as BreadboardSize[];
const TYPES = Object.keys(COMPONENT_SPECS) as CircuitComponentType[];
const ROTATIONS = [0, 90, 180, 270] as const;

const offGrid = (d: number) => Math.abs(d - Math.round(d / PIN_PITCH) * PIN_PITCH);

describe('breadboard geometry', () => {
  it('has exactly the advertised number of holes in each of the four sizes', () => {
    expect(SIZES).toEqual(['170', '270', '400', '830']);
    for (const size of SIZES) {
      const { pins, width, height } = getComponentSpec({ type: 'breadboard', breadboardSize: size });
      expect(pins).toHaveLength(Number(size));
      expect(new Set(pins.map((p) => p.id)).size).toBe(pins.length);
      expect(new Set(pins.map((p) => `${p.x},${p.y}`)).size).toBe(pins.length);
      expect(pins.every((p) => p.x > 0 && p.x < width && p.y > 0 && p.y < height)).toBe(true);
    }
  });

  it.each(TYPES)('%s pins line up with breadboard holes at every rotation and flip', (type) => {
    for (const size of type === 'breadboard' ? SIZES : [undefined]) {
      for (const rotation of ROTATIONS) {
        for (const flipX of [false, true]) {
          const comp: CircuitComponent = {
            id: 'c', type, x: 13, y: 27, rotation, flipX, breadboardSize: size, scopeChannels: 8,
          };
          const [first, ...rest] = getComponentSpec(comp).pins.map((p) => getPinWorldPos(comp, p.id)!);
          for (const p of rest) {
            expect(offGrid(p.x - first.x)).toBe(0);
            expect(offGrid(p.y - first.y)).toBe(0);
          }
        }
      }
    }
  });

  it('snaps a component over the board so every pin sits on the hole lattice', () => {
    const board: CircuitComponent = { id: 'b', type: 'breadboard', x: 103, y: 57, breadboardSize: '400' };
    const hole = getPinWorldPos(board, 'a1')!;
    for (const type of ['resistor', 'led', 'button', 'potentiometer', 'arduino_nano'] as const) {
      for (const rotation of ROTATIONS) {
        const comp: CircuitComponent = { id: 'c', type, x: 200, y: 110, rotation };
        const snapped = { ...comp, ...snapToBreadboard(comp, [board, comp]) };
        expect(Math.abs(snapped.x - comp.x)).toBeLessThanOrEqual(PIN_PITCH / 2);
        expect(Math.abs(snapped.y - comp.y)).toBeLessThanOrEqual(PIN_PITCH / 2);
        for (const pin of getComponentSpec(comp).pins) {
          const p = getPinWorldPos(snapped, pin.id)!;
          expect(offGrid(p.x - hole.x)).toBe(0);
          expect(offGrid(p.y - hole.y)).toBe(0);
        }
      }
    }
    const away: CircuitComponent = { id: 'c', type: 'led', x: 901, y: 903 };
    expect(snapToBreadboard(away, [board, away])).toEqual({ x: 901, y: 903 });
  });
});

describe('breadboard projects', () => {
  it('upgrades boards saved before sizes existed without changing connectivity', () => {
    const wire = (id: string, from: string, to: string) => ({
      id, color: '#fff',
      from: { componentId: 'b', pinId: from },
      to: { componentId: 'b', pinId: to },
    });
    const res = validateCircuitState({
      components: [{ id: 'b', type: 'breadboard', x: 0, y: 0 }],
      wires: [wire('w1', 'a8', 'e3'), wire('w2', 'h15', 'bm_14'), wire('w3', 'd2', 'tp_0')],
    });
    if (!res.ok) throw new Error(res.error);
    expect(res.state.components[0].breadboardSize).toBe('400');
    expect(res.state.wires.map((w) => [w.from.pinId, w.to.pinId])).toEqual([
      ['a8', 'f3'], ['i15', 'bm_14'], ['d2', 'tp_0'],
    ]);
    // Saving and loading again must not shift the rows a second time.
    const again = validateCircuitState(JSON.parse(JSON.stringify(res.state)));
    expect(again).toEqual(res);
  });

  it('rejects unknown sizes and accepts every preset unchanged', () => {
    const bad = { components: [{ id: 'b', type: 'breadboard', x: 0, y: 0, breadboardSize: '999' }], wires: [] };
    expect(validateCircuitState(bad).ok).toBe(false);
    for (const preset of CIRCUIT_PRESETS) {
      const res = validateCircuitState(preset.state);
      expect(res.ok && res.state.wires).toEqual(preset.state.wires);
    }
  });
});

describe('wire reconnection', () => {
  const led: CircuitComponent = { id: 'led', type: 'led', x: 100, y: 100 };
  const r: CircuitComponent = { id: 'r', type: 'resistor', x: 300, y: 100 };
  const wire = {
    id: 'w', color: '#f00', waypoints: [{ x: 5, y: 5 }],
    from: { componentId: 'led', pinId: 'anode' },
    to: { componentId: 'r', pinId: 't1' },
  };

  it('finds the drop target and moves only the dragged end', () => {
    const t2 = getPinWorldPos(r, 't2')!;
    const hit = findNearestPin([led, r], { x: t2.x + 5, y: t2.y - 4 }, 12);
    expect(hit?.endpoint).toEqual({ componentId: 'r', pinId: 't2' });
    expect(findNearestPin([led, r], { x: 700, y: 700 }, 12)).toBeNull();
    expect(reconnectWire(wire, 'to', hit!.endpoint)).toEqual({ ...wire, to: { componentId: 'r', pinId: 't2' } });
  });

  it('refuses to connect a pin to itself', () => {
    expect(reconnectWire(wire, 'to', wire.from)).toBe(wire);
  });
});

describe('scope offset dragging', () => {
  it('moves one division per grid height and stays on screen', () => {
    const layout = getDsoLayout(600, 256);
    expect(dragOffsetDiv(1, -layout.divH, layout)).toBeCloseTo(2, 5);
    expect(dragOffsetDiv(1, layout.divH * 0.5, layout)).toBeCloseTo(0.5, 5);
    expect(dragOffsetDiv(1, -9999, layout)).toBe(4);
  });
});

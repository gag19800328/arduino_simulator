import { describe, expect, it } from 'vitest';
import { solveCircuit } from '../circuit/circuitSolver';
import {
  COMPONENT_SPECS,
  POT_DEFAULT_RESISTANCE,
  formatResistance,
  getPotPosition,
  getPotWiperResistance,
  stepPotPosition,
  type CircuitState,
} from '../circuit/circuitTypes';
import { validateCircuitState } from '../circuit/circuitValidator';

function dividerCircuit(potPosition: number, resistance = 10000): CircuitState {
  return {
    components: [
      { id: 'uno_1', type: 'arduino_uno', x: 0, y: 0 },
      { id: 'pot_1', type: 'potentiometer', x: 360, y: 40, resistance, potPosition },
    ],
    wires: [
      { id: 'w1', from: { componentId: 'pot_1', pinId: '1' }, to: { componentId: 'uno_1', pinId: 'GND_TOP' }, color: '#000' },
      { id: 'w2', from: { componentId: 'pot_1', pinId: '2' }, to: { componentId: 'uno_1', pinId: 'A0' }, color: '#ff0' },
      { id: 'w3', from: { componentId: 'pot_1', pinId: '3' }, to: { componentId: 'uno_1', pinId: '5V' }, color: '#f00' },
    ],
  };
}

describe('potentiometer (可變電阻)', () => {
  it('has three pins: left (1), wiper (2), right (3)', () => {
    expect(COMPONENT_SPECS.potentiometer.pins.map((p) => p.id)).toEqual(['1', '2', '3']);
  });

  it('reports the resistance between pin 1 and the wiper, growing clockwise', () => {
    expect(getPotWiperResistance({ resistance: 10000, potPosition: 0 })).toBe(0);
    expect(getPotWiperResistance({ resistance: 10000, potPosition: 0.25 })).toBe(2500);
    expect(getPotWiperResistance({ resistance: 10000, potPosition: 1 })).toBe(10000);
    expect(getPotWiperResistance({})).toBe(POT_DEFAULT_RESISTANCE / 2);
    expect(formatResistance(getPotWiperResistance({ resistance: 10000, potPosition: 0.58 }))).toBe('5.8 kΩ');
    expect(formatResistance(getPotWiperResistance({ resistance: 1000, potPosition: 0.47 }))).toBe('470 Ω');
  });

  it('steps the wheel clockwise (up) and counter-clockwise, clamped to the travel', () => {
    expect(stepPotPosition(0.5, 1)).toBeCloseTo(0.52, 6);
    expect(stepPotPosition(0.5, -1)).toBeCloseTo(0.48, 6);
    expect(stepPotPosition(0.99, 3)).toBe(1);
    expect(stepPotPosition(0.01, -3)).toBe(0);
    let p = 0;
    for (let i = 0; i < 50; i++) p = stepPotPosition(p, 1);
    expect(p).toBe(1); // no floating drift across a full sweep
    expect(getPotPosition({ potPosition: 7 })).toBe(1);
  });

  it('works as a voltage divider into an analog input', () => {
    // pin1 = GND, pin3 = 5V: wiper voltage = 5 V × position
    const read = (pos: number) => solveCircuit(dividerCircuit(pos), {}, true).analogInputs.A0;
    expect(read(0)).toBeLessThan(5);
    expect(read(0.25)).toBeGreaterThanOrEqual(250);
    expect(read(0.25)).toBeLessThanOrEqual(262);
    expect(Math.abs(read(0.5) - 512)).toBeLessThanOrEqual(4);
    expect(read(1)).toBeGreaterThan(1018);
    const v = solveCircuit(dividerCircuit(0.6, 100000), {}, true).netVoltages['pot_1:2'];
    expect(v).toBeCloseTo(3, 1);
  });

  it('round-trips through the validator and rejects an out-of-range knob', () => {
    const ok = validateCircuitState(dividerCircuit(0.3));
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      const pot = ok.state.components.find((c) => c.id === 'pot_1');
      expect(pot?.potPosition).toBe(0.3);
      expect(pot?.resistance).toBe(10000);
    }
    expect(validateCircuitState(dividerCircuit(1.2)).ok).toBe(false);
    expect(validateCircuitState(dividerCircuit(-0.1)).ok).toBe(false);
  });
});

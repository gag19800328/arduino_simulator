import { beforeAll, describe, expect, it } from 'vitest';
import * as Blockly from 'blockly';
import { registerArduinoBlocks } from '../blocks/arduinoBlocks';
import { CIRCUIT_PRESETS } from '../circuit/circuitPresets';
import { buildCircuitTopology, solveCircuit } from '../circuit/circuitSolver';
import {
  COMPONENT_SPECS,
  buildWireSvgPath,
  findWireInsertSegmentIndex,
  generateButtonBounceSequence,
  getPinWorldPos,
  snapWirePoint,
  type CircuitState,
} from '../circuit/circuitTypes';
import { validateCircuitState } from '../circuit/circuitValidator';
import { SAMPLE_PROJECTS } from '../examples/sampleProjects';
import { generateArduinoCode } from '../generator/arduinoGenerator';
import { ArduinoSimulator, extractSimProgram } from '../simulator/arduinoSimulator';

describe('circuitSolver & simulator integration', () => {
  beforeAll(() => {
    registerArduinoBlocks();
  });

  it('lights LED through breadboard and 220Ω resistor on uno-blink preset', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'uno-blink')!.state;

    const high = solveCircuit(
      preset,
      { LED_BUILTIN: { pin: 'LED_BUILTIN', mode: 'OUTPUT', value: 1 } },
      true,
    );
    expect(high.leds.led_1.lit).toBe(true);
    expect(high.leds.led_1.overcurrent).toBe(false);
    expect(high.leds.led_1.brightness).toBeGreaterThan(0.8);
    expect(high.boardLedLit).toBe(true);

    const low = solveCircuit(
      preset,
      { LED_BUILTIN: { pin: 'LED_BUILTIN', mode: 'OUTPUT', value: 0 } },
      true,
    );
    expect(low.leds.led_1.lit).toBe(false);
    expect(low.boardLedLit).toBe(false);
  });

  it('reads pushbutton pressed state through INPUT_PULLUP and drives LED end-to-end with ArduinoSimulator', () => {
    const base = CIRCUIT_PRESETS.find((p) => p.id === 'uno-button-led')!.state;
    const buttonSample = SAMPLE_PROJECTS.find((p) => p.id === 'button-led')!;

    // Clone mutable circuit reference when toggling button (matching immutable React state updates)
    let circuit: CircuitState = {
      components: base.components.map((c) => ({ ...c })),
      wires: base.wires.map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } })),
    };

    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(buttonSample.state, ws);
    const transpile = generateArduinoCode(ws);
    const program = extractSimProgram(ws, transpile);
    ws.dispose();

    const sim = new ArduinoSimulator(program, undefined, {
      readDigital: (pin, pins) => solveCircuit(circuit, pins, true).digitalInputs[pin],
      readAnalog: (pin, pins) => solveCircuit(circuit, pins, true).analogInputs[pin],
    });

    // Unpressed: D2 pulled up to HIGH (1) -> ELSE branch turns D13 LOW
    let snap = sim.getSnapshot();
    for (let i = 0; i < 6; i++) snap = sim.step();
    const solvedUnpressed = solveCircuit(circuit, snap.pins, true);
    expect(solvedUnpressed.digitalInputs['2']).toBe(1);
    expect(solvedUnpressed.leds.led_1.lit).toBe(false);

    // Press the virtual pushbutton (new immutable state ref invalidates WeakMap topology cache)
    circuit = {
      ...circuit,
      components: circuit.components.map((c) => (c.id === 'btn_1' ? { ...c, pressed: true } : c)),
    };

    for (let i = 0; i < 6; i++) snap = sim.step();
    const solvedPressed = solveCircuit(circuit, snap.pins, true);
    expect(solvedPressed.digitalInputs['2']).toBe(0);
    expect(snap.pins['13']?.value).toBe(1);
    expect(solvedPressed.leds.led_1.lit).toBe(true);
    expect(solvedPressed.leds.led_1.overcurrent).toBe(false);
  });

  it('scales LED brightness smoothly for PWM on Arduino Nano D9', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'nano-pwm')!.state;

    const mid = solveCircuit(preset, { '9': { pin: '9', mode: 'PWM', value: 128 } }, true);
    expect(mid.leds.led_1.lit).toBe(true);
    expect(mid.leds.led_1.brightness).toBeGreaterThan(0.2);
    expect(mid.leds.led_1.brightness).toBeLessThan(0.5);

    // Blue LED (Vf=3.0V) with 220Ω at 5V 100% PWM -> (5 - 3) / 220 = 9.09 mA -> brightness ~0.61
    const full = solveCircuit(preset, { '9': { pin: '9', mode: 'PWM', value: 255 } }, true);
    expect(full.leds.led_1.currentMa).toBeCloseTo(9.09, 1);
    expect(full.leds.led_1.brightness).toBeGreaterThan(mid.leds.led_1.brightness);
    expect(full.leds.led_1.brightness).toBeGreaterThan(0.55);

    const off = solveCircuit(preset, { '9': { pin: '9', mode: 'PWM', value: 0 } }, true);
    expect(off.leds.led_1.lit).toBe(false);
  });

  it('warns on overcurrent without resistor and stays off when LED is reverse biased', () => {
    const directNoResistor: CircuitState = {
      components: [
        { id: 'uno', type: 'arduino_uno', x: 0, y: 0 },
        { id: 'led', type: 'led', x: 350, y: 50, ledColor: 'red' },
      ],
      wires: [
        { id: 'w1', from: { componentId: 'uno', pinId: 'D13' }, to: { componentId: 'led', pinId: 'anode' }, color: '#ef4444' },
        { id: 'w2', from: { componentId: 'led', pinId: 'cathode' }, to: { componentId: 'uno', pinId: 'GND_TOP' }, color: '#1e293b' },
      ],
    };
    const rDirect = solveCircuit(
      directNoResistor,
      { '13': { pin: '13', mode: 'OUTPUT', value: 1 } },
      true,
    );
    expect(rDirect.leds.led.lit).toBe(true);
    expect(rDirect.leds.led.overcurrent).toBe(true);

    const reversed: CircuitState = {
      components: directNoResistor.components,
      wires: [
        { id: 'w1', from: { componentId: 'uno', pinId: 'D13' }, to: { componentId: 'led', pinId: 'cathode' }, color: '#ef4444' },
        { id: 'w2', from: { componentId: 'led', pinId: 'anode' }, to: { componentId: 'uno', pinId: 'GND_TOP' }, color: '#1e293b' },
      ],
    };
    const rRev = solveCircuit(
      reversed,
      { '13': { pin: '13', mode: 'OUTPUT', value: 1 } },
      true,
    );
    expect(rRev.leds.led.lit).toBe(false);
  });

  it('BUG-05: validates circuit payloads strictly and guards solver against unknown types', () => {
    const badType = validateCircuitState({
      components: [{ id: 'c1', type: 'unknown_chip_999', x: 0, y: 0 }],
      wires: [],
    });
    expect(badType.ok).toBe(false);

    const badPin = validateCircuitState({
      components: [
        { id: 'u1', type: 'arduino_uno', x: 0, y: 0 },
        { id: 'l1', type: 'led', x: 300, y: 40 },
      ],
      wires: [
        { id: 'w1', from: { componentId: 'u1', pinId: 'NO_SUCH_PIN' }, to: { componentId: 'l1', pinId: 'anode' }, color: '#fff' },
      ],
    });
    expect(badPin.ok).toBe(false);

    const good = validateCircuitState(CIRCUIT_PRESETS[0].state);
    expect(good.ok).toBe(true);

    // Even if called directly with corrupt data, solver must not throw
    const corrupt = {
      components: [{ id: 'bad', type: 'does_not_exist' as CircuitState['components'][0]['type'], x: 0, y: 0 }],
      wires: [],
    };
    expect(() => solveCircuit(corrupt, {}, false)).not.toThrow();
  });

  it('Improvement #1: calculates physically distinct DC vs PWM currents using per-color LED Vf', () => {
    const redCircuit: CircuitState = {
      components: [
        { id: 'uno', type: 'arduino_uno', x: 0, y: 0 },
        { id: 'res', type: 'resistor', x: 100, y: 0, resistance: 220 },
        { id: 'led', type: 'led', x: 200, y: 0, ledColor: 'red' },
      ],
      wires: [
        { id: 'w1', from: { componentId: 'uno', pinId: 'D9' }, to: { componentId: 'res', pinId: 't1' }, color: '#ef4444' },
        { id: 'w2', from: { componentId: 'res', pinId: 't2' }, to: { componentId: 'led', pinId: 'anode' }, color: '#ef4444' },
        { id: 'w3', from: { componentId: 'led', pinId: 'cathode' }, to: { componentId: 'uno', pinId: 'GND_TOP' }, color: '#000' },
      ],
    };

    // 5V DC: (5 - 1.8) / 220 = 14.55 mA
    const dc5v = solveCircuit(redCircuit, { '9': { pin: '9', mode: 'OUTPUT', value: 1 } }, true);
    expect(dc5v.leds.led.currentMa).toBeCloseTo(14.55, 1);

    // 5V PWM 50% (128/255): ~7.30 mA
    const pwm50 = solveCircuit(redCircuit, { '9': { pin: '9', mode: 'PWM', value: 128 } }, true);
    expect(pwm50.leds.led.currentMa).toBeCloseTo(7.3, 0);

    // 3.3V DC: (3.3 - 1.8) / 220 = 6.82 mA
    const circuit3v3: CircuitState = {
      ...redCircuit,
      wires: [
        { id: 'w1', from: { componentId: 'uno', pinId: '3V3' }, to: { componentId: 'res', pinId: 't1' }, color: '#f97316' },
        redCircuit.wires[1],
        redCircuit.wires[2],
      ],
    };
    const dc3v3 = solveCircuit(circuit3v3, {}, false);
    expect(dc3v3.leds.led.currentMa).toBeCloseTo(6.82, 1);

    // Blue LED (Vf=3.0V) on 3.3V DC: (3.3 - 3.0) / 220 = 1.36 mA (much dimmer than red!)
    const blue3v3: CircuitState = {
      ...circuit3v3,
      components: [
        circuit3v3.components[0],
        circuit3v3.components[1],
        { ...circuit3v3.components[2], ledColor: 'blue' },
      ],
    };
    const dcBlue = solveCircuit(blue3v3, {}, false);
    expect(dcBlue.leds.led.currentMa).toBeCloseTo(1.36, 1);
  });

  it('Improvement #2: detects POWER_SHORT, OUTPUT_CONTENTION, LED_NO_RESISTOR, and PIN_OVERCURRENT', () => {
    // 5V directly shorted to GND
    const powerShort: CircuitState = {
      components: [{ id: 'uno', type: 'arduino_uno', x: 0, y: 0 }],
      wires: [
        { id: 'ws', from: { componentId: 'uno', pinId: '5V' }, to: { componentId: 'uno', pinId: 'GND_1' }, color: '#ef4444' },
      ],
    };
    expect(solveCircuit(powerShort, {}, true).warnings.some((w) => w.code === 'POWER_SHORT')).toBe(true);

    // D12 HIGH directly connected to D13 LOW
    const contention: CircuitState = {
      components: [{ id: 'uno', type: 'arduino_uno', x: 0, y: 0 }],
      wires: [
        { id: 'wc', from: { componentId: 'uno', pinId: 'D12' }, to: { componentId: 'uno', pinId: 'D13' }, color: '#eab308' },
      ],
    };
    const rCont = solveCircuit(
      contention,
      {
        '12': { pin: '12', mode: 'OUTPUT', value: 1 },
        '13': { pin: '13', mode: 'OUTPUT', value: 0 },
      },
      true,
    );
    expect(rCont.warnings.some((w) => w.code === 'OUTPUT_CONTENTION')).toBe(true);

    // Direct LED without resistor -> both LED_NO_RESISTOR and PIN_OVERCURRENT
    const noRes: CircuitState = {
      components: [
        { id: 'uno', type: 'arduino_uno', x: 0, y: 0 },
        { id: 'led', type: 'led', x: 300, y: 40, ledColor: 'red' },
      ],
      wires: [
        { id: 'w1', from: { componentId: 'uno', pinId: 'D13' }, to: { componentId: 'led', pinId: 'anode' }, color: '#ef4444' },
        { id: 'w2', from: { componentId: 'led', pinId: 'cathode' }, to: { componentId: 'uno', pinId: 'GND_TOP' }, color: '#000' },
      ],
    };
    const rNoRes = solveCircuit(noRes, { '13': { pin: '13', mode: 'OUTPUT', value: 1 } }, true);
    expect(rNoRes.warnings.some((w) => w.code === 'LED_NO_RESISTOR')).toBe(true);
    expect(rNoRes.warnings.some((w) => w.code === 'PIN_OVERCURRENT')).toBe(true);
  });

  it('Improvement #3: caches CircuitTopology via WeakMap for identical CircuitState reference', () => {
    const state = CIRCUIT_PRESETS[0].state;
    const t1 = buildCircuitTopology(state);
    const t2 = buildCircuitTopology(state);
    expect(t1).toBe(t2);
  });

  it('builds custom wire paths, snaps orthogonal points, inserts segments, and validates waypoints', () => {
    const defaultPath = buildWireSvgPath({ x: 0, y: 0 }, { x: 100, y: 80 });
    expect(defaultPath.startsWith('M 0 0 C ')).toBe(true);

    const routedPath = buildWireSvgPath({ x: 0, y: 0 }, { x: 100, y: 100 }, [{ x: 100, y: 0 }]);
    expect(routedPath).toContain('Q 100 0');
    expect(routedPath.endsWith('L 100 100')).toBe(true);

    expect(snapWirePoint({ x: 104, y: 55 }, [{ x: 100, y: 50 }], 8)).toEqual({ x: 100, y: 50 });
    expect(snapWirePoint({ x: 120, y: 80 }, [{ x: 100, y: 50 }], 8)).toEqual({ x: 120, y: 80 });

    const pts = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    expect(findWireInsertSegmentIndex(pts, { x: 40, y: 6 })).toBe(0);
    expect(findWireInsertSegmentIndex(pts, { x: 96, y: 60 })).toBe(1);

    const validState: CircuitState = {
      components: [
        { id: 'uno', type: 'arduino_uno', x: 0, y: 0 },
        { id: 'led', type: 'led', x: 350, y: 50, ledColor: 'red' },
      ],
      wires: [
        {
          id: 'w1',
          from: { componentId: 'uno', pinId: 'D13' },
          to: { componentId: 'led', pinId: 'anode' },
          color: '#ef4444',
          waypoints: [
            { x: 100, y: -20 },
            { x: 377, y: -20 },
          ],
        },
      ],
    };
    const okRes = validateCircuitState(validState);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.state.wires[0].waypoints).toEqual([
        { x: 100, y: -20 },
        { x: 377, y: -20 },
      ]);
    }

    const badWaypoints = {
      ...validState,
      wires: [{ ...validState.wires[0], waypoints: [{ x: 'bad', y: 10 }] }],
    };
    expect(validateCircuitState(badWaypoints).ok).toBe(false);

    const badWaypointsType = {
      ...validState,
      wires: [{ ...validState.wires[0], waypoints: 'not-array' }],
    };
    expect(validateCircuitState(badWaypointsType).ok).toBe(false);
  });

  it('gives LED a visibly longer anode (+) leg than cathode (-) leg and computes flipped pin coordinates', () => {
    const ledSpec = COMPONENT_SPECS.led;
    const cathode = ledSpec.pins.find((p) => p.id === 'cathode')!;
    const anode = ledSpec.pins.find((p) => p.id === 'anode')!;
    expect(anode.y).toBeGreaterThan(cathode.y);

    // LED width=40, height=68 => center (20, 34). anode=(27, 64), cathode=(13, 50)
    const normalAnode = getPinWorldPos({ id: 'l1', type: 'led', x: 100, y: 200 }, 'anode');
    expect(normalAnode).toEqual({ x: 127, y: 264 });

    // flipX mirrors x around 20: 27 -> 13
    const flipXAnode = getPinWorldPos({ id: 'l1', type: 'led', x: 100, y: 200, flipX: true }, 'anode');
    expect(flipXAnode).toEqual({ x: 113, y: 264 });

    // flipY mirrors y around 34: 64 -> 4
    const flipYAnode = getPinWorldPos({ id: 'l1', type: 'led', x: 100, y: 200, flipY: true }, 'anode');
    expect(flipYAnode).toEqual({ x: 127, y: 204 });

    // flipX + rotation=90: dx=-7, dy=30 => rx=-30, ry=-7 => (100+20-30, 200+34-7) = (90, 227)
    const flipXRot90 = getPinWorldPos(
      { id: 'l1', type: 'led', x: 100, y: 200, flipX: true, rotation: 90 },
      'anode',
    );
    expect(flipXRot90).toEqual({ x: 90, y: 227 });

    const validFlip = validateCircuitState({
      components: [{ id: 'l1', type: 'led', x: 10, y: 20, flipX: true, flipY: false }],
      wires: [],
    });
    expect(validFlip.ok).toBe(true);
    if (validFlip.ok) {
      expect(validFlip.state.components[0].flipX).toBe(true);
      expect(validFlip.state.components[0].flipY).toBe(false);
    }

    const badFlip = validateCircuitState({
      components: [{ id: 'l1', type: 'led', x: 10, y: 20, flipX: 'yes' }],
      wires: [],
    });
    expect(badFlip.ok).toBe(false);
  });

  it('generates randomized mechanical button bounce sequences that settle on target state', () => {
    for (const target of [true, false]) {
      const seq = generateButtonBounceSequence(target, () => 0.5);
      expect(seq.length).toBeGreaterThanOrEqual(3);
      expect(seq[0]).toEqual({ delayMs: 0, pressed: target });
      expect(seq[seq.length - 1].pressed).toBe(target);
      for (let i = 1; i < seq.length; i++) {
        expect(seq[i].delayMs).toBeGreaterThan(seq[i - 1].delayMs);
        expect(seq[i].pressed).toBe(!seq[i - 1].pressed);
      }
    }
  });
});

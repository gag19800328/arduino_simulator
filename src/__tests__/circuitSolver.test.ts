import { beforeAll, describe, expect, it } from 'vitest';
import * as Blockly from 'blockly';
import { registerArduinoBlocks } from '../blocks/arduinoBlocks';
import { CIRCUIT_PRESETS } from '../circuit/circuitPresets';
import { solveCircuit } from '../circuit/circuitSolver';
import type { CircuitState } from '../circuit/circuitTypes';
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

    // Clone mutable circuit so our provider reflects pressing the virtual button live
    const circuit: CircuitState = {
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

    // Press the virtual pushbutton -> D2 pulled to GND (0) -> THEN branch turns D13 HIGH -> LED lights up!
    const btn = circuit.components.find((c) => c.id === 'btn_1')!;
    btn.pressed = true;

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
    expect(mid.leds.led_1.brightness).toBeLessThan(0.7);

    const full = solveCircuit(preset, { '9': { pin: '9', mode: 'PWM', value: 255 } }, true);
    expect(full.leds.led_1.brightness).toBeGreaterThan(0.9);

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
});

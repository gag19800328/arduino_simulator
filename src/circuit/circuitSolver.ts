import type { SimPinState } from '../simulator/arduinoSimulator';
import {
  COMPONENT_SPECS,
  type CircuitState,
} from './circuitTypes';

export interface SolvedLedState {
  id: string;
  lit: boolean;
  brightness: number; // 0..1
  currentMa: number;
  overcurrent: boolean;
}

export interface CircuitSolveResult {
  leds: Record<string, SolvedLedState>;
  boardLedLit: boolean;
  boardLedBrightness: number;
  digitalInputs: Record<string, 0 | 1>; // solved digital voltage levels for Arduino pins
  analogInputs: Record<string, number>; // solved 0..1023 analog levels for A0..A5
  netVoltages: Record<string, number>; // key: `${compId}:${pinId}` -> voltage
}

class UnionFind {
  private parent = new Map<string, string>();

  find(x: string): string {
    let curr = x;
    while (true) {
      const p: string | undefined = this.parent.get(curr);
      if (p === undefined) {
        this.parent.set(curr, curr);
        return curr;
      }
      if (p === curr) {
        return curr;
      }
      const gp: string = this.parent.get(p) ?? p;
      this.parent.set(curr, gp);
      curr = gp;
    }
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) {
      this.parent.set(ra, rb);
    }
  }
}

function nodeKey(compId: string, pinId: string): string {
  return `${compId}:${pinId}`;
}

/**
 * Solves electrical connectivity, nodal voltages, LED brightness/overcurrent,
 * and Arduino pin input readings for the current Tinkercad-style circuit.
 */
export function solveCircuit(
  circuit: CircuitState,
  arduinoPins: Record<string, SimPinState>,
  simActive: boolean,
): CircuitSolveResult {
  const uf = new UnionFind();

  // 1. Register every component pin and internal breadboard / button connections
  for (const comp of circuit.components) {
    const spec = COMPONENT_SPECS[comp.type];
    const breadboardGroups = new Map<string, string>();

    for (const pin of spec.pins) {
      const k = nodeKey(comp.id, pin.id);
      uf.find(k);
      if (pin.breadboardGroup) {
        const first = breadboardGroups.get(pin.breadboardGroup);
        if (first) {
          uf.union(first, k);
        } else {
          breadboardGroups.set(pin.breadboardGroup, k);
        }
      }
    }

    if (comp.type === 'button') {
      // Tactile switch: 1a-1b always connected, 2a-2b always connected; pressed bridges 1a-2a
      uf.union(nodeKey(comp.id, '1a'), nodeKey(comp.id, '1b'));
      uf.union(nodeKey(comp.id, '2a'), nodeKey(comp.id, '2b'));
      if (comp.pressed) {
        uf.union(nodeKey(comp.id, '1a'), nodeKey(comp.id, '2a'));
      }
    }
  }

  // 2. Apply user wires
  for (const wire of circuit.wires) {
    uf.union(
      nodeKey(wire.from.componentId, wire.from.pinId),
      nodeKey(wire.to.componentId, wire.to.pinId),
    );
  }

  // 3. Collect strong voltage sources & internal pull-ups from Arduino boards
  const strongVoltage = new Map<string, number>(); // net -> fixed V
  const weakPullups = new Set<string>(); // nets with Arduino INPUT_PULLUP (~30k to 5V)
  const arduinoPinToNet = new Map<string, string>(); // e.g. '2' -> net, 'A0' -> net

  // Normalize LED_BUILTIN <-> pin 13
  const effectivePinState = (pinName: string): SimPinState | undefined => {
    if (pinName === '13') {
      return arduinoPins['13'] ?? arduinoPins.LED_BUILTIN;
    }
    return arduinoPins[pinName];
  };

  for (const comp of circuit.components) {
    if (comp.type !== 'arduino_uno' && comp.type !== 'arduino_nano') continue;
    const spec = COMPONENT_SPECS[comp.type];

    for (const pin of spec.pins) {
      if (!pin.arduinoPin) continue;
      const net = uf.find(nodeKey(comp.id, pin.id));

      if (pin.arduinoPin === 'GND') {
        strongVoltage.set(net, 0);
      } else if (pin.arduinoPin === '5V') {
        strongVoltage.set(net, 5);
      } else if (pin.arduinoPin === '3V3') {
        strongVoltage.set(net, 3.3);
      } else {
        arduinoPinToNet.set(pin.arduinoPin, net);
        const state = effectivePinState(pin.arduinoPin);
        if (simActive && state) {
          if (state.mode === 'OUTPUT') {
            strongVoltage.set(net, state.value > 0 ? 5 : 0);
          } else if (state.mode === 'PWM') {
            strongVoltage.set(net, (Math.max(0, Math.min(255, state.value)) / 255) * 5);
          } else if (state.mode === 'INPUT_PULLUP') {
            weakPullups.add(net);
          }
        } else if (state?.mode === 'INPUT_PULLUP') {
          weakPullups.add(net);
        }
      }
    }
  }

  // 4. Collect resistor edges between nets
  const adj = new Map<string, Array<{ to: string; r: number }>>();
  const addEdge = (a: string, b: string, r: number) => {
    if (a === b) return;
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a)!.push({ to: b, r });
    adj.get(b)!.push({ to: a, r });
  };

  for (const comp of circuit.components) {
    if (comp.type === 'resistor') {
      const n1 = uf.find(nodeKey(comp.id, 't1'));
      const n2 = uf.find(nodeKey(comp.id, 't2'));
      addEdge(n1, n2, Math.max(1, comp.resistance ?? 220));
    }
  }

  // 5. Solve steady-state nodal voltages using conductance relaxation
  const voltage = new Map<string, number>();
  for (const [net, v] of strongVoltage.entries()) {
    voltage.set(net, v);
  }
  for (const net of weakPullups) {
    if (!voltage.has(net)) voltage.set(net, 5);
  }

  const allResNets = new Set<string>([...adj.keys(), ...weakPullups]);
  for (let iter = 0; iter < 32; iter++) {
    for (const net of allResNets) {
      if (strongVoltage.has(net)) continue;
      let sumGV = 0;
      let sumG = 0;
      if (weakPullups.has(net)) {
        const gPull = 1 / 30000;
        sumGV += gPull * 5;
        sumG += gPull;
      }
      for (const edge of adj.get(net) ?? []) {
        const neighborV = voltage.get(edge.to);
        if (neighborV !== undefined) {
          const g = 1 / edge.r;
          sumGV += g * neighborV;
          sumG += g;
        }
      }
      if (sumG > 0) {
        voltage.set(net, sumGV / sumG);
      }
    }
  }

  // Helper: find minimum series resistance from a net to any strong source net
  const findBestSource = (
    startNet: string,
    preferHigh: boolean,
  ): { voltage: number; seriesOhms: number } | null => {
    const dist = new Map<string, number>([[startNet, 0]]);
    const visited = new Set<string>();
    const queue: Array<{ net: string; r: number }> = [{ net: startNet, r: 0 }];
    let best: { voltage: number; seriesOhms: number } | null = null;

    while (queue.length > 0) {
      queue.sort((a, b) => a.r - b.r);
      const curr = queue.shift()!;
      if (visited.has(curr.net)) continue;
      visited.add(curr.net);

      const sv = strongVoltage.get(curr.net);
      if (sv !== undefined) {
        if (preferHigh && sv >= 0.05) {
          if (!best || sv > best.voltage || (sv === best.voltage && curr.r < best.seriesOhms)) {
            best = { voltage: sv, seriesOhms: curr.r };
          }
        } else if (!preferHigh && sv <= 0.4) {
          if (!best || curr.r < best.seriesOhms) {
            best = { voltage: sv, seriesOhms: curr.r };
          }
        }
        // Do not traverse past a strong voltage source
        continue;
      }

      for (const edge of adj.get(curr.net) ?? []) {
        const nextR = curr.r + edge.r;
        if (nextR < (dist.get(edge.to) ?? Number.POSITIVE_INFINITY)) {
          dist.set(edge.to, nextR);
          queue.push({ net: edge.to, r: nextR });
        }
      }
    }
    return best;
  };

  // 6. Solve each LED's lit state, PWM-aware brightness, current, and overcurrent warning
  const leds: Record<string, SolvedLedState> = {};
  for (const comp of circuit.components) {
    if (comp.type !== 'led') continue;
    const anodeNet = uf.find(nodeKey(comp.id, 'anode'));
    const cathodeNet = uf.find(nodeKey(comp.id, 'cathode'));

    if (anodeNet === cathodeNet) {
      leds[comp.id] = { id: comp.id, lit: false, brightness: 0, currentMa: 0, overcurrent: false };
      continue;
    }

    const posSrc = findBestSource(anodeNet, true);
    const gndSrc = findBestSource(cathodeNet, false);

    if (posSrc && gndSrc && posSrc.voltage > gndSrc.voltage + 0.05) {
      const vDiff = posSrc.voltage - gndSrc.voltage;
      const totalR = posSrc.seriesOhms + gndSrc.seriesOhms;
      // For PWM (vDiff = 0.02..5V), allow smooth dimming across entire PWM range;
      // for steady DC, typical LED threshold ~1.5V, while PWM pulses are 5V duty-cycled.
      const pwmDuty = Math.min(1, vDiff / 5.0);
      const currentMa = totalR > 0 ? Math.max(0, ((5.0 - 1.8) / totalR) * 1000 * pwmDuty) : 120 * pwmDuty;
      const rFactor = totalR === 0 ? 1 : Math.min(1, 330 / Math.max(180, totalR));
      const brightness = Math.min(1, Math.max(0.06, pwmDuty * (0.35 + 0.65 * rFactor)));
      const overcurrent = totalR < 50 && vDiff > 2.2;

      leds[comp.id] = {
        id: comp.id,
        lit: brightness > 0.02,
        brightness,
        currentMa: Math.round(currentMa * 10) / 10,
        overcurrent,
      };
    } else {
      leds[comp.id] = { id: comp.id, lit: false, brightness: 0, currentMa: 0, overcurrent: false };
    }
  }

  // 7. Compute Arduino input pin readings from solved circuit voltages
  const digitalInputs: Record<string, 0 | 1> = {};
  const analogInputs: Record<string, number> = {};

  for (const [pinName, net] of arduinoPinToNet.entries()) {
    const v = voltage.get(net);
    if (v !== undefined) {
      digitalInputs[pinName] = v >= 2.5 ? 1 : 0;
      if (pinName.startsWith('A')) {
        analogInputs[pinName] = Math.round(Math.max(0, Math.min(1, v / 5)) * 1023);
      }
    }
  }

  // 8. Board built-in LED (Pin 13 / LED_BUILTIN)
  const d13 = effectivePinState('13');
  const boardLedBrightness =
    simActive && d13
      ? d13.mode === 'PWM'
        ? Math.max(0, Math.min(1, d13.value / 255))
        : d13.value > 0
          ? 1
          : 0
      : 0;

  // Map per-pin voltages for optional inspection
  const netVoltages: Record<string, number> = {};
  for (const comp of circuit.components) {
    const spec = COMPONENT_SPECS[comp.type];
    for (const pin of spec.pins) {
      const k = nodeKey(comp.id, pin.id);
      const v = voltage.get(uf.find(k));
      if (v !== undefined) {
        netVoltages[k] = Math.round(v * 100) / 100;
      }
    }
  }

  return {
    leds,
    boardLedLit: boardLedBrightness > 0.02,
    boardLedBrightness,
    digitalInputs,
    analogInputs,
    netVoltages,
  };
}

import type { SimPinState } from '../simulator/arduinoSimulator';
import {
  COMPONENT_SPECS,
  LED_COLOR_MAP,
  type CircuitState,
  type LedColorName,
} from './circuitTypes';

export interface SolvedLedState {
  id: string;
  lit: boolean;
  brightness: number; // 0..1
  currentMa: number;
  overcurrent: boolean;
}

export type CircuitWarningCode =
  | 'POWER_SHORT'
  | 'OUTPUT_CONTENTION'
  | 'LED_NO_RESISTOR'
  | 'PIN_OVERCURRENT';

export interface CircuitWarning {
  severity: 'error' | 'warning';
  code: CircuitWarningCode;
  message: string;
  componentIds: string[];
}

export interface CircuitSolveResult {
  leds: Record<string, SolvedLedState>;
  boardLedLit: boolean;
  boardLedBrightness: number;
  digitalInputs: Record<string, 0 | 1>; // solved digital voltage levels for Arduino pins
  analogInputs: Record<string, number>; // solved 0..1023 analog levels for A0..A5
  netVoltages: Record<string, number>; // key: `${compId}:${pinId}` -> voltage
  warnings: CircuitWarning[];
}

interface ArduinoPinRef {
  compId: string;
  compName: string;
  pinId: string;
  arduinoPin: string;
  net: string;
}

interface LedTopologyRef {
  id: string;
  color: LedColorName;
  anodeNet: string;
  cathodeNet: string;
}

interface AnalogSensorSourceRef {
  compId: string;
  net: string;
  voltage: number;
  label: string;
}

export interface CircuitTopology {
  nodeToNet: Map<string, string>;
  adj: Map<string, Array<{ to: string; r: number }>>;
  arduinoPins: ArduinoPinRef[];
  leds: LedTopologyRef[];
  analogSources: AnalogSensorSourceRef[];
  allNodeKeys: string[];
}

interface VoltageSource {
  kind: 'dc' | 'pwm';
  voltage: number; // peak voltage (5V for 5V DC / 5V PWM, 3.3V for 3V3, 0V for GND)
  dutyCycle: number; // 0..1 (1 for DC)
  avgVoltage: number; // voltage * dutyCycle
  label: string;
  compId: string;
  arduinoPin?: string;
  isPowerRail?: boolean;
}

const PIN_MAX_CURRENT_MA = 40;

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

const topologyCache = new WeakMap<CircuitState, CircuitTopology>();

/**
 * Builds and caches the electrical netlist topology for a given CircuitState.
 * Unchanged CircuitState references hit the WeakMap cache in O(1) time.
 */
export function buildCircuitTopology(circuit: CircuitState): CircuitTopology {
  const cached = topologyCache.get(circuit);
  if (cached) return cached;

  const uf = new UnionFind();
  const allNodeKeys: string[] = [];

  // 1. Register every component pin and internal breadboard / button connections
  for (const comp of circuit.components) {
    const spec = COMPONENT_SPECS[comp.type];
    if (!spec) continue; // Defensive guard against unknown component types (BUG-05)
    const breadboardGroups = new Map<string, string>();

    for (const pin of spec.pins) {
      const k = nodeKey(comp.id, pin.id);
      allNodeKeys.push(k);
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
      uf.union(nodeKey(comp.id, '1a'), nodeKey(comp.id, '1b'));
      uf.union(nodeKey(comp.id, '2a'), nodeKey(comp.id, '2b'));
      if (comp.pressed) {
        uf.union(nodeKey(comp.id, '1a'), nodeKey(comp.id, '2a'));
      }
    } else if (comp.type === 'joystick' && comp.pressed) {
      uf.union(nodeKey(comp.id, 'SW'), nodeKey(comp.id, 'GND'));
    }
  }

  // 2. Apply user wires (defensively ignore wires referencing missing nodes)
  const knownNodes = new Set(allNodeKeys);
  for (const wire of circuit.wires) {
    const fk = nodeKey(wire.from.componentId, wire.from.pinId);
    const tk = nodeKey(wire.to.componentId, wire.to.pinId);
    if (!knownNodes.has(fk) || !knownNodes.has(tk)) continue;
    uf.union(fk, tk);
  }

  const nodeToNet = new Map<string, string>();
  for (const k of allNodeKeys) {
    nodeToNet.set(k, uf.find(k));
  }

  // 3. Collect resistor edges between net roots
  const adj = new Map<string, Array<{ to: string; r: number }>>();
  const addEdge = (a: string, b: string, r: number) => {
    if (a === b) return;
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a)!.push({ to: b, r });
    adj.get(b)!.push({ to: a, r });
  };

  const arduinoPins: ArduinoPinRef[] = [];
  const leds: LedTopologyRef[] = [];
  const analogSources: AnalogSensorSourceRef[] = [];

  for (const comp of circuit.components) {
    const spec = COMPONENT_SPECS[comp.type];
    if (!spec) continue;

    if (comp.type === 'resistor') {
      const n1 = nodeToNet.get(nodeKey(comp.id, 't1'));
      const n2 = nodeToNet.get(nodeKey(comp.id, 't2'));
      if (n1 && n2) {
        addEdge(n1, n2, Math.max(1, comp.resistance ?? 220));
      }
    } else if (comp.type === 'arduino_uno' || comp.type === 'arduino_nano') {
      for (const pin of spec.pins) {
        if (!pin.arduinoPin) continue;
        const net = nodeToNet.get(nodeKey(comp.id, pin.id));
        if (net) {
          arduinoPins.push({
            compId: comp.id,
            compName: spec.name,
            pinId: pin.id,
            arduinoPin: pin.arduinoPin,
            net,
          });
        }
      }
    } else if (comp.type === 'led') {
      const anodeNet = nodeToNet.get(nodeKey(comp.id, 'anode'));
      const cathodeNet = nodeToNet.get(nodeKey(comp.id, 'cathode'));
      if (anodeNet && cathodeNet) {
        leds.push({
          id: comp.id,
          color: comp.ledColor && Object.prototype.hasOwnProperty.call(LED_COLOR_MAP, comp.ledColor)
            ? comp.ledColor
            : 'red',
          anodeNet,
          cathodeNet,
        });
      }
    } else if (comp.type === 'hall_sensor') {
      const net = nodeToNet.get(nodeKey(comp.id, 'AO'));
      if (net) {
        const raw = Math.max(0, Math.min(1023, comp.hallValue ?? 512));
        analogSources.push({
          compId: comp.id,
          net,
          voltage: (raw / 1023) * 5,
          label: '霍爾 AO',
        });
      }
    } else if (comp.type === 'joystick') {
      const xNet = nodeToNet.get(nodeKey(comp.id, 'VRX'));
      if (xNet) {
        const rawX = Math.max(0, Math.min(1023, comp.joyX ?? 512));
        analogSources.push({
          compId: comp.id,
          net: xNet,
          voltage: (rawX / 1023) * 5,
          label: '搖桿 VRX',
        });
      }
      const yNet = nodeToNet.get(nodeKey(comp.id, 'VRY'));
      if (yNet) {
        const rawY = Math.max(0, Math.min(1023, comp.joyY ?? 512));
        analogSources.push({
          compId: comp.id,
          net: yNet,
          voltage: (rawY / 1023) * 5,
          label: '搖桿 VRY',
        });
      }
    }
  }

  const topology: CircuitTopology = {
    nodeToNet,
    adj,
    arduinoPins,
    leds,
    analogSources,
    allNodeKeys,
  };
  topologyCache.set(circuit, topology);
  return topology;
}

/**
 * Solves voltages, LED DC/PWM currents, short-circuit/contention hazards,
 * and Arduino input pin readings from a precomputed CircuitTopology.
 */
export function solveCircuitFromTopology(
  topology: CircuitTopology,
  arduinoPins: Record<string, SimPinState>,
  simActive: boolean,
): CircuitSolveResult {
  const warnings: CircuitWarning[] = [];
  const netSources = new Map<string, VoltageSource[]>();
  const weakPullups = new Set<string>();
  const arduinoPinToNet = new Map<string, string>();

  const pushSource = (net: string, src: VoltageSource) => {
    const list = netSources.get(net);
    if (list) {
      list.push(src);
    } else {
      netSources.set(net, [src]);
    }
  };

  const effectivePinState = (pinName: string): SimPinState | undefined => {
    if (pinName === '13') {
      return arduinoPins['13'] ?? arduinoPins.LED_BUILTIN;
    }
    return arduinoPins[pinName];
  };

  for (const ref of topology.arduinoPins) {
    if (ref.arduinoPin === 'GND') {
      pushSource(ref.net, {
        kind: 'dc',
        voltage: 0,
        dutyCycle: 1,
        avgVoltage: 0,
        label: 'GND',
        compId: ref.compId,
        isPowerRail: true,
      });
    } else if (ref.arduinoPin === '5V') {
      pushSource(ref.net, {
        kind: 'dc',
        voltage: 5,
        dutyCycle: 1,
        avgVoltage: 5,
        label: '5V',
        compId: ref.compId,
        isPowerRail: true,
      });
    } else if (ref.arduinoPin === '3V3') {
      pushSource(ref.net, {
        kind: 'dc',
        voltage: 3.3,
        dutyCycle: 1,
        avgVoltage: 3.3,
        label: '3.3V',
        compId: ref.compId,
        isPowerRail: true,
      });
    } else {
      arduinoPinToNet.set(ref.arduinoPin, ref.net);
      const state = effectivePinState(ref.arduinoPin);
      if (simActive && state) {
        if (state.mode === 'OUTPUT') {
          const isHigh = state.value > 0;
          pushSource(ref.net, {
            kind: 'dc',
            voltage: isHigh ? 5 : 0,
            dutyCycle: 1,
            avgVoltage: isHigh ? 5 : 0,
            label: `D${ref.arduinoPin} (${isHigh ? 'HIGH' : 'LOW'})`,
            compId: ref.compId,
            arduinoPin: ref.arduinoPin,
          });
        } else if (state.mode === 'PWM') {
          const duty = Math.max(0, Math.min(255, state.value)) / 255;
          pushSource(ref.net, {
            kind: 'pwm',
            voltage: 5,
            dutyCycle: duty,
            avgVoltage: 5 * duty,
            label: `D${ref.arduinoPin} (PWM ${Math.round(duty * 100)}%)`,
            compId: ref.compId,
            arduinoPin: ref.arduinoPin,
          });
        } else if (state.mode === 'INPUT_PULLUP') {
          weakPullups.add(ref.net);
        }
      } else if (state?.mode === 'INPUT_PULLUP') {
        weakPullups.add(ref.net);
      }
    }
  }

  // Detect short circuits & GPIO output contention across all strong sources on the same net
  const strongVoltage = new Map<string, number>();
  for (const [net, sources] of netSources.entries()) {
    const distinctLabels = new Set<string>();
    const uniqueVoltages: VoltageSource[] = [];
    for (const s of sources) {
      if (!distinctLabels.has(s.label)) {
        distinctLabels.add(s.label);
        uniqueVoltages.push(s);
      }
    }

    let hasConflict = false;
    let bothPower = false;
    for (let i = 0; i < uniqueVoltages.length; i++) {
      for (let j = i + 1; j < uniqueVoltages.length; j++) {
        const a = uniqueVoltages[i];
        const b = uniqueVoltages[j];
        if (Math.abs(a.avgVoltage - b.avgVoltage) > 0.25 || (a.kind === 'pwm' && b.kind === 'dc')) {
          hasConflict = true;
          if (a.isPowerRail && b.isPowerRail) {
            bothPower = true;
          }
        }
      }
    }

    if (hasConflict) {
      const compIds = Array.from(new Set(uniqueVoltages.map((s) => s.compId)));
      const labels = uniqueVoltages.map((s) => s.label).join(' ↔ ');
      if (bothPower) {
        warnings.push({
          severity: 'error',
          code: 'POWER_SHORT',
          message: `電源短路警告：${labels} 直接相接，可能損壞開發板！`,
          componentIds: compIds,
        });
      } else {
        warnings.push({
          severity: 'error',
          code: 'OUTPUT_CONTENTION',
          message: `輸出腳位衝突：${labels} 直接相接，請檢查接線避免短路！`,
          componentIds: compIds,
        });
      }
      // On shorted nets involving GND, clamp nodal voltage toward 0V for safety intuition
      const hasGnd = uniqueVoltages.some((s) => s.label === 'GND');
      strongVoltage.set(
        net,
        hasGnd
          ? 0
          : uniqueVoltages.reduce((acc, s) => acc + s.avgVoltage, 0) / uniqueVoltages.length,
      );
    } else {
      strongVoltage.set(net, sources[0].avgVoltage);
    }
  }

  // Steady-state nodal voltage relaxation for non-strong nets
  const voltage = new Map<string, number>();
  for (const [net, v] of strongVoltage.entries()) {
    voltage.set(net, v);
  }
  for (const net of weakPullups) {
    if (!voltage.has(net)) voltage.set(net, 5);
  }
  // Weak analog sensor voltage outputs (only apply when not driven by a strong source / GND)
  for (const src of topology.analogSources) {
    if (!strongVoltage.has(src.net)) {
      voltage.set(src.net, src.voltage);
    }
  }

  const allResNets = new Set<string>([...topology.adj.keys(), ...weakPullups]);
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
      for (const edge of topology.adj.get(net) ?? []) {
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

  // Shortest-resistance path finder returning the actual VoltageSource descriptor
  const findBestSource = (
    startNet: string,
    preferHigh: boolean,
  ): { source: VoltageSource; seriesOhms: number } | null => {
    const dist = new Map<string, number>([[startNet, 0]]);
    const visited = new Set<string>();
    const queue: Array<{ net: string; r: number }> = [{ net: startNet, r: 0 }];
    let best: { source: VoltageSource; seriesOhms: number } | null = null;

    while (queue.length > 0) {
      queue.sort((a, b) => a.r - b.r);
      const curr = queue.shift()!;
      if (visited.has(curr.net)) continue;
      visited.add(curr.net);

      const sourcesOnNet = netSources.get(curr.net);
      if (sourcesOnNet && sourcesOnNet.length > 0) {
        for (const src of sourcesOnNet) {
          const effAvg = src.avgVoltage;
          if (preferHigh && (effAvg >= 0.05 || (src.kind === 'pwm' && src.dutyCycle > 0))) {
            if (
              !best ||
              src.voltage > best.source.voltage ||
              (src.voltage === best.source.voltage && curr.r < best.seriesOhms)
            ) {
              best = { source: src, seriesOhms: curr.r };
            }
          } else if (!preferHigh && effAvg <= 0.4 && src.kind === 'dc') {
            if (!best || curr.r < best.seriesOhms) {
              best = { source: src, seriesOhms: curr.r };
            }
          }
        }
        continue;
      }

      for (const edge of topology.adj.get(curr.net) ?? []) {
        const nextR = curr.r + edge.r;
        if (nextR < (dist.get(edge.to) ?? Number.POSITIVE_INFINITY)) {
          dist.set(edge.to, nextR);
          queue.push({ net: edge.to, r: nextR });
        }
      }
    }
    return best;
  };

  // Physically accurate DC vs PWM + per-color LED forward voltage current solver
  const leds: Record<string, SolvedLedState> = {};
  const gpioCurrentMa = new Map<string, { ma: number; compIds: Set<string> }>();

  for (const led of topology.leds) {
    if (led.anodeNet === led.cathodeNet) {
      leds[led.id] = { id: led.id, lit: false, brightness: 0, currentMa: 0, overcurrent: false };
      continue;
    }

    const posSrc = findBestSource(led.anodeNet, true);
    const gndSrc = findBestSource(led.cathodeNet, false);

    if (posSrc && gndSrc) {
      const vf = LED_COLOR_MAP[led.color]?.vf ?? 1.8;
      const vPeak = posSrc.source.voltage;
      const duty = posSrc.source.kind === 'pwm' ? posSrc.source.dutyCycle : 1;
      const vHeadroom = vPeak - gndSrc.source.voltage - vf;

      if (vHeadroom <= 0 || duty <= 0) {
        leds[led.id] = { id: led.id, lit: false, brightness: 0, currentMa: 0, overcurrent: false };
        continue;
      }

      const totalR = posSrc.seriesOhms + gndSrc.seriesOhms;
      const peakCurrentMa = totalR > 0 ? (vHeadroom / totalR) * 1000 : 120;
      const avgCurrentMa = peakCurrentMa * duty;
      const currentMa = Math.round(avgCurrentMa * 100) / 100;
      const overcurrent = totalR < 50 && vHeadroom > 0.2;
      const brightness = Math.min(1, Math.max(0.06, avgCurrentMa / 15));

      if (overcurrent) {
        warnings.push({
          severity: 'warning',
          code: 'LED_NO_RESISTOR',
          message: `LED（${led.id}）未串聯限流電阻，建議串聯 220Ω～330Ω 電阻避免燒毀！`,
          componentIds: [led.id],
        });
      }

      if (posSrc.source.arduinoPin) {
        const key = posSrc.source.arduinoPin;
        const entry = gpioCurrentMa.get(key) ?? { ma: 0, compIds: new Set<string>() };
        entry.ma += peakCurrentMa;
        entry.compIds.add(posSrc.source.compId);
        entry.compIds.add(led.id);
        gpioCurrentMa.set(key, entry);
      }

      leds[led.id] = {
        id: led.id,
        lit: brightness > 0.02,
        brightness,
        currentMa,
        overcurrent,
      };
    } else {
      leds[led.id] = { id: led.id, lit: false, brightness: 0, currentMa: 0, overcurrent: false };
    }
  }

  for (const [pin, entry] of gpioCurrentMa.entries()) {
    if (entry.ma > PIN_MAX_CURRENT_MA) {
      warnings.push({
        severity: 'warning',
        code: 'PIN_OVERCURRENT',
        message: `腳位 D${pin} 峰值電流約 ${Math.round(entry.ma)} mA，超過 Arduino 建議上限 ${PIN_MAX_CURRENT_MA} mA！`,
        componentIds: Array.from(entry.compIds),
      });
    }
  }

  // Compute Arduino input pin readings from solved circuit voltages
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

  // Board built-in LED (Pin 13 / LED_BUILTIN)
  const d13 = effectivePinState('13');
  const boardLedBrightness =
    simActive && d13
      ? d13.mode === 'PWM'
        ? Math.max(0, Math.min(1, d13.value / 255))
        : d13.value > 0
          ? 1
          : 0
      : 0;

  // Map per-pin voltages for tooltip inspection
  const netVoltages: Record<string, number> = {};
  for (const k of topology.allNodeKeys) {
    const net = topology.nodeToNet.get(k);
    if (!net) continue;
    const v = voltage.get(net);
    if (v !== undefined) {
      netVoltages[k] = Math.round(v * 100) / 100;
    }
  }

  return {
    leds,
    boardLedLit: boardLedBrightness > 0.02,
    boardLedBrightness,
    digitalInputs,
    analogInputs,
    netVoltages,
    warnings,
  };
}

/**
 * Convenience entry point combining cached topology construction and solving.
 */
export function solveCircuit(
  circuit: CircuitState,
  arduinoPins: Record<string, SimPinState>,
  simActive: boolean,
): CircuitSolveResult {
  const topology = buildCircuitTopology(circuit);
  return solveCircuitFromTopology(topology, arduinoPins, simActive);
}

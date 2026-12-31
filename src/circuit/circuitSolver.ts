import type { SimPinState } from '../simulator/arduinoSimulator';
import { getPluggedContacts } from './breadboardPlug';
import {
  getComponentSpec,
  getPotPosition,
  getPotTotalResistance,
  LED_COLOR_MAP,
  type CircuitComponentType,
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

export interface SolvedModuleState {
  id: string;
  type: CircuitComponentType;
  powered: boolean;
  signalConnected: boolean;
  active: boolean;
  issue?: string;
  motorSpeed?: number;
  servoAngle?: number;
  buzzerOn?: boolean;
  connectedPins: Record<string, string | null>;
}

export type CircuitWarningCode =
  | 'POWER_SHORT'
  | 'POWER_REVERSE'
  | 'OUTPUT_CONTENTION'
  | 'LED_NO_RESISTOR'
  | 'PIN_OVERCURRENT';

export interface CircuitWarning {
  severity: 'error' | 'warning';
  code: CircuitWarningCode;
  message: string;
  componentIds: string[];
}

export interface NetSignalInfo {
  dcVoltage: number;
  kind: 'dc' | 'pwm' | 'tone' | 'servo';
  highVoltage: number;
  lowVoltage: number;
  frequencyHz: number;
  dutyCycle: number;
}

export interface CircuitSolverExtraSignals {
  buzzer?: { pin: string; freq: number; active: boolean } | null;
  board5016BBuzzerOn?: boolean;
  board5016BBuzzerFreq?: number;
  servos?: Record<string, number>;
}

export interface CircuitSolveResult {
  leds: Record<string, SolvedLedState>;
  modules: Record<string, SolvedModuleState>;
  boardLedLit: boolean;
  boardLedBrightness: number;
  digitalInputs: Record<string, 0 | 1>; // solved digital voltage levels for Arduino pins
  analogInputs: Record<string, number>; // solved 0..1023 analog levels for A0..A7
  netVoltages: Record<string, number>; // key: `${compId}:${pinId}` -> voltage
  netSignals?: Record<string, NetSignalInfo>; // key: `${compId}:${pinId}` -> periodic/DC signal info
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

interface ModuleTopologyRef {
  id: string;
  type: CircuitComponentType;
  pinNets: Record<string, string>;
  hallValue?: number;
  joyX?: number;
  joyY?: number;
  pressed?: boolean;
}

export interface CircuitTopology {
  nodeToNet: Map<string, string>;
  adj: Map<string, Array<{ to: string; r: number }>>;
  arduinoPins: ArduinoPinRef[];
  leds: LedTopologyRef[];
  analogSources: AnalogSensorSourceRef[];
  modules: ModuleTopologyRef[];
  allNodeKeys: string[];
}

interface PeriodicSignalDesc {
  kind: 'pwm' | 'tone' | 'servo';
  highVoltage: number;
  lowVoltage: number;
  frequencyHz: number;
  dutyCycle: number;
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
  periodic?: PeriodicSignalDesc;
}

const PIN_MAX_CURRENT_MA = 40;

const BOARD_5016B_MODULE_TYPES = new Set<CircuitComponentType>([
  'dc_motor',
  'servo_sg90',
  'ultrasonic_hcsr04',
  'buzzer_low',
  'led_strip8',
  'led_matrix_8x8',
  'oled_ssd1306',
  'hall_sensor',
  'light_bh1750',
  'dht11',
  'joystick',
]);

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

/** analogWrite() carrier frequency on Uno/Nano: Timer0 pins (5, 6) run at twice the rate of the others. */
export function getPwmFrequencyHz(pin: string): number {
  return pin === '5' || pin === '6' ? 980 : 490;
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
    const spec = getComponentSpec(comp);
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

  // Parts plugged into a breadboard touch the holes under their pins
  for (const comp of circuit.components) {
    for (const { pinId, hole } of getPluggedContacts(comp, circuit.components)) {
      uf.union(nodeKey(comp.id, pinId), nodeKey(hole.componentId, hole.pinId));
    }
  }

  const nodeToNet = new Map<string, string>();
  for (const k of allNodeKeys) {
    nodeToNet.set(k, uf.find(k));
  }

  // 3. Collect resistor edges between net roots and module pin topology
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
  const modules: ModuleTopologyRef[] = [];

  for (const comp of circuit.components) {
    const spec = getComponentSpec(comp);
    if (!spec) continue;

    if (comp.type === 'resistor') {
      const n1 = nodeToNet.get(nodeKey(comp.id, 't1'));
      const n2 = nodeToNet.get(nodeKey(comp.id, 't2'));
      if (n1 && n2) {
        addEdge(n1, n2, Math.max(1, comp.resistance ?? 220));
      }
    } else if (comp.type === 'potentiometer') {
      // Track split by the wiper: pin1–wiper = R·pos, wiper–pin3 = R·(1−pos)
      const n1 = nodeToNet.get(nodeKey(comp.id, '1'));
      const nw = nodeToNet.get(nodeKey(comp.id, '2'));
      const n3 = nodeToNet.get(nodeKey(comp.id, '3'));
      const total = getPotTotalResistance(comp);
      const pos = getPotPosition(comp);
      if (n1 && nw) addEdge(n1, nw, Math.max(1, total * pos));
      if (nw && n3) addEdge(nw, n3, Math.max(1, total * (1 - pos)));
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
    } else if (BOARD_5016B_MODULE_TYPES.has(comp.type)) {
      const pinNets: Record<string, string> = {};
      for (const pin of spec.pins) {
        const net = nodeToNet.get(nodeKey(comp.id, pin.id));
        if (net) pinNets[pin.id] = net;
      }
      modules.push({
        id: comp.id,
        type: comp.type,
        pinNets,
        hallValue: comp.hallValue,
        joyX: comp.joyX,
        joyY: comp.joyY,
        pressed: comp.pressed,
      });
    }
  }

  const topology: CircuitTopology = {
    nodeToNet,
    adj,
    arduinoPins,
    leds,
    analogSources,
    modules,
    allNodeKeys,
  };
  topologyCache.set(circuit, topology);
  return topology;
}

/**
 * Solves voltages, LED DC/PWM currents, 5016B module power/signal states,
 * short-circuit/reverse-polarity/contention hazards, and Arduino input pin readings.
 */
export function solveCircuitFromTopology(
  topology: CircuitTopology,
  arduinoPins: Record<string, SimPinState>,
  simActive: boolean,
  extraSignals?: CircuitSolverExtraSignals,
): CircuitSolveResult {
  const warnings: CircuitWarning[] = [];
  const netSources = new Map<string, VoltageSource[]>();
  const netPeriodic = new Map<string, PeriodicSignalDesc>();
  const weakPullups = new Set<string>();
  const arduinoPinToNet = new Map<string, string>();
  const netToArduinoPin = new Map<string, string>();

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
      if (!netToArduinoPin.has(ref.net)) {
        netToArduinoPin.set(ref.net, ref.arduinoPin);
      }
      const state = effectivePinState(ref.arduinoPin);
      const toneMatch =
        simActive &&
        extraSignals?.buzzer?.active &&
        extraSignals.buzzer.pin === ref.arduinoPin;
      const b5016BuzzerMatch =
        simActive &&
        extraSignals?.board5016BBuzzerOn &&
        ref.arduinoPin === '8';
      const servoAngleFromExtra =
        simActive && extraSignals?.servos?.[ref.arduinoPin] !== undefined
          ? extraSignals.servos[ref.arduinoPin]
          : undefined;

      if (simActive && (toneMatch || b5016BuzzerMatch)) {
        const freq = Math.max(
          20,
          toneMatch ? extraSignals!.buzzer!.freq : (extraSignals?.board5016BBuzzerFreq ?? 1000),
        );
        netPeriodic.set(ref.net, {
          kind: 'tone',
          highVoltage: 5,
          lowVoltage: 0,
          frequencyHz: freq,
          dutyCycle: 0.5,
        });
      }

      if (simActive && state) {
        if (state.mode === 'SERVO' || (servoAngleFromExtra !== undefined && !toneMatch && !b5016BuzzerMatch)) {
          const angle = Math.max(0, Math.min(180, state.mode === 'SERVO' ? state.value : servoAngleFromExtra!));
          const duty = (0.5 + (angle / 180) * 2.0) / 20;
          const periodic: PeriodicSignalDesc = {
            kind: 'servo',
            highVoltage: 5,
            lowVoltage: 0,
            frequencyHz: 50,
            dutyCycle: duty,
          };
          netPeriodic.set(ref.net, periodic);
          pushSource(ref.net, {
            kind: 'pwm',
            voltage: 5,
            dutyCycle: duty,
            avgVoltage: 5 * duty,
            label: `D${ref.arduinoPin} (Servo ${Math.round(angle)}°)`,
            compId: ref.compId,
            arduinoPin: ref.arduinoPin,
            periodic,
          });
        } else if (state.mode === 'OUTPUT') {
          const isHigh = state.value > 0;
          pushSource(ref.net, {
            kind: 'dc',
            voltage: isHigh ? 5 : 0,
            dutyCycle: 1,
            avgVoltage: isHigh ? 5 : 0,
            label: `D${ref.arduinoPin} (${isHigh ? 'HIGH' : 'LOW'})`,
            compId: ref.compId,
            arduinoPin: ref.arduinoPin,
            ...(netPeriodic.has(ref.net) ? { periodic: netPeriodic.get(ref.net) } : {}),
          });
        } else if (state.mode === 'PWM') {
          const duty = Math.max(0, Math.min(255, state.value)) / 255;
          const freq = getPwmFrequencyHz(ref.arduinoPin);
          const periodic: PeriodicSignalDesc = {
            kind: 'pwm',
            highVoltage: 5,
            lowVoltage: 0,
            frequencyHz: freq,
            dutyCycle: duty,
          };
          netPeriodic.set(ref.net, periodic);
          pushSource(ref.net, {
            kind: 'pwm',
            voltage: 5,
            dutyCycle: duty,
            avgVoltage: 5 * duty,
            label: `D${ref.arduinoPin} (PWM ${Math.round(duty * 100)}%)`,
            compId: ref.compId,
            arduinoPin: ref.arduinoPin,
            periodic,
          });
        } else if (state.mode === 'INPUT_PULLUP') {
          weakPullups.add(ref.net);
        }
      } else if (simActive && servoAngleFromExtra !== undefined) {
        const angle = Math.max(0, Math.min(180, servoAngleFromExtra));
        const duty = (0.5 + (angle / 180) * 2.0) / 20;
        const periodic: PeriodicSignalDesc = {
          kind: 'servo',
          highVoltage: 5,
          lowVoltage: 0,
          frequencyHz: 50,
          dutyCycle: duty,
        };
        netPeriodic.set(ref.net, periodic);
        pushSource(ref.net, {
          kind: 'pwm',
          voltage: 5,
          dutyCycle: duty,
          avgVoltage: 5 * duty,
          label: `D${ref.arduinoPin} (Servo ${Math.round(angle)}°)`,
          compId: ref.compId,
          arduinoPin: ref.arduinoPin,
          periodic,
        });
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

  // Pass 1: Steady-state nodal voltage relaxation for power rails & resistors (without sensor outputs)
  const voltage = new Map<string, number>();
  for (const [net, v] of strongVoltage.entries()) {
    voltage.set(net, v);
  }
  for (const net of weakPullups) {
    if (!voltage.has(net)) voltage.set(net, 5);
  }

  const allResNets = new Set<string>([...topology.adj.keys(), ...weakPullups]);
  const relaxResistors = (fixedNets: Set<string>) => {
    for (let iter = 0; iter < 32; iter++) {
      for (const net of allResNets) {
        if (strongVoltage.has(net) || fixedNets.has(net)) continue;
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
  };

  relaxResistors(new Set<string>());

  // Evaluate power state for every 5016B module and detect reverse polarity
  const modulePowerMap = new Map<string, { powered: boolean; reversed: boolean }>();
  for (const mod of topology.modules) {
    if (mod.type === 'dc_motor') {
      modulePowerMap.set(mod.id, { powered: true, reversed: false });
      continue;
    }
    const vVcc = mod.pinNets.VCC ? voltage.get(mod.pinNets.VCC) : undefined;
    const vGnd = mod.pinNets.GND ? voltage.get(mod.pinNets.GND) : undefined;
    if (vVcc !== undefined && vGnd !== undefined && vVcc <= 0.5 && vGnd >= 3.0) {
      warnings.push({
        severity: 'error',
        code: 'POWER_REVERSE',
        message: `元件（${mod.id}）電源極性反接（VCC 與 GND 接反）！`,
        componentIds: [mod.id],
      });
      modulePowerMap.set(mod.id, { powered: false, reversed: true });
    } else {
      const powered = vVcc !== undefined && vVcc >= 3.0 && vGnd !== undefined && vGnd <= 0.5;
      modulePowerMap.set(mod.id, { powered, reversed: false });
    }
  }

  // Pass 2: Apply weak analog/digital sensor outputs ONLY when the sensor module is powered
  const sensorDrivenNets = new Set<string>();
  for (const src of topology.analogSources) {
    if (!strongVoltage.has(src.net)) {
      voltage.set(src.net, src.voltage);
      sensorDrivenNets.add(src.net);
    }
  }
  for (const mod of topology.modules) {
    const pwr = modulePowerMap.get(mod.id);
    if (!pwr?.powered) continue;

    if (mod.type === 'hall_sensor') {
      const raw = Math.max(0, Math.min(1023, mod.hallValue ?? 512));
      const aoNet = mod.pinNets.AO;
      if (aoNet && !strongVoltage.has(aoNet)) {
        voltage.set(aoNet, (raw / 1023) * 5);
        sensorDrivenNets.add(aoNet);
      }
      const doNet = mod.pinNets.DO;
      if (doNet && !strongVoltage.has(doNet)) {
        voltage.set(doNet, Math.abs(raw - 512) > 120 ? 0 : 5);
        sensorDrivenNets.add(doNet);
      }
    } else if (mod.type === 'joystick') {
      const vrxNet = mod.pinNets.VRX;
      if (vrxNet && !strongVoltage.has(vrxNet)) {
        const rawX = Math.max(0, Math.min(1023, mod.joyX ?? 512));
        voltage.set(vrxNet, (rawX / 1023) * 5);
        sensorDrivenNets.add(vrxNet);
      }
      const vryNet = mod.pinNets.VRY;
      if (vryNet && !strongVoltage.has(vryNet)) {
        const rawY = Math.max(0, Math.min(1023, mod.joyY ?? 512));
        voltage.set(vryNet, (rawY / 1023) * 5);
        sensorDrivenNets.add(vryNet);
      }
    }
  }
  if (sensorDrivenNets.size > 0) {
    relaxResistors(sensorDrivenNets);
  }

  // Solve electrical behavior for every 5016B module
  const modules: Record<string, SolvedModuleState> = {};
  const pinOn = (net: string | undefined): string | null => (net ? (netToArduinoPin.get(net) ?? null) : null);

  for (const mod of topology.modules) {
    const pwr = modulePowerMap.get(mod.id) ?? { powered: false, reversed: false };
    const powered = pwr.powered;
    const baseIssue = pwr.reversed
      ? '電源極性反接（VCC 與 GND 接反）'
      : !powered
        ? '未接 5V 電源或 GND 接地'
        : undefined;

    switch (mod.type) {
      case 'dc_motor': {
        const inaPin = pinOn(mod.pinNets.INA);
        const inbPin = pinOn(mod.pinNets.INB);
        const vA = mod.pinNets.INA ? voltage.get(mod.pinNets.INA) : undefined;
        const vB = mod.pinNets.INB ? voltage.get(mod.pinNets.INB) : undefined;
        const signalConnected = Boolean(inaPin && inbPin) || (vA !== undefined && vB !== undefined);
        const motorSpeed =
          simActive && vA !== undefined && vB !== undefined
            ? Math.round(Math.max(-255, Math.min(255, ((vB - vA) / 5) * 255)))
            : 0;
        modules[mod.id] = {
          id: mod.id,
          type: mod.type,
          powered: true,
          signalConnected,
          active: signalConnected,
          motorSpeed,
          connectedPins: { INA: inaPin, INB: inbPin },
          issue: signalConnected ? undefined : '請將 INA 接至 D2、INB 接至 D3',
        };
        break;
      }

      case 'servo_sg90': {
        const sigPin = pinOn(mod.pinNets.SIG);
        const signalConnected = sigPin !== null;
        const servoState = sigPin ? effectivePinState(sigPin) : undefined;
        const servoAngle =
          simActive && powered && servoState?.mode === 'SERVO'
            ? Math.max(0, Math.min(180, Math.round(servoState.value)))
            : 90;
        modules[mod.id] = {
          id: mod.id,
          type: mod.type,
          powered,
          signalConnected,
          active: powered && signalConnected,
          servoAngle,
          connectedPins: { SIG: sigPin },
          issue: baseIssue ?? (signalConnected ? undefined : '請將 SIG 接至訊號腳（建議 D6）'),
        };
        break;
      }

      case 'buzzer_low': {
        const ioPin = pinOn(mod.pinNets.IO);
        const vIo = mod.pinNets.IO ? voltage.get(mod.pinNets.IO) : undefined;
        const signalConnected = ioPin !== null || vIo !== undefined;
        const buzzerOn = powered && vIo !== undefined && vIo <= 0.8;
        modules[mod.id] = {
          id: mod.id,
          type: mod.type,
          powered,
          signalConnected,
          active: powered && signalConnected,
          buzzerOn,
          connectedPins: { IO: ioPin },
          issue: baseIssue ?? (signalConnected ? undefined : '請將 I/O 接至控制腳（建議 D8）'),
        };
        break;
      }

      case 'led_strip8': {
        const dinPin = pinOn(mod.pinNets.DIN);
        const signalConnected = dinPin === '4';
        modules[mod.id] = {
          id: mod.id,
          type: mod.type,
          powered,
          signalConnected,
          active: powered && signalConnected,
          connectedPins: { DIN: dinPin },
          issue: baseIssue ?? (signalConnected ? undefined : '請將 DIN 接至 D4'),
        };
        break;
      }

      case 'led_matrix_8x8': {
        const dinPin = pinOn(mod.pinNets.DIN);
        const csPin = pinOn(mod.pinNets.CS);
        const clkPin = pinOn(mod.pinNets.CLK);
        const signalConnected = dinPin === '12' && csPin === '10' && clkPin === '11';
        modules[mod.id] = {
          id: mod.id,
          type: mod.type,
          powered,
          signalConnected,
          active: powered && signalConnected,
          connectedPins: { DIN: dinPin, CS: csPin, CLK: clkPin },
          issue: baseIssue ?? (signalConnected ? undefined : '請將 DIN→D12、CS→D10、CLK→D11'),
        };
        break;
      }

      case 'oled_ssd1306': {
        const sdaPin = pinOn(mod.pinNets.SDA);
        const sclPin = pinOn(mod.pinNets.SCL);
        const signalConnected = sdaPin === 'A4' && sclPin === 'A5';
        modules[mod.id] = {
          id: mod.id,
          type: mod.type,
          powered,
          signalConnected,
          active: powered && signalConnected,
          connectedPins: { SDA: sdaPin, SCL: sclPin },
          issue: baseIssue ?? (signalConnected ? undefined : '請將 SDA→A4、SCL→A5'),
        };
        break;
      }

      case 'ultrasonic_hcsr04': {
        const trigPin = pinOn(mod.pinNets.TRIG);
        const echoPin = pinOn(mod.pinNets.ECHO);
        const signalConnected = trigPin !== null && echoPin !== null;
        modules[mod.id] = {
          id: mod.id,
          type: mod.type,
          powered,
          signalConnected,
          active: powered && signalConnected,
          connectedPins: { TRIG: trigPin, ECHO: echoPin },
          issue: baseIssue ?? (signalConnected ? undefined : '請將 TRIG→A2、ECHO→A3'),
        };
        break;
      }

      case 'dht11': {
        const dataPin = pinOn(mod.pinNets.DATA);
        const signalConnected = dataPin === '5';
        modules[mod.id] = {
          id: mod.id,
          type: mod.type,
          powered,
          signalConnected,
          active: powered && signalConnected,
          connectedPins: { DATA: dataPin },
          issue: baseIssue ?? (signalConnected ? undefined : '請將 DATA 接至 D5'),
        };
        break;
      }

      case 'light_bh1750': {
        const sdaPin = pinOn(mod.pinNets.SDA);
        const sclPin = pinOn(mod.pinNets.SCL);
        const signalConnected = sdaPin === 'A4' && sclPin === 'A5';
        modules[mod.id] = {
          id: mod.id,
          type: mod.type,
          powered,
          signalConnected,
          active: powered && signalConnected,
          connectedPins: { SDA: sdaPin, SCL: sclPin },
          issue: baseIssue ?? (signalConnected ? undefined : '請將 SDA→A4、SCL→A5'),
        };
        break;
      }

      case 'hall_sensor': {
        const aoPin = pinOn(mod.pinNets.AO);
        const doPin = pinOn(mod.pinNets.DO);
        const signalConnected = aoPin !== null || doPin !== null;
        modules[mod.id] = {
          id: mod.id,
          type: mod.type,
          powered,
          signalConnected,
          active: powered && signalConnected,
          connectedPins: { AO: aoPin, DO: doPin },
          issue: baseIssue ?? (signalConnected ? undefined : '請將 AO 接至類比腳（建議 A6）'),
        };
        break;
      }

      case 'joystick': {
        const vrxPin = pinOn(mod.pinNets.VRX);
        const vryPin = pinOn(mod.pinNets.VRY);
        const swPin = pinOn(mod.pinNets.SW);
        const signalConnected = vrxPin !== null || vryPin !== null || swPin !== null;
        const active = powered && vrxPin !== null && vryPin !== null && swPin !== null;
        modules[mod.id] = {
          id: mod.id,
          type: mod.type,
          powered,
          signalConnected,
          active,
          connectedPins: { VRX: vrxPin, VRY: vryPin, SW: swPin },
          issue:
            baseIssue ??
            (active
              ? undefined
              : signalConnected
                ? '部分訊號腳未接（需 VRX→A0、VRY→A1、SW→D7）'
                : '請將 VRX→A0、VRY→A1、SW→D7'),
        };
        break;
      }

      default:
        break;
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

  // Map per-pin voltages and periodic/DC signal descriptors for tooltip & oscilloscope probes
  const netVoltages: Record<string, number> = {};
  const netSignals: Record<string, NetSignalInfo> = {};
  for (const k of topology.allNodeKeys) {
    const net = topology.nodeToNet.get(k);
    if (!net) continue;
    const directPeriodic = netPeriodic.get(net);
    const v = voltage.get(net);
    if (v !== undefined) {
      netVoltages[k] = Math.round(v * 100) / 100;
    }
    if (directPeriodic) {
      const dcV = v !== undefined ? v : directPeriodic.highVoltage * directPeriodic.dutyCycle;
      netSignals[k] = {
        dcVoltage: Math.round(dcV * 1000) / 1000,
        kind: directPeriodic.kind,
        highVoltage: directPeriodic.highVoltage,
        lowVoltage: directPeriodic.lowVoltage,
        frequencyHz: directPeriodic.frequencyHz,
        dutyCycle: directPeriodic.dutyCycle,
      };
    } else if (v !== undefined) {
      let emittedPeriodic = false;
      if (!strongVoltage.has(net) && v > 0.01) {
        const bestSrc = findBestSource(net, true);
        const p = bestSrc?.source.periodic;
        if (p && p.dutyCycle > 0.01) {
          const attHigh = Math.min(p.highVoltage, v / p.dutyCycle);
          netSignals[k] = {
            dcVoltage: Math.round(v * 1000) / 1000,
            kind: p.kind,
            highVoltage: Math.round(attHigh * 1000) / 1000,
            lowVoltage: p.lowVoltage,
            frequencyHz: p.frequencyHz,
            dutyCycle: p.dutyCycle,
          };
          emittedPeriodic = true;
        }
      }
      if (!emittedPeriodic) {
        const rounded = Math.round(v * 1000) / 1000;
        netSignals[k] = {
          dcVoltage: rounded,
          kind: 'dc',
          highVoltage: rounded,
          lowVoltage: rounded,
          frequencyHz: 0,
          dutyCycle: 1,
        };
      }
    }
  }

  return {
    leds,
    modules,
    boardLedLit: boardLedBrightness > 0.02,
    boardLedBrightness,
    digitalInputs,
    analogInputs,
    netVoltages,
    netSignals,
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
  extraSignals?: CircuitSolverExtraSignals,
): CircuitSolveResult {
  const topology = buildCircuitTopology(circuit);
  return solveCircuitFromTopology(topology, arduinoPins, simActive, extraSignals);
}

/** Static wiring advice for students: finds common mistakes without running the simulation. */
import type { PinUsage } from '../generator/arduinoGenerator';
import { findHoleContacts, getPluggedContacts } from './breadboardPlug';
import { buildCircuitTopology } from './circuitSolver';
import { getComponentSpec, type CircuitComponent, type CircuitState } from './circuitTypes';

export interface WiringIssue {
  severity: 'error' | 'warning' | 'info';
  message: string;
  /** Component to select when the user clicks the message. */
  componentId?: string;
}

type Supply = 'GND' | 'VCC' | 'IO';

const pinName = (pin: string) => (/^\d+$/.test(pin) ? `D${pin}` : pin);

export function checkWiring(circuit: CircuitState, usedPins: PinUsage[]): WiringIssue[] {
  // Judge the wiring with every button released, so advice does not flicker while one is held.
  const state = circuit.components.some((c) => c.pressed)
    ? { ...circuit, components: circuit.components.map((c) => (c.pressed ? { ...c, pressed: false } : c)) }
    : circuit;
  const { components } = state;
  const topo = buildCircuitTopology(state);
  const issues: WiringIssue[] = [];
  const net = (comp: CircuitComponent, pinId: string) => topo.nodeToNet.get(`${comp.id}:${pinId}`)!;

  const typeCount = new Map<string, number>();
  const nameOf = new Map<string, string>();
  for (const comp of components) {
    const n = (typeCount.get(comp.type) ?? 0) + 1;
    typeCount.set(comp.type, n);
    nameOf.set(comp.id, `${getComponentSpec(comp).name.replace(/ \(5016B\)$/, '')}${n > 1 ? ` #${n}` : ''}`);
  }

  // Which real parts meet on each net (breadboards only pass current on; probes do not count).
  const partsOnNet = new Map<string, Set<string>>();
  for (const comp of components) {
    if (comp.type === 'breadboard' || comp.type === 'oscilloscope') continue;
    for (const pin of getComponentSpec(comp).pins) {
      const key = net(comp, pin.id);
      if (!partsOnNet.has(key)) partsOnNet.set(key, new Set());
      partsOnNet.get(key)!.add(comp.id);
    }
  }
  const isFree = (comp: CircuitComponent, pinId: string) => partsOnNet.get(net(comp, pinId))!.size < 2;

  const supplyOnNet = new Map<string, Set<Supply>>();
  for (const ref of topo.arduinoPins) {
    const kind: Supply =
      ref.arduinoPin === 'GND' ? 'GND' : ref.arduinoPin === '5V' || ref.arduinoPin === '3V3' ? 'VCC' : 'IO';
    if (!supplyOnNet.has(ref.net)) supplyOnNet.set(ref.net, new Set());
    supplyOnNet.get(ref.net)!.add(kind);
  }

  const buttons = components.filter((c) => c.type === 'button');
  /** Supplies reachable from a net through buttons, optionally resistors, and LEDs in the given direction. */
  const reach = (start: string, resistors: boolean, leds?: 'toCathode' | 'toAnode'): Set<Supply> => {
    const found = new Set<Supply>();
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length > 0) {
      const current = queue.shift()!;
      const supplies = supplyOnNet.get(current);
      if (supplies) {
        supplies.forEach((s) => found.add(s));
        continue;
      }
      const next: string[] = [];
      if (resistors) for (const edge of topo.adj.get(current) ?? []) next.push(edge.to);
      for (const b of buttons) {
        const [a, c] = [net(b, '1a'), net(b, '2a')];
        if (a === current) next.push(c);
        if (c === current) next.push(a);
      }
      for (const led of topo.leds) {
        if (leds === 'toCathode' && led.anodeNet === current) next.push(led.cathodeNet);
        if (leds === 'toAnode' && led.cathodeNet === current) next.push(led.anodeNet);
      }
      for (const n of next) {
        if (!seen.has(n)) {
          seen.add(n);
          queue.push(n);
        }
      }
    }
    return found;
  };

  // 1. Pins the program uses
  const hasArduino = components.some((c) => c.type === 'arduino_uno' || c.type === 'arduino_nano');
  if (!hasArduino && components.some((c) => c.type !== 'breadboard')) {
    issues.push({ severity: 'warning', message: '電路中沒有 Arduino，請從元件庫加入 Uno 或 Nano' });
  }
  if (hasArduino) {
    for (const usage of usedPins) {
      const digital = Number(usage.pin);
      const pin = digital >= 14 && digital <= 19 ? `A${digital - 14}` : usage.pin;
      if (['LED_BUILTIN', '13', '0', '1'].includes(pin)) continue; // on-board LED and USB serial
      const refs = topo.arduinoPins.filter((r) => r.arduinoPin === pin);
      if (refs.length === 0) {
        issues.push({ severity: 'warning', message: `程式使用了 ${pinName(pin)}，但電路中的開發板沒有這個腳位` });
        continue;
      }
      const wired = refs.filter((r) => partsOnNet.get(r.net)!.size > 1);
      if (wired.length === 0) {
        issues.push({
          severity: 'warning',
          message: `程式使用了 ${pinName(pin)}，但這個腳位沒有接線`,
          componentId: refs[0].compId,
        });
      } else if (usage.mode === 'INPUT' && !usage.managedByBoard5016B) {
        for (const ref of wired) {
          const button = buttons.find((b) => net(b, '1a') === ref.net || net(b, '2a') === ref.net);
          const pulled = (topo.adj.get(ref.net) ?? []).some((edge) => {
            const s = reach(edge.to, true);
            return s.has('GND') || s.has('VCC');
          });
          const supplies = supplyOnNet.get(ref.net)!;
          if (button && !pulled && !supplies.has('GND') && !supplies.has('VCC')) {
            issues.push({
              severity: 'warning',
              message: `${pinName(pin)} 的按鈕放開時電位不固定：請把腳位模式改為 INPUT_PULLUP，或加一顆 10 kΩ 電阻接到 GND`,
              componentId: button.id,
            });
          }
        }
      }
    }
  }

  // 2. Each part
  for (const comp of components) {
    if (comp.type === 'breadboard' || comp.type === 'oscilloscope' || comp.type === 'arduino_uno') continue;
    const name = nameOf.get(comp.id)!;
    const add = (severity: WiringIssue['severity'], message: string) =>
      issues.push({ severity, message: `${name}：${message}`, componentId: comp.id });

    if (!comp.plugged && findHoleContacts(comp, components).length > 0) {
      add('info', '放在麵包板上但還沒插入，拖動一下再放開即可插上');
    }

    const shorted = findPinsSharingStrip(comp, components);
    if (shorted) {
      add('error', `${shorted.join('、')} 插在麵包板相通的孔位，等於短路，請旋轉元件或跨過中央溝槽`);
      continue;
    }
    if (comp.type === 'arduino_nano') continue;

    const pins = getComponentSpec(comp).pins;
    if (pins.every((p) => isFree(comp, p.id))) {
      add('info', '還沒接線');
      continue;
    }

    if (comp.type === 'led') {
      const [a, c] = [net(comp, 'anode'), net(comp, 'cathode')];
      if (a === c) {
        add('error', '兩隻腳接在一起，不會發光');
        continue;
      }
      const fromAnode = reach(a, true);
      const fromCathode = reach(c, true);
      const anodeIsLow = fromAnode.has('GND') && !fromAnode.has('VCC') && !fromAnode.has('IO');
      const cathodeIsHigh = fromCathode.has('VCC') && !fromCathode.has('GND');
      if ((anodeIsLow && (fromCathode.has('IO') || cathodeIsHigh)) || (cathodeIsHigh && !fromAnode.has('VCC'))) {
        add('error', '正負極接反了，長腳（+）要朝向腳位或 5V，短腳（−）朝向 GND');
        continue;
      }
      const sink = reach(c, true, 'toCathode');
      const source = reach(a, true, 'toAnode');
      if (!sink.has('GND') && !sink.has('IO')) add('warning', '陰極（− 短腳）沒有接回 GND');
      else if (!source.has('VCC') && !source.has('IO')) add('warning', '陽極（+ 長腳）沒有接到腳位或 5V');
      else if (reach(a, false).size > 0 && reach(c, false).size > 0) {
        add('warning', '沒有串聯限流電阻，請加一顆 220 Ω 電阻');
      }
    } else if (comp.type === 'resistor' || comp.type === 'button') {
      const [p, q] = comp.type === 'resistor' ? ['t1', 't2'] : ['1a', '2a'];
      if (net(comp, p) === net(comp, q)) {
        add('warning', comp.type === 'resistor' ? '兩端接在一起，等於沒有電阻' : '兩側接在一起，等於一直按著');
      } else if (isFree(comp, p) || isFree(comp, q)) {
        add('warning', comp.type === 'resistor' ? '有一端還沒接線' : '有一側還沒接線');
      }
    } else if (comp.type === 'potentiometer') {
      const free = pins.filter((p) => isFree(comp, p.id)).map((p) => p.label);
      if (free.length > 0) add('warning', `${free.join('、')} 還沒接線`);
    } else {
      const has = (id: string) => pins.some((p) => p.id === id);
      const at = (id: string) => supplyOnNet.get(net(comp, id));
      if (has('VCC') && at('VCC')?.has('GND') && at('GND')?.has('VCC')) {
        add('error', 'VCC 與 GND 接反了');
        continue;
      }
      const problems: string[] = [];
      if (has('VCC') && !at('VCC')?.has('VCC')) problems.push('VCC 沒有接到 5V');
      if (has('GND') && !at('GND')?.has('GND')) problems.push('GND 沒有接到 GND');
      const optional = comp.type === 'hall_sensor' ? ['DO'] : [];
      const signals = pins.filter(
        (p) => !['VCC', 'GND', ...optional].includes(p.id) && isFree(comp, p.id),
      );
      if (signals.length > 0) problems.push(`${signals.map((p) => p.id).join('、')} 還沒接線`);
      if (problems.length > 0) add('warning', problems.join('；'));
    }
  }

  const order = { error: 0, warning: 1, info: 2 };
  return issues.sort((a, b) => order[a.severity] - order[b.severity]);
}

/** Pins of one part sitting in holes of the same metal strip, e.g. a module standing along a column. */
function findPinsSharingStrip(comp: CircuitComponent, components: CircuitComponent[]): string[] | null {
  const strips = new Map<string, string[]>();
  const pins = getComponentSpec(comp).pins;
  for (const { pinId, hole } of getPluggedContacts(comp, components)) {
    const board = components.find((c) => c.id === hole.componentId)!;
    const group = getComponentSpec(board).pins.find((p) => p.id === hole.pinId)!.breadboardGroup;
    const pin = pins.find((p) => p.id === pinId)!;
    // Pins already joined inside the part: a button's two left / right legs, a board's GND pins.
    const inner = comp.type === 'button' ? pinId[0] : pin.arduinoPin ?? pinId;
    const list = strips.get(`${board.id}:${group}`) ?? [];
    if (!list.includes(inner)) list.push(inner);
    strips.set(`${board.id}:${group}`, list);
  }
  const shared = [...strips.values()].find((list) => list.length > 1);
  if (!shared) return null;
  if (comp.type === 'arduino_nano') return shared.map(pinName);
  if (comp.type === 'button') return ['左右兩側'];
  return shared.map((id) => pins.find((p) => p.id === id)!.label);
}

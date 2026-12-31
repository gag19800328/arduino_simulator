/** Parts pushed into breadboard holes: which pin touches which hole. */
import {
  getComponentSpec,
  getPinWorldPos,
  snapToBreadboard,
  type CircuitComponent,
  type CircuitComponentType,
  type WireEndpoint,
} from './circuitTypes';

/** The Uno has sockets instead of pins, and oscilloscope probes are clipped on with wires. */
const NOT_PLUGGABLE = new Set<CircuitComponentType>(['breadboard', 'arduino_uno', 'oscilloscope']);

export interface HoleContact {
  pinId: string;
  hole: WireEndpoint;
}

const holeMapCache = new WeakMap<CircuitComponent, Map<string, string>>();

function getHoleMap(board: CircuitComponent): Map<string, string> {
  let map = holeMapCache.get(board);
  if (!map) {
    map = new Map();
    for (const hole of getComponentSpec(board).pins) {
      const p = getPinWorldPos(board, hole.id, hole)!;
      map.set(`${p.x},${p.y}`, hole.id);
    }
    holeMapCache.set(board, map);
  }
  return map;
}

/** Holes exactly under a component's pins, whether or not it has been plugged in. */
export function findHoleContacts(comp: CircuitComponent, components: CircuitComponent[]): HoleContact[] {
  if (NOT_PLUGGABLE.has(comp.type)) return [];
  const boards = components.filter((c) => c.type === 'breadboard');
  if (boards.length === 0) return [];
  const contacts: HoleContact[] = [];
  for (const pin of getComponentSpec(comp).pins) {
    const p = getPinWorldPos(comp, pin.id, pin)!;
    // The board drawn on top wins where boards overlap.
    for (let i = boards.length - 1; i >= 0; i--) {
      const holeId = getHoleMap(boards[i]).get(`${p.x},${p.y}`);
      if (holeId) {
        contacts.push({ pinId: pin.id, hole: { componentId: boards[i].id, pinId: holeId } });
        break;
      }
    }
  }
  return contacts;
}

/** Electrical contacts. Parts saved before plugging existed have no `plugged` flag and stay isolated. */
export function getPluggedContacts(comp: CircuitComponent, components: CircuitComponent[]): HoleContact[] {
  return comp.plugged ? findHoleContacts(comp, components) : [];
}

export function unplug(comp: CircuitComponent): CircuitComponent {
  if (comp.plugged === undefined) return comp;
  const { plugged: _plugged, ...rest } = comp;
  return rest;
}

/** Puts a component down: aligns it with the board below and plugs it in where pins meet holes. */
export function settleOnBreadboard(comp: CircuitComponent, components: CircuitComponent[]): CircuitComponent {
  const placed = { ...unplug(comp), ...snapToBreadboard(comp, components) };
  return findHoleContacts(placed, components).length > 0 ? { ...placed, plugged: true } : placed;
}

/** Components plugged into a board; they travel with it when it is dragged. */
export function getPartsOnBoard(boardId: string, components: CircuitComponent[]): CircuitComponent[] {
  return components.filter((c) =>
    getPluggedContacts(c, components).some((contact) => contact.hole.componentId === boardId),
  );
}

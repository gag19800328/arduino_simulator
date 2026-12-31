/** Undo / redo for the circuit canvas. */
import type { CircuitComponent, CircuitState } from './circuitTypes';

const MAX_STEPS = 100;

/** Values the user operates while the circuit runs (buttons, knobs, sensors); these are not edits. */
const OPERATED_PROPS = [
  'pressed', 'potPosition', 'distanceCm', 'hallValue', 'lux', 'temperature', 'humidity', 'joyX', 'joyY',
] as const satisfies ReadonlyArray<keyof CircuitComponent>;

function designSignature(state: CircuitState): string {
  return JSON.stringify(state, (key, value: unknown) =>
    (OPERATED_PROPS as readonly string[]).includes(key) ? undefined : value,
  );
}

/** Restores an earlier design but leaves buttons, knobs and sensors as they are now. */
export function keepOperatedValues(restored: CircuitState, current: CircuitState): CircuitState {
  const byId = new Map(current.components.map((c) => [c.id, c]));
  return {
    ...restored,
    components: restored.components.map((comp) => {
      const now = byId.get(comp.id);
      if (!now || now.type !== comp.type) return comp;
      const next: Record<string, unknown> = { ...comp };
      for (const key of OPERATED_PROPS) {
        if (now[key] === undefined) delete next[key];
        else next[key] = now[key];
      }
      return next as unknown as CircuitComponent;
    }),
  };
}

interface Entry {
  state: CircuitState;
  signature: string;
}

export class CircuitHistory {
  private past: Entry[] = [];
  private future: Entry[] = [];
  private present: Entry;

  constructor(initial: CircuitState) {
    this.present = { state: initial, signature: designSignature(initial) };
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Records the latest state. With `merge`, it extends the previous step (one drag = one step). */
  record(state: CircuitState, merge: boolean): void {
    if (state === this.present.state) return;
    const next: Entry = { state, signature: designSignature(state) };
    if (next.signature === this.present.signature) {
      this.present = next;
      return;
    }
    if (!merge || this.past.length === 0) {
      this.past.push(this.present);
      if (this.past.length > MAX_STEPS) this.past.shift();
    } else if (this.past[this.past.length - 1].signature === next.signature) {
      this.past.pop(); // dragged back to where it started
    }
    this.present = next;
    this.future = [];
  }

  private step(from: Entry[], to: Entry[]): CircuitState | null {
    const target = from.pop();
    if (!target) return null;
    to.push(this.present);
    const state = keepOperatedValues(target.state, this.present.state);
    this.present = { state, signature: target.signature };
    return state;
  }

  undo(): CircuitState | null {
    return this.step(this.past, this.future);
  }

  redo(): CircuitState | null {
    return this.step(this.future, this.past);
  }
}

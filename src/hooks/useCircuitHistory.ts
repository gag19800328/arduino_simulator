import { useCallback, useEffect, useRef, useState } from 'react';
import { CircuitHistory, keepOperatedValues } from '../circuit/circuitHistory';
import type { CircuitState } from '../circuit/circuitTypes';

/** Updates arriving this close together (a drag in a synced tab, a colour picker) are one step. */
const BURST_MS = 80;
/** The final change of a drag is applied just after the pointer is released. */
const RELEASE_MS = 100;

/**
 * Records every change of the circuit, wherever it comes from, as undo steps.
 * `projectKey` changes when another project is opened, which starts a new history.
 */
export function useCircuitHistory(
  circuit: CircuitState,
  onChangeCircuit: React.Dispatch<React.SetStateAction<CircuitState>>,
  projectKey: number,
) {
  const [, refresh] = useState(0);
  const historyRef = useRef<CircuitHistory | null>(null);
  historyRef.current ??= new CircuitHistory(circuit);
  const projectKeyRef = useRef(projectKey);
  const inputRef = useRef({ id: 0, down: false, at: 0 });
  const lastChangeRef = useRef({ inputId: -1, at: 0 });

  useEffect(() => {
    const begin = (e: Event) => {
      inputRef.current = { id: inputRef.current.id + 1, down: e.type === 'pointerdown', at: performance.now() };
    };
    const end = () => {
      inputRef.current = { ...inputRef.current, down: false, at: performance.now() };
    };
    window.addEventListener('pointerdown', begin, true);
    window.addEventListener('keydown', begin, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    return () => {
      window.removeEventListener('pointerdown', begin, true);
      window.removeEventListener('keydown', begin, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
    };
  }, []);

  useEffect(() => {
    if (projectKeyRef.current !== projectKey) {
      projectKeyRef.current = projectKey;
      historyRef.current = new CircuitHistory(circuit);
      refresh((n) => n + 1);
      return;
    }
    const now = performance.now();
    const input = inputRef.current;
    const last = lastChangeRef.current;
    const merge =
      last.inputId === input.id &&
      (input.down || now - input.at < RELEASE_MS || now - last.at < BURST_MS);
    historyRef.current!.record(circuit, merge);
    lastChangeRef.current = { inputId: input.id, at: now };
    refresh((n) => n + 1);
  }, [circuit, projectKey]);

  const apply = useCallback(
    (state: CircuitState | null) => {
      if (state) onChangeCircuit((prev) => keepOperatedValues(state, prev));
      // The next edit must start a step of its own.
      lastChangeRef.current = { inputId: -1, at: 0 };
    },
    [onChangeCircuit],
  );

  return {
    canUndo: historyRef.current.canUndo,
    canRedo: historyRef.current.canRedo,
    undo: useCallback(() => apply(historyRef.current!.undo()), [apply]),
    redo: useCallback(() => apply(historyRef.current!.redo()), [apply]),
  };
}

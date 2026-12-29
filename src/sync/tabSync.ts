import type { CircuitSolveResult } from '../circuit/circuitSolver';
import type { CircuitState } from '../circuit/circuitTypes';
import type { DeclaredVariableInfo, PinUsage } from '../generator/arduinoGenerator';
import type { SimSpeed } from '../hooks/useArduinoSimulator';
import type { SimSnapshot } from '../simulator/simTypes';
import type { WaveformSample } from '../utils/waveformUtils';

export type StandaloneViewKind = 'circuit' | 'waveform';

export const CHANNEL_NAME = 'arduino-scratch-sync-v1';

export interface TabSyncPayload {
  projectName: string;
  circuit: CircuitState;
  circuitRev: number;
  circuitSenderId: string;
  snapshot: SimSnapshot;
  solved: CircuitSolveResult;
  waveformSamples: WaveformSample[];
  usedPins: PinUsage[];
  variables: DeclaredVariableInfo[];
  speed: SimSpeed;
}

export type TabSyncMessage =
  | { type: 'REQUEST_SYNC'; senderId: string; view: StandaloneViewKind }
  | { type: 'SYNC_STATE'; senderId: string; payload: TabSyncPayload }
  | {
      type: 'CIRCUIT_UPDATE';
      senderId: string;
      circuitRev: number;
      circuit: CircuitState;
    }
  | {
      type: 'SIM_COMMAND';
      senderId: string;
      command: 'run' | 'pause' | 'step' | 'stop' | 'clearWaveform';
    }
  | {
      type: 'SIM_COMMAND';
      senderId: string;
      command: 'setSpeed';
      speed: SimSpeed;
    };

export function createSenderId(): string {
  return `${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

export function getStandaloneViewFromLocation(search?: string): StandaloneViewKind | null {
  const raw =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';
  if (!raw) return null;
  try {
    const params = new URLSearchParams(raw);
    const view = params.get('view');
    if (view === 'circuit' || view === 'waveform') {
      return view;
    }
  } catch {
    // ignore malformed query string
  }
  return null;
}

export function openStandaloneTab(view: StandaloneViewKind): Window | null {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  url.searchParams.set('view', view);
  const targetName =
    view === 'circuit' ? 'arduino_scratch_circuit_tab' : 'arduino_scratch_waveform_tab';
  const win = window.open(url.toString(), targetName);
  win?.focus();
  return win;
}

export function createTabSyncChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    return new BroadcastChannel(CHANNEL_NAME);
  } catch {
    return null;
  }
}

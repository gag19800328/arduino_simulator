import type { CircuitSolveResult } from '../circuit/circuitSolver';
import type { CircuitState } from '../circuit/circuitTypes';
import type { DeclaredVariableInfo, PinUsage } from '../generator/arduinoGenerator';
import type { SimSpeed } from '../hooks/useArduinoSimulator';
import type { SimSnapshot } from '../simulator/simTypes';
import type { PinBlocks, PinLink } from '../utils/pinLinks';
import type { WaveformSample } from '../utils/waveformUtils';

export type StandaloneViewKind = 'circuit' | 'waveform';

export const CHANNEL_NAME = 'arduino-scratch-sync-v1';
export const SYNC_ID_PARAM = 'sync';

const SYNC_ID_RE = /^[a-z0-9_]{4,64}$/;
const SESSION_KEY_SYNC_ID = 'arduino_scratch_sync_id_v1';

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
  pinBlocks: PinBlocks;
  pinLink: PinLink | null;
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
  | { type: 'PIN_LINK'; senderId: string; pins: string[] }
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

export function getSyncIdFromLocation(search?: string): string | null {
  const raw =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';
  if (!raw) return null;
  try {
    const id = new URLSearchParams(raw).get(SYNC_ID_PARAM);
    return id && SYNC_ID_RE.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function openStandaloneTab(view: StandaloneViewKind, syncId: string): Window | null {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  url.searchParams.set('view', view);
  url.searchParams.set(SYNC_ID_PARAM, syncId);
  const win = window.open(url.toString(), `arduino_scratch_${view}_${syncId}`);
  win?.focus();
  return win;
}

export function createTabSyncChannel(syncId: string): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined' || !SYNC_ID_RE.test(syncId)) return null;
  try {
    return new BroadcastChannel(`${CHANNEL_NAME}:${syncId}`);
  } catch {
    return null;
  }
}

type LockManagerLike = {
  request(
    name: string,
    options: { ifAvailable: boolean },
    callback: (lock: unknown) => Promise<void> | undefined,
  ): Promise<unknown>;
};

function getLockManager(): LockManagerLike | null {
  if (typeof navigator === 'undefined') return null;
  const locks = (navigator as Navigator & { locks?: LockManagerLike }).locks;
  return locks && typeof locks.request === 'function' ? locks : null;
}

// Resolves true once the lock is held (until the page unloads), false if another tab holds it.
function tryHoldLock(locks: LockManagerLike, name: string): Promise<boolean> {
  return new Promise((resolve) => {
    locks
      .request(name, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(false);
          return undefined;
        }
        resolve(true);
        return new Promise<void>(() => {});
      })
      .catch(() => resolve(true));
  });
}

function readStoredSyncId(): string | null {
  try {
    const id = sessionStorage.getItem(SESSION_KEY_SYNC_ID);
    return id && SYNC_ID_RE.test(id) ? id : null;
  } catch {
    return null;
  }
}

function storeSyncId(id: string) {
  try {
    sessionStorage.setItem(SESSION_KEY_SYNC_ID, id);
  } catch {
    // ignore storage errors
  }
}

async function claimEditorSyncId(): Promise<string> {
  // sessionStorage keeps the id across reloads so popped-out tabs reconnect, but a duplicated
  // tab copies sessionStorage too — the lock tells the two editors apart.
  let id = readStoredSyncId() ?? createSenderId();
  const locks = getLockManager();
  if (locks) {
    let held = await tryHoldLock(locks, `${CHANNEL_NAME}:editor:${id}`);
    if (!held) {
      // A reload can briefly overlap with the previous document still releasing its lock.
      await new Promise((r) => setTimeout(r, 150));
      held = await tryHoldLock(locks, `${CHANNEL_NAME}:editor:${id}`);
    }
    while (!held) {
      id = createSenderId();
      held = await tryHoldLock(locks, `${CHANNEL_NAME}:editor:${id}`);
    }
  }
  storeSyncId(id);
  return id;
}

let editorSyncIdPromise: Promise<string> | null = null;

/** Sync scope shared by one editor tab and the circuit/waveform tabs it pops out. */
export function getEditorSyncId(): Promise<string> {
  if (!editorSyncIdPromise) editorSyncIdPromise = claimEditorSyncId();
  return editorSyncIdPromise;
}

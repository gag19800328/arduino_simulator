import type { PinBlocks, PinLink } from '../utils/pinLinks';
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CIRCUIT_PRESETS } from '../circuit/circuitPresets';
import { buildCircuitTopology, solveCircuitFromTopology } from '../circuit/circuitSolver';
import type { CircuitState } from '../circuit/circuitTypes';
import { validateCircuitState } from '../circuit/circuitValidator';
import type { DeclaredVariableInfo, PinUsage } from '../generator/arduinoGenerator';
import { createDefaultBoard5016BState, type SimSnapshot } from '../simulator/simTypes';
import {
  createSenderId,
  createTabSyncChannel,
  type StandaloneViewKind,
  type TabSyncMessage,
} from '../sync/tabSync';
import type { WaveformSample } from '../utils/waveformUtils';
import type { CircuitSimControls } from './CircuitWindow';
import { ErrorBoundary } from './ErrorBoundary';
import type { WaveformSimControls } from './WaveformWindow';

const LazyCircuitWindow = React.lazy(() =>
  import('./CircuitWindow').then((m) => ({ default: m.CircuitWindow })),
);
const LazyWaveformWindow = React.lazy(() =>
  import('./WaveformWindow').then((m) => ({ default: m.WaveformWindow })),
);

const STORAGE_KEY_CIRCUIT = 'arduino_scratch_circuit_v1';

function cloneCircuitState(state: CircuitState): CircuitState {
  return {
    components: state.components.map((c) => ({ ...c })),
    wires: state.wires.map((w) => ({
      ...w,
      from: { ...w.from },
      to: { ...w.to },
      ...(w.waypoints ? { waypoints: w.waypoints.map((pt) => ({ ...pt })) } : {}),
    })),
  };
}

function loadInitialCircuitState(): CircuitState {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_CIRCUIT);
    if (saved) {
      const parsed = JSON.parse(saved);
      const checked = validateCircuitState(parsed);
      if (checked.ok) {
        return checked.state;
      }
    }
  } catch {
    // ignore invalid localStorage data
  }
  return cloneCircuitState(CIRCUIT_PRESETS[0].state);
}

const EMPTY_SNAPSHOT: SimSnapshot = {
  phase: 'idle',
  activeBlockId: null,
  activeLines: [],
  stepCount: 0,
  loopIteration: 0,
  virtualMillis: 0,
  variables: {},
  pins: {},
  servos: {},
  buzzer: null,
  board5016B: createDefaultBoard5016BState(),
  serialLines: [],
  statusMessage: '等待與主視窗連線同步…',
  suggestedDelayMs: 0,
};

const UNLINKED_SNAPSHOT: SimSnapshot = {
  ...EMPTY_SNAPSHOT,
  statusMessage: '此分頁未連結任何主視窗，請從主視窗的「在新分頁開啟」重新開啟。',
};

interface StandaloneViewProps {
  view: StandaloneViewKind;
  syncId: string | null;
}

export const StandaloneView: React.FC<StandaloneViewProps> = ({ view, syncId }) => {
  const senderIdRef = useRef<string>(createSenderId());
  const channelRef = useRef<BroadcastChannel | null>(null);
  const circuitRevRef = useRef<number>(0);
  const connectedRef = useRef<boolean>(false);

  const [connected, setConnected] = useState<boolean>(false);
  const [projectName, setProjectName] = useState<string>('未連線專案');
  const [circuit, setCircuit] = useState<CircuitState>(loadInitialCircuitState);
  const circuitRef = useRef<CircuitState>(circuit);
  circuitRef.current = circuit;

  const [snapshot, setSnapshot] = useState<SimSnapshot>(syncId ? EMPTY_SNAPSHOT : UNLINKED_SNAPSHOT);
  const [waveformSamples, setWaveformSamples] = useState<WaveformSample[]>([]);
  const [usedPins, setUsedPins] = useState<PinUsage[]>([]);
  const [pinBlocks, setPinBlocks] = useState<PinBlocks>({});
  const [pinLink, setPinLink] = useState<PinLink | null>(null);
  const [variables, setVariables] = useState<DeclaredVariableInfo[]>([]);

  useEffect(() => {
    document.title =
      view === 'circuit'
        ? '電路模擬器 — Scratch 3 → Arduino C'
        : '波形顯示器 — Scratch 3 → Arduino C';
  }, [view]);

  useEffect(() => {
    if (!syncId) return;
    const channel = createTabSyncChannel(syncId);
    channelRef.current = channel;
    if (!channel) return;

    const sendSyncRequest = () => {
      channel.postMessage({
        type: 'REQUEST_SYNC',
        senderId: senderIdRef.current,
        view,
      } satisfies TabSyncMessage);
    };

    channel.onmessage = (event: MessageEvent<TabSyncMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'SYNC_STATE') {
        connectedRef.current = true;
        setConnected(true);
        const { payload } = msg;
        setProjectName(payload.projectName);
        setSnapshot(payload.snapshot);
        setWaveformSamples(payload.waveformSamples);
        setUsedPins(payload.usedPins);
        setVariables(payload.variables);
        setPinBlocks(payload.pinBlocks);
        setPinLink(payload.pinLink);
        if (
          payload.circuitSenderId !== senderIdRef.current &&
          payload.circuitRev >= circuitRevRef.current
        ) {
          circuitRevRef.current = payload.circuitRev;
          circuitRef.current = payload.circuit;
          setCircuit(payload.circuit);
        }
      }
    };

    sendSyncRequest();
    const retryTimer = window.setInterval(() => {
      if (!connectedRef.current) {
        sendSyncRequest();
      } else {
        window.clearInterval(retryTimer);
      }
    }, 1200);

    return () => {
      window.clearInterval(retryTimer);
      channel.close();
      channelRef.current = null;
    };
  }, [view, syncId]);

  const handleChangeCircuit: React.Dispatch<React.SetStateAction<CircuitState>> = useCallback(
    (action) => {
      const prev = circuitRef.current;
      const next = typeof action === 'function' ? action(prev) : action;
      circuitRef.current = next;
      circuitRevRef.current += 1;
      setCircuit(next);
      channelRef.current?.postMessage({
        type: 'CIRCUIT_UPDATE',
        senderId: senderIdRef.current,
        circuitRev: circuitRevRef.current,
        circuit: next,
      } satisfies TabSyncMessage);
      try {
        localStorage.setItem(STORAGE_KEY_CIRCUIT, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
    },
    [],
  );

  const handlePickPins = useCallback((pins: string[]) => {
    channelRef.current?.postMessage({
      type: 'PIN_LINK',
      senderId: senderIdRef.current,
      pins,
    } satisfies TabSyncMessage);
  }, []);

  const sendCommand = useCallback(
    (command: 'run' | 'pause' | 'step' | 'stop' | 'clearWaveform') => {
      channelRef.current?.postMessage({
        type: 'SIM_COMMAND',
        senderId: senderIdRef.current,
        command,
      } satisfies TabSyncMessage);
    },
    [],
  );

  const solved = useMemo(() => {
    const topo = buildCircuitTopology(circuit);
    const active = snapshot.phase === 'running' || snapshot.phase === 'paused';
    return solveCircuitFromTopology(topo, snapshot.pins, active, {
      buzzer: snapshot.buzzer,
      board5016BBuzzerOn: snapshot.board5016B.buzzerOn,
      board5016BBuzzerFreq: snapshot.board5016B.buzzerFreq,
      servos: snapshot.servos,
    });
  }, [
    circuit,
    snapshot.pins,
    snapshot.phase,
    snapshot.buzzer,
    snapshot.board5016B.buzzerOn,
    snapshot.board5016B.buzzerFreq,
    snapshot.servos,
  ]);

  const circuitSim: CircuitSimControls = useMemo(
    () => ({
      snapshot,
      run: () => sendCommand('run'),
      pause: () => sendCommand('pause'),
      step: () => sendCommand('step'),
      stop: () => sendCommand('stop'),
    }),
    [snapshot, sendCommand],
  );

  const waveformSim: WaveformSimControls = useMemo(
    () => ({
      snapshot,
      waveformSamples,
      run: () => sendCommand('run'),
      pause: () => sendCommand('pause'),
      step: () => sendCommand('step'),
      stop: () => sendCommand('stop'),
      clearWaveform: () => sendCommand('clearWaveform'),
    }),
    [snapshot, waveformSamples, sendCommand],
  );

  return (
    <div className="standalone-shell">
      <Suspense fallback={null}>
        {view === 'circuit' ? (
          <ErrorBoundary
            title="電路模擬分頁"
            onReset={() => handleChangeCircuit(cloneCircuitState(CIRCUIT_PRESETS[0].state))}
          >
            <LazyCircuitWindow
              active
              mode="standalone"
              syncConnected={connected}
              projectName={projectName}
              circuit={circuit}
              onChangeCircuit={handleChangeCircuit}
              simulator={circuitSim}
              solved={solved}
              usedPins={usedPins}
              pinBlocks={pinBlocks}
              pinLink={pinLink}
              onPickPins={handlePickPins}
            />
          </ErrorBoundary>
        ) : (
          <ErrorBoundary title="波形顯示分頁">
            <LazyWaveformWindow
              active
              mode="standalone"
              syncConnected={connected}
              projectName={projectName}
              simulator={waveformSim}
              usedPins={usedPins}
              variables={variables}
            />
          </ErrorBoundary>
        )}
      </Suspense>
    </div>
  );
};

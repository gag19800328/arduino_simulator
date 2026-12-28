import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { DeclaredVariableInfo } from '../generator/arduinoGenerator';
import {
  buildCircuitTopology,
  solveCircuitFromTopology,
  type CircuitSolveResult,
} from '../circuit/circuitSolver';
import type { CircuitState } from '../circuit/circuitTypes';
import {
  ArduinoSimulator,
  createDefaultBoard5016BState,
  type SimPinReadProvider,
  type SimProgram,
  type SimSensorInputs,
  type SimSnapshot,
} from '../simulator/arduinoSimulator';
import { extractWaveformSample, type WaveformSample } from '../utils/waveformUtils';

const MAX_WAVEFORM_SAMPLES = 400;

export type SimSpeed = 'slow' | 'normal' | 'fast';

const SPEED_CONFIG: Record<SimSpeed, { stepMs: number; delayScale: number; maxDelayMs: number }> = {
  slow: { stepMs: 650, delayScale: 1.0, maxDelayMs: 1800 },
  normal: { stepMs: 280, delayScale: 0.6, maxDelayMs: 1000 },
  fast: { stepMs: 75, delayScale: 0.2, maxDelayMs: 350 },
};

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
  statusMessage: '尚未啟動模擬器，點擊「執行」或「單步執行」開始模擬',
  suggestedDelayMs: 0,
};

export function useArduinoSimulator(
  extractProgram: () => SimProgram | null,
  availableVariables: DeclaredVariableInfo[],
  circuitState?: CircuitState,
  circuitStateRef?: MutableRefObject<CircuitState>,
) {
  const simRef = useRef<ArduinoSimulator | null>(null);
  const timerRef = useRef<number | null>(null);
  const runningRef = useRef<boolean>(false);
  const speedRef = useRef<SimSpeed>('normal');

  const [snapshot, setSnapshot] = useState<SimSnapshot>(EMPTY_SNAPSHOT);
  const [waveformSamples, setWaveformSamples] = useState<WaveformSample[]>([]);
  const [speed, setSpeedState] = useState<SimSpeed>('normal');
  const [watchedVarIds, setWatchedVarIds] = useState<string[]>([]);
  const [sensors, setSensors] = useState<SimSensorInputs>({
    digital: {},
    analog: { A0: 512 },
    ultrasonicCm: 25,
  });
  const sensorsRef = useRef(sensors);
  sensorsRef.current = sensors;

  // Keep watched variable IDs pruned to currently existing workspace variables
  useEffect(() => {
    const validIds = new Set(availableVariables.map((v) => v.id));
    setWatchedVarIds((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [availableVariables]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const ensureSimulator = useCallback((): ArduinoSimulator | null => {
    const provider: SimPinReadProvider | undefined = circuitStateRef
      ? {
          readDigital(pin, pins) {
            const topo = buildCircuitTopology(circuitStateRef.current);
            const solved = solveCircuitFromTopology(topo, pins, true);
            return solved.digitalInputs[pin];
          },
          readAnalog(pin, pins) {
            const topo = buildCircuitTopology(circuitStateRef.current);
            const solved = solveCircuitFromTopology(topo, pins, true);
            return solved.analogInputs[pin];
          },
          readUltrasonicCm() {
            const c = circuitStateRef.current.components.find((x) => x.type === 'ultrasonic_hcsr04');
            return c?.distanceCm;
          },
          readHall() {
            const c = circuitStateRef.current.components.find((x) => x.type === 'hall_sensor');
            return c?.hallValue;
          },
          readLightLux() {
            const c = circuitStateRef.current.components.find((x) => x.type === 'light_bh1750');
            return c?.lux;
          },
          readTemperatureC() {
            const c = circuitStateRef.current.components.find((x) => x.type === 'dht11');
            return c?.temperature;
          },
          readHumidity() {
            const c = circuitStateRef.current.components.find((x) => x.type === 'dht11');
            return c?.humidity;
          },
          readJoystickX() {
            const c = circuitStateRef.current.components.find((x) => x.type === 'joystick');
            return c?.joyX;
          },
          readJoystickY() {
            const c = circuitStateRef.current.components.find((x) => x.type === 'joystick');
            return c?.joyY;
          },
          readJoystickPressed() {
            const c = circuitStateRef.current.components.find((x) => x.type === 'joystick');
            return c ? Boolean(c.pressed) : undefined;
          },
        }
      : undefined;

    if (simRef.current && simRef.current.getSnapshot().phase !== 'finished') {
      simRef.current.setPinReadProvider(provider);
      return simRef.current;
    }
    const program = extractProgram();
    if (!program) return null;
    const sim = new ArduinoSimulator(program, sensorsRef.current, provider);
    simRef.current = sim;
    return sim;
  }, [circuitStateRef, extractProgram]);

  const recordSample = useCallback((snap: SimSnapshot) => {
    if (snap.stepCount <= 0) return;
    const sample = extractWaveformSample(snap);
    setWaveformSamples((prev) => {
      const next = [...prev, sample];
      return next.length > MAX_WAVEFORM_SAMPLES ? next.slice(next.length - MAX_WAVEFORM_SAMPLES) : next;
    });
  }, []);

  const clearWaveform = useCallback(() => {
    setWaveformSamples([]);
  }, []);

  const scheduleNextTick = useCallback(
    (delayHintMs: number) => {
      clearTimer();
      if (!runningRef.current) return;
      const cfg = SPEED_CONFIG[speedRef.current];
      const waitMs =
        delayHintMs > 0
          ? Math.min(cfg.maxDelayMs, Math.max(cfg.stepMs, Math.round(delayHintMs * cfg.delayScale)))
          : cfg.stepMs;

      timerRef.current = window.setTimeout(() => {
        if (!runningRef.current || !simRef.current) return;
        const nextSnap = simRef.current.step();
        recordSample(nextSnap);
        if (nextSnap.haltedReason || nextSnap.phase === 'finished') {
          runningRef.current = false;
          clearTimer();
          setSnapshot(nextSnap);
          return;
        }
        const runningSnap = simRef.current.setPhase('running');
        setSnapshot(runningSnap);
        scheduleNextTick(runningSnap.suggestedDelayMs);
      }, waitMs);
    },
    [clearTimer, recordSample],
  );

  const run = useCallback(() => {
    if (runningRef.current) return;
    const sim = ensureSimulator();
    if (!sim) return;

    runningRef.current = true;
    const firstSnap = sim.step();
    recordSample(firstSnap);
    if (firstSnap.haltedReason || firstSnap.phase === 'finished') {
      runningRef.current = false;
      setSnapshot(firstSnap);
      return;
    }
    const runningSnap = sim.setPhase('running');
    setSnapshot(runningSnap);
    scheduleNextTick(runningSnap.suggestedDelayMs);
  }, [ensureSimulator, recordSample, scheduleNextTick]);

  const pause = useCallback(() => {
    runningRef.current = false;
    clearTimer();
    if (simRef.current) {
      setSnapshot(simRef.current.setPhase('paused', '模擬已暫停，可按「單步執行」或「繼續執行」'));
    }
  }, [clearTimer]);

  const step = useCallback(() => {
    runningRef.current = false;
    clearTimer();
    const sim = ensureSimulator();
    if (!sim) return;
    const nextSnap = sim.step();
    recordSample(nextSnap);
    if (nextSnap.haltedReason || nextSnap.phase === 'finished') {
      setSnapshot(nextSnap);
    } else {
      setSnapshot(sim.setPhase('paused'));
    }
  }, [clearTimer, ensureSimulator, recordSample]);

  const stop = useCallback(() => {
    runningRef.current = false;
    clearTimer();
    simRef.current = null;
    setSnapshot(EMPTY_SNAPSHOT);
    setWaveformSamples([]);
  }, [clearTimer]);

  const setSpeed = useCallback((nextSpeed: SimSpeed) => {
    speedRef.current = nextSpeed;
    setSpeedState(nextSpeed);
  }, []);

  const toggleWatchVar = useCallback((varId: string) => {
    setWatchedVarIds((prev) =>
      prev.includes(varId) ? prev.filter((id) => id !== varId) : [...prev, varId],
    );
  }, []);

  const watchAllVars = useCallback(() => {
    setWatchedVarIds(availableVariables.map((v) => v.id));
  }, [availableVariables]);

  const clearWatchedVars = useCallback(() => {
    setWatchedVarIds([]);
  }, []);

  const setDigitalInput = useCallback((pin: string, value: 0 | 1) => {
    setSensors((prev) => ({
      ...prev,
      digital: { ...prev.digital, [pin]: value },
    }));
    simRef.current?.setDigitalInput(pin, value);
  }, []);

  const setAnalogInput = useCallback((pin: string, value: number) => {
    setSensors((prev) => ({
      ...prev,
      analog: { ...prev.analog, [pin]: value },
    }));
    simRef.current?.setAnalogInput(pin, value);
  }, []);

  const setUltrasonicInput = useCallback((cm: number) => {
    setSensors((prev) => ({
      ...prev,
      ultrasonicCm: cm,
    }));
    simRef.current?.setUltrasonicInput(cm);
  }, []);

  // Shared memoized circuit solution using WeakMap-cached topology (Improvement #3)
  const solvedCircuit: CircuitSolveResult = useMemo(() => {
    if (!circuitState) {
      return {
        leds: {},
        boardLedLit: false,
        boardLedBrightness: 0,
        digitalInputs: {},
        analogInputs: {},
        netVoltages: {},
        warnings: [],
      };
    }
    const topo = buildCircuitTopology(circuitState);
    const active = snapshot.phase === 'running' || snapshot.phase === 'paused';
    return solveCircuitFromTopology(topo, snapshot.pins, active);
  }, [circuitState, snapshot.pins, snapshot.phase]);

  // Clean up timer on unmount
  useEffect(() => clearTimer, [clearTimer]);

  return {
    snapshot,
    solvedCircuit,
    waveformSamples,
    clearWaveform,
    speed,
    setSpeed,
    run,
    pause,
    step,
    stop,
    availableVariables,
    watchedVarIds,
    toggleWatchVar,
    watchAllVars,
    clearWatchedVars,
    sensors,
    setDigitalInput,
    setAnalogInput,
    setUltrasonicInput,
  };
}

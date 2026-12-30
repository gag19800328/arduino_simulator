import { describe, expect, it } from 'vitest';
import { solveCircuit, type NetSignalInfo } from '../circuit/circuitSolver';
import {
  SCOPE_DEFAULT_CHANNELS,
  getComponentSpec,
  getPinWorldPos,
  type CircuitState,
} from '../circuit/circuitTypes';
import { validateCircuitState } from '../circuit/circuitValidator';
import {
  DEFAULT_SCOPE_SETTINGS,
  OscilloscopeAcquisition,
  computeAutoSet,
  computeChannelMeasurements,
  createScopeSettings,
  evaluateSignalAt,
  resizeScopeSettings,
  type ScopeSettings,
} from '../circuit/oscilloscopeEngine';

function makeScopeBaseCircuit(): CircuitState {
  return {
    components: [
      { id: 'uno_1', type: 'arduino_uno', x: 20, y: 20 },
      { id: 'res_1', type: 'resistor', x: 340, y: 40, resistance: 220 },
      { id: 'led_1', type: 'led', x: 460, y: 20, ledColor: 'red' },
      { id: 'scope_1', type: 'oscilloscope', x: 560, y: 20 },
    ],
    wires: [
      { id: 'w1', from: { componentId: 'uno_1', pinId: 'D9' }, to: { componentId: 'res_1', pinId: 't1' }, color: '#f97316' },
      { id: 'w2', from: { componentId: 'res_1', pinId: 't2' }, to: { componentId: 'led_1', pinId: 'anode' }, color: '#f97316' },
      { id: 'w3', from: { componentId: 'led_1', pinId: 'cathode' }, to: { componentId: 'uno_1', pinId: 'GND_TOP' }, color: '#0f172a' },
      { id: 'ws1', from: { componentId: 'scope_1', pinId: 'CH1' }, to: { componentId: 'uno_1', pinId: 'D9' }, color: '#facc15' },
      { id: 'ws2', from: { componentId: 'scope_1', pinId: 'CH2' }, to: { componentId: 'led_1', pinId: 'anode' }, color: '#38bdf8' },
      { id: 'wsg', from: { componentId: 'scope_1', pinId: 'GND' }, to: { componentId: 'uno_1', pinId: 'GND_TOP' }, color: '#1e293b' },
    ],
  };
}

describe('oscilloscope & solver netSignals', () => {
  it('propagates PWM 490 Hz (D9) and 980 Hz (D5/D6) and attenuates through resistors without loading', () => {
    const circuit = makeScopeBaseCircuit();
    const circuitWithoutScope: CircuitState = {
      components: circuit.components.filter((c) => c.type !== 'oscilloscope'),
      wires: circuit.wires.filter((w) => !w.id.startsWith('ws')),
    };

    const pins = {
      '9': { pin: '9', mode: 'PWM' as const, value: 128 },
    };

    const withScope = solveCircuit(circuit, pins, true);
    const withoutScope = solveCircuit(circuitWithoutScope, pins, true);

    expect(withScope.warnings).toEqual(withoutScope.warnings);
    expect(withScope.netVoltages['uno_1:D9']).toBe(withoutScope.netVoltages['uno_1:D9']);
    expect(withScope.netVoltages['led_1:anode']).toBe(withoutScope.netVoltages['led_1:anode']);

    const ch1 = withScope.netSignals?.['scope_1:CH1'];
    const ch2 = withScope.netSignals?.['scope_1:CH2'];
    expect(ch1?.kind).toBe('pwm');
    expect(ch1?.frequencyHz).toBe(490);
    expect(ch1?.highVoltage).toBeCloseTo(5, 2);
    expect(ch1?.dutyCycle).toBeCloseTo(128 / 255, 2);

    // Resistor-propagated node retains PWM descriptor with attenuated peak voltage
    expect(ch2?.kind).toBe('pwm');
    expect(ch2?.frequencyHz).toBe(490);
    expect(ch2?.highVoltage ?? 0).toBeLessThanOrEqual(5);
    expect(ch2?.highVoltage ?? 0).toBeGreaterThan(1.5);

    // D5 / D6 should report 980 Hz PWM
    const d5Circuit: CircuitState = {
      components: [
        { id: 'uno_1', type: 'arduino_uno', x: 0, y: 0 },
        { id: 'scope_1', type: 'oscilloscope', x: 350, y: 0 },
      ],
      wires: [
        { id: 'w1', from: { componentId: 'scope_1', pinId: 'CH1' }, to: { componentId: 'uno_1', pinId: 'D5' }, color: '#facc15' },
      ],
    };
    const d5Res = solveCircuit(d5Circuit, { '5': { pin: '5', mode: 'PWM', value: 64 } }, true);
    expect(d5Res.netSignals?.['scope_1:CH1']?.kind).toBe('pwm');
    expect(d5Res.netSignals?.['scope_1:CH1']?.frequencyHz).toBe(980);
  });

  it('reports servo 50 Hz pulse width and tone/buzzer square wave signals', () => {
    const circuit: CircuitState = {
      components: [
        { id: 'uno_1', type: 'arduino_uno', x: 0, y: 0 },
        { id: 'scope_1', type: 'oscilloscope', x: 350, y: 0 },
      ],
      wires: [
        { id: 'w1', from: { componentId: 'scope_1', pinId: 'CH1' }, to: { componentId: 'uno_1', pinId: 'D6' }, color: '#facc15' },
        { id: 'w2', from: { componentId: 'scope_1', pinId: 'CH2' }, to: { componentId: 'uno_1', pinId: 'D8' }, color: '#38bdf8' },
      ],
    };

    const res = solveCircuit(
      circuit,
      {
        '6': { pin: '6', mode: 'OUTPUT', value: 0 },
        '8': { pin: '8', mode: 'OUTPUT', value: 0 },
      },
      true,
      {
        servos: { '6': 90 }, // 1.5 ms / 20 ms = 0.075 duty
        buzzer: { pin: '8', freq: 880, active: true },
      },
    );

    const servoSig = res.netSignals?.['scope_1:CH1'];
    expect(servoSig?.kind).toBe('servo');
    expect(servoSig?.frequencyHz).toBe(50);
    expect(servoSig?.dutyCycle).toBeCloseTo(0.075, 3);

    const toneSig = res.netSignals?.['scope_1:CH2'];
    expect(toneSig?.kind).toBe('tone');
    expect(toneSig?.frequencyHz).toBe(880);
    expect(toneSig?.dutyCycle).toBeCloseTo(0.5, 3);
  });

  it('does not short unrelated nets when CH1/CH2/GND are connected to the same scope', () => {
    const circuit: CircuitState = {
      components: [
        { id: 'uno_1', type: 'arduino_uno', x: 0, y: 0 },
        { id: 'scope_1', type: 'oscilloscope', x: 350, y: 0 },
      ],
      wires: [
        { id: 'w1', from: { componentId: 'scope_1', pinId: 'CH1' }, to: { componentId: 'uno_1', pinId: '5V' }, color: '#facc15' },
        { id: 'w2', from: { componentId: 'scope_1', pinId: 'CH2' }, to: { componentId: 'uno_1', pinId: 'D13' }, color: '#38bdf8' },
        { id: 'w3', from: { componentId: 'scope_1', pinId: 'GND' }, to: { componentId: 'uno_1', pinId: 'GND_TOP' }, color: '#1e293b' },
      ],
    };

    const res = solveCircuit(circuit, { '13': { pin: '13', mode: 'OUTPUT', value: 0 } }, true);
    expect(res.warnings).toHaveLength(0);
    expect(res.netVoltages['scope_1:CH1']).toBeCloseTo(5, 2);
    expect(res.netVoltages['scope_1:CH2']).toBeCloseTo(0, 2);
    expect(res.netVoltages['scope_1:GND']).toBeCloseTo(0, 2);
  });

  it('evaluates DC and periodic signals differentially against GND reference', () => {
    const dc: NetSignalInfo = {
      dcVoltage: 5,
      kind: 'dc',
      highVoltage: 5,
      lowVoltage: 5,
      frequencyHz: 0,
      dutyCycle: 1,
    };
    expect(evaluateSignalAt(dc, 1.5, 10)).toBeCloseTo(3.5, 5);
    expect(evaluateSignalAt(null, 2, 10)).toBe(0);

    const pwm: NetSignalInfo = {
      dcVoltage: 2.5,
      kind: 'pwm',
      highVoltage: 5,
      lowVoltage: 0,
      frequencyHz: 500, // 2 ms period
      dutyCycle: 0.5,
    };
    expect(evaluateSignalAt(pwm, 1, 0.2)).toBeCloseTo(4, 5);
    expect(evaluateSignalAt(pwm, 1, 1.2)).toBeCloseTo(-1, 5);
  });

  it('supports DC/AC/GND coupling, 10x probe attenuation, Auto lock, and Normal hold', () => {
    const acq = new OscilloscopeAcquisition();
    const pwm: NetSignalInfo = {
      dcVoltage: 2.5,
      kind: 'pwm',
      highVoltage: 5,
      lowVoltage: 0,
      frequencyHz: 490,
      dutyCycle: 0.5,
    };
    acq.pushEvent({ tMs: 0, signals: [pwm, null], gndVoltage: 0, gndConnected: true });

    const dcSettings: ScopeSettings = {
      ...DEFAULT_SCOPE_SETTINGS,
      timePerDivMs: 1, // 10 ms span (~5 cycles of 490 Hz)
      running: true,
    };
    const dcFrame = acq.sampleFrame(100, dcSettings, 600);
    expect(dcFrame.status).toBe('TRIG');
    expect(dcFrame.triggered).toBe(true);
    const dcMeas = computeChannelMeasurements(dcFrame.channels[0], dcFrame.totalSpanMs);
    expect(dcMeas.vMax).toBeCloseTo(5, 1);
    expect(dcMeas.vMin).toBeCloseTo(0, 1);
    expect(dcMeas.vpp).toBeCloseTo(5, 1);
    expect(dcMeas.vAvg).toBeCloseTo(2.5, 0);
    expect(dcMeas.vRms).toBeCloseTo(Math.sqrt(12.5), 0);
    expect(dcMeas.frequencyHz).toBeGreaterThan(470);
    expect(dcMeas.frequencyHz).toBeLessThan(510);
    expect(dcMeas.dutyPercent).toBeGreaterThan(45);
    expect(dcMeas.dutyPercent).toBeLessThan(55);

    const ac10xSettings: ScopeSettings = {
      ...dcSettings,
      channels: dcSettings.channels.map((c, i) => (i === 0 ? { ...c, coupling: 'AC', probeAttn: 10 } : c)),
      triggerLevelV: 0,
    };
    const acFrame = acq.sampleFrame(120, ac10xSettings, 600);
    const acMeas = computeChannelMeasurements(acFrame.channels[0], acFrame.totalSpanMs);
    expect(acMeas.vAvg).toBeCloseTo(0, 0);
    expect(acMeas.vpp).toBeCloseTo(50, 0);

    const gndSettings: ScopeSettings = {
      ...dcSettings,
      channels: dcSettings.channels.map((c, i) => (i === 0 ? { ...c, coupling: 'GND' } : c)),
    };
    const gndFrame = acq.sampleFrame(140, gndSettings, 200);
    expect(gndFrame.status).toBe('AUTO');
    expect(Math.max(...gndFrame.channels[0])).toBe(0);
    expect(Math.min(...gndFrame.channels[0])).toBe(0);

    // Normal mode holds WAIT when trigger is unreachable on a fresh acquisition
    const normalAcq = new OscilloscopeAcquisition();
    normalAcq.pushEvent({
      tMs: 0,
      signals: [{ dcVoltage: 0, kind: 'dc', highVoltage: 0, lowVoltage: 0, frequencyHz: 0, dutyCycle: 1 }],
      gndVoltage: 0,
      gndConnected: true,
    });
    const waitFrame = normalAcq.sampleFrame(50, {
      ...dcSettings,
      triggerMode: 'normal',
      triggerLevelV: 2.5,
    });
    expect(waitFrame.status).toBe('WAIT');
    expect(waitFrame.triggered).toBe(false);
  });

  it('captures ultra-short 4-12 ms button bounce pulses in Single trigger mode', () => {
    const acq = new OscilloscopeAcquisition();
    const high: NetSignalInfo = {
      dcVoltage: 5,
      kind: 'dc',
      highVoltage: 5,
      lowVoltage: 5,
      frequencyHz: 0,
      dutyCycle: 1,
    };
    const low: NetSignalInfo = {
      dcVoltage: 0,
      kind: 'dc',
      highVoltage: 0,
      lowVoltage: 0,
      frequencyHz: 0,
      dutyCycle: 1,
    };

    const singleSettings: ScopeSettings = {
      ...DEFAULT_SCOPE_SETTINGS,
      timePerDivMs: 5, // 50 ms span (25 ms pre, 25 ms post)
      horizOffsetDiv: 0,
      triggerSource: 0,
      triggerSlope: 'falling',
      triggerLevelV: 2.5,
      triggerMode: 'single',
      running: true,
    };

    acq.pushEvent({ tMs: 0, signals: [high, null], gndVoltage: 0, gndConnected: true });
    acq.armSingle(100);
    expect(acq.sampleFrame(110, singleSettings).status).toBe('WAIT');

    // Simulate mechanical switch bounce: 5V -> 0V at 120ms, bounce high at 125ms, low at 130ms
    acq.pushEvent({ tMs: 120, signals: [low, null], gndVoltage: 0, gndConnected: true });
    acq.pushEvent({ tMs: 125, signals: [high, null], gndVoltage: 0, gndConnected: true });
    acq.pushEvent({ tMs: 130, signals: [low, null], gndVoltage: 0, gndConnected: true });

    // Before post-trigger window ends (120 + 25 = 145 ms), status is TRIG (capturing)
    const partial = acq.sampleFrame(135, singleSettings, 500);
    expect(partial.status).toBe('TRIG');
    expect(partial.singleCompleted).toBe(false);

    // After post-trigger window completes, Single freezes to STOP and retains the bounce pulse
    const done = acq.sampleFrame(150, singleSettings, 500);
    expect(done.status).toBe('STOP');
    expect(done.singleCompleted).toBe(true);
    expect(done.triggerTimeMs).toBeCloseTo(120, 1);

    // Verify the 125..130 ms bounce high pulse was captured inside the frozen frame
    const hasHighAfterTrigger = Array.from(done.channels[0]).some((v, idx) => {
      const t = done.tStartMs + ((done.tEndMs - done.tStartMs) * idx) / (done.channels[0].length - 1);
      return t >= 125.5 && t <= 129.5 && v > 4;
    });
    expect(hasHighAfterTrigger).toBe(true);

    // Subsequent calls remain frozen at STOP with singleCompleted false
    const held = acq.sampleFrame(250, singleSettings, 500);
    expect(held.status).toBe('STOP');
    expect(held.singleCompleted).toBe(false);
  });

  it('auto-sets timebase, vertical scale, and midpoint trigger for periodic waveforms', () => {
    const pwm: NetSignalInfo = {
      dcVoltage: 2.5,
      kind: 'pwm',
      highVoltage: 5,
      lowVoltage: 0,
      frequencyHz: 490,
      dutyCycle: 0.5,
    };
    const tuned = computeAutoSet(
      { tMs: 100, signals: [pwm, null], gndVoltage: 0, gndConnected: true },
      createScopeSettings(2),
    );
    expect(tuned.triggerSource).toBe(0);
    expect(tuned.triggerLevelV).toBeCloseTo(2.5, 1);
    expect(tuned.timePerDivMs).toBe(1); // ~2.04ms * 0.25 = 0.51ms -> nearest >= scale is 1ms/div
    expect(tuned.channels[0].voltsPerDiv).toBe(2); // 5 / 2.6 = 1.92 -> 2 V/div
    expect(tuned.running).toBe(true);

    // Four lanes of 2 div each: 5 V must fit in 1.6 div -> 5 V/div, and CH3 becomes the trigger
    const tuned4 = computeAutoSet(
      { tMs: 100, signals: [null, null, pwm, null], gndVoltage: 0, gndConnected: true },
      createScopeSettings(4),
    );
    expect(tuned4.triggerSource).toBe(2);
    expect(tuned4.channels[2].voltsPerDiv).toBe(5);
    const offsets = tuned4.channels.map((c) => c.offsetDiv);
    expect(new Set(offsets).size).toBe(4);
  });

  it('validates oscilloscope component and probe wires in validateCircuitState', () => {
    const valid = validateCircuitState(makeScopeBaseCircuit());
    expect(valid.ok).toBe(true);

    const invalidPin = validateCircuitState({
      components: [{ id: 'scope_1', type: 'oscilloscope', x: 10, y: 10 }],
      wires: [
        { id: 'bad', from: { componentId: 'scope_1', pinId: 'CH5' }, to: { componentId: 'scope_1', pinId: 'GND' }, color: '#fff' },
      ],
    });
    expect(invalidPin.ok).toBe(false);
  });

  it('defaults to 4 channels, supports 1..8 channels, and sizes the probe pins to match', () => {
    expect(SCOPE_DEFAULT_CHANNELS).toBe(4);
    expect(DEFAULT_SCOPE_SETTINGS.channels).toHaveLength(4);

    const pinsOf = (scopeChannels?: number) =>
      getComponentSpec({ type: 'oscilloscope', scopeChannels }).pins.map((p) => p.id);
    expect(pinsOf()).toEqual(['CH1', 'CH2', 'CH3', 'CH4', 'GND']);
    expect(pinsOf(1)).toEqual(['CH1', 'GND']);
    expect(pinsOf(8)).toHaveLength(9);
    expect(pinsOf(0)).toEqual(['CH1', 'GND']); // clamped to the 1-channel minimum

    // Probe pins stay on the chassis: the body widens instead of crowding past its edge
    const wide = getComponentSpec({ type: 'oscilloscope', scopeChannels: 8 });
    expect(Math.max(...wide.pins.map((p) => p.x))).toBeLessThan(wide.width);
    expect(getPinWorldPos({ id: 's', type: 'oscilloscope', x: 0, y: 0, scopeChannels: 1 }, 'CH3')).toBeNull();

    const sized = (n: number) =>
      validateCircuitState({
        components: [{ id: 'scope_1', type: 'oscilloscope', x: 0, y: 0, scopeChannels: n }],
        wires: [],
      });
    expect(sized(1).ok).toBe(true);
    expect(sized(8).ok).toBe(true);
    expect(sized(0).ok).toBe(false);
    expect(sized(9).ok).toBe(false);
    expect(sized(2.5).ok).toBe(false);

    // A wire to CH3 is only valid while the scope has at least 3 channels
    const ch3Wire = (n: number) =>
      validateCircuitState({
        components: [
          { id: 'uno_1', type: 'arduino_uno', x: 0, y: 0 },
          { id: 'scope_1', type: 'oscilloscope', x: 350, y: 0, scopeChannels: n },
        ],
        wires: [
          { id: 'w', from: { componentId: 'scope_1', pinId: 'CH3' }, to: { componentId: 'uno_1', pinId: 'D9' }, color: '#fff' },
        ],
      });
    expect(ch3Wire(4).ok).toBe(true);
    expect(ch3Wire(2).ok).toBe(false);
  });

  it('reports signals on CH3/CH4 and samples every channel into the frame', () => {
    const circuit: CircuitState = {
      components: [
        { id: 'uno_1', type: 'arduino_uno', x: 0, y: 0 },
        { id: 'scope_1', type: 'oscilloscope', x: 350, y: 0 },
      ],
      wires: [
        { id: 'w3', from: { componentId: 'scope_1', pinId: 'CH3' }, to: { componentId: 'uno_1', pinId: 'D9' }, color: '#e879f9' },
        { id: 'w4', from: { componentId: 'scope_1', pinId: 'CH4' }, to: { componentId: 'uno_1', pinId: '5V' }, color: '#60a5fa' },
      ],
    };
    const res = solveCircuit(circuit, { '9': { pin: '9', mode: 'PWM', value: 128 } }, true);
    const ch3 = res.netSignals?.['scope_1:CH3'] ?? null;
    const ch4 = res.netSignals?.['scope_1:CH4'] ?? null;
    expect(ch3?.kind).toBe('pwm');
    expect(ch3?.frequencyHz).toBe(490);
    expect(res.netVoltages['scope_1:CH4']).toBeCloseTo(5, 2);

    const acq = new OscilloscopeAcquisition();
    acq.pushEvent({ tMs: 0, signals: [null, null, ch3, ch4], gndVoltage: 0, gndConnected: true });
    const settings: ScopeSettings = { ...createScopeSettings(4), timePerDivMs: 1, triggerSource: 2 };
    const frame = acq.sampleFrame(100, settings, 400);
    expect(frame.channels).toHaveLength(4);
    expect(frame.status).toBe('TRIG');
    expect(computeChannelMeasurements(frame.channels[2], frame.totalSpanMs).vpp).toBeCloseTo(5, 1);
    expect(computeChannelMeasurements(frame.channels[3], frame.totalSpanMs).vAvg).toBeCloseTo(5, 1);
    expect(Math.max(...frame.channels[0])).toBe(0);
  });

  it('resizes scope settings while keeping per-channel choices and in-range sources', () => {
    const four = createScopeSettings(4);
    const tweaked: ScopeSettings = {
      ...four,
      channels: four.channels.map((c, i) => (i === 1 ? { ...c, coupling: 'AC', probeAttn: 10 } : c)),
      triggerSource: 3,
      cursorChannel: 3,
    };

    const two = resizeScopeSettings(tweaked, 2);
    expect(two.channels).toHaveLength(2);
    expect(two.channels[1].coupling).toBe('AC');
    expect(two.channels[1].probeAttn).toBe(10);
    expect(two.triggerSource).toBe(1);
    expect(two.cursorChannel).toBe(1);

    const one = resizeScopeSettings(two, 1);
    expect(one.channels).toHaveLength(1);
    expect(one.triggerSource).toBe(0);

    // Every lane leaves room above its baseline for a 5 V signal at the default scale
    for (const n of [1, 2, 3, 4, 8]) {
      for (const ch of createScopeSettings(n).channels) {
        expect(ch.offsetDiv + 5 / ch.voltsPerDiv).toBeLessThanOrEqual(4);
      }
    }

    const six = resizeScopeSettings(one, 6);
    expect(six.channels).toHaveLength(6);
    expect(six.channels.every((c) => c.enabled)).toBe(true);
    expect(resizeScopeSettings(six, 6)).toBe(six);
  });
});

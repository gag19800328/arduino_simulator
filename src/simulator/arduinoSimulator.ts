import { B5016_ICON_BITMAPS, type B5016IconKey } from '../circuit/board5016BIcons';
import type { VarCType } from '../generator/arduinoGenerator';
import {
  createDefaultBoard5016BState,
  extractSimProgram,
  type SimBlockNode,
  type SimBoard5016BState,
  type SimPinReadProvider,
  type SimPinState,
  type SimProgram,
  type SimSensorInputs,
  type SimSerialEntry,
  type SimSnapshot,
  type SimValue,
  type SimVariableState,
} from './simTypes';

export {
  createDefaultBoard5016BState,
  extractSimProgram,
  type SimBlockNode,
  type SimBoard5016BState,
  type SimPinReadProvider,
  type SimPinState,
  type SimProgram,
  type SimSensorInputs,
  type SimSerialEntry,
  type SimSnapshot,
  type SimValue,
  type SimVariableState,
};

function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const to2 = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

const MAX_CALL_DEPTH = 32;
const MAX_SERIAL_LINES = 500;
const MAX_SYNC_FUNC_STEPS = 2000;

function initialValueForType(cType: VarCType): SimValue {
  if (cType === 'String') return '';
  return 0;
}

function coerceForType(val: SimValue, cType: VarCType): SimValue {
  if (cType === 'String') return String(val);
  const num = typeof val === 'boolean' ? (val ? 1 : 0) : Number(val);
  if (!Number.isFinite(num)) return 0;
  if (cType === 'int') return Math.trunc(num);
  return Math.round(num * 10000) / 10000;
}

function toNumber(val: SimValue): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'boolean') return val ? 1 : 0;
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function toBoolean(val: SimValue): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  const trimmed = val.trim().toLowerCase();
  return trimmed !== '' && trimmed !== '0' && trimmed !== 'false';
}

export interface ExecControl {
  breakLoop: boolean;
  stopProgram: boolean;
  returnFlag?: boolean;
  returnValue?: SimValue;
}

/**
 * Pure client-side step-by-step Arduino / Scratch 3 simulator.
 * Synchronizes active Blockly blockId with generated C code line numbers.
 */
export class ArduinoSimulator {
  private readonly program: SimProgram;
  private generator: Generator<void, void, void> | null = null;
  private phase: SimSnapshot['phase'] = 'idle';
  private activeBlockId: string | null = null;
  private stepCount = 0;
  private loopIteration = 0;
  private virtualMillis = 0;
  private variables: Record<string, SimVariableState> = {};
  private localScopes: Array<Record<string, SimValue>> = [];
  private pins: Record<string, SimPinState> = {};
  private servos: Record<string, number> = {};
  private buzzer: { pin: string; freq: number; active: boolean } | null = null;
  private buzzerOffAtMillis: number | null = null;
  private board5016B: SimBoard5016BState = createDefaultBoard5016BState();
  private serialLines: SimSerialEntry[] = [];
  private nextSerialId = 1;
  private statusMessage = '準備就緒，點擊「執行」或「單步執行」開始模擬';
  private suggestedDelayMs = 0;
  private callDepth = 0;
  private sensors: SimSensorInputs;
  private pinReadProvider?: SimPinReadProvider;
  private haltedReason: string | null = null;

  constructor(
    program: SimProgram,
    initialSensors?: Partial<SimSensorInputs>,
    pinReadProvider?: SimPinReadProvider,
  ) {
    this.program = program;
    this.sensors = {
      digital: { ...(initialSensors?.digital ?? {}) },
      analog: { ...(initialSensors?.analog ?? {}) },
      ultrasonicCm: initialSensors?.ultrasonicCm ?? 25,
      ...(initialSensors?.temperature !== undefined ? { temperature: initialSensors.temperature } : {}),
      ...(initialSensors?.humidity !== undefined ? { humidity: initialSensors.humidity } : {}),
      ...(initialSensors?.lux !== undefined ? { lux: initialSensors.lux } : {}),
      ...(initialSensors?.hall !== undefined ? { hall: initialSensors.hall } : {}),
      ...(initialSensors?.joyX !== undefined ? { joyX: initialSensors.joyX } : {}),
      ...(initialSensors?.joyY !== undefined ? { joyY: initialSensors.joyY } : {}),
      ...(initialSensors?.joyPressed !== undefined ? { joyPressed: initialSensors.joyPressed } : {}),
    };
    this.pinReadProvider = pinReadProvider;
    this.initVariables();
  }

  public setPinReadProvider(provider?: SimPinReadProvider): void {
    this.pinReadProvider = provider;
  }

  private initVariables(): void {
    this.variables = {};
    for (const v of this.program.variables) {
      this.variables[v.id] = {
        id: v.id,
        name: v.name,
        cName: v.cName,
        cType: v.cType,
        value: initialValueForType(v.cType),
        prevValue: null,
        changedAtStep: 0,
      };
    }
  }

  public setDigitalInput(pin: string, value: 0 | 1): void {
    this.sensors.digital[pin] = value;
  }

  public setAnalogInput(pin: string, value: number): void {
    this.sensors.analog[pin] = Math.max(0, Math.min(1023, Math.round(value)));
  }

  public setUltrasonicInput(cm: number): void {
    this.sensors.ultrasonicCm = Math.max(2, Math.min(400, Number(cm) || 25));
  }

  public getSensors(): SimSensorInputs {
    return {
      ...this.sensors,
      digital: { ...this.sensors.digital },
      analog: { ...this.sensors.analog },
      ultrasonicCm: this.sensors.ultrasonicCm,
    };
  }

  public reset(): SimSnapshot {
    this.generator = null;
    this.phase = 'idle';
    this.activeBlockId = null;
    this.stepCount = 0;
    this.loopIteration = 0;
    this.virtualMillis = 0;
    this.localScopes = [];
    this.pins = {};
    this.servos = {};
    this.buzzer = null;
    this.buzzerOffAtMillis = null;
    this.board5016B = createDefaultBoard5016BState();
    this.serialLines = [];
    this.nextSerialId = 1;
    this.statusMessage = '模擬器已重置';
    this.suggestedDelayMs = 0;
    this.callDepth = 0;
    this.haltedReason = null;
    this.initVariables();
    return this.getSnapshot();
  }

  public setPhase(phase: SimSnapshot['phase'], message?: string): SimSnapshot {
    this.phase = phase;
    if (message) this.statusMessage = message;
    return this.getSnapshot();
  }

  public step(): SimSnapshot {
    if (this.phase === 'finished') {
      return this.getSnapshot();
    }

    if (!this.generator) {
      this.generator = this.runProgram();
    }

    this.suggestedDelayMs = 0;
    this.haltedReason = null;
    const res = this.generator.next();
    if (this.haltedReason) {
      this.phase = 'paused';
      this.statusMessage = this.haltedReason;
    } else if (res.done) {
      this.phase = 'finished';
      this.activeBlockId = null;
      this.statusMessage = '程式執行完畢';
    } else if (this.phase === 'idle') {
      this.phase = 'paused';
    }

    return this.getSnapshot();
  }

  public getSnapshot(): SimSnapshot {
    const activeLines = this.activeBlockId
      ? this.program.blockLineMap[this.activeBlockId] ?? []
      : [];

    const varsCopy: Record<string, SimVariableState> = {};
    for (const [k, v] of Object.entries(this.variables)) {
      varsCopy[k] = { ...v };
    }

    const pinsCopy: Record<string, SimPinState> = {};
    for (const [k, v] of Object.entries(this.pins)) {
      pinsCopy[k] = { ...v };
    }

    return {
      phase: this.phase,
      activeBlockId: this.activeBlockId,
      activeLines: [...activeLines],
      stepCount: this.stepCount,
      loopIteration: this.loopIteration,
      virtualMillis: this.virtualMillis,
      variables: varsCopy,
      pins: pinsCopy,
      servos: { ...this.servos },
      buzzer: this.buzzer ? { ...this.buzzer } : null,
      board5016B: {
        ...this.board5016B,
        stripPixels: [...this.board5016B.stripPixels],
        matrixRows: [...this.board5016B.matrixRows],
        oledLines: [...this.board5016B.oledLines],
      },
      serialLines: this.serialLines.map((l) => ({ ...l })),
      statusMessage: this.statusMessage,
      suggestedDelayMs: this.suggestedDelayMs,
      haltedReason: this.haltedReason,
    };
  }

  private appendSerial(text: string, newline: boolean): void {
    const now = Date.now();
    const content = newline ? `${text}\n` : text;
    const parts = content.replace(/\r\n/g, '\n').split('\n');
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i];
      const hasNl = i < parts.length - 1;
      if (i === 0 && this.serialLines.length > 0 && !this.serialLines[this.serialLines.length - 1].complete) {
        const last = this.serialLines[this.serialLines.length - 1];
        last.text += seg;
        last.complete = hasNl;
      } else if (seg.length > 0 || hasNl) {
        this.serialLines.push({
          id: this.nextSerialId++,
          ts: now,
          text: seg,
          complete: hasNl,
        });
      }
    }
    if (this.serialLines.length > MAX_SERIAL_LINES) {
      this.serialLines = this.serialLines.slice(this.serialLines.length - MAX_SERIAL_LINES);
    }
  }

  private getVarValue(varId: string): SimValue {
    for (let i = this.localScopes.length - 1; i >= 0; i--) {
      if (Object.prototype.hasOwnProperty.call(this.localScopes[i], varId)) {
        return this.localScopes[i][varId];
      }
    }
    return this.variables[varId]?.value ?? 0;
  }

  private setVarValue(varId: string, rawVal: SimValue): void {
    for (let i = this.localScopes.length - 1; i >= 0; i--) {
      if (Object.prototype.hasOwnProperty.call(this.localScopes[i], varId)) {
        this.localScopes[i][varId] = rawVal;
        return;
      }
    }
    const existing = this.variables[varId];
    if (!existing) return;
    const nextVal = coerceForType(rawVal, existing.cType);
    existing.prevValue = existing.value;
    existing.value = nextVal;
    existing.changedAtStep = this.stepCount;
  }

  private evalExpr(node: SimBlockNode | null): SimValue {
    if (!node || !node.enabled) return 0;

    switch (node.type) {
      case 'op_number':
      case 'math_number':
        return Number(node.fields.NUM ?? 0) || 0;

      case 'op_text':
      case 'text':
        return String(node.fields.TEXT ?? '');

      case 'op_boolean':
        return String(node.fields.BOOL ?? 'false') === 'true';

      case 'op_arithmetic': {
        const a = toNumber(this.evalExpr(node.inputs.A ?? null));
        const b = toNumber(this.evalExpr(node.inputs.B ?? null));
        switch (node.fields.OP) {
          case '-':
            return a - b;
          case '*':
            return a * b;
          case '/':
            return b === 0 ? 0 : a / b;
          default:
            return a + b;
        }
      }

      case 'op_modulo': {
        const a = Math.trunc(toNumber(this.evalExpr(node.inputs.A ?? null)));
        const b = Math.trunc(toNumber(this.evalExpr(node.inputs.B ?? null)));
        return b === 0 ? 0 : a % b;
      }

      case 'op_random': {
        const from = Math.ceil(toNumber(this.evalExpr(node.inputs.FROM ?? null)));
        const to = Math.floor(toNumber(this.evalExpr(node.inputs.TO ?? null)));
        const lo = Math.min(from, to);
        const hi = Math.max(from, to);
        return Math.floor(Math.random() * (hi - lo + 1)) + lo;
      }

      case 'op_compare': {
        const rawA = this.evalExpr(node.inputs.A ?? null);
        const rawB = this.evalExpr(node.inputs.B ?? null);
        const bothStrings = typeof rawA === 'string' && typeof rawB === 'string';
        const a = bothStrings ? rawA : toNumber(rawA);
        const b = bothStrings ? rawB : toNumber(rawB);
        switch (node.fields.OP) {
          case '!=':
            return a !== b;
          case '>':
            return a > b;
          case '<':
            return a < b;
          case '>=':
            return a >= b;
          case '<=':
            return a <= b;
          default:
            return a === b;
        }
      }

      case 'op_logic': {
        const a = toBoolean(this.evalExpr(node.inputs.A ?? null));
        if (node.fields.OP === '&&') {
          return a && toBoolean(this.evalExpr(node.inputs.B ?? null));
        }
        return a || toBoolean(this.evalExpr(node.inputs.B ?? null));
      }

      case 'op_not':
        return !toBoolean(this.evalExpr(node.inputs.A ?? null));

      case 'op_math_func': {
        const n = toNumber(this.evalExpr(node.inputs.NUM ?? null));
        switch (node.fields.FUNC) {
          case 'round':
            return Math.round(n);
          case 'floor':
            return Math.floor(n);
          case 'ceil':
            return Math.ceil(n);
          case 'sqrt':
            return n < 0 ? 0 : Math.sqrt(n);
          case 'sin':
            return Math.sin((n * Math.PI) / 180);
          case 'cos':
            return Math.cos((n * Math.PI) / 180);
          case 'tan':
            return Math.tan((n * Math.PI) / 180);
          default:
            return Math.abs(n);
        }
      }

      case 'op_join':
        return String(this.evalExpr(node.inputs.A ?? null)) + String(this.evalExpr(node.inputs.B ?? null));

      case 'arduino_digital_read': {
        const pin = String(node.fields.PIN ?? '2');
        if (!this.pins[pin]) {
          this.pins[pin] = { pin, mode: 'INPUT', value: 0 };
        }
        const circuitVal = this.pinReadProvider?.readDigital?.(pin, this.pins);
        if (circuitVal !== undefined) {
          this.pins[pin].value = circuitVal;
          return circuitVal;
        }
        const mode = this.pins[pin]?.mode;
        if (pin in this.sensors.digital) return this.sensors.digital[pin];
        // INPUT_PULLUP defaults to HIGH (1) when unpressed
        return mode === 'INPUT_PULLUP' ? 1 : 0;
      }

      case 'arduino_digital_is_high': {
        const pin = String(node.fields.PIN ?? '2');
        const expected = String(node.fields.STATE ?? 'HIGH') === 'HIGH' ? 1 : 0;
        if (!this.pins[pin]) {
          this.pins[pin] = { pin, mode: 'INPUT', value: 0 };
        }
        const circuitVal = this.pinReadProvider?.readDigital?.(pin, this.pins);
        if (circuitVal !== undefined) {
          this.pins[pin].value = circuitVal;
          return circuitVal === expected;
        }
        const mode = this.pins[pin]?.mode;
        const actual =
          pin in this.sensors.digital
            ? this.sensors.digital[pin]
            : mode === 'INPUT_PULLUP'
              ? 1
              : 0;
        return actual === expected;
      }

      case 'arduino_analog_read': {
        const pin = String(node.fields.PIN ?? 'A0');
        const circuitVal = this.pinReadProvider?.readAnalog?.(pin, this.pins);
        if (circuitVal !== undefined) {
          return circuitVal;
        }
        return this.sensors.analog[pin] ?? 512;
      }

      case 'arduino_millis':
        return this.virtualMillis;

      case 'arduino_ultrasonic_read': {
        const trig = String(node.fields.TRIG ?? '9');
        const echo = String(node.fields.ECHO ?? '10');
        const v = this.pinReadProvider?.readUltrasonicCm?.(trig, echo, this.pins);
        return typeof v === 'number' && Number.isFinite(v) ? v : this.sensors.ultrasonicCm;
      }

      case 'b5016_ultrasonic': {
        const v = this.pinReadProvider?.readUltrasonicCm?.('A2', 'A3', this.pins);
        return typeof v === 'number' && Number.isFinite(v) ? v : this.sensors.ultrasonicCm;
      }

      case 'b5016_dht_read': {
        const metric = String(node.fields.METRIC ?? 'TEMP');
        if (metric === 'HUMI') {
          const v = this.pinReadProvider?.readHumidity?.(this.pins);
          return typeof v === 'number' && Number.isFinite(v) ? v : (this.sensors.humidity ?? 60);
        }
        const v = this.pinReadProvider?.readTemperatureC?.(this.pins);
        return typeof v === 'number' && Number.isFinite(v) ? v : (this.sensors.temperature ?? 25);
      }

      case 'b5016_light_lux': {
        const v = this.pinReadProvider?.readLightLux?.(this.pins);
        return typeof v === 'number' && Number.isFinite(v) ? v : (this.sensors.lux ?? 350);
      }

      case 'b5016_hall_read': {
        const v = this.pinReadProvider?.readHall?.(this.pins);
        const rounded =
          typeof v === 'number' && Number.isFinite(v)
            ? Math.round(v)
            : Math.round(this.sensors.hall ?? this.sensors.analog.A6 ?? 512);
        this.pins.A6 = { pin: 'A6', mode: 'ANALOG_IN', value: rounded };
        return rounded;
      }

      case 'b5016_joystick_axis': {
        const axis = String(node.fields.AXIS ?? 'X');
        const pin = axis === 'Y' ? 'A1' : 'A0';
        const v =
          axis === 'Y'
            ? this.pinReadProvider?.readJoystickY?.(this.pins)
            : this.pinReadProvider?.readJoystickX?.(this.pins);
        const fallback = axis === 'Y' ? (this.sensors.joyY ?? 512) : (this.sensors.joyX ?? 512);
        const rounded =
          typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : Math.round(fallback);
        this.pins[pin] = { pin, mode: 'ANALOG_IN', value: rounded };
        return rounded;
      }

      case 'b5016_joystick_pressed': {
        if (!this.pins['7']) {
          this.pins['7'] = { pin: '7', mode: 'INPUT_PULLUP', value: 1 };
        }
        const provided = this.pinReadProvider?.readJoystickPressed?.(this.pins);
        const pressed = provided !== undefined ? Boolean(provided) : Boolean(this.sensors.joyPressed);
        this.pins['7'] = { pin: '7', mode: 'INPUT_PULLUP', value: pressed ? 0 : 1 };
        return pressed;
      }

      case 'arduino_map': {
        const v = toNumber(this.evalExpr(node.inputs.VALUE ?? null));
        const inMin = toNumber(this.evalExpr(node.inputs.FROM_LOW ?? null));
        const inMax = toNumber(this.evalExpr(node.inputs.FROM_HIGH ?? null));
        const outMin = toNumber(this.evalExpr(node.inputs.TO_LOW ?? null));
        const outMax = toNumber(this.evalExpr(node.inputs.TO_HIGH ?? null));
        if (inMax === inMin) return outMin;
        return Math.trunc(((v - inMin) * (outMax - outMin)) / (inMax - inMin) + outMin);
      }

      case 'arduino_constrain': {
        const v = toNumber(this.evalExpr(node.inputs.VALUE ?? null));
        const lo = toNumber(this.evalExpr(node.inputs.MIN ?? null));
        const hi = toNumber(this.evalExpr(node.inputs.MAX ?? null));
        return Math.min(hi, Math.max(lo, v));
      }

      case 'serial_available':
        return false;

      case 'serial_read_string':
        return '';

      case 'variables_get':
        return this.getVarValue(String(node.fields.VAR ?? ''));

      case 'procedures_callreturn': {
        const name = node.procedureName ?? '';
        const def = this.program.procedures[name];
        if (!def || this.callDepth >= MAX_CALL_DEPTH) return 0;
        const scope: Record<string, SimValue> = {};
        const paramIds = def.paramIds ?? [];
        for (let i = 0; i < paramIds.length; i++) {
          scope[paramIds[i]] = this.evalExpr(node.inputs[`ARG${i}`] ?? null);
        }
        this.callDepth++;
        this.localScopes.push(scope);
        try {
          // Execute function body synchronously when called inside nested expressions/conditions
          const ctrl: ExecControl = { breakLoop: false, stopProgram: false };
          const gen = this.execChain(def.inputs.STACK ?? null, ctrl);
          let guard = 0;
          while (!gen.next().done) {
            guard++;
            if (guard >= MAX_SYNC_FUNC_STEPS) {
              this.haltedReason = `函式「${name}」執行超過 ${MAX_SYNC_FUNC_STEPS} 步（可能發生無窮迴圈），已自動暫停模擬。`;
              this.statusMessage = this.haltedReason;
              return 0;
            }
          }
          if (ctrl.returnFlag) {
            return ctrl.returnValue ?? 0;
          }
          return this.evalExpr(def.inputs.RETURN ?? null);
        } finally {
          this.localScopes.pop();
          this.callDepth--;
        }
      }

      default:
        return 0;
    }
  }

  /**
   * Step-aware expression evaluator that allows stepping INSIDE value-returning procedures
   * with synchronized Scratch + C highlights.
   */
  private *evalExprStepwise(
    node: SimBlockNode | null,
    ctrl: ExecControl,
  ): Generator<void, SimValue, void> {
    if (!node || !node.enabled) return 0;

    if (node.type === 'procedures_callreturn') {
      const name = node.procedureName ?? '';
      const def = this.program.procedures[name];
      if (!def || this.callDepth >= MAX_CALL_DEPTH) {
        if (this.callDepth >= MAX_CALL_DEPTH) {
          this.haltedReason = `函式「${name}」遞迴超過上限 ${MAX_CALL_DEPTH} 層，已自動暫停模擬。`;
          this.statusMessage = this.haltedReason;
        }
        return 0;
      }

      const scope: Record<string, SimValue> = {};
      const paramIds = def.paramIds ?? [];
      for (let i = 0; i < paramIds.length; i++) {
        scope[paramIds[i]] = yield* this.evalExprStepwise(node.inputs[`ARG${i}`] ?? null, ctrl);
      }

      this.markStep(node.id, `進入函式 ${name}()`);
      yield;

      this.callDepth++;
      this.localScopes.push(scope);
      try {
        const innerCtrl: ExecControl = { breakLoop: false, stopProgram: false };
        yield* this.execChain(def.inputs.STACK ?? null, innerCtrl);
        if (innerCtrl.stopProgram) {
          ctrl.stopProgram = true;
        }
        if (innerCtrl.returnFlag) {
          return innerCtrl.returnValue ?? 0;
        }
        return yield* this.evalExprStepwise(def.inputs.RETURN ?? null, ctrl);
      } finally {
        this.localScopes.pop();
        this.callDepth--;
      }
    }

    return this.evalExpr(node);
  }

  private markStep(blockId: string, message: string, delayMs = 0): void {
    this.stepCount++;
    this.activeBlockId = blockId;
    this.statusMessage = message;
    this.suggestedDelayMs = delayMs;
    this.virtualMillis += Math.max(1, delayMs);
    if (this.buzzerOffAtMillis !== null && this.virtualMillis >= this.buzzerOffAtMillis) {
      this.board5016B.buzzerOn = false;
      this.board5016B.buzzerFreq = 0;
      this.buzzer = { pin: '8', freq: 0, active: false };
      this.pins['8'] = { pin: '8', mode: 'OUTPUT', value: 1 };
      this.buzzerOffAtMillis = null;
    }
  }

  private *execChain(
    first: SimBlockNode | null,
    ctrl: ExecControl,
  ): Generator<void, void, void> {
    let curr = first;
    while (curr && !ctrl.breakLoop && !ctrl.stopProgram && !ctrl.returnFlag) {
      if (curr.enabled) {
        yield* this.execStatement(curr, ctrl);
      }
      curr = curr.next;
    }
  }

  private *execStatement(
    node: SimBlockNode,
    ctrl: ExecControl,
  ): Generator<void, void, void> {
    switch (node.type) {
      case 'arduino_comment':
      case 'arduino_multiline_comment':
        // Skip pure comments when stepping
        return;

      case 'control_wait_sec': {
        const sec = Math.max(0, toNumber(this.evalExpr(node.inputs.DURATION ?? null)));
        const ms = Math.round(sec * 1000);
        this.markStep(node.id, `等待 ${sec} 秒（delay(${ms})）`, ms);
        yield;
        return;
      }

      case 'control_wait_ms': {
        const ms = Math.max(0, Math.round(toNumber(this.evalExpr(node.inputs.MS ?? null))));
        this.markStep(node.id, `等待 ${ms} 毫秒（delay(${ms})）`, ms);
        yield;
        return;
      }

      case 'control_forever': {
        const innerCtrl: ExecControl = { breakLoop: false, stopProgram: false };
        while (!innerCtrl.breakLoop && !innerCtrl.stopProgram && !innerCtrl.returnFlag) {
          this.markStep(node.id, '進入重複無限次迴圈');
          yield;
          const beforeSteps = this.stepCount;
          yield* this.execChain(node.inputs.BODY ?? null, innerCtrl);
          if (innerCtrl.stopProgram) {
            ctrl.stopProgram = true;
            return;
          }
          if (innerCtrl.returnFlag) {
            ctrl.returnFlag = true;
            ctrl.returnValue = innerCtrl.returnValue;
            return;
          }
          if (this.stepCount === beforeSteps) {
            yield;
          }
        }
        return;
      }

      case 'control_repeat': {
        const times = Math.max(0, Math.floor(toNumber(this.evalExpr(node.inputs.TIMES ?? null))));
        const innerCtrl: ExecControl = { breakLoop: false, stopProgram: false };
        for (let i = 0; i < times && !innerCtrl.breakLoop && !innerCtrl.stopProgram && !innerCtrl.returnFlag; i++) {
          this.markStep(node.id, `重複迴圈：第 ${i + 1} / ${times} 次`);
          yield;
          yield* this.execChain(node.inputs.BODY ?? null, innerCtrl);
        }
        if (innerCtrl.stopProgram) {
          ctrl.stopProgram = true;
        }
        if (innerCtrl.returnFlag) {
          ctrl.returnFlag = true;
          ctrl.returnValue = innerCtrl.returnValue;
        }
        return;
      }

      case 'control_if': {
        const cond = toBoolean(this.evalExpr(node.inputs.CONDITION ?? null));
        this.markStep(node.id, `判斷條件：${cond ? '成立 (true)' : '不成立 (false)'}`);
        yield;
        if (cond) {
          yield* this.execChain(node.inputs.THEN ?? null, ctrl);
        }
        return;
      }

      case 'control_if_else': {
        const cond = toBoolean(this.evalExpr(node.inputs.CONDITION ?? null));
        this.markStep(node.id, `判斷條件：${cond ? '成立 → 執行「那麼」' : '不成立 → 執行「否則」'}`);
        yield;
        if (cond) {
          yield* this.execChain(node.inputs.THEN ?? null, ctrl);
        } else {
          yield* this.execChain(node.inputs.ELSE ?? null, ctrl);
        }
        return;
      }

      case 'control_wait_until': {
        while (!toBoolean(this.evalExpr(node.inputs.CONDITION ?? null))) {
          this.markStep(node.id, '等待直到條件成立（目前為 false）', 50);
          yield;
        }
        this.markStep(node.id, '條件已成立，繼續執行');
        yield;
        return;
      }

      case 'control_repeat_until': {
        const innerCtrl: ExecControl = { breakLoop: false, stopProgram: false };
        while (!innerCtrl.breakLoop && !innerCtrl.stopProgram && !innerCtrl.returnFlag) {
          const done = toBoolean(this.evalExpr(node.inputs.CONDITION ?? null));
          this.markStep(node.id, `重複直到條件：${done ? '已成立，結束迴圈' : '尚未成立，繼續執行'}`);
          yield;
          if (done) break;
          yield* this.execChain(node.inputs.BODY ?? null, innerCtrl);
        }
        if (innerCtrl.stopProgram) {
          ctrl.stopProgram = true;
        }
        if (innerCtrl.returnFlag) {
          ctrl.returnFlag = true;
          ctrl.returnValue = innerCtrl.returnValue;
        }
        return;
      }

      case 'control_while': {
        const innerCtrl: ExecControl = { breakLoop: false, stopProgram: false };
        while (!innerCtrl.breakLoop && !innerCtrl.stopProgram && !innerCtrl.returnFlag) {
          const cond = toBoolean(this.evalExpr(node.inputs.CONDITION ?? null));
          this.markStep(node.id, `while 條件：${cond ? 'true，執行迴圈' : 'false，結束迴圈'}`);
          yield;
          if (!cond) break;
          yield* this.execChain(node.inputs.BODY ?? null, innerCtrl);
        }
        if (innerCtrl.stopProgram) {
          ctrl.stopProgram = true;
        }
        if (innerCtrl.returnFlag) {
          ctrl.returnFlag = true;
          ctrl.returnValue = innerCtrl.returnValue;
        }
        return;
      }

      case 'control_break': {
        ctrl.breakLoop = true;
        this.markStep(node.id, '跳出目前迴圈 / 結束本次執行');
        yield;
        return;
      }

      case 'control_stop': {
        ctrl.stopProgram = true;
        this.markStep(node.id, '停止執行程式');
        yield;
        return;
      }

      case 'arduino_builtin_led': {
        const high = String(node.fields.STATE ?? 'HIGH') === 'HIGH';
        this.pins.LED_BUILTIN = { pin: 'LED_BUILTIN', mode: 'OUTPUT', value: high ? 1 : 0 };
        this.markStep(node.id, `內建 LED → ${high ? 'HIGH (亮起)' : 'LOW (熄滅)'}`);
        yield;
        return;
      }

      case 'arduino_pin_mode': {
        const pin = String(node.fields.PIN ?? '13');
        const mode = String(node.fields.MODE ?? 'OUTPUT');
        const existingVal = this.pins[pin]?.value ?? (mode === 'INPUT_PULLUP' ? 1 : 0);
        this.pins[pin] = { pin, mode, value: existingVal };
        this.markStep(node.id, `設定腳位 ${pin} 模式為 ${mode}`);
        yield;
        return;
      }

      case 'arduino_digital_write': {
        const pin = String(node.fields.PIN ?? '13');
        const high = String(node.fields.STATE ?? 'HIGH') === 'HIGH';
        this.pins[pin] = { pin, mode: 'OUTPUT', value: high ? 1 : 0 };
        this.markStep(node.id, `數位腳位 ${pin} → ${high ? 'HIGH' : 'LOW'}`);
        yield;
        return;
      }

      case 'arduino_analog_write': {
        const pin = String(node.fields.PIN ?? '9');
        const val = Math.max(
          0,
          Math.min(255, Math.round(toNumber(yield* this.evalExprStepwise(node.inputs.VALUE ?? null, ctrl)))),
        );
        this.pins[pin] = { pin, mode: 'PWM', value: val };
        this.markStep(node.id, `PWM 腳位 ${pin} → ${val}`);
        yield;
        return;
      }

      case 'arduino_tone': {
        const pin = String(node.fields.PIN ?? '8');
        const freq = Math.round(toNumber(this.evalExpr(node.inputs.FREQ ?? null)));
        const dur = Math.round(toNumber(this.evalExpr(node.inputs.DURATION ?? null)));
        this.buzzer = { pin, freq, active: true };
        this.pins[pin] = { pin, mode: 'OUTPUT', value: 1 };
        this.markStep(node.id, `蜂鳴器腳位 ${pin}：${freq} Hz（${dur} ms）`);
        yield;
        return;
      }

      case 'arduino_no_tone': {
        const pin = String(node.fields.PIN ?? '8');
        this.buzzer = { pin, freq: 0, active: false };
        this.pins[pin] = { pin, mode: 'OUTPUT', value: 0 };
        this.markStep(node.id, `停止蜂鳴器腳位 ${pin}`);
        yield;
        return;
      }

      case 'arduino_servo_write': {
        const pin = String(node.fields.PIN ?? '9');
        const angle = Math.max(0, Math.min(180, Math.round(toNumber(this.evalExpr(node.inputs.ANGLE ?? null)))));
        this.servos[pin] = angle;
        this.pins[pin] = { pin, mode: 'SERVO', value: angle };
        this.markStep(node.id, `伺服馬達腳位 ${pin} → ${angle}°`);
        yield;
        return;
      }

      // 5016B 教具板致動器與顯示模組
      case 'b5016_motor_run': {
        const dir = String(node.fields.DIR ?? 'FWD');
        const rawSpeed = Math.max(0, Math.min(255, Math.round(toNumber(this.evalExpr(node.inputs.SPEED ?? null)))));
        const signed = dir === 'REV' ? -rawSpeed : rawSpeed;
        this.board5016B.motorSpeed = signed;
        if (signed > 0) {
          this.pins['2'] = { pin: '2', mode: 'OUTPUT', value: 0 };
          this.pins['3'] = { pin: '3', mode: 'PWM', value: signed };
        } else if (signed < 0) {
          this.pins['2'] = { pin: '2', mode: 'OUTPUT', value: 1 };
          this.pins['3'] = { pin: '3', mode: 'PWM', value: 255 - Math.abs(signed) };
        } else {
          this.pins['2'] = { pin: '2', mode: 'OUTPUT', value: 0 };
          this.pins['3'] = { pin: '3', mode: 'OUTPUT', value: 0 };
        }
        this.markStep(node.id, `5016B 減速馬達${signed === 0 ? '停止' : dir === 'REV' ? '反轉' : '正轉'} 速度 ${rawSpeed}`);
        yield;
        return;
      }

      case 'b5016_motor_stop': {
        this.board5016B.motorSpeed = 0;
        this.pins['2'] = { pin: '2', mode: 'OUTPUT', value: 0 };
        this.pins['3'] = { pin: '3', mode: 'OUTPUT', value: 0 };
        this.markStep(node.id, '5016B 減速馬達停止');
        yield;
        return;
      }

      case 'b5016_servo': {
        const angle = Math.max(0, Math.min(180, Math.round(toNumber(this.evalExpr(node.inputs.ANGLE ?? null)))));
        this.board5016B.servoAngle = angle;
        this.servos['6'] = angle;
        this.pins['6'] = { pin: '6', mode: 'SERVO', value: angle };
        this.markStep(node.id, `5016B 伺服馬達 (D6) → ${angle}°`);
        yield;
        return;
      }

      case 'b5016_buzzer_state': {
        const on = String(node.fields.STATE ?? 'OFF') === 'ON';
        this.buzzerOffAtMillis = null;
        this.board5016B.buzzerOn = on;
        this.board5016B.buzzerFreq = on ? 2000 : 0;
        this.buzzer = { pin: '8', freq: on ? 2000 : 0, active: on };
        // 低電位觸發：鳴叫為 LOW(0)，關閉為 HIGH(1)
        this.pins['8'] = { pin: '8', mode: 'OUTPUT', value: on ? 0 : 1 };
        this.markStep(node.id, `5016B 蜂鳴器 (D8) → ${on ? '鳴叫 (LOW)' : '關閉 (HIGH)'}`);
        yield;
        return;
      }

      case 'b5016_buzzer_tone': {
        const freq = Math.max(0, Math.round(toNumber(this.evalExpr(node.inputs.FREQ ?? null))));
        const dur = Math.max(0, Math.round(toNumber(this.evalExpr(node.inputs.DURATION ?? null))));
        const active = freq > 0 && dur > 0;
        this.buzzerOffAtMillis = null;
        this.board5016B.buzzerOn = active;
        this.board5016B.buzzerFreq = active ? freq : 0;
        this.buzzer = { pin: '8', freq: active ? freq : 0, active };
        this.pins['8'] = { pin: '8', mode: 'OUTPUT', value: active ? 0 : 1 };
        this.markStep(node.id, `5016B 蜂鳴器 (D8)：${freq} Hz（${dur} ms）`);
        if (active) {
          this.buzzerOffAtMillis = this.virtualMillis + dur;
        }
        yield;
        return;
      }

      case 'b5016_strip_pixel': {
        const idx = Math.round(toNumber(this.evalExpr(node.inputs.INDEX ?? null)));
        const r = toNumber(this.evalExpr(node.inputs.R ?? null));
        const g = toNumber(this.evalExpr(node.inputs.G ?? null));
        const b = toNumber(this.evalExpr(node.inputs.B ?? null));
        const hex = rgbToHex(r, g, b);
        if (idx >= 1 && idx <= 8) {
          this.board5016B.stripPixels[idx - 1] = hex;
        }
        const anyLit = this.board5016B.stripPixels.some((p) => p !== '#1e293b' && p !== '#000000');
        this.pins['4'] = { pin: '4', mode: 'OUTPUT', value: anyLit ? 1 : 0 };
        this.markStep(node.id, `5016B 燈條第 ${idx} 顆 → ${hex}`);
        yield;
        return;
      }

      case 'b5016_strip_fill': {
        const r = toNumber(this.evalExpr(node.inputs.R ?? null));
        const g = toNumber(this.evalExpr(node.inputs.G ?? null));
        const b = toNumber(this.evalExpr(node.inputs.B ?? null));
        const hex = rgbToHex(r, g, b);
        this.board5016B.stripPixels = Array.from({ length: 8 }, () => hex);
        const anyLit = hex !== '#1e293b' && hex !== '#000000';
        this.pins['4'] = { pin: '4', mode: 'OUTPUT', value: anyLit ? 1 : 0 };
        this.markStep(node.id, `5016B 燈條全部 → ${hex}`);
        yield;
        return;
      }

      case 'b5016_strip_clear': {
        this.board5016B.stripPixels = Array.from({ length: 8 }, () => '#1e293b');
        this.pins['4'] = { pin: '4', mode: 'OUTPUT', value: 0 };
        this.markStep(node.id, '5016B 燈條全部熄滅');
        yield;
        return;
      }

      case 'b5016_matrix_icon': {
        const iconKey = String(node.fields.ICON ?? 'SMILE') as B5016IconKey;
        const bitmap = B5016_ICON_BITMAPS[iconKey] ?? B5016_ICON_BITMAPS.SMILE;
        this.board5016B.matrixRows = [...bitmap];
        this.pins['10'] = { pin: '10', mode: 'OUTPUT', value: 1 };
        this.pins['11'] = { pin: '11', mode: 'OUTPUT', value: 0 };
        this.pins['12'] = { pin: '12', mode: 'OUTPUT', value: 1 };
        this.markStep(node.id, `5016B 8×8 矩陣顯示圖示：${iconKey}`);
        yield;
        return;
      }

      case 'b5016_matrix_pixel': {
        const row = Math.round(toNumber(this.evalExpr(node.inputs.ROW ?? null)));
        const col = Math.round(toNumber(this.evalExpr(node.inputs.COL ?? null)));
        const on = String(node.fields.STATE ?? '1') === '1';
        if (row >= 0 && row < 8 && col >= 0 && col < 8) {
          const mask = 0x80 >> col;
          this.board5016B.matrixRows[row] = on
            ? this.board5016B.matrixRows[row] | mask
            : this.board5016B.matrixRows[row] & ~mask;
        }
        this.pins['10'] = { pin: '10', mode: 'OUTPUT', value: 1 };
        this.pins['11'] = { pin: '11', mode: 'OUTPUT', value: 0 };
        this.pins['12'] = { pin: '12', mode: 'OUTPUT', value: on ? 1 : 0 };
        this.markStep(node.id, `5016B 8×8 矩陣 (${row}, ${col}) → ${on ? '亮' : '滅'}`);
        yield;
        return;
      }

      case 'b5016_matrix_clear': {
        this.board5016B.matrixRows = [0, 0, 0, 0, 0, 0, 0, 0];
        this.pins['10'] = { pin: '10', mode: 'OUTPUT', value: 1 };
        this.pins['11'] = { pin: '11', mode: 'OUTPUT', value: 0 };
        this.pins['12'] = { pin: '12', mode: 'OUTPUT', value: 0 };
        this.markStep(node.id, '5016B 8×8 矩陣清除畫面');
        yield;
        return;
      }

      case 'b5016_oled_print': {
        const row = Math.max(1, Math.min(4, Number(node.fields.ROW ?? 1)));
        const val = yield* this.evalExprStepwise(node.inputs.TEXT ?? null, ctrl);
        const text = String(val).slice(0, 21);
        this.board5016B.oledLines[row - 1] = text;
        this.markStep(node.id, `5016B OLED 第 ${row} 行：${text}`);
        yield;
        return;
      }

      case 'b5016_oled_clear': {
        this.board5016B.oledLines = ['', '', '', ''];
        this.markStep(node.id, '5016B OLED 清除畫面');
        yield;
        return;
      }

      case 'serial_begin': {
        const baud = String(node.fields.BAUD ?? '9600');
        this.markStep(node.id, `初始化模擬序列埠（${baud} 鮑率）`);
        yield;
        return;
      }

      case 'serial_println': {
        const text = String(yield* this.evalExprStepwise(node.inputs.TEXT ?? null, ctrl));
        this.appendSerial(text, true);
        this.markStep(node.id, `序列埠印出：${text}`);
        yield;
        return;
      }

      case 'serial_print': {
        const text = String(yield* this.evalExprStepwise(node.inputs.TEXT ?? null, ctrl));
        this.appendSerial(text, false);
        this.markStep(node.id, `序列埠印出：${text}`);
        yield;
        return;
      }

      case 'local_var_declare': {
        const varId = String(node.fields.VAR ?? '');
        const declType = (String(node.fields.TYPE ?? 'int') as VarCType) || 'int';
        const rawVal = yield* this.evalExprStepwise(node.inputs.VALUE ?? null, ctrl);
        const val = coerceForType(rawVal, declType);
        if (this.localScopes.length === 0) {
          this.localScopes.push({});
        }
        this.localScopes[this.localScopes.length - 1][varId] = val;
        this.markStep(node.id, `宣告區域變數 (${declType}) = ${String(val)}`);
        yield;
        return;
      }

      case 'variables_set': {
        const varId = String(node.fields.VAR ?? '');
        const val = yield* this.evalExprStepwise(node.inputs.VALUE ?? null, ctrl);
        this.stepCount++;
        this.setVarValue(varId, val);
        const vInfo = this.variables[varId];
        this.activeBlockId = node.id;
        this.suggestedDelayMs = 0;
        this.virtualMillis += 1;
        this.statusMessage = vInfo
          ? `設定變數 ${vInfo.name} = ${String(vInfo.value)}`
          : `設定變數 = ${String(val)}`;
        yield;
        return;
      }

      case 'math_change': {
        const varId = String(node.fields.VAR ?? '');
        const delta = toNumber(yield* this.evalExprStepwise(node.inputs.DELTA ?? null, ctrl));
        const current = toNumber(this.getVarValue(varId));
        this.stepCount++;
        this.setVarValue(varId, current + delta);
        const vInfo = this.variables[varId];
        this.activeBlockId = node.id;
        this.suggestedDelayMs = 0;
        this.virtualMillis += 1;
        this.statusMessage = vInfo
          ? `變數 ${vInfo.name} 改變 ${delta >= 0 ? '+' : ''}${delta} → ${String(vInfo.value)}`
          : `變數改變 ${delta}`;
        yield;
        return;
      }

      case 'procedures_ifreturn_void': {
        const cond = toBoolean(this.evalExpr(node.inputs.CONDITION ?? null));
        if (cond) {
          ctrl.returnFlag = true;
          this.markStep(node.id, '條件成立，立即返回（return;）');
          yield;
        } else {
          this.markStep(node.id, '條件不成立，繼續執行');
          yield;
        }
        return;
      }

      case 'procedures_ifreturn': {
        const cond = toBoolean(this.evalExpr(node.inputs.CONDITION ?? null));
        if (cond) {
          const hasValue = Object.prototype.hasOwnProperty.call(node.inputs, 'VALUE');
          const val = hasValue ? this.evalExpr(node.inputs.VALUE ?? null) : 0;
          ctrl.returnFlag = true;
          ctrl.returnValue = val;
          this.markStep(
            node.id,
            hasValue ? `條件成立，函式提早回傳 ${String(val)}` : '條件成立，提前結束函式',
          );
          yield;
        } else {
          this.markStep(node.id, '函式回傳條件不成立，繼續執行');
          yield;
        }
        return;
      }

      case 'procedures_callnoreturn': {
        const name = node.procedureName ?? '';
        const def = this.program.procedures[name];
        this.markStep(node.id, `呼叫函式 ${name}()`);
        yield;
        if (!def || this.callDepth >= MAX_CALL_DEPTH) return;
        const scope: Record<string, SimValue> = {};
        const paramIds = def.paramIds ?? [];
        for (let i = 0; i < paramIds.length; i++) {
          scope[paramIds[i]] = this.evalExpr(node.inputs[`ARG${i}`] ?? null);
        }
        this.callDepth++;
        this.localScopes.push(scope);
        try {
          const innerCtrl: ExecControl = { breakLoop: false, stopProgram: false };
          yield* this.execChain(def.inputs.STACK ?? null, innerCtrl);
          if (innerCtrl.stopProgram) {
            ctrl.stopProgram = true;
          }
        } finally {
          this.localScopes.pop();
          this.callDepth--;
        }
        return;
      }

      default:
        return;
    }
  }

  private *runProgram(): Generator<void, void, void> {
    // Match Board5016B::begin() hardware defaults before running setup()
    if (this.program.usesBoard5016B) {
      this.pins['2'] = { pin: '2', mode: 'OUTPUT', value: 0 };
      this.pins['3'] = { pin: '3', mode: 'OUTPUT', value: 0 };
      this.pins['4'] = { pin: '4', mode: 'OUTPUT', value: 0 };
      this.pins['7'] = { pin: '7', mode: 'INPUT_PULLUP', value: 1 };
      this.pins['8'] = { pin: '8', mode: 'OUTPUT', value: 1 }; // 低電位蜂鳴器預設靜音
      this.pins['10'] = { pin: '10', mode: 'OUTPUT', value: 1 };
      this.pins['11'] = { pin: '11', mode: 'OUTPUT', value: 0 };
      this.pins['12'] = { pin: '12', mode: 'OUTPUT', value: 0 };
      this.pins.A2 = { pin: 'A2', mode: 'OUTPUT', value: 0 };
      this.pins.A3 = { pin: 'A3', mode: 'INPUT', value: 0 };
    }

    // 1. Execute setup() inside its own local scope frame
    this.localScopes.push({});
    try {
      for (const chain of this.program.setupChains) {
        if (chain.first) {
          const ctrl: ExecControl = { breakLoop: false, stopProgram: false };
          yield* this.execChain(chain.first, ctrl);
          if (ctrl.stopProgram) return;
        }
      }
    } finally {
      this.localScopes.pop();
    }

    // 2. Execute loop() repeatedly if non-empty
    const activeLoops = this.program.loopChains.filter((c) => c.first !== null);
    if (activeLoops.length === 0) {
      return;
    }

    while (true) {
      this.loopIteration++;
      const stepsBefore = this.stepCount;
      this.localScopes.push({});
      try {
        for (const chain of activeLoops) {
          const ctrl: ExecControl = { breakLoop: false, stopProgram: false };
          yield* this.execChain(chain.first, ctrl);
          if (ctrl.stopProgram) return;
        }
      } finally {
        this.localScopes.pop();
      }
      if (this.stepCount === stepsBefore) {
        // Only comments inside loop() -> stop cleanly instead of spinning forever
        return;
      }
    }
  }
}

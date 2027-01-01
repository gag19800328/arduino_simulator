import * as Blockly from 'blockly';
import { B5016_ICON_ENUM_MAP, type B5016IconKey } from '../circuit/board5016BIcons';
import {
  escapeCString,
  formatSecondsToDelayMs,
  indentBlock,
  sanitizeCIdentifier,
} from './cFormatter';
import {
  analyzeVariableScopes,
  type DiagnosticSeverity,
  type TranspileDiagnostic,
} from './scopeAnalyzer';

import { boardPinName, type PinBlocks } from '../utils/pinLinks';

export type { DiagnosticSeverity, TranspileDiagnostic };

export interface PinUsage {
  pin: string;
  mode: 'OUTPUT' | 'INPUT' | 'INPUT_PULLUP' | 'SERVO' | 'ANALOG_IN' | 'I2C';
  explicit: boolean;
  managedByBoard5016B?: boolean;
}

export type VarCType = 'int' | 'float' | 'String';

export interface DeclaredVariableInfo {
  id: string;
  name: string;
  cName: string;
  cType: VarCType;
}

export interface TranspileResult {
  code: string;
  blockLineMap: Record<string, number[]>;
  variables: DeclaredVariableInfo[];
  diagnostics: TranspileDiagnostic[];
  errorBlockIds: string[];
  pinBlocks: PinBlocks;
  stats: {
    blockCount: number;
    variableCount: number;
    functionCount: number;
    usedPins: PinUsage[];
    usesSerial: boolean;
    usesServo: boolean;
    usesUltrasonic: boolean;
    usesBoard5016B: boolean;
  };
}

type SectionKind = 'setup' | 'loop' | 'void_fn' | 'value_fn';

interface GeneratorContext {
  workspace: Blockly.Workspace;
  includes: Set<string>;
  pinModes: Map<string, PinUsage>;
  pinBlocks: PinBlocks;
  servoPins: Set<string>;
  usesSerial: boolean;
  explicitSerialBegin: boolean;
  usesUltrasonic: boolean;
  usesBoard5016B: boolean;
  usesRandom: boolean;
  loopDepth: number;
  cLoopDepth: number;
  currentSection: SectionKind;
  currentReturnType: VarCType;
  varNameById: Map<string, string>;
  varTypeById: Map<string, VarCType>;
  localVarTypes: Map<string, VarCType>;
  declaredLocalVarIds: Set<string>;
  funcNameMap: Map<string, string>;
  funcReturnTypes: Map<string, VarCType>;
  diagnostics: TranspileDiagnostic[];
}

interface ProcedureBlockLike extends Blockly.Block {
  arguments_?: string[];
  getProcedureCall?: () => string;
}

const LOOP_INDEX_NAMES = ['i', 'j', 'k', 'm', 'n'];

function getLoopIndexName(depth: number): string {
  if (depth < LOOP_INDEX_NAMES.length) {
    return LOOP_INDEX_NAMES[depth];
  }
  return `idx${depth}`;
}

/** Remembers which block uses a pin, so the editor and the circuit can point at each other. */
function linkPin(ctx: GeneratorContext, block: Blockly.Block, pin: string): void {
  const key = boardPinName(pin);
  const ids = (ctx.pinBlocks[key] ??= []);
  if (!ids.includes(block.id)) ids.push(block.id);
}

function registerPinMode(
  ctx: GeneratorContext,
  block: Blockly.Block,
  pin: string,
  mode: PinUsage['mode'],
  explicit: boolean,
  managedByBoard5016B = false,
): void {
  linkPin(ctx, block, pin);
  const existing = ctx.pinModes.get(pin);
  if (!existing) {
    ctx.pinModes.set(pin, {
      pin,
      mode,
      explicit,
      ...(managedByBoard5016B ? { managedByBoard5016B: true } : {}),
    });
    return;
  }
  if (explicit) {
    ctx.pinModes.set(pin, {
      pin,
      mode,
      explicit: true,
      ...(managedByBoard5016B ? { managedByBoard5016B: true } : {}),
    });
    return;
  }
  // Do not override explicit pinMode or SERVO with implicit mode
  if (existing.explicit || existing.mode === 'SERVO') {
    return;
  }
  // Prefer OUTPUT/SERVO over passive ANALOG_IN if both used
  if (existing.mode !== mode) {
    ctx.pinModes.set(pin, { pin, mode, explicit: false });
  }
}

function register5016Pin(
  ctx: GeneratorContext,
  block: Blockly.Block,
  pin: string,
  mode: PinUsage['mode'],
): void {
  registerPinMode(ctx, block, pin, mode, true, true);
}

function inferExprType(block: Blockly.Block | null, ctx: GeneratorContext): VarCType {
  if (!block) return 'int';
  switch (block.type) {
    case 'op_text':
    case 'op_join':
    case 'serial_read_string':
      return 'String';
    case 'op_number': {
      const raw = String(block.getFieldValue('NUM') ?? '0');
      return raw.includes('.') ? 'float' : 'int';
    }
    case 'arduino_ultrasonic_read':
    case 'b5016_ultrasonic':
    case 'b5016_dht_read':
    case 'b5016_light_lux':
    case 'op_math_func':
      return 'float';
    case 'op_arithmetic': {
      const op = block.getFieldValue('OP');
      if (op === '/') return 'float';
      const aType = inferExprType(block.getInputTargetBlock('A'), ctx);
      const bType = inferExprType(block.getInputTargetBlock('B'), ctx);
      return aType === 'float' || bType === 'float' ? 'float' : 'int';
    }
    case 'variables_get': {
      const varId = block.getFieldValue('VAR');
      return ctx.localVarTypes.get(varId) ?? ctx.varTypeById.get(varId) ?? 'int';
    }
    case 'procedures_callreturn': {
      const callBlock = block as ProcedureBlockLike;
      const rawName = callBlock.getProcedureCall?.() ?? String(block.getFieldValue('NAME') ?? '');
      return ctx.funcReturnTypes.get(rawName) ?? 'int';
    }
    default:
      return 'int';
  }
}

function upgradeVarType(current: VarCType | undefined, next: VarCType): VarCType {
  if (current === 'String' || next === 'String') return 'String';
  if (current === 'float' || next === 'float') return 'float';
  return 'int';
}

function buildUniqueIdentifierMap(
  entries: Array<{ key: string; rawName: string }>,
  prefix: string,
): Map<string, string> {
  const map = new Map<string, string>();
  const used = new Set<string>();
  for (const { key, rawName } of entries) {
    let base = sanitizeCIdentifier(rawName, prefix);
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${base}_${suffix++}`;
    }
    used.add(candidate);
    map.set(key, candidate);
  }
  return map;
}

function getVarCName(ctx: GeneratorContext, varId: string): string {
  const mapped = ctx.varNameById.get(varId);
  if (mapped) return mapped;
  const model = ctx.workspace.getVariableMap().getVariableById(varId);
  const fallback = sanitizeCIdentifier(model?.name ?? varId, 'var');
  ctx.varNameById.set(varId, fallback);
  return fallback;
}

function getProcedureParamNames(block: Blockly.Block): string[] {
  const varModels = block.getVarModels();
  if (varModels && varModels.length > 0) {
    return varModels.map((v) => v.name);
  }
  const procBlock = block as ProcedureBlockLike;
  if (Array.isArray(procBlock.arguments_)) {
    return procBlock.arguments_;
  }
  return [];
}

function getProcedureParamIds(block: Blockly.Block): Set<string> {
  return new Set(block.getVarModels().map((v) => v.getId()));
}

function generateValue(
  block: Blockly.Block | null,
  ctx: GeneratorContext,
  fallback = '0',
): string {
  if (!block || !block.isEnabled()) {
    return fallback;
  }

  switch (block.type) {
    case 'op_number': {
      const val = block.getFieldValue('NUM');
      return val === null || val === undefined || val === '' ? '0' : String(val);
    }

    case 'op_text': {
      const text = String(block.getFieldValue('TEXT') ?? '');
      return `"${escapeCString(text)}"`;
    }

    case 'op_boolean':
      return block.getFieldValue('BOOL') === 'true' ? 'true' : 'false';

    case 'op_arithmetic': {
      const op = block.getFieldValue('OP') || '+';
      const a = generateValue(block.getInputTargetBlock('A'), ctx, '0');
      const b = generateValue(block.getInputTargetBlock('B'), ctx, '0');
      if (op === '/') {
        // 避免 C++ 整數除法截斷（例如 1 / 2 == 0），一律採用浮點數除法與模擬器一致（BUG-02）
        const trimmedA = a.trim();
        if (/^-?\d+$/.test(trimmedA)) {
          return `(${trimmedA}.0 / ${b})`;
        }
        if (/^-?\d+\.\d+$/.test(trimmedA)) {
          return `(${trimmedA} / ${b})`;
        }
        return `((float)(${a}) / (${b}))`;
      }
      return `(${a} ${op} ${b})`;
    }

    case 'op_modulo': {
      const a = generateValue(block.getInputTargetBlock('A'), ctx, '0');
      const b = generateValue(block.getInputTargetBlock('B'), ctx, '1');
      return `((int)(${a}) % (int)(${b}))`;
    }

    case 'op_random': {
      ctx.usesRandom = true;
      const from = generateValue(block.getInputTargetBlock('FROM'), ctx, '1');
      const to = generateValue(block.getInputTargetBlock('TO'), ctx, '10');
      return `random(${from}, (${to}) + 1)`;
    }

    case 'op_compare': {
      const op = block.getFieldValue('OP') || '==';
      const a = generateValue(block.getInputTargetBlock('A'), ctx, '0');
      const b = generateValue(block.getInputTargetBlock('B'), ctx, '0');
      return `(${a} ${op} ${b})`;
    }

    case 'op_logic': {
      const op = block.getFieldValue('OP') || '&&';
      const a = generateValue(block.getInputTargetBlock('A'), ctx, 'false');
      const b = generateValue(block.getInputTargetBlock('B'), ctx, 'false');
      return `(${a} ${op} ${b})`;
    }

    case 'op_not': {
      const a = generateValue(block.getInputTargetBlock('A'), ctx, 'false');
      return `!(${a})`;
    }

    case 'op_math_func': {
      const fn = block.getFieldValue('FUNC') || 'abs';
      const num = generateValue(block.getInputTargetBlock('NUM'), ctx, '0');
      if (fn === 'sin' || fn === 'cos' || fn === 'tan') {
        return `${fn}((${num}) * DEG_TO_RAD)`;
      }
      return `${fn}(${num})`;
    }

    case 'op_join': {
      const a = generateValue(block.getInputTargetBlock('A'), ctx, '""');
      const b = generateValue(block.getInputTargetBlock('B'), ctx, '""');
      return `(String(${a}) + String(${b}))`;
    }

    case 'arduino_digital_read': {
      const pin = String(block.getFieldValue('PIN') ?? '2');
      registerPinMode(ctx, block, pin, 'INPUT', false);
      return `digitalRead(${pin})`;
    }

    case 'arduino_digital_is_high': {
      const pin = String(block.getFieldValue('PIN') ?? '2');
      const state = String(block.getFieldValue('STATE') ?? 'HIGH');
      registerPinMode(ctx, block, pin, 'INPUT', false);
      return `(digitalRead(${pin}) == ${state})`;
    }

    case 'arduino_analog_read': {
      const pin = String(block.getFieldValue('PIN') ?? 'A0');
      registerPinMode(ctx, block, pin, 'ANALOG_IN', false);
      return `analogRead(${pin})`;
    }

    case 'arduino_millis':
      return 'millis()';

    // 5016B 教具板感測器取值積木
    case 'b5016_ultrasonic': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, 'A2', 'OUTPUT');
      register5016Pin(ctx, block, 'A3', 'INPUT');
      return 'board5016B.readUltrasonicCm()';
    }

    case 'b5016_dht_read': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, '5', 'INPUT');
      const metric = String(block.getFieldValue('METRIC') ?? 'TEMP');
      return metric === 'HUMI' ? 'board5016B.readHumidity()' : 'board5016B.readTemperatureC()';
    }

    case 'b5016_light_lux': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, 'A4', 'I2C');
      register5016Pin(ctx, block, 'A5', 'I2C');
      return 'board5016B.readLightLux()';
    }

    case 'b5016_hall_read': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, 'A6', 'ANALOG_IN');
      return 'board5016B.readHall()';
    }

    case 'b5016_joystick_axis': {
      ctx.usesBoard5016B = true;
      const axis = String(block.getFieldValue('AXIS') ?? 'X');
      if (axis === 'Y') {
        register5016Pin(ctx, block, 'A1', 'ANALOG_IN');
        return 'board5016B.readJoystickY()';
      }
      register5016Pin(ctx, block, 'A0', 'ANALOG_IN');
      return 'board5016B.readJoystickX()';
    }

    case 'b5016_joystick_pressed': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, '7', 'INPUT_PULLUP');
      return 'board5016B.isJoystickPressed()';
    }

    case 'arduino_ultrasonic_read': {
      const trig = String(block.getFieldValue('TRIG') ?? '9');
      const echo = String(block.getFieldValue('ECHO') ?? '10');
      ctx.usesUltrasonic = true;
      registerPinMode(ctx, block, trig, 'OUTPUT', false);
      registerPinMode(ctx, block, echo, 'INPUT', false);
      return `readUltrasonicCm(${trig}, ${echo})`;
    }

    case 'arduino_map': {
      const val = generateValue(block.getInputTargetBlock('VALUE'), ctx, '0');
      const fl = generateValue(block.getInputTargetBlock('FROM_LOW'), ctx, '0');
      const fh = generateValue(block.getInputTargetBlock('FROM_HIGH'), ctx, '1023');
      const tl = generateValue(block.getInputTargetBlock('TO_LOW'), ctx, '0');
      const th = generateValue(block.getInputTargetBlock('TO_HIGH'), ctx, '255');
      return `map(${val}, ${fl}, ${fh}, ${tl}, ${th})`;
    }

    case 'arduino_constrain': {
      const val = generateValue(block.getInputTargetBlock('VALUE'), ctx, '0');
      const min = generateValue(block.getInputTargetBlock('MIN'), ctx, '0');
      const max = generateValue(block.getInputTargetBlock('MAX'), ctx, '255');
      return `constrain(${val}, ${min}, ${max})`;
    }

    case 'serial_available':
      ctx.usesSerial = true;
      return '(Serial.available() > 0)';

    case 'serial_read_string':
      ctx.usesSerial = true;
      return "Serial.readStringUntil('\\n')";

    case 'variables_get': {
      const varId = String(block.getFieldValue('VAR') ?? '');
      return getVarCName(ctx, varId);
    }

    case 'procedures_callreturn': {
      const callBlock = block as ProcedureBlockLike;
      const rawName = callBlock.getProcedureCall?.() ?? String(block.getFieldValue('NAME') ?? 'func');
      const cName = ctx.funcNameMap.get(rawName) ?? sanitizeCIdentifier(rawName, 'fn');
      const args: string[] = [];
      let idx = 0;
      while (block.getInput(`ARG${idx}`)) {
        args.push(generateValue(block.getInputTargetBlock(`ARG${idx}`), ctx, '0'));
        idx++;
      }
      return `${cName}(${args.join(', ')})`;
    }

    // Standard Blockly fallbacks in case built-in shadow blocks appear
    case 'math_number':
      return String(block.getFieldValue('NUM') ?? '0');
    case 'text':
      return `"${escapeCString(String(block.getFieldValue('TEXT') ?? ''))}"`;

    default:
      ctx.diagnostics.push({
        severity: 'warning',
        message: `未支援的值積木類型：${block.type}`,
        blockId: block.id,
      });
      return fallback;
  }
}

function generateSingleStatement(block: Blockly.Block, ctx: GeneratorContext): string {
  if (!block.isEnabled()) {
    if (block.type === 'procedures_ifreturn') {
      ctx.diagnostics.push({
        severity: 'warning',
        message: '「如果…回傳」積木必須放在「定義函式」或「定義回傳函式」內部才能啟用並轉譯。',
        blockId: block.id,
      });
    }
    return `// [已停用積木: ${block.type}]`;
  }

  switch (block.type) {
    case 'control_wait_sec': {
      const dur = generateValue(block.getInputTargetBlock('DURATION'), ctx, '1');
      return formatSecondsToDelayMs(dur);
    }

    case 'control_wait_ms': {
      const ms = generateValue(block.getInputTargetBlock('MS'), ctx, '500');
      return `delay(${ms});`;
    }

    case 'control_forever': {
      ctx.cLoopDepth++;
      const body = generateStatementChain(block.getInputTargetBlock('BODY'), ctx);
      ctx.cLoopDepth--;
      if (!body.trim()) {
        return 'while (true) {\n  // 重複執行\n}';
      }
      return `while (true) {\n${indentBlock(body)}\n}`;
    }

    case 'control_repeat': {
      const times = generateValue(block.getInputTargetBlock('TIMES'), ctx, '10');
      const idxVar = getLoopIndexName(ctx.loopDepth);
      ctx.loopDepth++;
      ctx.cLoopDepth++;
      const body = generateStatementChain(block.getInputTargetBlock('BODY'), ctx);
      ctx.cLoopDepth--;
      ctx.loopDepth--;

      // 與模擬器一致：進入迴圈前計算一次次數並向下取整（BUG-04）
      const trimmedTimes = times.trim();
      let header: string;
      if (/^-?\d+(\.\d+)?$/.test(trimmedTimes)) {
        const count = Math.max(0, Math.floor(Number(trimmedTimes)));
        header = `for (int ${idxVar} = 0; ${idxVar} < ${count}; ${idxVar}++)`;
      } else {
        header = `for (int ${idxVar} = 0, _n_${idxVar} = (int)floor(${times}); ${idxVar} < _n_${idxVar}; ${idxVar}++)`;
      }

      if (!body.trim()) {
        return `${header} {\n}`;
      }
      return `${header} {\n${indentBlock(body)}\n}`;
    }

    case 'control_if': {
      const cond = generateValue(block.getInputTargetBlock('CONDITION'), ctx, 'false');
      const thenBody = generateStatementChain(block.getInputTargetBlock('THEN'), ctx);
      return `if (${cond}) {\n${thenBody ? indentBlock(thenBody) + '\n' : ''}}`;
    }

    case 'control_if_else': {
      const cond = generateValue(block.getInputTargetBlock('CONDITION'), ctx, 'false');
      const thenBody = generateStatementChain(block.getInputTargetBlock('THEN'), ctx);
      const elseBody = generateStatementChain(block.getInputTargetBlock('ELSE'), ctx);
      return `if (${cond}) {\n${thenBody ? indentBlock(thenBody) + '\n' : ''}} else {\n${elseBody ? indentBlock(elseBody) + '\n' : ''}}`;
    }

    case 'control_wait_until': {
      const cond = generateValue(block.getInputTargetBlock('CONDITION'), ctx, 'true');
      return `while (!(${cond})) {\n  delay(1);\n}`;
    }

    case 'control_repeat_until': {
      const cond = generateValue(block.getInputTargetBlock('CONDITION'), ctx, 'true');
      ctx.cLoopDepth++;
      const body = generateStatementChain(block.getInputTargetBlock('BODY'), ctx);
      ctx.cLoopDepth--;
      return `while (!(${cond})) {\n${body ? indentBlock(body) + '\n' : ''}}`;
    }

    case 'control_while': {
      const cond = generateValue(block.getInputTargetBlock('CONDITION'), ctx, 'false');
      ctx.cLoopDepth++;
      const body = generateStatementChain(block.getInputTargetBlock('BODY'), ctx);
      ctx.cLoopDepth--;
      return `while (${cond}) {\n${body ? indentBlock(body) + '\n' : ''}}`;
    }

    case 'control_break': {
      // 僅在真正的 C 迴圈（for/while）內才輸出 break;，否則依所在函式輸出合法 return（BUG-03）
      if (ctx.cLoopDepth > 0) {
        return 'break;';
      }
      if (ctx.currentSection === 'loop') {
        ctx.diagnostics.push({
          severity: 'warning',
          message:
            '「跳出目前迴圈」位於主迴圈（loop）最外層，已轉譯為 return;（結束本次 loop 執行；若要永久停止程式請改用「停止執行程式」積木）。',
          blockId: block.id,
        });
        return 'return; // 結束本次 loop()';
      }
      if (ctx.currentSection === 'value_fn') {
        ctx.diagnostics.push({
          severity: 'warning',
          message: '「跳出目前迴圈」未位於迴圈內，已改為回傳函式預設值。',
          blockId: block.id,
        });
        return ctx.currentReturnType === 'String'
          ? 'return ""; // 結束函式'
          : 'return 0; // 結束函式';
      }
      ctx.diagnostics.push({
        severity: 'warning',
        message: '「跳出目前迴圈」未位於迴圈內，已轉譯為 return;（結束目前函式）。',
        blockId: block.id,
      });
      return 'return; // 結束目前函式';
    }

    case 'control_stop':
      return 'while (true) { delay(100); } // 停止執行程式';

    case 'arduino_builtin_led': {
      const state = String(block.getFieldValue('STATE') ?? 'HIGH');
      registerPinMode(ctx, block, 'LED_BUILTIN', 'OUTPUT', false);
      return `digitalWrite(LED_BUILTIN, ${state});`;
    }

    case 'arduino_pin_mode': {
      const pin = String(block.getFieldValue('PIN') ?? '13');
      const mode = String(block.getFieldValue('MODE') ?? 'OUTPUT') as
        | 'OUTPUT'
        | 'INPUT'
        | 'INPUT_PULLUP';
      registerPinMode(ctx, block, pin, mode, true);
      return `pinMode(${pin}, ${mode});`;
    }

    case 'arduino_digital_write': {
      const pin = String(block.getFieldValue('PIN') ?? '13');
      const state = String(block.getFieldValue('STATE') ?? 'HIGH');
      registerPinMode(ctx, block, pin, 'OUTPUT', false);
      return `digitalWrite(${pin}, ${state});`;
    }

    case 'arduino_analog_write': {
      const pin = String(block.getFieldValue('PIN') ?? '9');
      const value = generateValue(block.getInputTargetBlock('VALUE'), ctx, '0');
      registerPinMode(ctx, block, pin, 'OUTPUT', false);
      return `analogWrite(${pin}, ${value});`;
    }

    case 'arduino_tone': {
      const pin = String(block.getFieldValue('PIN') ?? '8');
      const freq = generateValue(block.getInputTargetBlock('FREQ'), ctx, '440');
      const duration = generateValue(block.getInputTargetBlock('DURATION'), ctx, '300');
      registerPinMode(ctx, block, pin, 'OUTPUT', false);
      return `tone(${pin}, ${freq}, ${duration});`;
    }

    case 'arduino_no_tone': {
      const pin = String(block.getFieldValue('PIN') ?? '8');
      linkPin(ctx, block, pin);
      return `noTone(${pin});`;
    }

    case 'arduino_servo_write': {
      const pin = String(block.getFieldValue('PIN') ?? '9');
      const angle = generateValue(block.getInputTargetBlock('ANGLE'), ctx, '90');
      ctx.includes.add('#include <Servo.h>');
      ctx.servoPins.add(pin);
      registerPinMode(ctx, block, pin, 'SERVO', false);
      return `servo_${pin}.write(${angle});`;
    }

    // 5016B 教具板致動器與顯示模組
    case 'b5016_motor_run': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, '2', 'OUTPUT');
      register5016Pin(ctx, block, '3', 'OUTPUT');
      const dir = String(block.getFieldValue('DIR') ?? 'FWD');
      const speed = generateValue(block.getInputTargetBlock('SPEED'), ctx, '180');
      return dir === 'REV'
        ? `board5016B.motorRun(-(${speed}));`
        : `board5016B.motorRun(${speed});`;
    }

    case 'b5016_motor_stop': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, '2', 'OUTPUT');
      register5016Pin(ctx, block, '3', 'OUTPUT');
      return 'board5016B.motorStop();';
    }

    case 'b5016_servo': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, '6', 'SERVO');
      const angle = generateValue(block.getInputTargetBlock('ANGLE'), ctx, '90');
      return `board5016B.servoWrite(${angle});`;
    }

    case 'b5016_buzzer_state': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, '8', 'OUTPUT');
      const state = String(block.getFieldValue('STATE') ?? 'OFF');
      return `board5016B.buzzerSet(${state === 'ON' ? 'true' : 'false'});`;
    }

    case 'b5016_buzzer_tone': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, '8', 'OUTPUT');
      const freq = generateValue(block.getInputTargetBlock('FREQ'), ctx, '523');
      const dur = generateValue(block.getInputTargetBlock('DURATION'), ctx, '300');
      return `board5016B.buzzerTone(${freq}, ${dur});`;
    }

    case 'b5016_strip_pixel': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, '4', 'OUTPUT');
      const idx = generateValue(block.getInputTargetBlock('INDEX'), ctx, '1');
      const r = generateValue(block.getInputTargetBlock('R'), ctx, '255');
      const g = generateValue(block.getInputTargetBlock('G'), ctx, '0');
      const b = generateValue(block.getInputTargetBlock('B'), ctx, '0');
      return `board5016B.stripSetPixel(${idx}, ${r}, ${g}, ${b});\nboard5016B.stripShow();`;
    }

    case 'b5016_strip_fill': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, '4', 'OUTPUT');
      const r = generateValue(block.getInputTargetBlock('R'), ctx, '0');
      const g = generateValue(block.getInputTargetBlock('G'), ctx, '180');
      const b = generateValue(block.getInputTargetBlock('B'), ctx, '255');
      return `board5016B.stripFill(${r}, ${g}, ${b});\nboard5016B.stripShow();`;
    }

    case 'b5016_strip_clear': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, '4', 'OUTPUT');
      return 'board5016B.stripClear();';
    }

    case 'b5016_matrix_icon': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, '10', 'OUTPUT');
      register5016Pin(ctx, block, '11', 'OUTPUT');
      register5016Pin(ctx, block, '12', 'OUTPUT');
      const iconKey = String(block.getFieldValue('ICON') ?? 'SMILE') as B5016IconKey;
      const enumName = B5016_ICON_ENUM_MAP[iconKey] ?? 'B5016_ICON_SMILE';
      return `board5016B.matrixShowIcon(${enumName});`;
    }

    case 'b5016_matrix_pixel': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, '10', 'OUTPUT');
      register5016Pin(ctx, block, '11', 'OUTPUT');
      register5016Pin(ctx, block, '12', 'OUTPUT');
      const row = generateValue(block.getInputTargetBlock('ROW'), ctx, '0');
      const col = generateValue(block.getInputTargetBlock('COL'), ctx, '0');
      const on = String(block.getFieldValue('STATE') ?? '1') === '1';
      return `board5016B.matrixSetPixel(${row}, ${col}, ${on ? 'true' : 'false'});`;
    }

    case 'b5016_matrix_clear': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, '10', 'OUTPUT');
      register5016Pin(ctx, block, '11', 'OUTPUT');
      register5016Pin(ctx, block, '12', 'OUTPUT');
      return 'board5016B.matrixClear();';
    }

    case 'b5016_oled_print': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, 'A4', 'I2C');
      register5016Pin(ctx, block, 'A5', 'I2C');
      const row = String(block.getFieldValue('ROW') ?? '1');
      const text = generateValue(block.getInputTargetBlock('TEXT'), ctx, '""');
      return `board5016B.oledPrint(${row}, ${text});`;
    }

    case 'b5016_oled_clear': {
      ctx.usesBoard5016B = true;
      register5016Pin(ctx, block, 'A4', 'I2C');
      register5016Pin(ctx, block, 'A5', 'I2C');
      return 'board5016B.oledClear();';
    }

    case 'serial_begin': {
      const baud = String(block.getFieldValue('BAUD') ?? '9600');
      ctx.usesSerial = true;
      ctx.explicitSerialBegin = true;
      return `Serial.begin(${baud});`;
    }

    case 'serial_println': {
      ctx.usesSerial = true;
      const text = generateValue(block.getInputTargetBlock('TEXT'), ctx, '""');
      return `Serial.println(${text});`;
    }

    case 'serial_print': {
      ctx.usesSerial = true;
      const text = generateValue(block.getInputTargetBlock('TEXT'), ctx, '""');
      return `Serial.print(${text});`;
    }

    case 'local_var_declare': {
      const varId = String(block.getFieldValue('VAR') ?? '');
      const varName = getVarCName(ctx, varId);
      const declaredType = (String(block.getFieldValue('TYPE') ?? 'int') as VarCType) || 'int';
      const valBlock = block.getInputTargetBlock('VALUE');
      const fallback = declaredType === 'String' ? '""' : declaredType === 'float' ? '0.0' : '0';
      const value = generateValue(valBlock, ctx, fallback);
      ctx.localVarTypes.set(varId, declaredType);

      if (ctx.declaredLocalVarIds.has(varId)) {
        // 同一函式內重複宣告同名區域變數時改為賦值，避免 C++ 重複宣告編譯錯誤
        return `${varName} = ${value};`;
      }
      ctx.declaredLocalVarIds.add(varId);
      const rawModel = ctx.workspace.getVariableMap().getVariableById(varId);
      const note = rawModel && rawModel.name !== varName ? ` // 區域變數：${rawModel.name}` : '';
      return `${declaredType} ${varName} = ${value};${note}`;
    }

    case 'variables_set': {
      const varId = String(block.getFieldValue('VAR') ?? '');
      const varName = getVarCName(ctx, varId);
      const valBlock = block.getInputTargetBlock('VALUE');
      const value = generateValue(valBlock, ctx, '0');
      if (!ctx.localVarTypes.has(varId)) {
        ctx.varTypeById.set(
          varId,
          upgradeVarType(ctx.varTypeById.get(varId), inferExprType(valBlock, ctx)),
        );
      }
      return `${varName} = ${value};`;
    }

    case 'math_change': {
      const varId = String(block.getFieldValue('VAR') ?? '');
      const varName = getVarCName(ctx, varId);
      const deltaBlock = block.getInputTargetBlock('DELTA');
      const delta = generateValue(deltaBlock, ctx, '1');
      if (!ctx.localVarTypes.has(varId)) {
        ctx.varTypeById.set(
          varId,
          upgradeVarType(ctx.varTypeById.get(varId), inferExprType(deltaBlock, ctx)),
        );
      }
      return `${varName} += ${delta};`;
    }

    case 'procedures_callnoreturn': {
      const callBlock = block as ProcedureBlockLike;
      const rawName = callBlock.getProcedureCall?.() ?? String(block.getFieldValue('NAME') ?? 'func');
      const cName = ctx.funcNameMap.get(rawName) ?? sanitizeCIdentifier(rawName, 'fn');
      const args: string[] = [];
      let idx = 0;
      while (block.getInput(`ARG${idx}`)) {
        args.push(generateValue(block.getInputTargetBlock(`ARG${idx}`), ctx, '0'));
        idx++;
      }
      return `${cName}(${args.join(', ')});`;
    }

    case 'procedures_ifreturn_void': {
      const cond = generateValue(block.getInputTargetBlock('CONDITION'), ctx, 'false');
      if (ctx.currentSection === 'value_fn') {
        ctx.diagnostics.push({
          severity: 'warning',
          message: '「如果…立即返回」適用於無回傳函式；位於回傳函式內已補上預設回傳值，建議改用「如果…回傳」積木。',
          blockId: block.id,
        });
        const fallback = ctx.currentReturnType === 'String' ? '""' : '0';
        return `if (${cond}) {\n  return ${fallback};\n}`;
      }
      return `if (${cond}) {\n  return;\n}`;
    }

    case 'procedures_ifreturn': {
      const cond = generateValue(block.getInputTargetBlock('CONDITION'), ctx, 'false');
      // 無回傳函式（void）絕對不可產生 return 0;
      if (ctx.currentSection !== 'value_fn' || !block.getInput('VALUE')) {
        return `if (${cond}) {\n  return;\n}`;
      }
      const retVal = generateValue(block.getInputTargetBlock('VALUE'), ctx, '0');
      return `if (${cond}) {\n  return ${retVal};\n}`;
    }

    case 'arduino_comment': {
      const text = String(block.getFieldValue('TEXT') ?? '').replace(/\r?\n/g, ' ');
      return `// ${text}`;
    }

    case 'arduino_multiline_comment': {
      const raw = String(block.getFieldValue('TEXT') ?? '').replace(/\*\//g, '* /');
      const lines = raw.replace(/\r\n/g, '\n').split('\n');
      const body = lines.map((line) => (line.length > 0 ? ` * ${line}` : ' *')).join('\n');
      return `/*\n${body}\n */`;
    }

    default:
      ctx.diagnostics.push({
        severity: 'warning',
        message: `未支援的積木類型：${block.type}`,
        blockId: block.id,
      });
      return `// [未支援積木: ${block.type}]`;
  }
}

// eslint-disable-next-line no-control-regex
const BLOCK_MARKER_RE = /\u0001BLK:([^\u0002]+)\u0002/g;

function markBlock(blockId: string, code: string): string {
  if (!code) return code;
  return `\u0001BLK:${blockId}\u0002${code}`;
}

function stripBlockMarkersAndBuildMap(rawCode: string): {
  code: string;
  blockLineMap: Record<string, number[]>;
} {
  const blockLineMap: Record<string, number[]> = {};
  const lines = rawCode.split('\n');
  const cleanedLines = lines.map((line, index) => {
    const lineNum = index + 1;
    let match: RegExpExecArray | null;
    BLOCK_MARKER_RE.lastIndex = 0;
    while ((match = BLOCK_MARKER_RE.exec(line)) !== null) {
      const id = match[1];
      if (!blockLineMap[id]) {
        blockLineMap[id] = [];
      }
      if (!blockLineMap[id].includes(lineNum)) {
        blockLineMap[id].push(lineNum);
      }
    }
    return line.replace(BLOCK_MARKER_RE, '');
  });
  return {
    code: cleanedLines.join('\n'),
    blockLineMap,
  };
}

function generateStatementChain(
  startBlock: Blockly.Block | null,
  ctx: GeneratorContext,
): string {
  const lines: string[] = [];
  let current: Blockly.Block | null = startBlock;
  while (current) {
    const stmt = generateSingleStatement(current, ctx);
    if (stmt) lines.push(markBlock(current.id, stmt));
    current = current.getNextBlock();
  }
  return lines.join('\n');
}

/**
 * Generates clean, compile-ready Arduino C/C++ (.ino) source code from a Blockly workspace.
 */
export function generateArduinoCode(workspace: Blockly.Workspace): TranspileResult {
  const topBlocks = workspace.getTopBlocks(true);
  const allBlocks = workspace.getAllBlocks(false);
  const allVars = workspace.getVariableMap().getAllVariables();

  // Identify custom procedures first so calls resolve deterministically
  const procBlocks = topBlocks.filter(
    (b) => b.type === 'procedures_defnoreturn' || b.type === 'procedures_defreturn',
  );
  const procEntries = procBlocks.map((b) => {
    const rawName = String(b.getFieldValue('NAME') ?? 'myBlock');
    return { key: rawName, rawName };
  });
  const funcNameMap = buildUniqueIdentifierMap(procEntries, 'fn');

  // Analyze variable scopes across procedures, setup(), and loop() (BUG-06)
  const scopeAnalysis = analyzeVariableScopes(workspace, topBlocks, allBlocks, procBlocks);
  const {
    procBlockSet,
    procParamIds,
    procLocalVarIds,
    topLevelLocalDeclaredIds,
    usedOutsideProcVarIds,
    scopeDiagnostics,
    errorBlockIds,
  } = scopeAnalysis;

  // Build deterministic C identifiers for all workspace variables
  const varNameById = buildUniqueIdentifierMap(
    allVars.map((v) => ({ key: v.getId(), rawName: v.name })),
    'var',
  );

  const ctx: GeneratorContext = {
    workspace,
    includes: new Set<string>(),
    pinModes: new Map<string, PinUsage>(),
    pinBlocks: {},
    servoPins: new Set<string>(),
    usesSerial: false,
    explicitSerialBegin: false,
    usesUltrasonic: false,
    usesBoard5016B: false,
    usesRandom: false,
    loopDepth: 0,
    cLoopDepth: 0,
    currentSection: 'setup',
    currentReturnType: 'int',
    varNameById,
    varTypeById: new Map<string, VarCType>(),
    localVarTypes: new Map<string, VarCType>(),
    declaredLocalVarIds: new Set<string>(),
    funcNameMap,
    funcReturnTypes: new Map<string, VarCType>(),
    diagnostics: [...scopeDiagnostics],
  };

  // Pre-infer return types for procedures_defreturn using their local params and local_var_declare types
  for (const proc of procBlocks) {
    if (proc.type === 'procedures_defreturn' && proc.isEnabled()) {
      const rawName = String(proc.getFieldValue('NAME') ?? 'myBlock');
      ctx.localVarTypes = new Map<string, VarCType>();
      for (const paramId of getProcedureParamIds(proc)) {
        ctx.localVarTypes.set(paramId, 'float');
      }
      for (const desc of proc.getDescendants(false)) {
        if (desc.type === 'local_var_declare' && desc.isEnabled()) {
          const varId = String(desc.getFieldValue('VAR') ?? '');
          const declType = (String(desc.getFieldValue('TYPE') ?? 'int') as VarCType) || 'int';
          if (varId && !ctx.localVarTypes.has(varId)) {
            ctx.localVarTypes.set(varId, declType);
          }
        }
      }
      ctx.funcReturnTypes.set(rawName, inferExprType(proc.getInputTargetBlock('RETURN'), ctx));
    }
  }
  ctx.localVarTypes = new Map<string, VarCType>();

  // Pre-scan global variable types from assignments outside procedures (two passes for propagation)
  for (let pass = 0; pass < 2; pass++) {
    for (const block of allBlocks) {
      if (procBlockSet.has(block)) continue;
      if (block.type === 'variables_set') {
        const varId = String(block.getFieldValue('VAR') ?? '');
        const inferred = inferExprType(block.getInputTargetBlock('VALUE'), ctx);
        ctx.varTypeById.set(varId, upgradeVarType(ctx.varTypeById.get(varId), inferred));
      } else if (block.type === 'math_change') {
        const varId = String(block.getFieldValue('VAR') ?? '');
        const inferred = inferExprType(block.getInputTargetBlock('DELTA'), ctx);
        ctx.varTypeById.set(varId, upgradeVarType(ctx.varTypeById.get(varId), inferred));
      }
    }
  }

  const setupChunks: string[] = [];
  const loopChunks: string[] = [];
  const functionDefs: string[] = [];
  let detachedCount = 0;

  // 1. Generate custom functions
  for (const proc of procBlocks) {
    if (!proc.isEnabled()) continue;
    const rawName = String(proc.getFieldValue('NAME') ?? 'myBlock');
    const cName = funcNameMap.get(rawName) ?? sanitizeCIdentifier(rawName, 'fn');
    const paramModels = proc.getVarModels();
    const paramDecls =
      paramModels.length > 0
        ? paramModels.map((m) => `float ${getVarCName(ctx, m.getId())}`)
        : getProcedureParamNames(proc).map((name) => `float ${sanitizeCIdentifier(name, 'arg')}`);

    ctx.localVarTypes = new Map<string, VarCType>();
    ctx.declaredLocalVarIds = new Set<string>();
    for (const paramId of getProcedureParamIds(proc)) {
      ctx.localVarTypes.set(paramId, 'float');
      ctx.declaredLocalVarIds.add(paramId);
    }
    // Pre-scan local_var_declare inside this procedure so return type inference knows local types
    for (const desc of proc.getDescendants(false)) {
      if (desc.type === 'local_var_declare' && desc.isEnabled()) {
        const varId = String(desc.getFieldValue('VAR') ?? '');
        const declType = (String(desc.getFieldValue('TYPE') ?? 'int') as VarCType) || 'int';
        if (varId && !ctx.localVarTypes.has(varId)) {
          ctx.localVarTypes.set(varId, declType);
        }
      }
    }

    if (proc.type === 'procedures_defreturn') {
      const returnBlock = proc.getInputTargetBlock('RETURN');
      const retType = inferExprType(returnBlock, ctx);
      ctx.currentSection = 'value_fn';
      ctx.currentReturnType = retType;
      ctx.cLoopDepth = 0;
      const bodyCode = generateStatementChain(proc.getInputTargetBlock('STACK'), ctx);
      const retExpr = generateValue(returnBlock, ctx, retType === 'String' ? '""' : '0');
      const fullBody = [bodyCode, markBlock(proc.id, `return ${retExpr};`)]
        .filter(Boolean)
        .join('\n');
      functionDefs.push(
        markBlock(
          proc.id,
          `${retType} ${cName}(${paramDecls.join(', ')}) {\n${indentBlock(fullBody)}\n}`,
        ),
      );
    } else {
      ctx.currentSection = 'void_fn';
      ctx.cLoopDepth = 0;
      const bodyCode = generateStatementChain(proc.getInputTargetBlock('STACK'), ctx);
      functionDefs.push(
        markBlock(
          proc.id,
          `void ${cName}(${paramDecls.join(', ')}) {\n${bodyCode ? indentBlock(bodyCode) + '\n' : ''}}`,
        ),
      );
    }
  }

  ctx.localVarTypes = new Map<string, VarCType>();
  ctx.declaredLocalVarIds = new Set<string>();

  const setupHatIds: string[] = [];
  const loopHatIds: string[] = [];

  // 2. Generate event hat stacks
  for (const top of topBlocks) {
    if (!top.isEnabled()) continue;

    if (top.type === 'arduino_setup') {
      setupHatIds.push(top.id);
      ctx.currentSection = 'setup';
      ctx.cLoopDepth = 0;
      ctx.localVarTypes = new Map<string, VarCType>();
      ctx.declaredLocalVarIds = new Set<string>();
      const body = generateStatementChain(top.getNextBlock(), ctx);
      if (body) setupChunks.push(body);
    } else if (top.type === 'arduino_loop') {
      loopHatIds.push(top.id);
      ctx.currentSection = 'loop';
      ctx.cLoopDepth = 0;
      ctx.localVarTypes = new Map<string, VarCType>();
      ctx.declaredLocalVarIds = new Set<string>();
      const body = generateStatementChain(top.getNextBlock(), ctx);
      if (body) loopChunks.push(body);
    } else if (top.type === 'scratch_when_flag_clicked') {
      setupHatIds.push(top.id);
      // Split Scratch 3 "when flag clicked" stack at top-level "forever" block:
      // blocks before forever -> setup(); blocks inside forever -> loop().
      const beforeForever: string[] = [];
      let current = top.getNextBlock();
      let foundForever = false;

      ctx.currentSection = 'setup';
      ctx.cLoopDepth = 0;
      ctx.localVarTypes = new Map<string, VarCType>();
      ctx.declaredLocalVarIds = new Set<string>();
      while (current) {
        if (current.type === 'control_forever' && current.isEnabled()) {
          foundForever = true;
          loopHatIds.push(current.id);
          ctx.currentSection = 'loop';
          ctx.cLoopDepth = 0;
          ctx.localVarTypes = new Map<string, VarCType>();
          ctx.declaredLocalVarIds = new Set<string>();
          const foreverBody = generateStatementChain(current.getInputTargetBlock('BODY'), ctx);
          if (foreverBody) loopChunks.push(foreverBody);
          break;
        }
        const stmt = generateSingleStatement(current, ctx);
        if (stmt) beforeForever.push(markBlock(current.id, stmt));
        current = current.getNextBlock();
      }

      if (beforeForever.length > 0) {
        setupChunks.push(beforeForever.join('\n'));
      }
      if (!foundForever && beforeForever.length > 0) {
        ctx.diagnostics.push({
          severity: 'info',
          message:
            '「當綠旗被點擊時」未包含「重複無限次」積木，因此程式僅在 setup() 執行一次。',
          blockId: top.id,
        });
      }
    } else if (
      top.type !== 'procedures_defnoreturn' &&
      top.type !== 'procedures_defreturn'
    ) {
      detachedCount++;
    }
  }

  if (detachedCount > 0) {
    ctx.diagnostics.push({
      severity: 'warning',
      message: `工作區中有 ${detachedCount} 組積木未連接到事件起點（當綠旗被點擊 / setup / loop），不會編譯進 C 程式碼。`,
    });
  }

  // 3. Collect global variables (exclude variables that are ONLY used as procedure params or locals)
  const usedGlobalVarIds = new Set<string>();
  for (const block of allBlocks) {
    if (
      block.type === 'variables_get' ||
      block.type === 'variables_set' ||
      block.type === 'math_change'
    ) {
      const varId = String(block.getFieldValue('VAR') ?? '');
      const isParamOnly = procParamIds.has(varId) && !usedOutsideProcVarIds.has(varId);
      const isLocalOnly =
        (procLocalVarIds.has(varId) && !usedOutsideProcVarIds.has(varId)) ||
        topLevelLocalDeclaredIds.has(varId);
      if (varId && !isParamOnly && !isLocalOnly) {
        usedGlobalVarIds.add(varId);
      }
    }
  }

  const globalVarDecls: string[] = [];
  const declaredVariables: DeclaredVariableInfo[] = [];
  for (const v of allVars) {
    const id = v.getId();
    // 若函式參數或區域變數在函式外部（setup/loop）也被使用，必須宣告對應全域變數以免編譯失敗
    if (procParamIds.has(id) && !usedOutsideProcVarIds.has(id)) continue;
    if (procLocalVarIds.has(id) && !usedOutsideProcVarIds.has(id)) continue;
    if (topLevelLocalDeclaredIds.has(id)) continue;
    // Emit declared variables if used (or all non-local variables so beginners see them immediately)
    const cName = getVarCName(ctx, id);
    const cType = ctx.varTypeById.get(id) ?? 'int';
    const initVal = cType === 'String' ? '""' : cType === 'float' ? '0.0' : '0';
    const note = cName !== v.name ? ` // 變數：${v.name}` : '';
    if (usedGlobalVarIds.has(id) || allVars.length <= 16) {
      globalVarDecls.push(`${cType} ${cName} = ${initVal};${note}`);
      declaredVariables.push({
        id,
        name: v.name,
        cName,
        cType,
      });
    }
  }

  // 4. Auto-generated setup() initialization lines
  const autoSetupLines: string[] = [];

  if (ctx.usesBoard5016B) {
    ctx.includes.add('#include <Board5016B.h>');
    autoSetupLines.push('board5016B.begin();');
  }

  if (ctx.usesSerial && !ctx.explicitSerialBegin) {
    autoSetupLines.push('Serial.begin(9600);');
  }

  if (ctx.usesRandom) {
    autoSetupLines.push('randomSeed(analogRead(A0));');
  }

  // Auto pinMode lines (only for pins not explicitly configured via arduino_pin_mode)
  for (const usage of ctx.pinModes.values()) {
    if (usage.explicit) continue;
    if (usage.mode === 'OUTPUT' || usage.mode === 'INPUT' || usage.mode === 'INPUT_PULLUP') {
      autoSetupLines.push(`pinMode(${usage.pin}, ${usage.mode});`);
    }
  }

  // Servo attach lines
  const servoDecls: string[] = [];
  for (const pin of Array.from(ctx.servoPins).sort()) {
    servoDecls.push(`Servo servo_${pin};`);
    autoSetupLines.push(`servo_${pin}.attach(${pin});`);
  }

  // 5. Assemble final Arduino .ino file
  const sections: string[] = [];

  sections.push(
    '// 由 Scratch 3 → Arduino C/C++ 即時轉譯器自動產生',
  );

  if (ctx.includes.size > 0) {
    sections.push(Array.from(ctx.includes).sort().join('\n'));
  }

  if (ctx.usesBoard5016B) {
    sections.push('Board5016B board5016B;');
  }

  if (servoDecls.length > 0) {
    sections.push(servoDecls.join('\n'));
  }

  if (globalVarDecls.length > 0) {
    sections.push(`// 全域變數\n${globalVarDecls.join('\n')}`);
  }

  if (ctx.usesUltrasonic) {
    sections.push(
      [
        '// HC-SR04 超音波測距輔助函式（回傳公分）',
        'float readUltrasonicCm(int trigPin, int echoPin) {',
        '  digitalWrite(trigPin, LOW);',
        '  delayMicroseconds(2);',
        '  digitalWrite(trigPin, HIGH);',
        '  delayMicroseconds(10);',
        '  digitalWrite(trigPin, LOW);',
        '  unsigned long duration = pulseIn(echoPin, HIGH, 30000UL);',
        '  if (duration == 0) return -1.0;',
        '  return duration * 0.0343 / 2.0;',
        '}',
      ].join('\n'),
    );
  }

  if (functionDefs.length > 0) {
    sections.push(`// 自訂函式\n${functionDefs.join('\n\n')}`);
  }

  const setupMarker = setupHatIds.map((id) => `\u0001BLK:${id}\u0002`).join('');
  const allSetupBody = [...autoSetupLines, ...setupChunks].filter(Boolean).join('\n');
  sections.push(
    `${setupMarker}void setup() {\n${allSetupBody ? indentBlock(allSetupBody) + '\n' : '  // 初始化設定\n'}}`,
  );

  const loopMarker = loopHatIds.map((id) => `\u0001BLK:${id}\u0002`).join('');
  const allLoopBody = loopChunks.filter(Boolean).join('\n\n');
  sections.push(
    `${loopMarker}void loop() {\n${allLoopBody ? indentBlock(allLoopBody) + '\n' : '  // 主迴圈\n'}}`,
  );

  const rawCode = sections.join('\n\n') + '\n';
  const { code, blockLineMap } = stripBlockMarkersAndBuildMap(rawCode);

  return {
    code,
    blockLineMap,
    variables: declaredVariables,
    diagnostics: ctx.diagnostics,
    errorBlockIds,
    pinBlocks: ctx.pinBlocks,
    stats: {
      blockCount: allBlocks.length,
      variableCount: globalVarDecls.length,
      functionCount: functionDefs.length,
      usedPins: Array.from(ctx.pinModes.values()),
      usesSerial: ctx.usesSerial,
      usesServo: ctx.servoPins.size > 0,
      usesUltrasonic: ctx.usesUltrasonic,
      usesBoard5016B: ctx.usesBoard5016B,
    },
  };
}

import * as Blockly from 'blockly';
import type {
  DeclaredVariableInfo,
  TranspileResult,
  VarCType,
} from '../generator/arduinoGenerator';

export type SimValue = number | string | boolean;

export interface SimBlockNode {
  id: string;
  type: string;
  enabled: boolean;
  fields: Record<string, string | number | boolean>;
  inputs: Record<string, SimBlockNode | null>;
  next: SimBlockNode | null;
  procedureName?: string;
  paramIds?: string[];
}

export interface SimProgram {
  setupChains: Array<{ hatId: string; first: SimBlockNode | null }>;
  loopChains: Array<{ hatId: string; first: SimBlockNode | null }>;
  procedures: Record<string, SimBlockNode>;
  variables: DeclaredVariableInfo[];
  blockLineMap: Record<string, number[]>;
  usesBoard5016B?: boolean;
}

export interface SimVariableState {
  id: string;
  name: string;
  cName: string;
  cType: VarCType;
  value: SimValue;
  prevValue: SimValue | null;
  changedAtStep: number;
}

export interface SimPinState {
  pin: string;
  mode: string;
  value: number;
}

export interface SimSerialEntry {
  id: number;
  ts: number;
  text: string;
  complete: boolean;
}

export interface SimSensorInputs {
  digital: Record<string, number>;
  analog: Record<string, number>;
  ultrasonicCm: number;
  temperature?: number;
  humidity?: number;
  lux?: number;
  hall?: number;
  joyX?: number;
  joyY?: number;
  joyPressed?: boolean;
}

export interface SimBoard5016BState {
  motorSpeed: number; // -255..255
  servoAngle: number; // 0..180
  buzzerOn: boolean;
  buzzerFreq: number;
  stripPixels: string[]; // 8 hex strings
  matrixRows: number[]; // 8 row bitmasks (0..255)
  oledLines: string[]; // 4 display rows
}

export function createDefaultBoard5016BState(): SimBoard5016BState {
  return {
    motorSpeed: 0,
    servoAngle: 90,
    buzzerOn: false,
    buzzerFreq: 0,
    stripPixels: Array.from({ length: 8 }, () => '#1e293b'),
    matrixRows: [0, 0, 0, 0, 0, 0, 0, 0],
    oledLines: ['', '', '', ''],
  };
}

export interface SimSnapshot {
  phase: 'idle' | 'running' | 'paused' | 'finished';
  activeBlockId: string | null;
  activeLines: number[];
  stepCount: number;
  loopIteration: number;
  virtualMillis: number;
  variables: Record<string, SimVariableState>;
  pins: Record<string, SimPinState>;
  servos: Record<string, number>;
  buzzer: { pin: string; freq: number; active: boolean } | null;
  board5016B: SimBoard5016BState;
  serialLines: SimSerialEntry[];
  statusMessage: string;
  suggestedDelayMs: number;
  haltedReason?: string | null;
}

export interface SimPinReadProvider {
  readDigital?: (pin: string, pins: Record<string, SimPinState>) => 0 | 1 | undefined;
  readAnalog?: (pin: string, pins: Record<string, SimPinState>) => number | undefined;
  readUltrasonicCm?: (
    trigPin?: string,
    echoPin?: string,
    pins?: Record<string, SimPinState>,
  ) => number | undefined;
  readHall?: (pins?: Record<string, SimPinState>) => number | undefined;
  readLightLux?: (pins?: Record<string, SimPinState>) => number | undefined;
  readTemperatureC?: (pins?: Record<string, SimPinState>) => number | undefined;
  readHumidity?: (pins?: Record<string, SimPinState>) => number | undefined;
  readJoystickX?: (pins?: Record<string, SimPinState>) => number | undefined;
  readJoystickY?: (pins?: Record<string, SimPinState>) => number | undefined;
  readJoystickPressed?: (pins?: Record<string, SimPinState>) => boolean | undefined;
}

interface ProcedureBlockLike extends Blockly.Block {
  getProcedureCall?: () => string;
}

function snapshotBlock(block: Blockly.Block | null): SimBlockNode | null {
  if (!block) return null;

  const fields: Record<string, string | number | boolean> = {};
  for (const input of block.inputList) {
    for (const field of input.fieldRow) {
      if (field.name) {
        const val = field.getValue();
        if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
          fields[field.name] = val;
        } else if (val !== null && val !== undefined) {
          fields[field.name] = String(val);
        }
      }
    }
  }

  const inputs: Record<string, SimBlockNode | null> = {};
  for (const input of block.inputList) {
    if (input.name && input.connection) {
      inputs[input.name] = snapshotBlock(input.connection.targetBlock());
    }
  }

  const procLike = block as ProcedureBlockLike;
  const procedureName =
    block.type === 'procedures_callnoreturn' || block.type === 'procedures_callreturn'
      ? procLike.getProcedureCall?.() ?? String(block.getFieldValue('NAME') ?? '')
      : block.type === 'procedures_defnoreturn' || block.type === 'procedures_defreturn'
        ? String(block.getFieldValue('NAME') ?? '')
        : undefined;

  const paramIds =
    block.type === 'procedures_defnoreturn' || block.type === 'procedures_defreturn'
      ? block.getVarModels().map((m) => m.getId())
      : undefined;

  return {
    id: block.id,
    type: block.type,
    enabled: block.isEnabled(),
    fields,
    inputs,
    next: snapshotBlock(block.getNextBlock()),
    procedureName,
    paramIds,
  };
}

/**
 * Captures an immutable execution AST from a Blockly workspace and its transpile metadata.
 */
export function extractSimProgram(
  workspace: Blockly.Workspace,
  transpile: TranspileResult,
): SimProgram {
  const topBlocks = workspace.getTopBlocks(true);
  const setupChains: Array<{ hatId: string; first: SimBlockNode | null }> = [];
  const loopChains: Array<{ hatId: string; first: SimBlockNode | null }> = [];
  const procedures: Record<string, SimBlockNode> = {};

  for (const top of topBlocks) {
    if (!top.isEnabled()) continue;

    if (top.type === 'procedures_defnoreturn' || top.type === 'procedures_defreturn') {
      const node = snapshotBlock(top);
      if (node && node.procedureName) {
        procedures[node.procedureName] = node;
      }
    } else if (top.type === 'arduino_setup') {
      setupChains.push({
        hatId: top.id,
        first: snapshotBlock(top.getNextBlock()),
      });
    } else if (top.type === 'arduino_loop') {
      loopChains.push({
        hatId: top.id,
        first: snapshotBlock(top.getNextBlock()),
      });
    } else if (top.type === 'scratch_when_flag_clicked') {
      // Match arduinoGenerator split: statements before top-level control_forever -> setup(),
      // statements inside control_forever -> loop().
      const fullFirst = snapshotBlock(top.getNextBlock());
      let setupHead: SimBlockNode | null = null;
      let setupTail: SimBlockNode | null = null;
      let curr = fullFirst;

      while (curr) {
        if (curr.type === 'control_forever' && curr.enabled) {
          loopChains.push({
            hatId: curr.id,
            first: curr.inputs.BODY ?? null,
          });
          break;
        }
        const clone: SimBlockNode = { ...curr, next: null };
        if (!setupHead) {
          setupHead = clone;
          setupTail = clone;
        } else if (setupTail) {
          setupTail.next = clone;
          setupTail = clone;
        }
        curr = curr.next;
      }

      setupChains.push({ hatId: top.id, first: setupHead });
    }
  }

  return {
    setupChains,
    loopChains,
    procedures,
    variables: transpile.variables,
    blockLineMap: transpile.blockLineMap,
    usesBoard5016B: transpile.stats.usesBoard5016B,
  };
}

import JSZip from 'jszip';
import type {
  Sb3Block,
  Sb3ImportResult,
  Sb3Input,
  Sb3Primitive,
  Sb3ProjectJson,
  Sb3Target,
  Sb3TargetSummary,
} from './sb3Types';

interface BlocklyJsonBlock {
  type: string;
  id?: string;
  x?: number;
  y?: number;
  fields?: Record<string, unknown>;
  inputs?: Record<string, { block?: BlocklyJsonBlock; shadow?: BlocklyJsonBlock }>;
  next?: { block: BlocklyJsonBlock };
  extraState?: Record<string, unknown>;
}

function isSb3Block(entry: unknown): entry is Sb3Block {
  return (
    typeof entry === 'object' &&
    entry !== null &&
    !Array.isArray(entry) &&
    typeof (entry as Sb3Block).opcode === 'string'
  );
}

/**
 * Extracts and parses project.json from an uploaded Scratch 3 (.sb3) archive.
 */
export async function parseSb3File(fileData: ArrayBuffer | Uint8Array): Promise<Sb3ProjectJson> {
  const zip = await JSZip.loadAsync(fileData);
  const projectFile = zip.file('project.json');
  if (!projectFile) {
    throw new Error('無效的 .sb3 檔案：找不到 project.json');
  }
  const text = await projectFile.async('string');
  const parsed = JSON.parse(text) as Sb3ProjectJson;
  if (!parsed || !Array.isArray(parsed.targets)) {
    throw new Error('無效的 Scratch 3 專案格式：缺少 targets 陣列');
  }
  return parsed;
}

/**
 * Returns summaries of all targets (Stage + Sprites) in a parsed Scratch 3 project.
 */
export function listSb3Targets(project: Sb3ProjectJson): Sb3TargetSummary[] {
  return project.targets.map((target, index) => {
    const blocks = Object.values(target.blocks ?? {}).filter(isSb3Block);
    const nonShadowBlocks = blocks.filter((b) => !b.shadow);
    const topHatCount = nonShadowBlocks.filter(
      (b) => b.topLevel && (b.opcode.startsWith('event_') || b.opcode === 'procedures_definition'),
    ).length;

    return {
      index,
      name: target.isStage ? `${target.name || '舞台'} (舞台)` : target.name || `角色 ${index}`,
      isStage: target.isStage,
      blockCount: nonShadowBlocks.length,
      topHatCount,
      variableCount: Object.keys(target.variables ?? {}).length,
    };
  });
}

function makeNumberBlock(num: number): BlocklyJsonBlock {
  return {
    type: 'op_number',
    fields: { NUM: Number.isFinite(num) ? num : 0 },
  };
}

function makeTextBlock(text: string): BlocklyJsonBlock {
  return {
    type: 'op_text',
    fields: { TEXT: text },
  };
}

function makeCommentBlock(text: string): BlocklyJsonBlock {
  return {
    type: 'arduino_comment',
    fields: { TEXT: text },
  };
}

/**
 * Converts a single Scratch 3 target (Sprite or Stage) into a Blockly workspace JSON state.
 */
export function convertSb3TargetToWorkspace(
  project: Sb3ProjectJson,
  targetIndex: number,
): Sb3ImportResult {
  const target: Sb3Target | undefined = project.targets[targetIndex];
  if (!target) {
    throw new Error(`找不到索引為 ${targetIndex} 的 Scratch 角色`);
  }

  const allBlocks = target.blocks ?? {};
  const unsupportedSet = new Set<string>();
  const warnings: string[] = [];
  let convertedBlocks = 0;

  // Collect global (stage) + local (sprite) variables into Blockly variables array
  const variablesMap = new Map<string, { name: string; id: string }>();
  const stageTarget = project.targets.find((t) => t.isStage);
  const registerVarsFrom = (t?: Sb3Target) => {
    if (!t?.variables) return;
    for (const [id, tuple] of Object.entries(t.variables)) {
      if (Array.isArray(tuple) && typeof tuple[0] === 'string') {
        variablesMap.set(id, { id, name: tuple[0] });
      }
    }
  };
  registerVarsFrom(stageTarget);
  if (target !== stageTarget) {
    registerVarsFrom(target);
  }

  function ensureVariable(idOrName: string, fallbackName?: string): { id: string; name: string } {
    if (variablesMap.has(idOrName)) {
      return variablesMap.get(idOrName)!;
    }
    for (const existing of variablesMap.values()) {
      if (existing.name === idOrName) return existing;
    }
    const id = idOrName || `sb3_var_${variablesMap.size + 1}`;
    const name = fallbackName || idOrName || `變數${variablesMap.size + 1}`;
    const entry = { id, name };
    variablesMap.set(id, entry);
    return entry;
  }

  function getBlock(id: string | null | undefined): Sb3Block | null {
    if (!id) return null;
    const raw = allBlocks[id];
    return isSb3Block(raw) ? raw : null;
  }

  function convertPrimitive(prim: Sb3Primitive, preferNumber: boolean): BlocklyJsonBlock {
    const [tag, rawValue, maybeVarId] = prim;
    if (tag === 12) {
      // Variable reporter primitive: [12, varName, varId]
      const varEntry = ensureVariable(maybeVarId || String(rawValue), String(rawValue));
      return {
        type: 'variables_get',
        fields: { VAR: { id: varEntry.id } },
      };
    }
    if (tag >= 4 && tag <= 8) {
      return makeNumberBlock(Number(rawValue));
    }
    const strVal = String(rawValue ?? '');
    if (preferNumber && strVal.trim() !== '' && !Number.isNaN(Number(strVal))) {
      return makeNumberBlock(Number(strVal));
    }
    return makeTextBlock(strVal);
  }

  function convertValueInput(
    input: Sb3Input | undefined,
    preferNumber = false,
  ): BlocklyJsonBlock | undefined {
    if (!input || !Array.isArray(input) || input.length < 2) return undefined;
    const val = input[1];
    if (typeof val === 'string') {
      const childBlock = getBlock(val);
      if (childBlock) return convertReporter(childBlock);
      return undefined;
    }
    if (Array.isArray(val)) {
      return convertPrimitive(val, preferNumber);
    }
    return undefined;
  }

  function wrapInput(
    input: Sb3Input | undefined,
    preferNumber: boolean,
    defaultBlock: BlocklyJsonBlock,
  ): { block: BlocklyJsonBlock } {
    return { block: convertValueInput(input, preferNumber) ?? defaultBlock };
  }

  function convertReporter(block: Sb3Block): BlocklyJsonBlock {
    convertedBlocks++;
    switch (block.opcode) {
      case 'math_number':
      case 'math_positive_number':
      case 'math_whole_number':
      case 'math_integer':
      case 'math_angle':
        return makeNumberBlock(Number(block.fields?.NUM?.[0] ?? 0));

      case 'text':
        return makeTextBlock(String(block.fields?.TEXT?.[0] ?? ''));

      case 'operator_add':
      case 'operator_subtract':
      case 'operator_multiply':
      case 'operator_divide': {
        const opMap: Record<string, string> = {
          operator_add: '+',
          operator_subtract: '-',
          operator_multiply: '*',
          operator_divide: '/',
        };
        return {
          type: 'op_arithmetic',
          fields: { OP: opMap[block.opcode] },
          inputs: {
            A: wrapInput(block.inputs.NUM1, true, makeNumberBlock(0)),
            B: wrapInput(block.inputs.NUM2, true, makeNumberBlock(0)),
          },
        };
      }

      case 'operator_mod':
        return {
          type: 'op_modulo',
          inputs: {
            A: wrapInput(block.inputs.NUM1, true, makeNumberBlock(0)),
            B: wrapInput(block.inputs.NUM2, true, makeNumberBlock(1)),
          },
        };

      case 'operator_random':
        return {
          type: 'op_random',
          inputs: {
            FROM: wrapInput(block.inputs.FROM, true, makeNumberBlock(1)),
            TO: wrapInput(block.inputs.TO, true, makeNumberBlock(10)),
          },
        };

      case 'operator_gt':
      case 'operator_lt':
      case 'operator_equals': {
        const opMap: Record<string, string> = {
          operator_gt: '>',
          operator_lt: '<',
          operator_equals: '==',
        };
        return {
          type: 'op_compare',
          fields: { OP: opMap[block.opcode] },
          inputs: {
            A: wrapInput(block.inputs.OPERAND1, true, makeNumberBlock(0)),
            B: wrapInput(block.inputs.OPERAND2, true, makeNumberBlock(0)),
          },
        };
      }

      case 'operator_and':
      case 'operator_or':
        return {
          type: 'op_logic',
          fields: { OP: block.opcode === 'operator_and' ? '&&' : '||' },
          inputs: {
            A: wrapInput(block.inputs.OPERAND1, false, {
              type: 'op_boolean',
              fields: { BOOL: 'false' },
            }),
            B: wrapInput(block.inputs.OPERAND2, false, {
              type: 'op_boolean',
              fields: { BOOL: 'false' },
            }),
          },
        };

      case 'operator_not':
        return {
          type: 'op_not',
          inputs: {
            A: wrapInput(block.inputs.OPERAND, false, {
              type: 'op_boolean',
              fields: { BOOL: 'false' },
            }),
          },
        };

      case 'operator_join':
        return {
          type: 'op_join',
          inputs: {
            A: wrapInput(block.inputs.STRING1, false, makeTextBlock('')),
            B: wrapInput(block.inputs.STRING2, false, makeTextBlock('')),
          },
        };

      case 'operator_round':
        return {
          type: 'op_math_func',
          fields: { FUNC: 'round' },
          inputs: {
            NUM: wrapInput(block.inputs.NUM, true, makeNumberBlock(0)),
          },
        };

      case 'operator_mathop': {
        const scratchFn = String(block.fields?.OPERATOR?.[0] ?? 'abs');
        const supported = new Set(['abs', 'floor', 'ceil', 'sqrt', 'sin', 'cos', 'tan']);
        const fn = supported.has(scratchFn) ? scratchFn : 'abs';
        if (!supported.has(scratchFn)) {
          unsupportedSet.add(`operator_mathop:${scratchFn}`);
        }
        return {
          type: 'op_math_func',
          fields: { FUNC: fn },
          inputs: {
            NUM: wrapInput(block.inputs.NUM, true, makeNumberBlock(0)),
          },
        };
      }

      case 'data_variable': {
        const varName = String(block.fields?.VARIABLE?.[0] ?? 'x');
        const varId = String(block.fields?.VARIABLE?.[1] ?? varName);
        const entry = ensureVariable(varId, varName);
        return {
          type: 'variables_get',
          fields: { VAR: { id: entry.id } },
        };
      }

      case 'sensing_timer':
        return {
          type: 'op_arithmetic',
          fields: { OP: '/' },
          inputs: {
            A: { block: { type: 'arduino_millis' } },
            B: { block: makeNumberBlock(1000) },
          },
        };

      default:
        unsupportedSet.add(block.opcode);
        return makeNumberBlock(0);
    }
  }

  function convertStatementChain(firstId: string | null | undefined): BlocklyJsonBlock | undefined {
    let head: BlocklyJsonBlock | undefined;
    let tail: BlocklyJsonBlock | undefined;
    let currentId: string | null | undefined = firstId;

    while (currentId) {
      const sb3Block = getBlock(currentId);
      if (!sb3Block) break;

      const converted = convertStatement(sb3Block);
      if (converted) {
        if (!head) {
          head = converted;
          tail = converted;
        } else if (tail) {
          // Walk to end of tail in case convertStatement returned a mini-chain
          let end = tail;
          while (end.next?.block) end = end.next.block;
          end.next = { block: converted };
          tail = converted;
        }
      }

      currentId = sb3Block.next;
    }

    return head;
  }

  function getSubstackHead(input: Sb3Input | undefined): BlocklyJsonBlock | undefined {
    if (!input || typeof input[1] !== 'string') return undefined;
    return convertStatementChain(input[1]);
  }

  function convertStatement(block: Sb3Block): BlocklyJsonBlock | null {
    convertedBlocks++;

    switch (block.opcode) {
      case 'control_wait':
        return {
          type: 'control_wait_sec',
          inputs: {
            DURATION: wrapInput(block.inputs.DURATION, true, makeNumberBlock(1)),
          },
        };

      case 'control_forever': {
        const body = getSubstackHead(block.inputs.SUBSTACK);
        return {
          type: 'control_forever',
          inputs: body ? { BODY: { block: body } } : undefined,
        };
      }

      case 'control_repeat': {
        const body = getSubstackHead(block.inputs.SUBSTACK);
        return {
          type: 'control_repeat',
          inputs: {
            TIMES: wrapInput(block.inputs.TIMES, true, makeNumberBlock(10)),
            ...(body ? { BODY: { block: body } } : {}),
          },
        };
      }

      case 'control_if': {
        const thenHead = getSubstackHead(block.inputs.SUBSTACK);
        return {
          type: 'control_if',
          inputs: {
            CONDITION: wrapInput(block.inputs.CONDITION, false, {
              type: 'op_boolean',
              fields: { BOOL: 'false' },
            }),
            ...(thenHead ? { THEN: { block: thenHead } } : {}),
          },
        };
      }

      case 'control_if_else': {
        const thenHead = getSubstackHead(block.inputs.SUBSTACK);
        const elseHead = getSubstackHead(block.inputs.SUBSTACK2);
        return {
          type: 'control_if_else',
          inputs: {
            CONDITION: wrapInput(block.inputs.CONDITION, false, {
              type: 'op_boolean',
              fields: { BOOL: 'false' },
            }),
            ...(thenHead ? { THEN: { block: thenHead } } : {}),
            ...(elseHead ? { ELSE: { block: elseHead } } : {}),
          },
        };
      }

      case 'control_wait_until':
        return {
          type: 'control_wait_until',
          inputs: {
            CONDITION: wrapInput(block.inputs.CONDITION, false, {
              type: 'op_boolean',
              fields: { BOOL: 'true' },
            }),
          },
        };

      case 'control_repeat_until': {
        const body = getSubstackHead(block.inputs.SUBSTACK);
        return {
          type: 'control_repeat_until',
          inputs: {
            CONDITION: wrapInput(block.inputs.CONDITION, false, {
              type: 'op_boolean',
              fields: { BOOL: 'true' },
            }),
            ...(body ? { BODY: { block: body } } : {}),
          },
        };
      }

      case 'control_stop': {
        const stopOption = String(block.fields?.STOP_OPTION?.[0] ?? 'all');
        if (stopOption === 'other scripts in sprite') {
          warnings.push('Scratch 的「停止這個角色的其他程式」在單執行緒 Arduino 無直接對應，已保留為註解。');
          return makeCommentBlock('[Scratch: 停止這個角色的其他程式]');
        }
        return { type: 'control_stop' };
      }

      case 'data_setvariableto': {
        const varName = String(block.fields?.VARIABLE?.[0] ?? 'x');
        const varId = String(block.fields?.VARIABLE?.[1] ?? varName);
        const entry = ensureVariable(varId, varName);
        return {
          type: 'variables_set',
          fields: { VAR: { id: entry.id } },
          inputs: {
            VALUE: wrapInput(block.inputs.VALUE, true, makeNumberBlock(0)),
          },
        };
      }

      case 'data_changevariableby': {
        const varName = String(block.fields?.VARIABLE?.[0] ?? 'x');
        const varId = String(block.fields?.VARIABLE?.[1] ?? varName);
        const entry = ensureVariable(varId, varName);
        return {
          type: 'math_change',
          fields: { VAR: { id: entry.id } },
          inputs: {
            DELTA: wrapInput(block.inputs.VALUE, true, makeNumberBlock(1)),
          },
        };
      }

      // Map Scratch "say / think" to Arduino Serial.println so students see output immediately!
      case 'looks_say':
      case 'looks_think':
        return {
          type: 'serial_println',
          inputs: {
            TEXT: wrapInput(block.inputs.MESSAGE, false, makeTextBlock('Hello!')),
          },
        };

      case 'looks_sayforsecs':
      case 'looks_thinkforsecs': {
        const printBlock: BlocklyJsonBlock = {
          type: 'serial_println',
          inputs: {
            TEXT: wrapInput(block.inputs.MESSAGE, false, makeTextBlock('Hello!')),
          },
          next: {
            block: {
              type: 'control_wait_sec',
              inputs: {
                DURATION: wrapInput(block.inputs.SECS, true, makeNumberBlock(2)),
              },
            },
          },
        };
        return printBlock;
      }

      case 'procedures_call': {
        const proccode = block.mutation?.proccode ?? 'customBlock';
        const cleanName = proccode.replace(/%[sbn]/g, '').trim() || 'customBlock';
        return makeCommentBlock(`呼叫 Scratch 自訂函式：${cleanName}`);
      }

      default:
        unsupportedSet.add(block.opcode);
        return makeCommentBlock(`[未對應 Scratch 積木: ${block.opcode}]`);
    }
  }

  // Walk top-level blocks in the selected target
  const workspaceTopBlocks: BlocklyJsonBlock[] = [];
  let layoutY = 36;

  for (const [blockId, rawEntry] of Object.entries(allBlocks)) {
    if (!isSb3Block(rawEntry) || !rawEntry.topLevel || rawEntry.shadow) {
      continue;
    }

    if (rawEntry.opcode === 'event_whenflagclicked') {
      convertedBlocks++;
      const nextChain = convertStatementChain(rawEntry.next);
      workspaceTopBlocks.push({
        type: 'scratch_when_flag_clicked',
        x: 40,
        y: layoutY,
        ...(nextChain ? { next: { block: nextChain } } : {}),
      });
      layoutY += 260;
    } else if (rawEntry.opcode.startsWith('event_')) {
      convertedBlocks++;
      warnings.push(
        `事件積木「${rawEntry.opcode}」已轉為「當綠旗被點擊時」起點並附上註解說明。`,
      );
      const nextChain = convertStatementChain(rawEntry.next);
      const commentHeader = makeCommentBlock(`原 Scratch 事件：${rawEntry.opcode}`);
      if (nextChain) {
        commentHeader.next = { block: nextChain };
      }
      workspaceTopBlocks.push({
        type: 'scratch_when_flag_clicked',
        x: 40,
        y: layoutY,
        next: { block: commentHeader },
      });
      layoutY += 260;
    } else if (rawEntry.opcode === 'procedures_definition') {
      const protoInput = rawEntry.inputs?.custom_block;
      const protoId = typeof protoInput?.[1] === 'string' ? protoInput[1] : null;
      const protoBlock = getBlock(protoId);
      const proccode = protoBlock?.mutation?.proccode ?? `proc_${blockId.slice(0, 4)}`;
      const cleanName = proccode.replace(/%[sbn]/g, '').trim() || 'myBlock';
      const bodyChain = convertStatementChain(rawEntry.next);

      workspaceTopBlocks.push({
        type: 'procedures_defnoreturn',
        x: 420,
        y: layoutY,
        fields: { NAME: cleanName },
        ...(bodyChain ? { inputs: { STACK: { block: bodyChain } } } : {}),
      });
      layoutY += 220;
    }
  }

  if (workspaceTopBlocks.length === 0) {
    warnings.push('此角色中沒有找到 Scratch 事件起點積木，已建立預設「當綠旗被點擊時」起點。');
    workspaceTopBlocks.push({
      type: 'scratch_when_flag_clicked',
      x: 40,
      y: 40,
    });
  }

  const unsupportedOpcodes = Array.from(unsupportedSet);
  if (unsupportedOpcodes.length > 0) {
    warnings.push(
      `有 ${unsupportedOpcodes.length} 種舞台／外觀類 Scratch 積木無法直接對應硬體指令，已自動保留為 C 語言註解。`,
    );
  }

  const workspaceState: Record<string, unknown> = {
    blocks: {
      languageVersion: 0,
      blocks: workspaceTopBlocks,
    },
    ...(variablesMap.size > 0
      ? {
          variables: Array.from(variablesMap.values()).map((v) => ({
            name: v.name,
            id: v.id,
          })),
        }
      : {}),
  };

  return {
    targetName: target.name || (target.isStage ? '舞台' : '角色'),
    workspaceState,
    convertedBlocks,
    unsupportedOpcodes,
    warnings,
  };
}

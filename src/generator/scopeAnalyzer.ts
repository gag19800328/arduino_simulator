import * as Blockly from 'blockly';

export type DiagnosticSeverity = 'info' | 'warning' | 'error';

export interface TranspileDiagnostic {
  severity: DiagnosticSeverity;
  message: string;
  blockId?: string;
}

export interface ScopeAnalysisResult {
  procBlockSet: Set<Blockly.Block>;
  procParamIds: Set<string>;
  procLocalVarIds: Set<string>;
  topLevelLocalDeclaredIds: Set<string>;
  usedOutsideProcVarIds: Set<string>;
  scopeDiagnostics: TranspileDiagnostic[];
  errorBlockIds: string[];
}

function getProcedureParamIds(block: Blockly.Block): Set<string> {
  return new Set(block.getVarModels().map((v) => v.getId()));
}

function collectSubtreeVarActivity(
  root: Blockly.Block,
  declaredMap: Map<string, string>,
  refsMap: Map<string, string[]>,
): void {
  const visit = (block: Blockly.Block | null) => {
    if (!block || !block.isEnabled()) return;
    if (block.type === 'local_var_declare') {
      const varId = String(block.getFieldValue('VAR') ?? '');
      if (varId && !declaredMap.has(varId)) {
        declaredMap.set(varId, block.id);
      }
    } else if (
      block.type === 'variables_get' ||
      block.type === 'variables_set' ||
      block.type === 'math_change'
    ) {
      const varId = String(block.getFieldValue('VAR') ?? '');
      if (varId) {
        const list = refsMap.get(varId) ?? [];
        list.push(block.id);
        refsMap.set(varId, list);
      }
    }
    // Recurse into value and statement inputs (not next sibling — handled by chain walker)
    for (const input of block.inputList) {
      if (input.connection?.targetBlock()) {
        walkChain(input.connection.targetBlock());
      }
    }
  };

  const walkChain = (start: Blockly.Block | null) => {
    let curr = start;
    while (curr) {
      visit(curr);
      curr = curr.getNextBlock();
    }
  };

  visit(root);
}

/**
 * Analyzes variable declarations and references across procedure, setup(), and loop() scopes.
 * Detects cross-scope references where a local variable declared in setup() is used in loop()
 * (or vice versa) so students get immediate red diagnostics and block highlights (BUG-06).
 */
export function analyzeVariableScopes(
  workspace: Blockly.Workspace,
  topBlocks: Blockly.Block[],
  allBlocks: Blockly.Block[],
  procBlocks: Blockly.Block[],
): ScopeAnalysisResult {
  const procBlockSet = new Set<Blockly.Block>();
  const procParamIds = new Set<string>();
  const procLocalVarIds = new Set<string>();

  for (const proc of procBlocks) {
    for (const id of getProcedureParamIds(proc)) {
      procParamIds.add(id);
    }
    for (const desc of proc.getDescendants(false)) {
      procBlockSet.add(desc);
      if (desc.type === 'local_var_declare') {
        const varId = String(desc.getFieldValue('VAR') ?? '');
        if (varId) procLocalVarIds.add(varId);
      }
    }
  }

  const setupLocalDeclared = new Map<string, string>();
  const loopLocalDeclared = new Map<string, string>();
  const setupVarRefs = new Map<string, string[]>();
  const loopVarRefs = new Map<string, string[]>();

  for (const top of topBlocks) {
    if (!top.isEnabled()) continue;

    if (top.type === 'arduino_setup') {
      let curr = top.getNextBlock();
      while (curr) {
        collectSubtreeVarActivity(curr, setupLocalDeclared, setupVarRefs);
        curr = curr.getNextBlock();
      }
    } else if (top.type === 'arduino_loop') {
      let curr = top.getNextBlock();
      while (curr) {
        collectSubtreeVarActivity(curr, loopLocalDeclared, loopVarRefs);
        curr = curr.getNextBlock();
      }
    } else if (top.type === 'scratch_when_flag_clicked') {
      let curr = top.getNextBlock();
      while (curr) {
        if (curr.type === 'control_forever' && curr.isEnabled()) {
          let body = curr.getInputTargetBlock('BODY');
          while (body) {
            collectSubtreeVarActivity(body, loopLocalDeclared, loopVarRefs);
            body = body.getNextBlock();
          }
          break;
        }
        collectSubtreeVarActivity(curr, setupLocalDeclared, setupVarRefs);
        curr = curr.getNextBlock();
      }
    }
  }

  const usedOutsideProcVarIds = new Set<string>();
  const topLevelLocalDeclaredIds = new Set<string>();
  for (const block of allBlocks) {
    if (procBlockSet.has(block)) continue;
    if (block.type === 'local_var_declare') {
      const varId = String(block.getFieldValue('VAR') ?? '');
      if (varId) topLevelLocalDeclaredIds.add(varId);
    } else if (
      block.type === 'variables_get' ||
      block.type === 'variables_set' ||
      block.type === 'math_change'
    ) {
      const varId = String(block.getFieldValue('VAR') ?? '');
      if (varId) usedOutsideProcVarIds.add(varId);
    }
  }

  const scopeDiagnostics: TranspileDiagnostic[] = [];
  const errorBlockIdSet = new Set<string>();
  const varNameOf = (varId: string) =>
    workspace.getVariableMap().getVariableById(varId)?.name ?? varId;

  // Declared in setup(), referenced in loop() without its own loop() declaration
  for (const [varId, declBlockId] of setupLocalDeclared.entries()) {
    if (loopLocalDeclared.has(varId)) continue;
    const refsInLoop = loopVarRefs.get(varId);
    if (refsInLoop && refsInLoop.length > 0) {
      const varName = varNameOf(varId);
      const message = `作用域錯誤：區域變數「${varName}」宣告於 setup()，但在 loop() 無法存取，會導致 Arduino 編譯失敗；請改用「變數設為」全域變數積木。`;
      scopeDiagnostics.push({
        severity: 'error',
        message,
        blockId: declBlockId,
      });
      scopeDiagnostics.push({
        severity: 'error',
        message: `作用域錯誤：此處參考了僅存在於 setup() 的區域變數「${varName}」，請改用全域變數。`,
        blockId: refsInLoop[0],
      });
      errorBlockIdSet.add(declBlockId);
      for (const refId of refsInLoop) {
        errorBlockIdSet.add(refId);
      }
    }
  }

  // Symmetric check: declared in loop(), referenced in setup() without its own setup() declaration
  for (const [varId, declBlockId] of loopLocalDeclared.entries()) {
    if (setupLocalDeclared.has(varId)) continue;
    const refsInSetup = setupVarRefs.get(varId);
    if (refsInSetup && refsInSetup.length > 0) {
      const varName = varNameOf(varId);
      const message = `作用域錯誤：區域變數「${varName}」宣告於 loop()，但在 setup() 無法存取，會導致 Arduino 編譯失敗；請改用「變數設為」全域變數積木。`;
      scopeDiagnostics.push({
        severity: 'error',
        message,
        blockId: declBlockId,
      });
      scopeDiagnostics.push({
        severity: 'error',
        message: `作用域錯誤：此處參考了僅存在於 loop() 的區域變數「${varName}」，請改用全域變數。`,
        blockId: refsInSetup[0],
      });
      errorBlockIdSet.add(declBlockId);
      for (const refId of refsInSetup) {
        errorBlockIdSet.add(refId);
      }
    }
  }

  return {
    procBlockSet,
    procParamIds,
    procLocalVarIds,
    topLevelLocalDeclaredIds,
    usedOutsideProcVarIds,
    scopeDiagnostics,
    errorBlockIds: Array.from(errorBlockIdSet),
  };
}

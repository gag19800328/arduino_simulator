import React, { useEffect, useImperativeHandle, useRef } from 'react';
import * as Blockly from 'blockly';
import {
  Maximize2,
  Pause,
  Play,
  Redo2,
  Sparkles,
  Square,
  StepForward,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { registerArduinoBlocks } from '../blocks/arduinoBlocks';
import { registerDuplicateMenuItems } from '../blocks/duplicateBlocks';
import { scratchZelosTheme } from '../blocks/scratchTheme';
import { ARDUINO_TOOLBOX } from '../blocks/toolbox';
import {
  generateArduinoCode,
  type TranspileDiagnostic,
  type TranspileResult,
} from '../generator/arduinoGenerator';
import { extractSimProgram, type SimProgram } from '../simulator/arduinoSimulator';
import type { SimSpeed, useArduinoSimulator } from '../hooks/useArduinoSimulator';

type SimulatorState = ReturnType<typeof useArduinoSimulator>;

export interface BlocklyWorkspaceHandle {
  loadState: (state: Record<string, unknown>) => void;
  saveState: () => Record<string, unknown>;
  clearAndReset: () => void;
  extractProgram: (transpile: TranspileResult) => SimProgram | null;
}

interface BlocklyWorkspaceProps {
  initialState: Record<string, unknown>;
  onTranspile: (result: TranspileResult, serializedState: Record<string, unknown>) => void;
  simulator: SimulatorState;
  diagnostics?: TranspileDiagnostic[];
  errorBlockIds?: string[];
  visible?: boolean;
}

function appendNumberShadow(blockEl: Element, inputName: string, defaultNum: number): void {
  const existing = Array.from(blockEl.children).find(
    (child) => child.tagName.toLowerCase() === 'value' && child.getAttribute('name') === inputName,
  );
  if (existing) {
    // Replace built-in math_number shadow with our op_number shadow for consistent Scratch 3 look
    const shadow = existing.querySelector('shadow');
    if (shadow) {
      shadow.setAttribute('type', 'op_number');
      const field = shadow.querySelector('field');
      if (field) {
        field.setAttribute('name', 'NUM');
        field.textContent = String(defaultNum);
      }
    }
    return;
  }

  const valueEl = Blockly.utils.xml.createElement('value');
  valueEl.setAttribute('name', inputName);
  const shadowEl = Blockly.utils.xml.createElement('shadow');
  shadowEl.setAttribute('type', 'op_number');
  const fieldEl = Blockly.utils.xml.createElement('field');
  fieldEl.setAttribute('name', 'NUM');
  fieldEl.textContent = String(defaultNum);
  shadowEl.appendChild(fieldEl);
  valueEl.appendChild(shadowEl);
  blockEl.appendChild(valueEl);
}

function buildVariableFlyout(ws: Blockly.WorkspaceSvg): Element[] {
  const items = Blockly.Variables.flyoutCategory(ws);
  for (const el of items) {
    if (el.tagName.toLowerCase() !== 'block') continue;
    const type = el.getAttribute('type');
    if (type === 'variables_set') {
      appendNumberShadow(el, 'VALUE', 0);
    } else if (type === 'math_change') {
      appendNumberShadow(el, 'DELTA', 1);
    }
  }
  return items;
}

function buildProcedureFlyout(ws: Blockly.WorkspaceSvg): Element[] {
  const items = Blockly.Procedures.flyoutCategory(ws);
  const result: Element[] = [];
  let insertedLocalSection = false;

  const appendLocalVarItems = () => {
    if (insertedLocalSection) return;
    insertedLocalSection = true;

    const btn = Blockly.utils.xml.createElement('button');
    btn.setAttribute('text', '建立區域變數...');
    btn.setAttribute('callbackKey', 'CREATE_LOCAL_VARIABLE');
    result.push(btn);

    const localBlock = Blockly.utils.xml.createElement('block');
    localBlock.setAttribute('type', 'local_var_declare');
    localBlock.setAttribute('gap', '12');
    const vars = ws.getVariableMap().getAllVariables();
    if (vars.length > 0) {
      const latest = vars[vars.length - 1];
      const varField = Blockly.utils.xml.createElement('field');
      varField.setAttribute('name', 'VAR');
      varField.setAttribute('id', latest.getId());
      varField.textContent = latest.name;
      localBlock.appendChild(varField);
    }
    appendNumberShadow(localBlock, 'VALUE', 0);
    result.push(localBlock);

    // 同步提供一個變數取值積木，方便直接在「函式」分類內拖進「回傳」或運算槽
    if (vars.length > 0) {
      const latest = vars[vars.length - 1];
      const getBlock = Blockly.utils.xml.createElement('block');
      getBlock.setAttribute('type', 'variables_get');
      getBlock.setAttribute('gap', '16');
      const getField = Blockly.utils.xml.createElement('field');
      getField.setAttribute('name', 'VAR');
      getField.setAttribute('id', latest.getId());
      getField.textContent = latest.name;
      getBlock.appendChild(getField);
      result.push(getBlock);
    }
  };

  for (const el of items) {
    if (el.tagName.toLowerCase() === 'block') {
      const type = el.getAttribute('type');
      if (type === 'procedures_defreturn') {
        appendNumberShadow(el, 'RETURN', 0);
      } else if (type === 'procedures_ifreturn') {
        // 先放「如果…立即返回」（適用無回傳函式），再放「如果…回傳 (0)」（適用回傳函式）
        const voidReturnBlock = Blockly.utils.xml.createElement('block');
        voidReturnBlock.setAttribute('type', 'procedures_ifreturn_void');
        voidReturnBlock.setAttribute('gap', '10');
        result.push(voidReturnBlock);
        appendNumberShadow(el, 'VALUE', 0);
      } else if (type === 'procedures_callnoreturn' || type === 'procedures_callreturn') {
        appendLocalVarItems();
        const mutation = el.querySelector('mutation');
        const argCount = mutation ? mutation.querySelectorAll('arg').length : 0;
        for (let i = 0; i < argCount; i++) {
          appendNumberShadow(el, `ARG${i}`, 0);
        }
      }
    }
    result.push(el);
  }

  appendLocalVarItems();
  return result;
}

export const BlocklyWorkspace = React.forwardRef<
  BlocklyWorkspaceHandle,
  BlocklyWorkspaceProps
>(({ initialState, onTranspile, simulator, diagnostics = [], errorBlockIds = [], visible = true }, ref) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<Blockly.WorkspaceSvg | null>(null);
  const prevHighlightedIdRef = useRef<string | null>(null);
  const prevErrorIdsRef = useRef<string[]>([]);
  const onTranspileRef = useRef(onTranspile);
  onTranspileRef.current = onTranspile;

  const emitTranspile = (ws: Blockly.WorkspaceSvg) => {
    const result = generateArduinoCode(ws);
    const state = Blockly.serialization.workspaces.save(ws);
    onTranspileRef.current(result, state);
  };

  useImperativeHandle(ref, () => ({
    loadState(state: Record<string, unknown>) {
      const ws = workspaceRef.current;
      if (!ws) return;

      // 1. 先於暫存無頭 Workspace 驗證載入，避免無效專案清空正式工作區（BUG-01）
      const tempWs = new Blockly.Workspace();
      try {
        Blockly.serialization.workspaces.load(state, tempWs);
      } finally {
        tempWs.dispose();
      }

      // 2. 備份目前工作區狀態，若正式工作區載入階段仍發生例外可立即回復
      const backupState = Blockly.serialization.workspaces.save(ws);
      Blockly.Events.disable();
      try {
        ws.clear();
        Blockly.serialization.workspaces.load(state, ws);
        ws.scrollCenter();
      } catch (err) {
        try {
          ws.clear();
          Blockly.serialization.workspaces.load(backupState, ws);
        } catch {
          // ignore secondary rollback failure
        }
        throw err;
      } finally {
        Blockly.Events.enable();
      }
      emitTranspile(ws);
    },
    saveState() {
      const ws = workspaceRef.current;
      if (!ws) return {};
      return Blockly.serialization.workspaces.save(ws);
    },
    clearAndReset() {
      const ws = workspaceRef.current;
      if (!ws) return;
      Blockly.Events.disable();
      try {
        ws.clear();
        Blockly.serialization.workspaces.load(
          {
            blocks: {
              languageVersion: 0,
              blocks: [{ type: 'scratch_when_flag_clicked', x: 40, y: 40 }],
            },
          },
          ws,
        );
      } finally {
        Blockly.Events.enable();
      }
      emitTranspile(ws);
    },
    extractProgram(transpile: TranspileResult) {
      const ws = workspaceRef.current;
      if (!ws) return null;
      return extractSimProgram(ws, transpile);
    },
  }));

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    registerArduinoBlocks();
    registerDuplicateMenuItems();

    const workspace = Blockly.inject(host, {
      toolbox: ARDUINO_TOOLBOX,
      media: './blockly-media/',
      renderer: 'zelos',
      theme: scratchZelosTheme,
      grid: {
        spacing: 24,
        length: 2,
        colour: '#cbd5e1',
        snap: true,
      },
      zoom: {
        controls: false,
        wheel: true,
        startScale: 0.9,
        maxScale: 1.8,
        minScale: 0.45,
        scaleSpeed: 1.12,
      },
      trashcan: true,
      sounds: false,
      move: {
        scrollbars: true,
        drag: true,
        wheel: true,
      },
    });

    workspaceRef.current = workspace;

    // 註冊自訂變數與函式抽屜：為「設為」「回傳」「函式參數」自動補上可直接輸入常數的影子積木
    workspace.registerButtonCallback('CREATE_LOCAL_VARIABLE', (button) => {
      Blockly.Variables.createVariableButtonHandler(button.getTargetWorkspace());
    });
    workspace.registerToolboxCategoryCallback('VARIABLE', buildVariableFlyout);
    workspace.registerToolboxCategoryCallback('PROCEDURE', buildProcedureFlyout);

    Blockly.Events.disable();
    try {
      Blockly.serialization.workspaces.load(initialState, workspace);
    } finally {
      Blockly.Events.enable();
    }

    emitTranspile(workspace);

    const onChange = (event: Blockly.Events.Abstract) => {
      if (event.isUiEvent) return;
      emitTranspile(workspace);
    };

    workspace.addChangeListener(onChange);

    const resizeObserver = new ResizeObserver(() => {
      Blockly.svgResize(workspace);
    });
    resizeObserver.observe(host);

    return () => {
      resizeObserver.disconnect();
      workspace.removeChangeListener(onChange);
      workspace.dispose();
      workspaceRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!visible) return;
    const raf = requestAnimationFrame(() => {
      if (workspaceRef.current) {
        Blockly.svgResize(workspaceRef.current);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [visible]);

  // Synchronize Scratch block highlight with active simulator blockId
  useEffect(() => {
    const ws = workspaceRef.current;
    if (!ws) return;

    const prevId = prevHighlightedIdRef.current;
    if (prevId) {
      const prevBlock = ws.getBlockById(prevId);
      prevBlock?.getSvgRoot()?.classList.remove('sim-active-block');
    }

    const nextId = simulator.snapshot.activeBlockId;
    ws.highlightBlock(nextId);
    if (nextId) {
      const nextBlock = ws.getBlockById(nextId);
      nextBlock?.getSvgRoot()?.classList.add('sim-active-block');
    }

    prevHighlightedIdRef.current = nextId;
  }, [simulator.snapshot.activeBlockId, simulator.snapshot.stepCount]);

  // Highlight blocks with scope/compilation error diagnostics (BUG-06)
  useEffect(() => {
    const ws = workspaceRef.current;
    if (!ws) return;

    for (const prevId of prevErrorIdsRef.current) {
      const b = ws.getBlockById(prevId);
      b?.getSvgRoot()?.classList.remove('diag-error-block');
      b?.setWarningText(null, 'scope_error');
    }

    const msgByBlock = new Map<string, string>();
    for (const d of diagnostics) {
      if (d.severity === 'error' && d.blockId && !msgByBlock.has(d.blockId)) {
        msgByBlock.set(d.blockId, d.message);
      }
    }

    const nextIds = Array.from(new Set([...errorBlockIds, ...msgByBlock.keys()]));
    for (const id of nextIds) {
      const b = ws.getBlockById(id);
      if (!b) continue;
      b.getSvgRoot()?.classList.add('diag-error-block');
      const msg = msgByBlock.get(id);
      if (msg) {
        b.setWarningText(msg, 'scope_error');
      }
    }

    prevErrorIdsRef.current = nextIds;
  }, [diagnostics, errorBlockIds]);

  const handleUndo = () => workspaceRef.current?.undo(false);
  const handleRedo = () => workspaceRef.current?.undo(true);
  const handleZoomIn = () => workspaceRef.current?.zoomCenter(1);
  const handleZoomOut = () => workspaceRef.current?.zoomCenter(-1);
  const handleZoomReset = () => {
    const ws = workspaceRef.current;
    if (!ws) return;
    ws.setScale(0.9);
    ws.scrollCenter();
  };
  const handleCleanUp = () => workspaceRef.current?.cleanUp();

  const { phase, stepCount } = simulator.snapshot;
  const isRunning = phase === 'running';
  const isActive = phase === 'running' || phase === 'paused';

  return (
    <div className="blockly-host">
      <div className="workspace-top-bar">
        {/* Scratch-side Simulator Controls */}
        <div
          className="workspace-sim-tools"
          role="toolbar"
          aria-label="Scratch 模擬執行控制"
        >
        {isRunning ? (
          <button
            type="button"
            className="sim-pill-btn pause"
            onClick={simulator.pause}
            title="暫停模擬執行"
          >
            <Pause size={14} />
            暫停
          </button>
        ) : (
          <button
            type="button"
            className="sim-pill-btn run"
            onClick={simulator.run}
            title="在模擬器中連續執行 Scratch 積木（不影響實體 Arduino）"
          >
            <Play size={14} />
            {phase === 'paused' ? '繼續' : '執行'}
          </button>
        )}

        <button
          type="button"
          className="sim-pill-btn step"
          onClick={simulator.step}
          title="在 Scratch 端單步執行下一塊積木，並同步高亮 C 程式碼"
        >
          <StepForward size={14} />
          單步執行
        </button>

        <button
          type="button"
          className="sim-pill-btn stop"
          onClick={simulator.stop}
          disabled={phase === 'idle'}
          title="停止模擬並重置變數"
        >
          <Square size={12} />
          停止
        </button>

        <select
          className="sim-speed-select"
          value={simulator.speed}
          onChange={(e) => simulator.setSpeed(e.target.value as SimSpeed)}
          aria-label="模擬執行速度"
          title="模擬執行速度"
        >
          <option value="slow">慢速</option>
          <option value="normal">正常</option>
          <option value="fast">快速</option>
        </select>

        {isActive && (
          <span className={`sim-state-badge ${phase}`}>
            {isRunning ? '模擬執行中' : '單步暫停'} · 第 {stepCount} 步
          </span>
        )}
      </div>

      {/* Canvas Zoom / Undo Tools */}
      <div className="workspace-floating-tools" role="toolbar" aria-label="畫布控制">
        <button
          type="button"
          className="tool-icon-btn"
          onClick={handleUndo}
          title="復原 (Ctrl+Z)"
        >
          <Undo2 size={15} />
        </button>
        <button
          type="button"
          className="tool-icon-btn"
          onClick={handleRedo}
          title="重做 (Ctrl+Y)"
        >
          <Redo2 size={15} />
        </button>
        <button
          type="button"
          className="tool-icon-btn"
          onClick={handleZoomIn}
          title="放大積木"
        >
          <ZoomIn size={15} />
        </button>
        <button
          type="button"
          className="tool-icon-btn"
          onClick={handleZoomOut}
          title="縮小積木"
        >
          <ZoomOut size={15} />
        </button>
        <button
          type="button"
          className="tool-icon-btn"
          onClick={handleZoomReset}
          title="重置縮放並置中"
        >
          <Maximize2 size={15} />
        </button>
        <button
          type="button"
          className="tool-icon-btn"
          onClick={handleCleanUp}
          title="自動整理積木排版"
        >
          <Sparkles size={15} />
        </button>
        </div>
      </div>
      <div ref={hostRef} style={{ width: '100%', height: '100%' }} />
    </div>
  );
});

BlocklyWorkspace.displayName = 'BlocklyWorkspace';

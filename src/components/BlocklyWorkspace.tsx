import React, { useEffect, useImperativeHandle, useRef } from 'react';
import * as Blockly from 'blockly';
import {
  Maximize2,
  Redo2,
  Sparkles,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { registerArduinoBlocks } from '../blocks/arduinoBlocks';
import { scratchZelosTheme } from '../blocks/scratchTheme';
import { ARDUINO_TOOLBOX } from '../blocks/toolbox';
import { generateArduinoCode, type TranspileResult } from '../generator/arduinoGenerator';

export interface BlocklyWorkspaceHandle {
  loadState: (state: Record<string, unknown>) => void;
  saveState: () => Record<string, unknown>;
  clearAndReset: () => void;
}

interface BlocklyWorkspaceProps {
  initialState: Record<string, unknown>;
  onTranspile: (result: TranspileResult, serializedState: Record<string, unknown>) => void;
}

export const BlocklyWorkspace = React.forwardRef<
  BlocklyWorkspaceHandle,
  BlocklyWorkspaceProps
>(({ initialState, onTranspile }, ref) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<Blockly.WorkspaceSvg | null>(null);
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
      Blockly.Events.disable();
      try {
        ws.clear();
        Blockly.serialization.workspaces.load(state, ws);
        ws.scrollCenter();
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
  }));

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    registerArduinoBlocks();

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

    // Load initial state without triggering undo stack noise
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
    // Initial mount only; subsequent loads go through imperative ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  return (
    <div className="blockly-host">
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
      <div ref={hostRef} style={{ width: '100%', height: '100%' }} />
    </div>
  );
});

BlocklyWorkspace.displayName = 'BlocklyWorkspace';

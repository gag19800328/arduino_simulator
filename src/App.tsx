import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { BlocklyWorkspace, type BlocklyWorkspaceHandle } from './components/BlocklyWorkspace';
import { CodePanel } from './components/CodePanel';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HeaderBar } from './components/HeaderBar';
import { Sb3ImportModal } from './components/Sb3ImportModal';
import { CIRCUIT_PRESETS } from './circuit/circuitPresets';
import type { CircuitState } from './circuit/circuitTypes';
import { validateCircuitState } from './circuit/circuitValidator';

const LazyCircuitWindow = React.lazy(() =>
  import('./components/CircuitWindow').then((m) => ({ default: m.CircuitWindow })),
);
const LazyWaveformWindow = React.lazy(() =>
  import('./components/WaveformWindow').then((m) => ({ default: m.WaveformWindow })),
);
import { SAMPLE_PROJECTS } from './examples/sampleProjects';
import type { TranspileResult } from './generator/arduinoGenerator';
import { useArduinoSimulator } from './hooks/useArduinoSimulator';
import {
  convertSb3TargetToWorkspace,
  listSb3Targets,
  parseSb3File,
} from './sb3/sb3Importer';
import type { Sb3ProjectJson, Sb3TargetSummary } from './sb3/sb3Types';

const STORAGE_KEY_STATE = 'arduino_scratch_workspace_v1';
const STORAGE_KEY_NAME = 'arduino_scratch_project_name_v1';
const STORAGE_KEY_CIRCUIT = 'arduino_scratch_circuit_v1';

function cloneCircuitState(state: CircuitState): CircuitState {
  return {
    components: state.components.map((c) => ({ ...c })),
    wires: state.wires.map((w) => ({
      ...w,
      from: { ...w.from },
      to: { ...w.to },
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
      // Clear corrupted auto-saved circuit so next boot starts cleanly (BUG-05)
      localStorage.removeItem(STORAGE_KEY_CIRCUIT);
    }
  } catch {
    // Ignore invalid localStorage payload
  }
  return cloneCircuitState(CIRCUIT_PRESETS[0].state);
}

interface PendingSb3Import {
  fileName: string;
  project: Sb3ProjectJson;
  targets: Sb3TargetSummary[];
}

function loadInitialWorkspaceState(): Record<string, unknown> {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_STATE);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') {
        return parsed as Record<string, unknown>;
      }
    }
  } catch {
    // Ignore invalid localStorage payload
  }
  return SAMPLE_PROJECTS[0].state;
}

function loadInitialProjectName(): string {
  try {
    return localStorage.getItem(STORAGE_KEY_NAME) || 'blink_sketch';
  } catch {
    return 'blink_sketch';
  }
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const EMPTY_RESULT: TranspileResult = {
  code: '// 正在初始化轉譯器...\n',
  blockLineMap: {},
  variables: [],
  diagnostics: [],
  errorBlockIds: [],
  stats: {
    blockCount: 0,
    variableCount: 0,
    functionCount: 0,
    usedPins: [],
    usesSerial: false,
    usesServo: false,
    usesUltrasonic: false,
  },
};

export const App: React.FC = () => {
  const workspaceRef = useRef<BlocklyWorkspaceHandle | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  const [initialState] = useState<Record<string, unknown>>(loadInitialWorkspaceState);
  const [projectName, setProjectName] = useState<string>(loadInitialProjectName);
  const [transpileResult, setTranspileResult] = useState<TranspileResult>(EMPTY_RESULT);
  const transpileRef = useRef<TranspileResult>(EMPTY_RESULT);
  transpileRef.current = transpileResult;

  const extractSimProgram = useCallback(
    () => workspaceRef.current?.extractProgram(transpileRef.current) ?? null,
    [],
  );

  const [circuitState, setCircuitState] = useState<CircuitState>(loadInitialCircuitState);
  const circuitStateRef = useRef<CircuitState>(circuitState);
  circuitStateRef.current = circuitState;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_CIRCUIT, JSON.stringify(circuitState));
    } catch {
      // ignore storage quota errors
    }
  }, [circuitState]);

  const simulator = useArduinoSimulator(
    extractSimProgram,
    transpileResult.variables,
    circuitState,
    circuitStateRef,
  );
  const stopSimRef = useRef(simulator.stop);
  stopSimRef.current = simulator.stop;
  const simPhaseRef = useRef(simulator.snapshot.phase);
  simPhaseRef.current = simulator.snapshot.phase;
  const [extraNotes, setExtraNotes] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [pendingSb3, setPendingSb3] = useState<PendingSb3Import | null>(null);
  const [waveformOpen, setWaveformOpen] = useState<boolean>(false);
  const [circuitOpen, setCircuitOpen] = useState<boolean>(false);
  const [leftPercent, setLeftPercent] = useState<number>(58);
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3200);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_NAME, projectName);
    } catch {
      // ignore storage quota errors
    }
  }, [projectName]);

  // Split pane resize pointer handlers
  useEffect(() => {
    if (!isDraggingSplit) return;

    const handleMouseMove = (e: MouseEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const rawPct = ((e.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(76, Math.max(34, rawPct));
      setLeftPercent(clamped);
    };

    const handleMouseUp = () => {
      setIsDraggingSplit(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDraggingSplit]);

  const handleTranspile = useCallback(
    (result: TranspileResult, serializedState: Record<string, unknown>) => {
      if (simPhaseRef.current !== 'idle') {
        stopSimRef.current();
      }
      setTranspileResult(result);
      try {
        localStorage.setItem(STORAGE_KEY_STATE, JSON.stringify(serializedState));
      } catch {
        // ignore storage quota errors
      }
    },
    [],
  );

  const handleSelectSample = (sampleId: string) => {
    const sample = SAMPLE_PROJECTS.find((s) => s.id === sampleId);
    if (!sample || !workspaceRef.current) return;
    workspaceRef.current.loadState(sample.state);
    setProjectName(sample.id.replace(/-/g, '_'));
    setExtraNotes([`已載入範例：${sample.title} — ${sample.description}`]);
    showToast(`已載入範例「${sample.title}」`);
  };

  const handleImportSb3File = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const project = await parseSb3File(buffer);
      const targets = listSb3Targets(project);

      if (targets.length === 0) {
        showToast('此 .sb3 檔案中沒有可匯入的角色或舞台');
        return;
      }

      if (targets.length === 1) {
        applySb3TargetImport(file.name, project, 0);
      } else {
        setPendingSb3({ fileName: file.name, project, targets });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '解析 .sb3 檔案失敗';
      showToast(message);
    }
  };

  const applySb3TargetImport = (
    fileName: string,
    project: Sb3ProjectJson,
    targetIndex: number,
  ) => {
    try {
      const imported = convertSb3TargetToWorkspace(project, targetIndex);
      workspaceRef.current?.loadState(imported.workspaceState);
      const baseName = fileName.replace(/\.sb3$/i, '') || 'scratch_import';
      setProjectName(baseName);
      setExtraNotes([
        `已從 ${fileName} 匯入角色「${imported.targetName}」（共轉換 ${imported.convertedBlocks} 個積木）`,
        ...imported.warnings,
      ]);
      setPendingSb3(null);
      showToast(`已匯入 Scratch 3 角色「${imported.targetName}」並即時轉譯！`);
    } catch (err) {
      const message = err instanceof Error ? err.message : '匯入 .sb3 積木失敗';
      setPendingSb3(null);
      showToast(`匯入失敗（原工作區已保留）：${message}`);
    }
  };

  const handleOpenProjectFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        projectName?: string;
        workspace?: Record<string, unknown>;
        circuit?: Partial<CircuitState>;
        blocks?: unknown;
      };
      const workspaceState = parsed.workspace ?? (parsed.blocks ? parsed : null);
      if (!workspaceState || typeof workspaceState !== 'object') {
        throw new Error('無效的專案 JSON 格式');
      }

      // 1. 先完整驗證電路資料（若專案有附帶），失敗時不動目前工作區與電路（BUG-05）
      let validatedCircuit: CircuitState | null = null;
      if (parsed.circuit !== undefined) {
        const checked = validateCircuitState(parsed.circuit);
        if (!checked.ok) {
          throw new Error(checked.error);
        }
        validatedCircuit = checked.state;
      }

      // 2. 電路驗證通過後才安全載入積木工作區（內建暫存 Workspace 驗證與回復）
      workspaceRef.current?.loadState(workspaceState as Record<string, unknown>);
      if (validatedCircuit) {
        setCircuitState(validatedCircuit);
      }
      setProjectName(parsed.projectName || file.name.replace(/\.json$/i, ''));
      setExtraNotes([`已開啟專案檔：${file.name}`]);
      showToast(`已開啟專案「${file.name}」`);
    } catch (err) {
      const message = err instanceof Error ? err.message : '讀取專案檔失敗';
      showToast(`開啟專案失敗（原工作區已保留）：${message}`);
    }
  };

  const handleSaveProject = () => {
    const state = workspaceRef.current?.saveState() ?? {};
    const payload = {
      format: 'arduino-scratch-project',
      version: 1,
      projectName,
      savedAt: new Date().toISOString(),
      workspace: state,
      circuit: circuitState,
    };
    const safeName =
      projectName.trim().replace(/[^a-zA-Z0-9_\-\u4e00-\u9fff]+/g, '_') || 'arduino_project';
    triggerDownload(
      `${safeName}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8',
    );
    showToast(`已儲存專案檔 ${safeName}.json`);
  };

  const handleDownloadIno = () => {
    const safeName =
      projectName.trim().replace(/[^a-zA-Z0-9_\-\u4e00-\u9fff]+/g, '_') || 'arduino_sketch';
    triggerDownload(
      `${safeName}.ino`,
      transpileResult.code,
      'text/plain;charset=utf-8',
    );
    showToast(`已匯出 Arduino 程式碼 ${safeName}.ino`);
  };

  const handleClearWorkspace = () => {
    workspaceRef.current?.clearAndReset();
    setExtraNotes([]);
    showToast('已清空工作區並恢復預設起點');
  };

  return (
    <div className="app-shell">
      <HeaderBar
        projectName={projectName}
        onProjectNameChange={setProjectName}
        onSelectSample={handleSelectSample}
        onImportSb3File={handleImportSb3File}
        onOpenProjectFile={handleOpenProjectFile}
        onSaveProject={handleSaveProject}
        onClearWorkspace={handleClearWorkspace}
        waveformOpen={waveformOpen}
        onToggleWaveform={() => setWaveformOpen((o) => !o)}
        circuitOpen={circuitOpen}
        onToggleCircuit={() => setCircuitOpen((o) => !o)}
      />

      <main className="main-split" ref={splitContainerRef}>
        <section
          className="workspace-pane"
          style={{ width: `${leftPercent}%` }}
          aria-label="Scratch 3 積木編輯區"
        >
          <BlocklyWorkspace
            ref={workspaceRef}
            initialState={initialState}
            onTranspile={handleTranspile}
            simulator={simulator}
            diagnostics={transpileResult.diagnostics}
            errorBlockIds={transpileResult.errorBlockIds}
          />
        </section>

        <div
          className={`split-resizer ${isDraggingSplit ? 'dragging' : ''}`}
          onMouseDown={() => setIsDraggingSplit(true)}
          role="separator"
          aria-orientation="vertical"
          aria-label="調整左右欄寬度"
        />

        <CodePanel
          projectName={projectName}
          transpileResult={transpileResult}
          extraNotes={extraNotes}
          onDownloadIno={handleDownloadIno}
          simulator={simulator}
        />
      </main>

      {pendingSb3 && (
        <Sb3ImportModal
          fileName={pendingSb3.fileName}
          targets={pendingSb3.targets}
          onConfirm={(targetIndex) =>
            applySb3TargetImport(pendingSb3.fileName, pendingSb3.project, targetIndex)
          }
          onCancel={() => setPendingSb3(null)}
        />
      )}

      {waveformOpen && (
        <ErrorBoundary
          title="波形視窗"
          onReset={() => setWaveformOpen(false)}
        >
          <Suspense fallback={null}>
            <LazyWaveformWindow
              open={waveformOpen}
              onClose={() => setWaveformOpen(false)}
              simulator={simulator}
              usedPins={transpileResult.stats.usedPins}
              variables={transpileResult.variables}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {circuitOpen && (
        <ErrorBoundary
          title="電路模擬視窗"
          onReset={() => {
            setCircuitState(cloneCircuitState(CIRCUIT_PRESETS[0].state));
          }}
        >
          <Suspense fallback={null}>
            <LazyCircuitWindow
              open={circuitOpen}
              onClose={() => setCircuitOpen(false)}
              circuit={circuitState}
              onChangeCircuit={setCircuitState}
              simulator={simulator}
              solved={simulator.solvedCircuit}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {toast && (
        <div className="toast-banner" role="status">
          {toast}
        </div>
      )}
    </div>
  );
};

export default App;

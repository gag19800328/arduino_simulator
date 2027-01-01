import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Blocks, CircuitBoard, ExternalLink } from 'lucide-react';
import { BlocklyWorkspace, type BlocklyWorkspaceHandle } from './components/BlocklyWorkspace';
import { CodePanel } from './components/CodePanel';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HeaderBar } from './components/HeaderBar';
import { Sb3ImportModal } from './components/Sb3ImportModal';
import { OpenSharedDialog, ShareLinkDialog } from './components/ShareDialogs';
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
import type { Sb3ProjectJson, Sb3TargetSummary } from './sb3/sb3Types';
import { createShareLink, hasSharedProject, readShareHash } from './share/shareLink';
import { pinsOfBlocks, type PinLink } from './utils/pinLinks';
import {
  createSenderId,
  createTabSyncChannel,
  getEditorSyncId,
  openStandaloneTab,
  type TabSyncMessage,
  type TabSyncPayload,
} from './sync/tabSync';

const STORAGE_KEY_STATE = 'arduino_scratch_workspace_v1';
const STORAGE_KEY_NAME = 'arduino_scratch_project_name_v1';
const STORAGE_KEY_CIRCUIT = 'arduino_scratch_circuit_v1';

type WorkspaceTab = 'editor' | 'circuit' | 'waveform';

const SAMPLE_CIRCUIT_PRESET_MAP: Record<string, string> = {
  blink: 'uno-blink',
  'button-led': 'uno-button-led',
  'pwm-breathing': 'nano-pwm',
  'board-5016b-demo': 'board-5016b',
};

function cloneCircuitState(state: CircuitState): CircuitState {
  return {
    components: state.components.map((c) => ({ ...c })),
    wires: state.wires.map((w) => ({
      ...w,
      from: { ...w.from },
      to: { ...w.to },
      ...(w.waypoints ? { waypoints: w.waypoints.map((pt) => ({ ...pt })) } : {}),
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

interface ProjectData {
  projectName?: unknown;
  workspace?: unknown;
  circuit?: unknown;
  blocks?: unknown;
}

function hasSavedWorkspace(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY_STATE) !== null;
  } catch {
    return false;
  }
}

const EMPTY_RESULT: TranspileResult = {
  code: '// 正在初始化轉譯器...\n',
  blockLineMap: {},
  variables: [],
  diagnostics: [],
  errorBlockIds: [],
  pinBlocks: {},
  stats: {
    blockCount: 0,
    variableCount: 0,
    functionCount: 0,
    usedPins: [],
    usesSerial: false,
    usesServo: false,
    usesUltrasonic: false,
    usesBoard5016B: false,
  },
};

export const App: React.FC = () => {
  const workspaceRef = useRef<BlocklyWorkspaceHandle | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  const senderIdRef = useRef<string>(createSenderId());
  const channelRef = useRef<BroadcastChannel | null>(null);
  const [syncId, setSyncId] = useState<string | null>(null);
  // Starts at the load time so a reloaded editor outranks revisions an open pop-out tab already holds.
  const circuitRevRef = useRef<number>(Date.now());
  const lastCircuitSenderRef = useRef<string>(senderIdRef.current);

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

  const handleChangeCircuit: React.Dispatch<React.SetStateAction<CircuitState>> = useCallback(
    (action) => {
      const prev = circuitStateRef.current;
      const next = typeof action === 'function' ? action(prev) : action;
      circuitStateRef.current = next;
      circuitRevRef.current += 1;
      lastCircuitSenderRef.current = senderIdRef.current;
      setCircuitState(next);
    },
    [],
  );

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
  const simulatorRef = useRef(simulator);
  simulatorRef.current = simulator;
  const stopSimRef = useRef(simulator.stop);
  stopSimRef.current = simulator.stop;
  const simPhaseRef = useRef(simulator.snapshot.phase);
  simPhaseRef.current = simulator.snapshot.phase;

  const [extraNotes, setExtraNotes] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [projectKey, setProjectKey] = useState(0);
  const [hadSavedWork] = useState(hasSavedWorkspace);
  const [shareLink, setShareLink] = useState<string | null>(null);
  const [pendingShared, setPendingShared] = useState<ProjectData | null>(null);
  const [pendingSb3, setPendingSb3] = useState<PendingSb3Import | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('editor');
  const [visitedTabs, setVisitedTabs] = useState<{ circuit: boolean; waveform: boolean }>({
    circuit: false,
    waveform: false,
  });
  const [selectedBlockIds, setSelectedBlockIds] = useState<string[]>([]);
  const [pickedPins, setPickedPins] = useState<string[] | null>(null);
  const [revealPins, setRevealPins] = useState(0);
  const { pinBlocks } = transpileResult;
  /** 積木與腳位的對照：以使用者最後點選的一邊為準 */
  const pinLink = useMemo<PinLink | null>(() => {
    if (pickedPins) return { source: 'pin', pins: pickedPins };
    const pins = pinsOfBlocks(pinBlocks, selectedBlockIds);
    return pins.length > 0 ? { source: 'block', pins } : null;
  }, [pickedPins, pinBlocks, selectedBlockIds]);

  const handleSelectBlocks = useCallback((ids: string[], byUser: boolean) => {
    setSelectedBlockIds(ids);
    if (byUser) setPickedPins(null);
  }, []);

  /** 空陣列表示取消對照 */
  const handlePickPins = useCallback((pins: string[]) => {
    setPickedPins(pins.length > 0 ? pins : null);
    setSelectedBlockIds([]);
  }, []);

  const [leftPercent, setLeftPercent] = useState<number>(58);
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);

  const syncPayloadRef = useRef<TabSyncPayload>({
    projectName,
    circuit: circuitState,
    circuitRev: circuitRevRef.current,
    circuitSenderId: lastCircuitSenderRef.current,
    snapshot: simulator.snapshot,
    solved: simulator.solvedCircuit,
    waveformSamples: simulator.waveformSamples,
    usedPins: transpileResult.stats.usedPins,
    variables: transpileResult.variables,
    speed: simulator.speed,
    pinBlocks,
    pinLink,
  });
  syncPayloadRef.current = {
    projectName,
    circuit: circuitState,
    circuitRev: circuitRevRef.current,
    circuitSenderId: lastCircuitSenderRef.current,
    snapshot: simulator.snapshot,
    solved: simulator.solvedCircuit,
    waveformSamples: simulator.waveformSamples,
    usedPins: transpileResult.stats.usedPins,
    variables: transpileResult.variables,
    speed: simulator.speed,
    pinBlocks,
    pinLink,
  };

  useEffect(() => {
    let cancelled = false;
    void getEditorSyncId().then((id) => {
      if (!cancelled) setSyncId(id);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Master BroadcastChannel sync with this editor's own popped-out Circuit / Waveform tabs
  useEffect(() => {
    if (!syncId) return;
    const channel = createTabSyncChannel(syncId);
    channelRef.current = channel;
    if (!channel) return;

    channel.postMessage({
      type: 'SYNC_STATE',
      senderId: senderIdRef.current,
      payload: syncPayloadRef.current,
    } satisfies TabSyncMessage);

    channel.onmessage = (event: MessageEvent<TabSyncMessage>) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'REQUEST_SYNC') {
        channel.postMessage({
          type: 'SYNC_STATE',
          senderId: senderIdRef.current,
          payload: syncPayloadRef.current,
        } satisfies TabSyncMessage);
      } else if (msg.type === 'CIRCUIT_UPDATE') {
        if (msg.senderId === senderIdRef.current) return;
        if (msg.circuitRev < circuitRevRef.current) return;
        const checked = validateCircuitState(msg.circuit);
        if (!checked.ok) return;
        circuitRevRef.current = msg.circuitRev;
        lastCircuitSenderRef.current = msg.senderId;
        circuitStateRef.current = checked.state;
        setCircuitState(checked.state);
      } else if (msg.type === 'PIN_LINK') {
        handlePickPins(msg.pins);
      } else if (msg.type === 'SIM_COMMAND') {
        const sim = simulatorRef.current;
        if (msg.command === 'run') sim.run();
        else if (msg.command === 'pause') sim.pause();
        else if (msg.command === 'step') sim.step();
        else if (msg.command === 'stop') sim.stop();
        else if (msg.command === 'clearWaveform') sim.clearWaveform();
        else if (msg.command === 'setSpeed') sim.setSpeed(msg.speed);
      }
    };

    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, [syncId, handlePickPins]);

  // Broadcast latest state whenever project, circuit, simulator snapshot, or waveforms change
  useEffect(() => {
    const channel = channelRef.current;
    if (!channel) return;
    channel.postMessage({
      type: 'SYNC_STATE',
      senderId: senderIdRef.current,
      payload: syncPayloadRef.current,
    } satisfies TabSyncMessage);
  }, [
    projectName,
    circuitState,
    simulator.snapshot,
    simulator.solvedCircuit,
    simulator.waveformSamples,
    simulator.speed,
    transpileResult.stats.usedPins,
    transpileResult.variables,
    pinBlocks,
    pinLink,
  ]);

  const switchTab = (tab: WorkspaceTab) => {
    setActiveTab(tab);
    if (tab === 'circuit' && !visitedTabs.circuit) {
      setVisitedTabs((prev) => ({ ...prev, circuit: true }));
    } else if (tab === 'waveform' && !visitedTabs.waveform) {
      setVisitedTabs((prev) => ({ ...prev, waveform: true }));
    }
  };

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

    window.addEventListener('pointermove', handleMouseMove);
    window.addEventListener('pointerup', handleMouseUp);
    window.addEventListener('pointercancel', handleMouseUp);
    return () => {
      window.removeEventListener('pointermove', handleMouseMove);
      window.removeEventListener('pointerup', handleMouseUp);
      window.removeEventListener('pointercancel', handleMouseUp);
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
    setProjectKey((n) => n + 1);
    workspaceRef.current.loadState(sample.state);
    setProjectName(sample.id.replace(/-/g, '_'));
    const presetId = SAMPLE_CIRCUIT_PRESET_MAP[sampleId];
    const preset = presetId ? CIRCUIT_PRESETS.find((p) => p.id === presetId) : undefined;
    if (preset) {
      handleChangeCircuit(cloneCircuitState(preset.state));
      setExtraNotes([
        `已載入範例：${sample.title} — ${sample.description}（已同步載入電路預設「${preset.name}」）`,
      ]);
      showToast(`已載入範例「${sample.title}」並切換電路預設「${preset.name}」`);
    } else {
      setExtraNotes([`已載入範例：${sample.title} — ${sample.description}`]);
      showToast(`已載入範例「${sample.title}」`);
    }
  };

  const handleImportSb3File = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const { parseSb3File, listSb3Targets } = await import('./sb3/sb3Importer');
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

  const applySb3TargetImport = async (
    fileName: string,
    project: Sb3ProjectJson,
    targetIndex: number,
  ) => {
    try {
      const { convertSb3TargetToWorkspace } = await import('./sb3/sb3Importer');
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

  /** 載入專案檔或分享連結的內容；資料無效時丟出錯誤並保留目前的專案 */
  const loadProject = (data: ProjectData, fallbackName: string) => {
    const workspaceState = data.workspace ?? (data.blocks ? data : null);
    if (!workspaceState || typeof workspaceState !== 'object') {
      throw new Error('無效的專案 JSON 格式');
    }

    // 1. 先完整驗證電路資料（若專案有附帶），失敗時不動目前工作區與電路（BUG-05）
    let validatedCircuit: CircuitState | null = null;
    if (data.circuit !== undefined) {
      const checked = validateCircuitState(data.circuit);
      if (!checked.ok) {
        throw new Error(checked.error);
      }
      validatedCircuit = checked.state;
    }

    // 2. 電路驗證通過後才安全載入積木工作區（內建暫存 Workspace 驗證與回復）
    workspaceRef.current?.loadState(workspaceState as Record<string, unknown>);
    if (validatedCircuit) {
      handleChangeCircuit(validatedCircuit);
      setProjectKey((n) => n + 1);
    }
    setProjectName(typeof data.projectName === 'string' && data.projectName ? data.projectName : fallbackName);
  };

  const openSharedProject = (data: ProjectData) => {
    setPendingShared(null);
    try {
      loadProject(data, 'shared_project');
      setExtraNotes(['已開啟分享連結中的專案']);
      showToast('已開啟分享的專案');
    } catch (err) {
      const message = err instanceof Error ? err.message : '讀取分享連結失敗';
      showToast(`開啟分享連結失敗（原專案已保留）：${message}`);
    }
  };
  const openSharedProjectRef = useRef(openSharedProject);
  openSharedProjectRef.current = openSharedProject;

  // 從分享連結開啟；也處理在已開啟的分頁貼上連結的情況
  useEffect(() => {
    let first = true;
    const check = async () => {
      const isFirst = first;
      first = false;
      const { hash, pathname, search } = window.location;
      if (!hasSharedProject(hash)) return;
      // 移除連結內容，重新整理時才不會再次詢問
      window.history.replaceState(null, '', pathname + search);
      try {
        const data = await readShareHash(hash);
        // 第一次使用的瀏覽器沒有需要保留的專案，直接開啟
        if (isFirst && !hadSavedWork) openSharedProjectRef.current(data);
        else setPendingShared(data);
      } catch (err) {
        showToast(`開啟分享連結失敗：${err instanceof Error ? err.message : err}`);
      }
    };
    void check();
    const onHashChange = () => void check();
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [hadSavedWork, showToast]);

  const handleShare = async () => {
    try {
      const workspace = workspaceRef.current?.saveState() ?? {};
      setShareLink(await createShareLink({ projectName, workspace, circuit: circuitState }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : '產生分享連結失敗');
    }
  };

  const handleOpenProjectFile = async (file: File) => {
    try {
      const text = await file.text();
      loadProject(JSON.parse(text) as ProjectData, file.name.replace(/\.json$/i, ''));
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

  const handlePopOut = (view: 'circuit' | 'waveform') => {
    if (!syncId) {
      showToast('分頁同步尚在初始化，請稍候再試');
      return;
    }
    const win = openStandaloneTab(view, syncId);
    if (!win) {
      showToast('瀏覽器阻擋了新分頁，請允許此網站開啟彈出視窗');
    } else {
      showToast(
        view === 'circuit'
          ? '已於新瀏覽器分頁開啟「電路模擬器」（即時同步）'
          : '已於新瀏覽器分頁開啟「波形視窗」（即時同步）',
      );
    }
  };

  const warningCount = simulator.solvedCircuit.warnings.length;
  const sampleCount = simulator.waveformSamples.length;
  const simPhase = simulator.snapshot.phase;

  return (
    <div className="app-shell">
      <HeaderBar
        projectName={projectName}
        onProjectNameChange={setProjectName}
        onSelectSample={handleSelectSample}
        onImportSb3File={handleImportSb3File}
        onOpenProjectFile={handleOpenProjectFile}
        onSaveProject={handleSaveProject}
        onShareProject={() => void handleShare()}
        onClearWorkspace={handleClearWorkspace}
      />

      {/* Primary Workspace Tabs */}
      <nav className="app-tab-bar" aria-label="工作區分頁">
        <div className="app-tab-group" role="tablist">
          <div className={`app-tab-item ${activeTab === 'editor' ? 'active' : ''}`}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'editor'}
              className="app-tab-btn"
              onClick={() => switchTab('editor')}
            >
              <Blocks size={14} />
              <span>積木與程式碼</span>
            </button>
          </div>

          <div className={`app-tab-item ${activeTab === 'circuit' ? 'active' : ''}`}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'circuit'}
              className="app-tab-btn"
              onClick={() => switchTab('circuit')}
            >
              <CircuitBoard size={14} />
              <span>電路模擬</span>
              {warningCount > 0 && (
                <span className="app-tab-badge warn">{warningCount}</span>
              )}
            </button>
            <button
              type="button"
              className="app-tab-popout-btn"
              onClick={() => handlePopOut('circuit')}
              title="在新瀏覽器分頁獨立開啟電路模擬器"
              aria-label="在新瀏覽器分頁開啟電路模擬器"
            >
              <ExternalLink size={12} />
            </button>
          </div>

          <div className={`app-tab-item ${activeTab === 'waveform' ? 'active' : ''}`}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'waveform'}
              className="app-tab-btn"
              onClick={() => switchTab('waveform')}
            >
              <Activity size={14} />
              <span>波形視窗</span>
              {sampleCount > 0 && (
                <span className="app-tab-badge info">{sampleCount}</span>
              )}
            </button>
            <button
              type="button"
              className="app-tab-popout-btn"
              onClick={() => handlePopOut('waveform')}
              title="在新瀏覽器分頁獨立開啟波形視窗"
              aria-label="在新瀏覽器分頁開啟波形視窗"
            >
              <ExternalLink size={12} />
            </button>
          </div>
        </div>

        {simPhase !== 'idle' && (
          <span className={`sim-state-badge ${simPhase}`}>
            {simPhase === 'running'
              ? '模擬執行中'
              : simPhase === 'paused'
                ? '單步暫停'
                : '模擬結束'}
            {' · '}第 {simulator.snapshot.stepCount} 步
          </span>
        )}
      </nav>

      {/* Tab 1: Blockly Workspace + Code Panel (kept mounted to preserve workspace ref) */}
      <main
        className={`main-split ${activeTab !== 'editor' ? 'tab-hidden' : ''}`}
        ref={splitContainerRef}
      >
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
            visible={activeTab === 'editor'}
            pinBlocks={pinBlocks}
            pinLink={pinLink}
            onSelectBlocks={handleSelectBlocks}
            onShowCircuit={() => {
              setRevealPins((n) => n + 1);
              switchTab('circuit');
            }}
            onClearLink={() => handlePickPins([])}
          />
        </section>

        <div
          className={`split-resizer ${isDraggingSplit ? 'dragging' : ''}`}
          onPointerDown={() => setIsDraggingSplit(true)}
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

      {/* Tab 2: Dedicated Circuit Simulator Tab */}
      {visitedTabs.circuit && (
        <div className={`tab-page-host ${activeTab !== 'circuit' ? 'tab-hidden' : ''}`}>
          <ErrorBoundary
            title="電路模擬視窗"
            onReset={() => {
              handleChangeCircuit(cloneCircuitState(CIRCUIT_PRESETS[0].state));
            }}
          >
            <Suspense fallback={<div className="tab-loading">載入電路模擬器中…</div>}>
              <LazyCircuitWindow
                active={activeTab === 'circuit'}
                mode="tab"
                onPopOut={() => handlePopOut('circuit')}
                circuit={circuitState}
                onChangeCircuit={handleChangeCircuit}
                simulator={simulator}
                solved={simulator.solvedCircuit}
                usedPins={transpileResult.stats.usedPins}
                projectKey={projectKey}
                pinBlocks={pinBlocks}
                pinLink={pinLink}
                onPickPins={handlePickPins}
                onShowBlocks={() => switchTab('editor')}
                revealPins={revealPins}
              />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}

      {/* Tab 3: Dedicated Waveform Viewer Tab */}
      {visitedTabs.waveform && (
        <div className={`tab-page-host ${activeTab !== 'waveform' ? 'tab-hidden' : ''}`}>
          <ErrorBoundary
            title="波形視窗"
            onReset={() => switchTab('editor')}
          >
            <Suspense fallback={<div className="tab-loading">載入波形顯示器中…</div>}>
              <LazyWaveformWindow
                active={activeTab === 'waveform'}
                mode="tab"
                onPopOut={() => handlePopOut('waveform')}
                simulator={simulator}
                usedPins={transpileResult.stats.usedPins}
                variables={transpileResult.variables}
              />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}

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

      {shareLink && <ShareLinkDialog link={shareLink} onClose={() => setShareLink(null)} />}

      {pendingShared && (
        <OpenSharedDialog
          sharedName={typeof pendingShared.projectName === 'string' ? pendingShared.projectName : '分享的專案'}
          currentName={projectName}
          onOpen={() => openSharedProject(pendingShared)}
          onSaveAndOpen={() => {
            handleSaveProject();
            openSharedProject(pendingShared);
          }}
          onCancel={() => setPendingShared(null)}
        />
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

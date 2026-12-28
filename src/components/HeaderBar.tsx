import React, { useRef } from 'react';
import {
  Activity,
  CircuitBoard,
  Cpu,
  FileUp,
  FolderOpen,
  Save,
  Trash2,
} from 'lucide-react';
import { SAMPLE_PROJECTS } from '../examples/sampleProjects';

interface HeaderBarProps {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  onSelectSample: (sampleId: string) => void;
  onImportSb3File: (file: File) => void;
  onOpenProjectFile: (file: File) => void;
  onSaveProject: () => void;
  onClearWorkspace: () => void;
  waveformOpen: boolean;
  onToggleWaveform: () => void;
  circuitOpen: boolean;
  onToggleCircuit: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  projectName,
  onProjectNameChange,
  onSelectSample,
  onImportSb3File,
  onOpenProjectFile,
  onSaveProject,
  onClearWorkspace,
  waveformOpen,
  onToggleWaveform,
  circuitOpen,
  onToggleCircuit,
}) => {
  const sb3InputRef = useRef<HTMLInputElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <header className="header-bar">
      <div className="header-left">
        <div className="brand">
          <div className="brand-icon" aria-hidden="true">
            <Cpu size={19} />
          </div>
          <span>Scratch 3 → Arduino C</span>
        </div>

        <input
          type="text"
          className="project-name-input"
          value={projectName}
          onChange={(e) => onProjectNameChange(e.target.value)}
          placeholder="專案名稱"
          aria-label="專案名稱"
        />
      </div>

      <div className="header-actions">
        <select
          className="example-select"
          defaultValue=""
          aria-label="載入範例專案"
          onChange={(e) => {
            if (e.target.value) {
              onSelectSample(e.target.value);
              e.target.value = '';
            }
          }}
        >
          <option value="" disabled>
            範例專案…
          </option>
          {SAMPLE_PROJECTS.map((sample) => (
            <option key={sample.id} value={sample.id}>
              {sample.title}
            </option>
          ))}
        </select>

        <input
          ref={sb3InputRef}
          type="file"
          accept=".sb3"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              onImportSb3File(file);
            }
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className="header-btn accent-sb3"
          onClick={() => sb3InputRef.current?.click()}
          title="匯入標準 Scratch 3 (.sb3) 專案檔並轉譯為 Arduino C/C++"
        >
          <FileUp size={15} />
          匯入 .sb3
        </button>

        <input
          ref={jsonInputRef}
          type="file"
          accept=".json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              onOpenProjectFile(file);
            }
            e.target.value = '';
          }}
        />
        <button
          type="button"
          className="header-btn"
          onClick={() => jsonInputRef.current?.click()}
          title="開啟本機專案檔 (.json)"
        >
          <FolderOpen size={15} />
          開啟
        </button>

        <button
          type="button"
          className="header-btn"
          onClick={onSaveProject}
          title="儲存目前積木專案 (.json)"
        >
          <Save size={15} />
          儲存
        </button>

        <button
          type="button"
          className={`header-btn circuit-toggle ${circuitOpen ? 'active' : ''}`}
          onClick={onToggleCircuit}
          title="開啟／關閉 Tinkercad 風格電路模擬視窗（Arduino Uno / Nano、麵包板、電阻、LED、按鈕）"
          aria-pressed={circuitOpen}
        >
          <CircuitBoard size={15} />
          電路模擬
        </button>

        <button
          type="button"
          className={`header-btn waveform-toggle ${waveformOpen ? 'active' : ''}`}
          onClick={onToggleWaveform}
          title="開啟／關閉浮動波形顯示視窗（可觀察數位高低準位與變數波形）"
          aria-pressed={waveformOpen}
        >
          <Activity size={15} />
          波形視窗
        </button>

        <button
          type="button"
          className="header-btn danger"
          onClick={onClearWorkspace}
          title="清空工作區積木"
        >
          <Trash2 size={15} />
          清空
        </button>

        <div className="mode-badge" title="純前端 Web 架構：可單機離線執行，未來可直接部署線上版">
          <span className="mode-dot" />
          單機 / 網頁架構
        </div>
      </div>
    </header>
  );
};

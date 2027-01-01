import React, { useRef, useState } from 'react';
import {
  Cpu,
  FileUp,
  FolderOpen,
  RefreshCw,
  Save,
  Share2,
  Trash2,
} from 'lucide-react';
import { IS_STANDALONE } from '../edition';
import { APP_VERSION, RELEASES } from '../version';
import { Dialog } from './Dialog';
import { SAMPLE_PROJECTS } from '../examples/sampleProjects';
import { applyUpdate, useOfflineStatus, type OfflineStatus } from '../offline/offlineSupport';

function describeEdition({ phase, percent }: OfflineStatus): { label: string; title: string } {
  if (IS_STANDALONE) return { label: '單機版', title: '於本機執行，可離線使用' };
  const saved = '專案自動暫存在這台裝置的瀏覽器中';
  switch (phase) {
    case 'preparing':
      return { label: '線上版 · 離線準備中', title: `正在儲存基本功能供離線使用；${saved}` };
    case 'compiler':
      return {
        label: `線上版 · 編譯器下載中 ${percent}%`,
        title: `積木與模擬已可離線使用；編譯器下載完成後，離線也能驗證與上傳。${saved}`,
      };
    case 'retry':
      return {
        label: '線上版 · 編譯器未下載',
        title: `積木與模擬已可離線使用；連上網路後會自動重試下載編譯器。${saved}`,
      };
    case 'ready':
      return { label: '線上版 · 可離線使用', title: `沒有網路也能開啟、模擬、驗證與上傳；${saved}` };
    default:
      return { label: '線上版', title: `於瀏覽器執行，${saved}` };
  }
}

interface HeaderBarProps {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  onSelectSample: (sampleId: string) => void;
  onImportSb3File: (file: File) => void;
  onOpenProjectFile: (file: File) => void;
  onSaveProject: () => void;
  onShareProject: () => void;
  onClearWorkspace: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  projectName,
  onProjectNameChange,
  onSelectSample,
  onImportSb3File,
  onOpenProjectFile,
  onSaveProject,
  onShareProject,
  onClearWorkspace,
}) => {
  const sb3InputRef = useRef<HTMLInputElement | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const offline = useOfflineStatus();
  const edition = describeEdition(offline);

  return (
    <header className="header-bar">
      <div className="header-left">
        <div className="brand">
          <div className="brand-icon" aria-hidden="true">
            <Cpu size={19} />
          </div>
          <span className="brand-name">Scratch 3 → Arduino C</span>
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
          <span className="header-btn-label">匯入 .sb3</span>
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
          <span className="header-btn-label">開啟</span>
        </button>

        <button
          type="button"
          className="header-btn"
          onClick={onSaveProject}
          title="儲存目前積木專案 (.json)"
        >
          <Save size={15} />
          <span className="header-btn-label">儲存</span>
        </button>

        <button
          type="button"
          className="header-btn"
          onClick={onShareProject}
          title="產生分享連結，內含目前的積木與電路"
        >
          <Share2 size={15} />
          <span className="header-btn-label">分享</span>
        </button>

        <button
          type="button"
          className="header-btn danger"
          onClick={onClearWorkspace}
          title="清空工作區積木"
        >
          <Trash2 size={15} />
          <span className="header-btn-label">清空</span>
        </button>

        {offline.updateAvailable && (
          <button
            type="button"
            className="header-btn update-btn"
            title="重新載入並換成新版本，目前的專案會保留"
            onClick={() => void applyUpdate().catch(() => window.location.reload())}
          >
            <RefreshCw size={15} />
            有新版本，按此更新
          </button>
        )}

        <div className={`mode-badge ${offline.phase}`} title={edition.title}>
          <span className="mode-dot" />
          {edition.label}
        </div>

        <button
          type="button"
          className="version-btn"
          onClick={() => setAboutOpen(true)}
          title="版本資訊與更新內容"
          aria-label={`版本 ${APP_VERSION}，查看更新內容`}
        >
          v{APP_VERSION}
        </button>
      </div>

      {aboutOpen && (
        <Dialog
          label="版本資訊"
          title="版本資訊"
          onClose={() => setAboutOpen(false)}
          footer={
            <button type="button" className="modal-btn primary" onClick={() => setAboutOpen(false)}>
              關閉
            </button>
          }
        >
          <p className="modal-subtitle">
            目前版本 <strong>v{APP_VERSION}</strong>（{edition.label}）。{edition.title}。
          </p>
          {RELEASES.map((release) => (
            <section key={release.version} className="release-notes">
              <h3>
                v{release.version} <time dateTime={release.date}>{release.date}</time>
              </h3>
              <ul>
                {release.changes.map((change) => (
                  <li key={change}>{change}</li>
                ))}
              </ul>
            </section>
          ))}
        </Dialog>
      )}
    </header>
  );
};

import React from 'react';
import { ArrowRight, Check, Loader2, RefreshCw } from 'lucide-react';
import { ARDUINO_BOARDS } from '../services/arduinoCli';
import type { useArduinoBuild } from '../hooks/useArduinoBuild';

type BuildState = ReturnType<typeof useArduinoBuild>;

interface ArduinoBuildBarProps {
  build: BuildState;
}

export const ArduinoBuildBar: React.FC<ArduinoBuildBarProps> = ({ build }) => {
  const { status, ports, portsLoading, fqbn, setFqbn, port, setPort, refreshPorts, run } = build;
  const available = !!status?.available && status.cores.length > 0;
  const running = !!run?.running;
  const runningAction = running ? run?.action : undefined;

  const disabledReason = !status
    ? '正在檢查 Arduino CLI…'
    : !available
      ? status.message || 'Arduino CLI 無法使用'
      : undefined;

  return (
    <div className="build-bar" role="toolbar" aria-label="Arduino 驗證與上傳">
      <button
        type="button"
        className="build-btn verify"
        onClick={build.verify}
        disabled={!available || running}
        title={disabledReason || '驗證：使用 Arduino CLI 編譯程式碼'}
      >
        {runningAction === 'compile' ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
        驗證
      </button>
      <button
        type="button"
        className="build-btn upload"
        onClick={build.upload}
        disabled={!available || running || !port}
        title={
          disabledReason || (!port ? '請先選擇連接埠' : `上傳：編譯並燒錄到 ${port}`)
        }
      >
        {runningAction === 'upload' ? <Loader2 size={15} className="spin" /> : <ArrowRight size={15} />}
        上傳
      </button>

      <select
        className="build-select"
        value={fqbn}
        onChange={(e) => setFqbn(e.target.value)}
        disabled={running}
        aria-label="開發板"
        title="開發板"
      >
        {ARDUINO_BOARDS.map((b) => (
          <option key={b.fqbn} value={b.fqbn}>
            {b.label}
          </option>
        ))}
      </select>

      <select
        className="build-select port"
        value={port}
        onChange={(e) => setPort(e.target.value)}
        disabled={running || !available}
        aria-label="連接埠"
        title="連接埠"
      >
        {ports.length === 0 && <option value="">未偵測到連接埠</option>}
        {ports.map((p) => (
          <option key={p.address} value={p.address}>
            {p.label}
            {p.boardName ? `（${p.boardName}）` : ''}
          </option>
        ))}
      </select>

      <button
        type="button"
        className="code-btn icon-only"
        onClick={() => void refreshPorts()}
        disabled={running || !available || portsLoading}
        title="重新偵測連接埠"
        aria-label="重新偵測連接埠"
      >
        <RefreshCw size={13} className={portsLoading ? 'spin' : undefined} />
      </button>

      <span
        className={`cli-chip ${available ? 'ok' : status ? 'off' : ''}`}
        title={status?.message || (status?.version ? `Arduino CLI ${status.version}` : '')}
      >
        {!status
          ? '檢查中…'
          : available
            ? `Arduino CLI ${status.version}`
            : 'Arduino CLI 未啟用'}
      </span>
    </div>
  );
};

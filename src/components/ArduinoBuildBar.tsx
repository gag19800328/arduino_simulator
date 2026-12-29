import React from 'react';
import { ArrowRight, Check, Loader2, RefreshCw, Usb } from 'lucide-react';
import { ARDUINO_BOARDS } from '../services/arduinoCli';
import { getWasmBoardConfig } from '../services/avrWasm/boardConfigs';
import { formatWebSerialPortLabel } from '../services/webSerial/webSerialTypes';
import type { BackendPreference, useArduinoBuild } from '../hooks/useArduinoBuild';

type BuildState = ReturnType<typeof useArduinoBuild>;

interface ArduinoBuildBarProps {
  build: BuildState;
}

export const ArduinoBuildBar: React.FC<ArduinoBuildBarProps> = ({ build }) => {
  const {
    status,
    cliReady,
    activeBackend,
    backendPreference,
    setBackendPreference,
    wasmReady,
    ports,
    portsLoading,
    fqbn,
    setFqbn,
    port,
    setPort,
    refreshPorts,
    webSerialSupported,
    webSerialPorts,
    selectedWebPortIndex,
    setSelectedWebPortIndex,
    requestWebSerialPort,
    run,
  } = build;

  const isWasm = activeBackend === 'wasm';
  const wasmBoardSupported = !!getWasmBoardConfig(fqbn);
  const running = !!run?.running;
  const runningAction = running ? run?.action : undefined;

  const canVerify = isWasm ? wasmBoardSupported : cliReady;
  const canUpload = isWasm ? wasmBoardSupported && webSerialSupported : cliReady && !!port;

  const verifyDisabledReason = running
    ? undefined
    : isWasm
      ? !wasmBoardSupported
        ? '瀏覽器 WASM 編譯器尚未支援此開發板，請改用本機 Arduino CLI。'
        : undefined
      : !status
        ? '正在檢查 Arduino CLI…'
        : !cliReady
          ? status.message || 'Arduino CLI 無法使用'
          : undefined;

  const uploadDisabledReason = running
    ? undefined
    : isWasm
      ? !wasmBoardSupported
        ? '瀏覽器 WASM 編譯器尚未支援此開發板，請改用本機 Arduino CLI。'
        : !webSerialSupported
          ? '請使用 Chrome 或 Edge 瀏覽器以支援 Web Serial 上傳'
          : undefined
      : verifyDisabledReason || (!port ? '請先選擇連接埠' : undefined);

  const chipTitle = isWasm
    ? [
        '使用瀏覽器內建 WebAssembly avr-gcc 編譯（repath-sim/avr-toolchain-wasm v1.1.0, GPL-3.0）與 Web Serial 燒錄。',
        wasmReady
          ? '工具鏈已載入並快取於記憶體，後續編譯只需數秒。'
          : '首次點擊驗證或上傳時會自動下載約 15 MB 工具鏈。',
        !cliReady && status?.message ? `（本機 CLI 狀態：${status.message}）` : '',
      ]
        .filter(Boolean)
        .join('\n')
    : status?.message || (status?.version ? `Arduino CLI ${status.version}` : '');

  const showBackendSwitch = cliReady || backendPreference === 'cli';
  const selectValue: BackendPreference =
    backendPreference === 'auto' ? (isWasm ? 'wasm' : 'cli') : backendPreference;

  return (
    <div className="build-bar" role="toolbar" aria-label="Arduino 驗證與上傳">
      <button
        type="button"
        className="build-btn verify"
        onClick={build.verify}
        disabled={!canVerify || running}
        title={
          verifyDisabledReason ||
          (isWasm ? '驗證：使用瀏覽器 WebAssembly avr-gcc 編譯程式碼' : '驗證：使用 Arduino CLI 編譯程式碼')
        }
      >
        {runningAction === 'compile' ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
        驗證
      </button>
      <button
        type="button"
        className="build-btn upload"
        onClick={build.upload}
        disabled={!canUpload || running}
        title={
          uploadDisabledReason ||
          (isWasm
            ? '上傳：於瀏覽器編譯並透過 Web Serial 燒錄至開發板'
            : `上傳：編譯並燒錄到 ${port}`)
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

      {isWasm ? (
        <>
          <select
            className="build-select port"
            value={selectedWebPortIndex >= 0 ? String(selectedWebPortIndex) : ''}
            onChange={(e) =>
              setSelectedWebPortIndex(e.target.value === '' ? -1 : Number(e.target.value))
            }
            disabled={running || !webSerialSupported || webSerialPorts.length === 0}
            aria-label="USB 序列埠"
            title={
              !webSerialSupported
                ? '請使用 Chrome 或 Edge 瀏覽器以支援 Web Serial 上傳'
                : '已授權的 USB 序列埠'
            }
          >
            {webSerialPorts.length === 0 && <option value="">未選擇 USB 裝置</option>}
            {webSerialPorts.map((p, idx) => (
              <option key={`ws-${idx}`} value={String(idx)}>
                {formatWebSerialPortLabel(p, idx)}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="code-btn build-usb-btn"
            onClick={() => void requestWebSerialPort()}
            disabled={running || !webSerialSupported}
            title={
              !webSerialSupported
                ? '請使用 Chrome 或 Edge 瀏覽器以支援 Web Serial 上傳'
                : '開啟瀏覽器 USB 裝置選擇器（Web Serial）'
            }
            aria-label="選擇 USB 裝置"
          >
            <Usb size={13} />
            選擇 USB
          </button>
        </>
      ) : (
        <>
          <select
            className="build-select port"
            value={port}
            onChange={(e) => setPort(e.target.value)}
            disabled={running || !cliReady}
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
            disabled={running || !cliReady || portsLoading}
            title="重新偵測連接埠"
            aria-label="重新偵測連接埠"
          >
            <RefreshCw size={13} className={portsLoading ? 'spin' : undefined} />
          </button>
        </>
      )}

      {showBackendSwitch && (
        <select
          className="build-select backend"
          value={selectValue}
          onChange={(e) => setBackendPreference(e.target.value as BackendPreference)}
          disabled={running}
          aria-label="編譯與上傳模式"
          title="切換編譯與上傳模式"
        >
          <option value="cli">本機 CLI</option>
          <option value="wasm">瀏覽器 WASM</option>
        </select>
      )}

      <span
        className={`cli-chip ${isWasm ? 'ok wasm' : cliReady ? 'ok' : status ? 'off' : ''}`}
        title={chipTitle}
      >
        {isWasm
          ? wasmReady
            ? 'WASM avr-gcc 7.3'
            : 'WASM 編譯器'
          : !status
            ? '檢查中…'
            : cliReady
              ? `Arduino CLI ${status.version}`
              : 'Arduino CLI 未啟用'}
      </span>
    </div>
  );
};

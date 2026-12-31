import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Eye,
  Lightbulb,
  Loader2,
  Plug,
  Send,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import {
  SERIAL_BAUD_RATES,
  SERIAL_LINE_ENDINGS,
  type SerialLineEnding,
} from '../services/arduinoCli';
import type { BuildRun } from '../hooks/useArduinoBuild';
import type { useSerialMonitor } from '../hooks/useSerialMonitor';
import type { useArduinoSimulator } from '../hooks/useArduinoSimulator';
import type { PinUsage } from '../generator/arduinoGenerator';
import { formatSerialTimestamp } from '../utils/serialFormat';

type SerialMonitorState = ReturnType<typeof useSerialMonitor>;
type SimulatorState = ReturnType<typeof useArduinoSimulator>;
type DockTab = 'output' | 'serial' | 'watch';

const STORAGE_DOCK_HEIGHT = 'arduino_scratch_dock_height_v1';
const MIN_DOCK_HEIGHT = 130;
const DEFAULT_DOCK_HEIGHT = 240;

function readInitialHeight(): number {
  try {
    const val = Number(localStorage.getItem(STORAGE_DOCK_HEIGHT));
    if (Number.isFinite(val) && val >= MIN_DOCK_HEIGHT && val <= 700) return val;
  } catch {
    // ignore
  }
  return DEFAULT_DOCK_HEIGHT;
}

async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
  }
}

interface OutputDockProps {
  run: BuildRun | null;
  onClearBuild: () => void;
  onDownloadHex?: () => void;
  serial: SerialMonitorState;
  simulator: SimulatorState;
  usedPins: PinUsage[];
  usesUltrasonic: boolean;
  usesBoard5016B?: boolean;
  selectedPort: string;
  selectedBoardLabel: string;
  serialAvailable: boolean;
  activeBackend: 'cli' | 'wasm';
}

export const OutputDock: React.FC<OutputDockProps> = ({
  run,
  onClearBuild,
  onDownloadHex,
  serial,
  simulator,
  usedPins,
  usesUltrasonic,
  usesBoard5016B = false,
  selectedPort,
  selectedBoardLabel,
  serialAvailable,
  activeBackend,
}) => {
  const [activeTab, setActiveTab] = useState<DockTab>('watch');
  const [collapsed, setCollapsed] = useState<boolean>(false);
  const [height, setHeight] = useState<number>(readInitialHeight);
  const [isResizing, setIsResizing] = useState<boolean>(false);
  const [elapsed, setElapsed] = useState<number>(0);
  const [inputText, setInputText] = useState<string>('');
  const [copiedSerial, setCopiedSerial] = useState<boolean>(false);

  const dockRef = useRef<HTMLDivElement | null>(null);
  const outputBodyRef = useRef<HTMLPreElement | null>(null);
  const serialLogRef = useRef<HTMLDivElement | null>(null);
  const simSerialRef = useRef<HTMLDivElement | null>(null);
  const prevSimPhaseRef = useRef(simulator.snapshot.phase);
  const dragStartRef = useRef<{ y: number; startHeight: number } | null>(null);

  // 啟動驗證或上傳時自動展開並切至「輸出」分頁
  useEffect(() => {
    if (!run?.running) return;
    setActiveTab('output');
    setCollapsed(false);
    setElapsed(0);
    const timer = window.setInterval(() => {
      setElapsed(Math.round((Date.now() - run.startedAt) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [run?.running, run?.startedAt]);

  // 啟動模擬器（idle -> running / paused）時自動展開並切至「變數觀察」分頁
  useEffect(() => {
    const prev = prevSimPhaseRef.current;
    const curr = simulator.snapshot.phase;
    if (prev === 'idle' && (curr === 'running' || curr === 'paused')) {
      setActiveTab('watch');
      setCollapsed(false);
    }
    prevSimPhaseRef.current = curr;
  }, [simulator.snapshot.phase]);

  // 編譯輸出捲動至底部
  useEffect(() => {
    if (outputBodyRef.current) {
      outputBodyRef.current.scrollTop = outputBodyRef.current.scrollHeight;
    }
  }, [run?.result]);

  // 序列埠自動捲動
  useEffect(() => {
    if (serial.autoScroll && activeTab === 'serial' && !collapsed && serialLogRef.current) {
      serialLogRef.current.scrollTop = serialLogRef.current.scrollHeight;
    }
  }, [serial.lines, serial.autoScroll, serial.showTimestamp, activeTab, collapsed]);

  // 模擬序列埠自動捲動
  useEffect(() => {
    if (activeTab === 'watch' && !collapsed && simSerialRef.current) {
      simSerialRef.current.scrollTop = simSerialRef.current.scrollHeight;
    }
  }, [simulator.snapshot.serialLines, activeTab, collapsed]);

  // 上下拖曳調整高度
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      const start = dragStartRef.current;
      const dock = dockRef.current;
      if (!start || !dock) return;
      const parentHeight = dock.parentElement?.clientHeight ?? 700;
      const maxHeight = Math.max(MIN_DOCK_HEIGHT + 60, Math.floor(parentHeight * 0.72));
      const deltaY = start.y - e.clientY;
      const nextHeight = Math.min(maxHeight, Math.max(MIN_DOCK_HEIGHT, start.startHeight + deltaY));
      setHeight(nextHeight);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      dragStartRef.current = null;
      setHeight((current) => {
        try {
          localStorage.setItem(STORAGE_DOCK_HEIGHT, String(Math.round(current)));
        } catch {
          // ignore
        }
        return current;
      });
    };

    window.addEventListener('pointermove', handleMouseMove);
    window.addEventListener('pointerup', handleMouseUp);
    window.addEventListener('pointercancel', handleMouseUp);
    return () => {
      window.removeEventListener('pointermove', handleMouseMove);
      window.removeEventListener('pointerup', handleMouseUp);
      window.removeEventListener('pointercancel', handleMouseUp);
    };
  }, [isResizing]);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    if (collapsed) {
      setCollapsed(false);
    }
    dragStartRef.current = { y: e.clientY, startHeight: height };
    setIsResizing(true);
  };

  const handleSelectTab = (tab: DockTab) => {
    setActiveTab(tab);
    if (collapsed) {
      setCollapsed(false);
    }
  };

  const handleSend = async () => {
    if (!serial.status.connected) return;
    const ok = await serial.send(inputText);
    if (ok) {
      setInputText('');
    }
  };

  const handleCopySerial = async () => {
    const text = serial.getCopyText();
    if (!text) return;
    await copyTextToClipboard(text);
    setCopiedSerial(true);
    window.setTimeout(() => setCopiedSerial(false), 1600);
  };

  // 編譯狀態標籤
  let buildTone: 'idle' | 'running' | 'success' | 'error' = 'idle';
  let buildHeadline = '尚未執行驗證或上傳';
  if (run) {
    const actionLabel = run.action === 'upload' ? '上傳' : '驗證';
    if (run.running) {
      buildTone = 'running';
      buildHeadline = `${actionLabel}中…（${elapsed} 秒）`;
    } else if (run.result?.success) {
      buildTone = 'success';
      buildHeadline = `${actionLabel}成功（${(run.result.durationMs / 1000).toFixed(1)} 秒）`;
    } else {
      buildTone = 'error';
      const count = run.result?.errors.length ?? 0;
      buildHeadline = `${actionLabel}失敗${count > 0 ? `：${count} 個錯誤` : ''}`;
    }
  }

  const activePortLabel = serial.status.connected
    ? serial.status.port
    : selectedPort || '未選擇連接埠';

  const simSnap = simulator.snapshot;
  const simActive = simSnap.phase === 'running' || simSnap.phase === 'paused';
  const digitalInputPins = usedPins
    .filter((p) => (p.mode === 'INPUT' || p.mode === 'INPUT_PULLUP') && !p.managedByBoard5016B)
    .map((p) => p.pin);
  const analogInputPins = usedPins
    .filter((p) => p.mode === 'ANALOG_IN')
    .map((p) => p.pin);
  const watchedVars = simulator.availableVariables.filter((v) =>
    simulator.watchedVarIds.includes(v.id),
  );

  return (
    <div
      ref={dockRef}
      className={`output-dock ${collapsed ? 'collapsed' : ''} ${isResizing ? 'resizing' : ''}`}
      style={collapsed ? undefined : { height: `${height}px` }}
      aria-label="輸出、序列埠監控與變數觀察區"
    >
      <div
        className={`dock-resizer ${isResizing ? 'dragging' : ''}`}
        onPointerDown={startResize}
        role="separator"
        aria-orientation="horizontal"
        aria-label="上下拖曳調整輸出區高度"
        title="上下拖曳調整大小"
      />

      <div className="dock-header">
        <div className="dock-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'output'}
            className={`dock-tab ${activeTab === 'output' ? 'active' : ''}`}
            onClick={() => handleSelectTab('output')}
          >
            <span className={`dock-status-dot ${buildTone}`} />
            輸出
            {run && (
              <span className={`dock-tab-badge ${buildTone}`}>
                {run.running
                  ? `${elapsed}s`
                  : run.result?.success
                    ? '成功'
                    : '失敗'}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'serial'}
            className={`dock-tab ${activeTab === 'serial' ? 'active' : ''}`}
            onClick={() => handleSelectTab('serial')}
          >
            <span
              className={`dock-status-dot ${serial.status.connected ? 'connected' : 'idle'}`}
            />
            序列埠監控窗
            {serial.status.connected && (
              <span className="dock-tab-badge connected">
                {serial.status.port}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'watch'}
            className={`dock-tab ${activeTab === 'watch' ? 'active' : ''}`}
            onClick={() => handleSelectTab('watch')}
          >
            <Eye size={13} />
            變數觀察
            {simulator.watchedVarIds.length > 0 && (
              <span className={`dock-tab-badge ${simActive ? 'running' : ''}`}>
                {simulator.watchedVarIds.length}
              </span>
            )}
          </button>
        </div>

        <div className="dock-header-tools">
          {activeTab === 'serial' && (
            <>
              <button
                type="button"
                className={`dock-icon-btn ${serial.autoScroll ? 'active' : ''}`}
                onClick={serial.toggleAutoScroll}
                title={serial.autoScroll ? '自動捲動：開啟' : '自動捲動：關閉'}
                aria-label="切換自動捲動"
                aria-pressed={serial.autoScroll}
              >
                <ArrowDownToLine size={14} />
              </button>

              <button
                type="button"
                className={`dock-icon-btn ${serial.showTimestamp ? 'active' : ''}`}
                onClick={serial.toggleShowTimestamp}
                title={serial.showTimestamp ? '時間戳記：開啟' : '時間戳記：關閉'}
                aria-label="切換時間戳記"
                aria-pressed={serial.showTimestamp}
              >
                <Clock size={14} />
              </button>

              <button
                type="button"
                className="dock-icon-btn"
                onClick={serial.clear}
                title="清除序列埠資料"
                aria-label="清除序列埠資料"
              >
                <Trash2 size={14} />
              </button>

              <button
                type="button"
                className={`dock-icon-btn ${copiedSerial ? 'copied' : ''}`}
                onClick={() => void handleCopySerial()}
                disabled={serial.lines.length === 0}
                title={copiedSerial ? '已複製整個序列埠訊息' : '複製整個序列埠訊息'}
                aria-label="複製整個序列埠訊息"
              >
                {copiedSerial ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </>
          )}

          {activeTab === 'output' && run && !run.running && (
            <>
              {run.result?.hex && onDownloadHex && (
                <button
                  type="button"
                  className="dock-hex-btn"
                  onClick={onDownloadHex}
                  title="下載編譯完成的 Intel HEX 韌體檔（.hex）"
                  aria-label="下載 .hex"
                >
                  <Download size={12} />
                  下載 .hex
                </button>
              )}
              <button
                type="button"
                className="dock-icon-btn"
                onClick={onClearBuild}
                title="清除輸出"
                aria-label="清除輸出"
              >
                <Trash2 size={14} />
              </button>
            </>
          )}

          <button
            type="button"
            className="dock-icon-btn"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? '展開輸出區' : '縮小／收合輸出區'}
            aria-label={collapsed ? '展開輸出區' : '縮小輸出區'}
          >
            {collapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>

      {/* Tab 1: 編譯與上傳輸出（WASM / Arduino CLI） */}
      {!collapsed && activeTab === 'output' && (
        <div className="dock-panel output-tab-panel" role="tabpanel" aria-live="polite">
          <div className={`output-status-line ${buildTone}`}>
            <span className={`dock-status-dot ${buildTone}`} />
            <span>{buildHeadline}</span>
          </div>
          <pre ref={outputBodyRef} className="build-console-body">
            {!run
              ? '點擊上方「驗證」或「上傳」按鈕，即可在此檢視瀏覽器 WASM avr-gcc 或本機 Arduino CLI 的編譯與上傳結果。'
              : run.running
                ? run.progressText ||
                  (run.action === 'upload'
                    ? '正在編譯並上傳到開發板，請勿拔除 USB 連接線…'
                    : '正在編譯程式碼…')
                : run.result?.output}
          </pre>
        </div>
      )}

      {/* Tab 2: 實體序列埠監控窗 */}
      {!collapsed && activeTab === 'serial' && (
        <div className="dock-panel serial-tab-panel" role="tabpanel">
          <div className="serial-controls-row">
            <button
              type="button"
              className="serial-btn connect"
              onClick={() => void serial.connect()}
              disabled={
                !serialAvailable ||
                (activeBackend === 'cli' && !selectedPort) ||
                serial.status.connected ||
                serial.connecting
              }
              title={
                !serialAvailable
                  ? activeBackend === 'wasm'
                    ? '請使用 Chrome 或 Edge 瀏覽器以支援 Web Serial'
                    : '請使用 Chrome 或 Edge 瀏覽器以支援 Web Serial'
                  : activeBackend === 'wasm' && !selectedPort
                    ? `點擊後選擇 USB 序列埠並連接（${serial.baudRate} 鮑率）`
                    : !selectedPort
                      ? '請先在上方選擇 COM Port'
                      : `連接 ${selectedPort}（${serial.baudRate} 鮑率）`
              }
            >
              {serial.connecting && !serial.status.connected ? (
                <Loader2 size={13} className="spin" />
              ) : (
                <Plug size={13} />
              )}
              連接
            </button>

            <button
              type="button"
              className="serial-btn disconnect"
              onClick={() => void serial.disconnect()}
              disabled={!serial.status.connected || serial.connecting}
              title="斷開序列埠連線"
            >
              <Unplug size={13} />
              斷開
            </button>

            <input
              type="text"
              className="serial-input"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              disabled={!serial.status.connected}
              placeholder={
                serial.status.connected
                  ? `訊息（按 Enter 鍵將訊息發送到 ${activePortLabel} 上的 ${selectedBoardLabel}）`
                  : activeBackend === 'wasm' && !selectedPort
                    ? '請先點擊「連接」選擇 USB 序列埠裝置'
                    : `請先點擊「連接」開啟 ${activePortLabel}`
              }
              aria-label="傳送序列埠訊息"
            />

            <button
              type="button"
              className="serial-btn send"
              onClick={() => void handleSend()}
              disabled={!serial.status.connected}
              title="傳送訊息"
              aria-label="傳送訊息"
            >
              <Send size={13} />
            </button>

            <select
              className="serial-select eol"
              value={serial.lineEnding}
              onChange={(e) => serial.setLineEnding(e.target.value as SerialLineEnding)}
              aria-label="斷行字元"
              title="斷行字元"
            >
              {SERIAL_LINE_ENDINGS.map((eol) => (
                <option key={eol.id} value={eol.id}>
                  {eol.label}
                </option>
              ))}
            </select>

            <select
              className="serial-select baud"
              value={serial.baudRate}
              onChange={(e) => void serial.setBaudRate(Number(e.target.value))}
              aria-label="鮑率"
              title="鮑率"
            >
              {SERIAL_BAUD_RATES.map((rate) => (
                <option key={rate} value={rate}>
                  {rate} 鮑率
                </option>
              ))}
            </select>
          </div>

          {(serial.error || serial.status.message) && (
            <div className={`serial-status-strip ${serial.error ? 'error' : ''}`}>
              {serial.error || serial.status.message}
            </div>
          )}

          <div ref={serialLogRef} className="serial-log-view" role="log" aria-live="off">
            {serial.lines.length === 0 ? (
              <div className="serial-empty-hint">
                {serial.status.connected
                  ? `已連接 ${serial.status.port}（${serial.status.baudRate} 鮑率），等待開發板送出資料…`
                  : '尚未收到序列埠資料。選擇上方連接埠與鮑率後，按「連接」即可即時監控輸出。'}
              </div>
            ) : (
              serial.lines.map((line) => (
                <div key={line.id} className="serial-log-line">
                  {serial.showTimestamp && (
                    <span className="serial-ts">
                      {formatSerialTimestamp(line.ts)} -&gt;{' '}
                    </span>
                  )}
                  <span className="serial-text">{line.text}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab 3: 模擬器變數觀察與虛擬狀態 */}
      {!collapsed && activeTab === 'watch' && (
        <div className="dock-panel watch-tab-panel" role="tabpanel">
          {/* 目前模擬狀態列 */}
          <div className="watch-status-bar">
            <span className={`dock-status-dot ${simActive ? 'running' : simSnap.phase === 'finished' ? 'success' : 'idle'}`} />
            <span className="watch-status-msg">{simSnap.statusMessage}</span>
            <span className="watch-status-meta">
              步驟 {simSnap.stepCount}
              {simSnap.loopIteration > 0 ? ` · loop #${simSnap.loopIteration}` : ''}
              {' · '}
              {simSnap.virtualMillis} ms
            </span>
          </div>

          {/* 使用者自行勾選要觀察的變數 */}
          <div className="watch-picker-bar">
            <span className="watch-picker-label">選擇觀察變數：</span>
            {simulator.availableVariables.length === 0 ? (
              <span className="watch-empty-inline">
                目前專案尚無變數（可從左側「變數」建立）
              </span>
            ) : (
              <>
                <div className="watch-picker-chips">
                  {simulator.availableVariables.map((v) => {
                    const checked = simulator.watchedVarIds.includes(v.id);
                    return (
                      <label
                        key={v.id}
                        className={`watch-chip ${checked ? 'checked' : ''}`}
                        title={`點擊${checked ? '取消' : '加入'}觀察變數 ${v.name} (${v.cType})`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => simulator.toggleWatchVar(v.id)}
                        />
                        <span>{v.name}</span>
                      </label>
                    );
                  })}
                </div>
                <div className="watch-picker-actions">
                  <button
                    type="button"
                    className="watch-mini-btn"
                    onClick={simulator.watchAllVars}
                  >
                    全選
                  </button>
                  <button
                    type="button"
                    className="watch-mini-btn"
                    onClick={simulator.clearWatchedVars}
                    disabled={simulator.watchedVarIds.length === 0}
                  >
                    清除
                  </button>
                </div>
              </>
            )}
          </div>

          {/* 觀察變數即時數值表 + 虛擬硬體/輸出 */}
          <div className="watch-body-scroll">
            {watchedVars.length > 0 ? (
              <table className="watch-table" aria-label="觀察中的變數清單">
                <thead>
                  <tr>
                    <th>變數名稱</th>
                    <th>型別</th>
                    <th>目前數值</th>
                    <th style={{ width: 32 }} />
                  </tr>
                </thead>
                <tbody>
                  {watchedVars.map((v) => {
                    const live = simSnap.variables[v.id];
                    const currentVal = live ? live.value : v.cType === 'String' ? '""' : 0;
                    const justChanged =
                      live !== undefined &&
                      live.changedAtStep > 0 &&
                      live.changedAtStep === simSnap.stepCount;
                    return (
                      <tr key={v.id} className={justChanged ? 'watch-row-changed' : undefined}>
                        <td>
                          <span className="watch-var-name">{v.name}</span>
                          {v.cName !== v.name && (
                            <span className="watch-var-cname"> ({v.cName})</span>
                          )}
                        </td>
                        <td>
                          <span className="watch-var-type">{v.cType}</span>
                        </td>
                        <td className="watch-var-val-cell">
                          {justChanged && live.prevValue !== null && live.prevValue !== live.value && (
                            <span className="watch-prev-val">
                              {String(live.prevValue)} →{' '}
                            </span>
                          )}
                          <span className="watch-cur-val">
                            {v.cType === 'String' ? `"${String(currentVal)}"` : String(currentVal)}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="dock-icon-btn"
                            onClick={() => simulator.toggleWatchVar(v.id)}
                            title={`取消觀察 ${v.name}`}
                            aria-label={`取消觀察 ${v.name}`}
                          >
                            <X size={12} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              simulator.availableVariables.length > 0 && (
                <div className="watch-empty-box">
                  請從上方勾選欲觀察的變數，執行或單步執行時將即時顯示數值變化。
                </div>
              )
            )}

            {/* 虛擬硬體腳位 & 感測器輸入控制 */}
            {(Object.keys(simSnap.pins).length > 0 ||
              digitalInputPins.length > 0 ||
              analogInputPins.length > 0 ||
              usesUltrasonic ||
              (usesBoard5016B && simActive)) && (
              <div className="sim-hardware-strip">
                {usesBoard5016B && simActive && (
                  <>
                    <span
                      className={`sim-hw-chip ${simSnap.board5016B.motorSpeed !== 0 ? 'on' : 'off'}`}
                    >
                      馬達:{' '}
                      {simSnap.board5016B.motorSpeed === 0
                        ? '停止'
                        : simSnap.board5016B.motorSpeed > 0
                          ? `正轉 ${simSnap.board5016B.motorSpeed}`
                          : `反轉 ${Math.abs(simSnap.board5016B.motorSpeed)}`}
                    </span>
                    <span className="sim-hw-chip on">
                      伺服: {simSnap.board5016B.servoAngle}°
                    </span>
                    <span
                      className={`sim-hw-chip ${simSnap.board5016B.buzzerOn ? 'on' : 'off'}`}
                    >
                      蜂鳴器:{' '}
                      {simSnap.board5016B.buzzerOn
                        ? `鳴叫 ${simSnap.board5016B.buzzerFreq} Hz`
                        : '靜音'}
                    </span>
                  </>
                )}
                {Object.values(simSnap.pins).map((p) => {
                  const isLed = p.pin === 'LED_BUILTIN' || p.pin === '13';
                  const isOn = p.value > 0;
                  return (
                    <span
                      key={p.pin}
                      className={`sim-hw-chip ${isOn ? 'on' : 'off'}`}
                    >
                      {isLed && <Lightbulb size={12} />}
                      {p.pin}: {p.mode === 'PWM' ? `PWM ${p.value}` : p.mode === 'SERVO' ? `${p.value}°` : isOn ? 'HIGH' : 'LOW'}
                    </span>
                  );
                })}
                {simSnap.buzzer?.active && (
                  <span className="sim-hw-chip on">
                    蜂鳴器 Pin {simSnap.buzzer.pin}: {simSnap.buzzer.freq} Hz
                  </span>
                )}
                {digitalInputPins.map((pin) => {
                  const val = simulator.sensors.digital[pin] ?? 1;
                  return (
                    <button
                      key={`in-${pin}`}
                      type="button"
                      className={`sim-sensor-btn ${val === 0 ? 'pressed' : ''}`}
                      onClick={() => simulator.setDigitalInput(pin, val === 1 ? 0 : 1)}
                      title={`點擊切換虛擬數位腳位 ${pin} 的輸入電位`}
                    >
                      模擬腳位 {pin}: {val === 1 ? 'HIGH' : 'LOW'}
                    </button>
                  );
                })}
                {usesUltrasonic && (
                  <label className="sim-sensor-slider">
                    <span>超音波距離: {simulator.sensors.ultrasonicCm} cm</span>
                    <input
                      type="range"
                      min={2}
                      max={100}
                      value={simulator.sensors.ultrasonicCm}
                      onChange={(e) => simulator.setUltrasonicInput(Number(e.target.value))}
                    />
                  </label>
                )}
              </div>
            )}

            {/* 模擬序列埠輸出 */}
            {simSnap.serialLines.length > 0 && (
              <div className="sim-serial-box" ref={simSerialRef}>
                <div className="sim-serial-label">模擬序列埠輸出</div>
                {simSnap.serialLines.map((line) => (
                  <div key={line.id} className="serial-log-line">
                    <span className="serial-ts">
                      {formatSerialTimestamp(line.ts)} -&gt;{' '}
                    </span>
                    <span className="serial-text">{line.text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

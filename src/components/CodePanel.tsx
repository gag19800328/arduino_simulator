import React, { useEffect, useMemo, useRef, useState } from 'react';
import hljs from 'highlight.js/lib/core';
import cpp from 'highlight.js/lib/languages/cpp';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Info,
  Minus,
  Pause,
  Play,
  Plus,
  Square,
  StepForward,
} from 'lucide-react';
import type { TranspileResult } from '../generator/arduinoGenerator';
import { ARDUINO_BOARDS } from '../services/arduinoCli';
import { formatWebSerialPortLabel } from '../services/webSerial/webSerialTypes';
import { useArduinoBuild } from '../hooks/useArduinoBuild';
import { useSerialMonitor } from '../hooks/useSerialMonitor';
import type { useArduinoSimulator } from '../hooks/useArduinoSimulator';
import { ArduinoBuildBar } from './ArduinoBuildBar';
import { OutputDock } from './OutputDock';

hljs.registerLanguage('cpp', cpp);

type SimulatorState = ReturnType<typeof useArduinoSimulator>;

interface CodePanelProps {
  projectName: string;
  transpileResult: TranspileResult;
  extraNotes: string[];
  onDownloadIno: () => void;
  simulator: SimulatorState;
}

export const CodePanel: React.FC<CodePanelProps> = ({
  projectName,
  transpileResult,
  extraNotes,
  onDownloadIno,
  simulator,
}) => {
  const [copied, setCopied] = useState(false);
  const [fontSize, setFontSize] = useState(13);
  const activeLineRowRef = useRef<HTMLTableRowElement | null>(null);
  const releaseSerialRef = useRef<(() => Promise<boolean>) | null>(null);

  const build = useArduinoBuild(transpileResult.code, {
    beforeWebSerialUpload: () =>
      releaseSerialRef.current ? releaseSerialRef.current() : Promise.resolve(false),
  });
  const serialAvailable =
    build.cliReady || (build.activeBackend === 'wasm' && build.webSerialSupported);
  const serial = useSerialMonitor(build.port, build.cliReady, {
    backend: build.activeBackend,
    webSerialPort: build.selectedWebPort,
    onRequestWebSerialPort: build.requestWebSerialPort,
  });
  releaseSerialRef.current = serial.ensureDisconnectedForUpload;

  const selectedBoardLabel =
    ARDUINO_BOARDS.find((b) => b.fqbn === build.fqbn)?.label ?? 'Arduino';
  const selectedPortLabel =
    build.activeBackend === 'wasm'
      ? build.selectedWebPort
        ? formatWebSerialPortLabel(build.selectedWebPort, build.selectedWebPortIndex)
        : ''
      : build.port;

  const activeLineSet = useMemo(
    () => new Set(simulator.snapshot.activeLines),
    [simulator.snapshot.activeLines],
  );
  const diagErrorLineMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const d of transpileResult.diagnostics) {
      if (d.severity === 'error' && d.blockId) {
        const lines = transpileResult.blockLineMap[d.blockId] ?? [];
        for (const ln of lines) {
          if (!map.has(ln)) map.set(ln, d.message);
        }
      }
    }
    return map;
  }, [transpileResult.diagnostics, transpileResult.blockLineMap]);
  const firstActiveLine = simulator.snapshot.activeLines[0] ?? null;

  // Auto-scroll highlighted C line into view when stepping or running
  useEffect(() => {
    if (firstActiveLine !== null && activeLineRowRef.current) {
      activeLineRowRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [firstActiveLine, simulator.snapshot.stepCount]);

  const highlightedLines = useMemo(() => {
    const rawLines = transpileResult.code.replace(/\n$/, '').split('\n');
    return rawLines.map((line) => {
      if (!line.trim()) return '&nbsp;';
      return hljs.highlight(line, { language: 'cpp' }).value;
    });
  }, [transpileResult.code]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(transpileResult.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = transpileResult.code;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const safeBaseName =
    projectName.trim().replace(/[^a-zA-Z0-9_\-\u4e00-\u9fff]+/g, '_') || 'arduino_sketch';
  const safeFilename = `${safeBaseName}.ino`;

  const handleDownloadHex = () => {
    const hex = build.run?.result?.hex;
    if (!hex) return;
    const blob = new Blob([hex], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeBaseName}.hex`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const { stats, diagnostics } = transpileResult;
  const simPhase = simulator.snapshot.phase;
  const simRunning = simPhase === 'running';

  return (
    <section className="code-pane" aria-label="Arduino C/C++ 即時轉譯程式碼">
      <div className="code-toolbar">
        <div className="code-title-group">
          <Code2 size={16} color="#60a5fa" />
          <span className="code-filename" title={safeFilename}>
            {safeFilename}
          </span>
          <span className="realtime-pill">● 即時轉譯</span>
        </div>

        <div className="code-actions">
          <button
            type="button"
            className="code-btn"
            onClick={() => setFontSize((s) => Math.max(11, s - 1))}
            title="縮小字體"
            aria-label="縮小字體"
          >
            <Minus size={13} />
          </button>
          <button
            type="button"
            className="code-btn"
            onClick={() => setFontSize((s) => Math.min(20, s + 1))}
            title="放大字體"
            aria-label="放大字體"
          >
            <Plus size={13} />
          </button>
          <button
            type="button"
            className={`code-btn ${copied ? 'copied' : ''}`}
            onClick={handleCopy}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? '已複製' : '複製程式碼'}
          </button>
          <button
            type="button"
            className="code-btn primary"
            onClick={onDownloadIno}
          >
            <Download size={14} />
            匯出 .ino
          </button>
        </div>
      </div>

      {/* 實體開發板：瀏覽器 WASM avr-gcc / 本機 Arduino CLI 驗證與上傳 */}
      <ArduinoBuildBar build={build} />

      {/* 純模擬器：C 端執行 / 單步執行 / 停止（與 Scratch 端完全同步高亮） */}
      <div className="code-sim-bar" role="toolbar" aria-label="Arduino C 模擬執行控制">
        <span className="code-sim-label">模擬器</span>
        {simRunning ? (
          <button
            type="button"
            className="sim-c-btn pause"
            onClick={simulator.pause}
            title="暫停模擬執行"
          >
            <Pause size={13} />
            暫停
          </button>
        ) : (
          <button
            type="button"
            className="sim-c-btn run"
            onClick={simulator.run}
            title="在模擬器中連續執行（不連接實體 Arduino）"
          >
            <Play size={13} />
            {simPhase === 'paused' ? '繼續執行' : '模擬執行'}
          </button>
        )}

        <button
          type="button"
          className="sim-c-btn step"
          onClick={simulator.step}
          title="在 Arduino C 端單步執行下一行，並同步高亮 Scratch 積木"
        >
          <StepForward size={13} />
          單步執行
        </button>

        <button
          type="button"
          className="sim-c-btn stop"
          onClick={simulator.stop}
          disabled={simPhase === 'idle'}
          title="停止模擬並清除高亮"
        >
          <Square size={11} />
          停止
        </button>

        <span className="code-sim-hint">
          {simPhase === 'idle'
            ? '純模擬執行（不影響實體 Arduino），兩側同步高亮'
            : firstActiveLine
              ? `目前高亮：第 ${firstActiveLine} 行 · ${simulator.snapshot.statusMessage}`
              : simulator.snapshot.statusMessage}
        </span>
      </div>

      <div className="stats-strip">
        <span className="stat-chip">積木：{stats.blockCount}</span>
        <span className="stat-chip">變數：{stats.variableCount}</span>
        {stats.functionCount > 0 && (
          <span className="stat-chip">函式：{stats.functionCount}</span>
        )}
        {stats.usesSerial && <span className="stat-chip pin-serial">Serial</span>}
        {stats.usesServo && <span className="stat-chip pin-servo">Servo.h</span>}
        {stats.usesUltrasonic && <span className="stat-chip pin-in">HC-SR04</span>}
        {stats.usesBoard5016B && <span className="stat-chip pin-out">Board5016B</span>}
        {stats.usedPins.map((p) => (
          <span
            key={p.pin}
            className={`stat-chip ${
              p.mode === 'OUTPUT'
                ? 'pin-out'
                : p.mode === 'SERVO'
                  ? 'pin-servo'
                  : 'pin-in'
            }`}
          >
            Pin {p.pin}: {p.mode}
          </span>
        ))}
      </div>

      <div className="code-scroll" style={{ fontSize: `${fontSize}px` }}>
        <table className="code-table">
          <tbody>
            {highlightedLines.map((html, idx) => {
              const lineNum = idx + 1;
              const errorMessage =
                build.errorLines.get(lineNum) ?? diagErrorLineMap.get(lineNum);
              const isSimActive = activeLineSet.has(lineNum);
              const rowClass = [
                isSimActive ? 'code-line-sim-active' : '',
                errorMessage ? 'code-line-error' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <tr
                  key={idx}
                  ref={lineNum === firstActiveLine ? activeLineRowRef : undefined}
                  className={rowClass || undefined}
                  title={errorMessage ? `編譯錯誤：${errorMessage}` : undefined}
                >
                  <td className="code-line-num">
                    {isSimActive && (
                      <span className="sim-line-arrow" aria-hidden="true">
                        ▶
                      </span>
                    )}
                    {lineNum}
                  </td>
                  <td
                    className="code-line-content"
                    dangerouslySetInnerHTML={{ __html: html }}
                  />
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {(diagnostics.length > 0 || extraNotes.length > 0) && (
        <div className="diagnostics-panel" role="status">
          {diagnostics.map((item, idx) => (
            <div key={`diag-${idx}`} className={`diagnostic-item ${item.severity}`}>
              {item.severity === 'error' || item.severity === 'warning' ? (
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
              ) : (
                <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
              )}
              <span>{item.message}</span>
            </div>
          ))}
          {extraNotes.map((note, idx) => (
            <div key={`note-${idx}`} className="diagnostic-item info">
              <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{note}</span>
            </div>
          ))}
        </div>
      )}

      <OutputDock
        run={build.run}
        onClearBuild={build.clearRun}
        onDownloadHex={handleDownloadHex}
        serial={serial}
        simulator={simulator}
        usedPins={stats.usedPins}
        usesUltrasonic={stats.usesUltrasonic}
        usesBoard5016B={stats.usesBoard5016B}
        selectedPort={selectedPortLabel}
        selectedBoardLabel={selectedBoardLabel}
        serialAvailable={serialAvailable}
        activeBackend={build.activeBackend}
      />
    </section>
  );
};

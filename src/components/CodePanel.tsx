import React, { useMemo, useState } from 'react';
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
  Plus,
} from 'lucide-react';
import type { TranspileResult } from '../generator/arduinoGenerator';
import { ARDUINO_BOARDS } from '../services/arduinoCli';
import { useArduinoBuild } from '../hooks/useArduinoBuild';
import { useSerialMonitor } from '../hooks/useSerialMonitor';
import { ArduinoBuildBar } from './ArduinoBuildBar';
import { OutputDock } from './OutputDock';

hljs.registerLanguage('cpp', cpp);

interface CodePanelProps {
  projectName: string;
  transpileResult: TranspileResult;
  extraNotes: string[];
  onDownloadIno: () => void;
}

export const CodePanel: React.FC<CodePanelProps> = ({
  projectName,
  transpileResult,
  extraNotes,
  onDownloadIno,
}) => {
  const [copied, setCopied] = useState(false);
  const [fontSize, setFontSize] = useState(13);
  const build = useArduinoBuild(transpileResult.code);
  const cliAvailable = !!build.status?.available;
  const serial = useSerialMonitor(build.port, cliAvailable);
  const selectedBoardLabel =
    ARDUINO_BOARDS.find((b) => b.fqbn === build.fqbn)?.label ?? 'Arduino';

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
      // Fallback for offline file:// or restricted clipboard contexts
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

  const safeFilename =
    (projectName.trim().replace(/[^a-zA-Z0-9_\-\u4e00-\u9fff]+/g, '_') || 'arduino_sketch') +
    '.ino';

  const { stats, diagnostics } = transpileResult;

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

      <ArduinoBuildBar build={build} />

      <div className="stats-strip">
        <span className="stat-chip">積木：{stats.blockCount}</span>
        <span className="stat-chip">變數：{stats.variableCount}</span>
        {stats.functionCount > 0 && (
          <span className="stat-chip">函式：{stats.functionCount}</span>
        )}
        {stats.usesSerial && <span className="stat-chip pin-serial">Serial</span>}
        {stats.usesServo && <span className="stat-chip pin-servo">Servo.h</span>}
        {stats.usesUltrasonic && <span className="stat-chip pin-in">HC-SR04</span>}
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
              const errorMessage = build.errorLines.get(idx + 1);
              return (
              <tr
                key={idx}
                className={errorMessage ? 'code-line-error' : undefined}
                title={errorMessage ? `編譯錯誤：${errorMessage}` : undefined}
              >
                <td className="code-line-num">{idx + 1}</td>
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
              {item.severity === 'warning' ? (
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
        serial={serial}
        selectedPort={build.port}
        selectedBoardLabel={selectedBoardLabel}
        cliAvailable={cliAvailable}
      />
    </section>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { BuildRun } from '../hooks/useArduinoBuild';

interface BuildConsoleProps {
  run: BuildRun | null;
  onClear: () => void;
}

export const BuildConsole: React.FC<BuildConsoleProps> = ({ run, onClear }) => {
  const [collapsed, setCollapsed] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const bodyRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    if (!run?.running) return;
    setCollapsed(false);
    setElapsed(0);
    const timer = window.setInterval(() => {
      setElapsed(Math.round((Date.now() - run.startedAt) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [run?.running, run?.startedAt]);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [run?.result]);

  if (!run) return null;

  const actionLabel = run.action === 'upload' ? '上傳' : '驗證';
  let headline: string;
  let tone: 'running' | 'success' | 'error';
  if (run.running) {
    tone = 'running';
    headline = `${actionLabel}中…（${elapsed} 秒）`;
  } else if (run.result?.success) {
    tone = 'success';
    headline = `${actionLabel}成功（${(run.result.durationMs / 1000).toFixed(1)} 秒）`;
  } else {
    tone = 'error';
    const count = run.result?.errors.length ?? 0;
    headline = `${actionLabel}失敗${count > 0 ? `：${count} 個錯誤` : ''}`;
  }

  return (
    <div className={`build-console ${tone}`} aria-live="polite">
      <div className="build-console-header">
        <span className="build-console-title">
          <span className="build-dot" />
          {headline}
        </span>
        <div className="build-console-actions">
          <button
            type="button"
            className="tool-icon-btn dark"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? '展開輸出' : '收合輸出'}
            aria-label={collapsed ? '展開輸出' : '收合輸出'}
          >
            {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {!run.running && (
            <button
              type="button"
              className="tool-icon-btn dark"
              onClick={onClear}
              title="關閉輸出"
              aria-label="關閉輸出"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>
      {!collapsed && (
        <pre ref={bodyRef} className="build-console-body">
          {run.running
            ? run.action === 'upload'
              ? '正在編譯並上傳到開發板，請勿拔除 USB 連接線…'
              : '正在使用 Arduino CLI 編譯程式碼…'
            : run.result?.output}
        </pre>
      )}
    </div>
  );
};

import React, { useState } from 'react';
import { FileCode2, X } from 'lucide-react';
import type { Sb3TargetSummary } from '../sb3/sb3Types';

interface Sb3ImportModalProps {
  fileName: string;
  targets: Sb3TargetSummary[];
  onConfirm: (targetIndex: number) => void;
  onCancel: () => void;
}

export const Sb3ImportModal: React.FC<Sb3ImportModalProps> = ({
  fileName,
  targets,
  onConfirm,
  onCancel,
}) => {
  // Default to the first sprite that actually has blocks
  const defaultIndex =
    targets.find((t) => !t.isStage && t.blockCount > 0)?.index ??
    targets.find((t) => t.blockCount > 0)?.index ??
    0;

  const [selectedIndex, setSelectedIndex] = useState<number>(defaultIndex);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="匯入 Scratch 3 專案">
      <div className="modal-card">
        <div className="modal-header">
          <h2>
            <FileCode2 size={18} color="#2563eb" />
            匯入 Scratch 3 專案（.sb3）
          </h2>
          <button
            type="button"
            className="tool-icon-btn"
            onClick={onCancel}
            aria-label="關閉"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <p className="modal-subtitle">
            已解析檔案 <strong>{fileName}</strong>。請選擇要轉譯為 Arduino C/C++ 的角色（或舞台）：
          </p>

          <div className="target-list">
            {targets.map((target) => (
              <button
                key={target.index}
                type="button"
                className={`target-option ${selectedIndex === target.index ? 'selected' : ''}`}
                onClick={() => setSelectedIndex(target.index)}
              >
                <div>
                  <div className="target-name">{target.name}</div>
                  <div className="target-meta">
                    積木數：{target.blockCount} ・ 事件起點：{target.topHatCount} ・ 變數：{target.variableCount}
                  </div>
                </div>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#2563eb' }}>
                  {selectedIndex === target.index ? '已選擇 ✓' : '選擇'}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="modal-btn" onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="modal-btn primary"
            onClick={() => onConfirm(selectedIndex)}
          >
            匯入並即時轉譯
          </button>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export const Dialog: React.FC<{
  title: React.ReactNode;
  label: string;
  onClose: () => void;
  footer: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, label, onClose, footer, children }) =>
  // Directly in the body, so no panel's stacking order can put something over it.
  createPortal(
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={label}>
      <div className="modal-card">
        <div className="modal-header">
          <h2>{title}</h2>
          <button type="button" className="tool-icon-btn" onClick={onClose} aria-label="關閉">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        <div className="modal-footer">{footer}</div>
      </div>
    </div>,
    document.body,
  );

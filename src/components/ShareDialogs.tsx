import React, { useEffect, useRef, useState } from 'react';
import { FolderDown, Link2, X } from 'lucide-react';
import { LONG_LINK_LENGTH } from '../share/shareLink';

const Dialog: React.FC<{
  title: React.ReactNode;
  label: string;
  onClose: () => void;
  footer: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, label, onClose, footer, children }) => (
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
  </div>
);

export const ShareLinkDialog: React.FC<{ link: string; onClose: () => void }> = ({ link, onClose }) => {
  const [copied, setCopied] = useState(false);
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);

  const copy = async () => {
    fieldRef.current?.select();
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(document.execCommand('copy'));
    }
  };

  return (
    <Dialog
      label="分享專案連結"
      title={
        <>
          <Link2 size={18} color="#2563eb" />
          分享專案連結
        </>
      }
      onClose={onClose}
      footer={
        <>
          <button type="button" className="modal-btn" onClick={onClose}>
            關閉
          </button>
          <button type="button" className="modal-btn primary" onClick={() => void copy()}>
            {copied ? '已複製 ✓' : '複製連結'}
          </button>
        </>
      }
    >
      <p className="modal-subtitle">
        開啟這個連結就能看到目前的積木與電路。內容全部存在連結裡，不會上傳到伺服器；之後再修改專案，要重新產生連結。
      </p>
      <textarea
        ref={fieldRef}
        className="share-link-field"
        readOnly
        rows={4}
        value={link}
        aria-label="專案連結"
        onFocus={(e) => e.currentTarget.select()}
      />
      <p className={`share-link-note ${link.length > LONG_LINK_LENGTH ? 'warn' : ''}`}>
        {link.length > LONG_LINK_LENGTH
          ? `連結長度 ${link.length.toLocaleString()} 字元，部分通訊軟體可能會截斷，建議改用「儲存」分享 .json 檔。`
          : `連結長度 ${link.length.toLocaleString()} 字元`}
      </p>
    </Dialog>
  );
};

export const OpenSharedDialog: React.FC<{
  sharedName: string;
  currentName: string;
  onOpen: () => void;
  onSaveAndOpen: () => void;
  onCancel: () => void;
}> = ({ sharedName, currentName, onOpen, onSaveAndOpen, onCancel }) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  return (
    <Dialog
      label="開啟分享的專案"
      title={
        <>
          <FolderDown size={18} color="#2563eb" />
          開啟分享的專案
        </>
      }
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="modal-btn" onClick={onCancel}>
            取消
          </button>
          <button type="button" className="modal-btn" onClick={onOpen}>
            直接開啟
          </button>
          <button type="button" className="modal-btn primary" onClick={onSaveAndOpen}>
            先儲存再開啟
          </button>
        </>
      }
    >
      <p className="modal-subtitle">
        開啟 <strong>{sharedName}</strong> 會取代這個瀏覽器中目前的專案 <strong>{currentName}</strong>
        （積木與電路）。需要保留的話，請先儲存成 .json 檔。
      </p>
    </Dialog>
  );
};

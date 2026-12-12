import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Modal } from './ui';

const FeedbackContext = createContext(null);

export function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null);
  const idRef = useRef(0);

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const toast = useCallback((message, type = 'info') => {
    const id = ++idRef.current;
    setToasts((t) => [...t.slice(-3), { id, message, type }]);
    setTimeout(() => dismiss(id), 4500);
  }, [dismiss]);

  const confirm = useCallback((opts) => new Promise((resolve) => {
    setDialog({ ...opts, resolve });
  }), []);

  const close = (result) => {
    dialog?.resolve(result);
    setDialog(null);
  };

  return (
    <FeedbackContext.Provider value={{ toast, confirm }}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`mld-toast ${t.type}`} role="status">
            <i className={`bi ${t.type === 'error' ? 'bi-exclamation-circle' : t.type === 'success' ? 'bi-check-circle' : 'bi-info-circle'}`} aria-hidden="true" />
            <span>{t.message}</span>
            <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)}><i className="bi bi-x-lg" /></button>
          </div>
        ))}
      </div>
      <Modal
        open={Boolean(dialog)}
        onClose={() => close(false)}
        size="sm"
        title={dialog?.title || 'Are you sure?'}
        icon={dialog?.danger ? 'bi-exclamation-triangle' : 'bi-question-circle'}
        footer={(
          <>
            <button type="button" className="btn btn-light" onClick={() => close(false)}>{dialog?.cancelLabel || 'Cancel'}</button>
            <button type="button" className={`btn ${dialog?.danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => close(true)}>{dialog?.confirmLabel || 'Confirm'}</button>
          </>
        )}
      >
        <p className="mb-0 text-body" style={{ fontSize: 15 }}>{dialog?.message}</p>
      </Modal>
    </FeedbackContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFeedback() {
  const ctx = useContext(FeedbackContext);
  if (!ctx) {
    return {
      toast: (m) => window.alert(m),
      confirm: ({ message }) => Promise.resolve(window.confirm(message)),
    };
  }
  return ctx;
}

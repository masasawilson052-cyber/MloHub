import React, { createContext, useContext, useState, useCallback, useRef } from 'react';
import { Toast, ToastType } from '../components/ui/Toast';

export interface ToastOptions {
  message: string;
  type?: ToastType;
  duration?: number;
  actionText?: string;
  onAction?: () => void;
}

interface ToastContextValue {
  showToast: (options: ToastOptions | string, type?: ToastType) => void;
  hideToast: () => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
  hideToast: () => {},
});

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [visible, setVisible] = useState(false);
  const [toastState, setToastState] = useState<ToastOptions>({
    message: '',
    type: 'info',
    duration: 4000,
  });
  const keyCounter = useRef(0);
  const [toastKey, setToastKey] = useState(0);

  const hideToast = useCallback(() => {
    setVisible(false);
  }, []);

  const showToast = useCallback((options: ToastOptions | string, type?: ToastType) => {
    const normalized: ToastOptions =
      typeof options === 'string'
        ? { message: options, type: type || 'info', duration: 4000 }
        : {
            message: options.message,
            type: options.type || type || 'info',
            duration: options.duration ?? 4000,
            actionText: options.actionText,
            onAction: options.onAction,
          };

    keyCounter.current += 1;
    setToastKey(keyCounter.current);
    setToastState(normalized);
    setVisible(true);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, hideToast }}>
      {children}
      <Toast
        key={toastKey}
        visible={visible}
        message={toastState.message}
        type={toastState.type}
        duration={toastState.duration}
        actionText={toastState.actionText}
        onAction={
          toastState.onAction
            ? () => {
                hideToast();
                toastState.onAction?.();
              }
            : undefined
        }
        onDismiss={hideToast}
      />
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

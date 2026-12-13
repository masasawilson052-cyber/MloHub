import { useEffect } from 'react';
import { Platform } from 'react-native';

export interface UseDialogKeyboardOptions {
  visible: boolean;
  onClose?: () => void;
  onConfirm?: () => void;
}

/**
 * Keyboard accessibility for dialogs & modals on web (Prompt P2-5):
 * - Escape closes the dialog.
 * - Enter triggers onConfirm when provided and focus is not inside a textarea.
 */
export function useDialogKeyboard({ visible, onClose, onConfirm }: UseDialogKeyboardOptions): void {
  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof window === 'undefined') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onClose) {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Enter' && onConfirm) {
        const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
        if (tag !== 'textarea' && tag !== 'button') {
          e.preventDefault();
          onConfirm();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [visible, onClose, onConfirm]);
}

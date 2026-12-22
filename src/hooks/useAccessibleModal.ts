import { useEffect, useRef } from 'react';

let openModalCount = 0;
let previousOverflow = '';

/**
 * Provides Escape-key dismissal, reference-counted background scroll lock,
 * and automatic focus restoration when a dialog closes.
 */
export function useAccessibleModal(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (openModalCount === 0) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    openModalCount += 1;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.style.overflow = previousOverflow;
      }
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        window.setTimeout(() => {
          if (document.contains(previouslyFocused)) {
            previouslyFocused.focus({ preventScroll: true });
          }
        }, 0);
      }
    };
  }, [open]);
}

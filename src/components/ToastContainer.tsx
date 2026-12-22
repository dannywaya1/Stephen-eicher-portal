import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { ToastItem } from '../types';

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  return (
    <div
      aria-live="polite"
      className="fixed top-20 right-4 sm:right-6 z-[380] flex flex-col gap-2.5 w-[min(92vw,360px)] pointer-events-none"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const icon =
            toast.variant === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-[var(--accent-green)] shrink-0 mt-0.5" />
            ) : toast.variant === 'warning' ? (
              <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0 mt-0.5" />
            ) : toast.variant === 'error' ? (
              <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 text-[var(--gold)] shrink-0 mt-0.5" />
            );

          const borderTone =
            toast.variant === 'success'
              ? 'border-[var(--accent-green)]/50'
              : toast.variant === 'warning'
                ? 'border-[var(--warning)]/55'
                : toast.variant === 'error'
                  ? 'border-red-500/50'
                  : 'border-[var(--gold)]/45';

          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, x: 40, scale: 0.94 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 320, damping: 26 }}
              className={`pointer-events-auto rounded-2xl bg-[var(--bg-card)]/95 backdrop-blur-xl border ${borderTone} px-4 py-3 shadow-[0_14px_38px_rgba(0,0,0,0.45)] flex items-start gap-3`}
            >
              {icon}
              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold text-[var(--text)] leading-snug">
                  {toast.title}
                </div>
                {toast.description && (
                  <p className="text-[11px] text-[var(--muted)] mt-0.5 leading-relaxed">
                    {toast.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                aria-label="Dismiss notification"
                className="text-[var(--muted)] hover:text-[var(--text)] bg-transparent border-0 cursor-pointer p-0.5 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};

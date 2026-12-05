import { useEffect, useState } from 'react';

interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
  duration?: number;
}

const listeners: Set<(toasts: Toast[]) => void> = new Set();
let toasts: Toast[] = [];

function notify() {
  listeners.forEach((listener) => listener([...toasts]));
}

export function toast(
  message: string,
  type: 'success' | 'error' | 'info' = 'info',
  duration = 4000
) {
  const id = crypto.randomUUID();
  toasts = [...toasts, { id, message, type, duration }];
  notify();

  if (duration > 0) {
    setTimeout(() => {
      toasts = toasts.filter((t) => t.id !== id);
      notify();
    }, duration);
  }

  return id;
}

export function dismissToast(id: string) {
  toasts = toasts.filter((t) => t.id !== id);
  notify();
}

export function useToasts() {
  const [currentToasts, setCurrentToasts] = useState<Toast[]>([]);

  useEffect(() => {
    setCurrentToasts([...toasts]);
    listeners.add(setCurrentToasts);
    return () => {
      listeners.delete(setCurrentToasts);
    };
  }, []);

  return currentToasts;
}

export function Toaster() {
  const currentToasts = useToasts();

  if (currentToasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-6 right-6 z-toast flex flex-col gap-2 pointer-events-none"
      aria-live="polite"
      aria-label="Notifications"
    >
      {currentToasts.map((t) => (
        <div
          key={t.id}
          className={`toast ${t.type === 'error' ? 'toast-error' : t.type === 'success' ? 'toast-success' : ''} pointer-events-auto`}
          role="alert"
        >
          <div className="flex items-start gap-3">
            <div className="flex-1">
              <p className="font-body text-body">{t.message}</p>
            </div>
            <button
              className="btn btn-ghost btn-sm p-1 text-white/50 hover:text-white"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                aria-hidden="true"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

// Export convenience functions
export const showSuccess = (message: string) => toast(message, 'success');
export const showError = (message: string) => toast(message, 'error');
export const showInfo = (message: string) => toast(message, 'info');

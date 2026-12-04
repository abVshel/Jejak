import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  RetroAlert,
  type RetroAlertOptions,
} from '@/components/RetroAlert';

interface QueuedAlert extends RetroAlertOptions {
  key: number;
}

export interface AlertContextValue {
  showAlert: (options: RetroAlertOptions) => void;
}

const AlertContext = createContext<AlertContextValue | undefined>(undefined);

/**
 * Global provider rendering custom Cozy Retro Game alert dialogs above all
 * navigation stacks and contexts.
 */
export function AlertProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<QueuedAlert[]>([]);

  const showAlert = useCallback((options: RetroAlertOptions) => {
    setQueue((prev) => [
      ...prev,
      {
        ...options,
        key: Date.now() + Math.random(),
      },
    ]);
  }, []);

  const handleDismiss = useCallback(() => {
    setQueue((prev) => prev.slice(1));
  }, []);

  const currentAlert = queue[0] ?? null;

  const value = useMemo<AlertContextValue>(
    () => ({ showAlert }),
    [showAlert]
  );

  return (
    <AlertContext.Provider value={value}>
      {children}
      <RetroAlert
        key={currentAlert?.key ?? 'empty-alert'}
        visible={Boolean(currentAlert)}
        alert={currentAlert}
        onDismiss={handleDismiss}
      />
    </AlertContext.Provider>
  );
}

export function useAlert(): AlertContextValue {
  const context = useContext(AlertContext);
  if (!context) {
    throw new Error('useAlert must be used inside an AlertProvider.');
  }
  return context;
}

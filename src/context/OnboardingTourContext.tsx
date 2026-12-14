import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export type OnboardingTargetId =
  | 'quest_avatar'
  | 'quest_members'
  | 'quest_filter_all'
  | 'tab_capture'
  | 'tab_map'
  | 'tab_profile';

export interface MeasurableTarget {
  measureInWindow: (
    callback: (x: number, y: number, width: number, height: number) => void
  ) => void;
}

export type OnboardingTourMode = 'auto' | 'manual' | null;

export interface OnboardingTourContextValue {
  welcomeSplashDone: boolean;
  markWelcomeSplashDone: () => void;
  tourMode: OnboardingTourMode;
  autoTriggeredThisSession: boolean;
  startAutoTour: () => void;
  startManualTour: () => void;
  closeTour: () => void;
  registerTarget: (
    id: OnboardingTargetId,
    node: MeasurableTarget | null
  ) => void;
  getTargetNode: (id: OnboardingTargetId) => MeasurableTarget | null;
  registerPrepareFeed: (fn: (() => void) | null) => void;
  prepareFeedForTour: () => void;
}

const OnboardingTourContext = createContext<
  OnboardingTourContextValue | undefined
>(undefined);

/**
 * Coordinates splash screen readiness, target ref measurements across tabs,
 * and manual or first-login spotlight tour triggers.
 */
export function OnboardingTourProvider({ children }: { children: ReactNode }) {
  const [welcomeSplashDone, setWelcomeSplashDone] = useState(false);
  const [tourMode, setTourMode] = useState<OnboardingTourMode>(null);
  const [autoTriggeredThisSession, setAutoTriggeredThisSession] =
    useState(false);

  const targetsRef = useRef<
    Partial<Record<OnboardingTargetId, MeasurableTarget | null>>
  >({});
  const prepareFeedRef = useRef<(() => void) | null>(null);

  const markWelcomeSplashDone = useCallback(() => {
    setWelcomeSplashDone(true);
  }, []);

  const registerTarget = useCallback(
    (id: OnboardingTargetId, node: MeasurableTarget | null) => {
      if (node) {
        targetsRef.current[id] = node;
      } else {
        delete targetsRef.current[id];
      }
    },
    []
  );

  const getTargetNode = useCallback(
    (id: OnboardingTargetId): MeasurableTarget | null =>
      targetsRef.current[id] ?? null,
    []
  );

  const registerPrepareFeed = useCallback((fn: (() => void) | null) => {
    prepareFeedRef.current = fn;
  }, []);

  const prepareFeedForTour = useCallback(() => {
    prepareFeedRef.current?.();
  }, []);

  const startAutoTour = useCallback(() => {
    setAutoTriggeredThisSession(true);
    prepareFeedRef.current?.();
    setTourMode('auto');
  }, []);

  const startManualTour = useCallback(() => {
    prepareFeedRef.current?.();
    setTourMode('manual');
  }, []);

  const closeTour = useCallback(() => {
    setTourMode(null);
  }, []);

  const value = useMemo<OnboardingTourContextValue>(
    () => ({
      welcomeSplashDone,
      markWelcomeSplashDone,
      tourMode,
      autoTriggeredThisSession,
      startAutoTour,
      startManualTour,
      closeTour,
      registerTarget,
      getTargetNode,
      registerPrepareFeed,
      prepareFeedForTour,
    }),
    [
      welcomeSplashDone,
      markWelcomeSplashDone,
      tourMode,
      autoTriggeredThisSession,
      startAutoTour,
      startManualTour,
      closeTour,
      registerTarget,
      getTargetNode,
      registerPrepareFeed,
      prepareFeedForTour,
    ]
  );

  return (
    <OnboardingTourContext.Provider value={value}>
      {children}
    </OnboardingTourContext.Provider>
  );
}

export function useOnboardingTour(): OnboardingTourContextValue {
  const context = useContext(OnboardingTourContext);
  if (!context) {
    throw new Error(
      'useOnboardingTour must be used inside an OnboardingTourProvider.'
    );
  }
  return context;
}

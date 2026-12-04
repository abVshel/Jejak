import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

export const RELATIVE_TIME_TICK_MS = 60_000;

/**
 * Formats an ISO timestamp into uniform cozy Indonesian relative time text.
 */
export function formatRelativeTime(
  isoDate: string,
  nowMs: number = Date.now()
): string {
  const timestamp = new Date(isoDate).getTime();
  if (Number.isNaN(timestamp)) {
    return 'Baru saja';
  }

  const diffSeconds = Math.max(0, Math.floor((nowMs - timestamp) / 1000));
  if (diffSeconds < 60) {
    return 'Baru saja';
  }

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes} mnt lalu`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours} jam lalu`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return `${diffDays} hr lalu`;
  }

  return new Date(isoDate).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
  });
}

/**
 * Keeps relative time labels synchronized immediately on screen focus and every
 * 60 seconds while the screen stays focused.
 */
export function useMinuteTick(): number {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useFocusEffect(
    useCallback(() => {
      const immediateSyncTimer = setTimeout(() => {
        setNowMs(Date.now());
      }, 0);

      const intervalId = setInterval(() => {
        setNowMs(Date.now());
      }, RELATIVE_TIME_TICK_MS);

      return () => {
        clearTimeout(immediateSyncTimer);
        clearInterval(intervalId);
      };
    }, [])
  );

  return nowMs;
}

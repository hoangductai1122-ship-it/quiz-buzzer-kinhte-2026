import { useEffect, useRef, useState } from 'react';
import { playTimerTick } from './audio.js';

/**
 * Synchronized server-authoritative countdown hook.
 * Uses server's `remainingMs` relative to local `performance.now()` so client clock drift never breaks timing.
 */
export function useSyncedCountdown(timerState, { playTicks = false } = {}) {
  const [remainingMs, setRemainingMs] = useState(0);
  const deadlineRef = useRef(0);
  const lastWholeSecondRef = useRef(null);

  const isActive = Boolean(timerState?.active && timerState?.remainingMs > 0);
  const serverRemainingMs = timerState?.remainingMs || 0;
  const durationMs = timerState?.durationMs || 0;
  const endsAtKey = timerState?.endsAtMs || 0;

  useEffect(() => {
    if (!isActive) {
      deadlineRef.current = 0;
      lastWholeSecondRef.current = null;
      setRemainingMs(0);
      return;
    }

    deadlineRef.current = performance.now() + serverRemainingMs;
    setRemainingMs(serverRemainingMs);

    const interval = setInterval(() => {
      const left = Math.max(0, deadlineRef.current - performance.now());
      setRemainingMs(left);

      if (playTicks && left > 0 && left <= 3050) {
        const whole = Math.ceil(left / 1000);
        if (whole !== lastWholeSecondRef.current && whole >= 1 && whole <= 3) {
          lastWholeSecondRef.current = whole;
          playTimerTick();
        }
      }

      if (left <= 0) {
        clearInterval(interval);
      }
    }, 50);

    return () => clearInterval(interval);
  }, [isActive, serverRemainingMs, endsAtKey, playTicks]);

  const progress = durationMs > 0 ? Math.min(1, Math.max(0, remainingMs / durationMs)) : 0;

  return {
    active: isActive && remainingMs > 0,
    remainingMs,
    secondsText: (remainingMs / 1000).toFixed(1),
    wholeSeconds: Math.ceil(remainingMs / 1000),
    progress,
    label: timerState?.label || '',
    isUrgent: isActive && remainingMs > 0 && remainingMs <= 3000,
  };
}

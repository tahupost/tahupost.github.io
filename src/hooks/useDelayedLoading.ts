import { useEffect, useState } from 'react';

/**
 * Delays showing a skeleton placeholder by `delayMs` (default 170ms) so fast
 * cached or sub-200ms responses never flash a skeleton.
 */
export function useDelayedLoading(isLoading: boolean, delayMs = 170): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!isLoading) {
      setVisible(false);
      return;
    }

    if (delayMs <= 0) {
      setVisible(true);
      return;
    }

    const timer = window.setTimeout(() => {
      setVisible(true);
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isLoading, delayMs]);

  return isLoading && visible;
}

export interface LoadingPhaseOptions {
  isLoading: boolean;
  hasData: boolean;
  error?: string | null;
  delayMs?: number;
}

export interface LoadingPhaseState {
  /** True while waiting for initial data (never render empty state when true). */
  isInitialWaiting: boolean;
  /** True when initial loading has crossed the anti-flicker threshold and skeleton should be visible. */
  showSkeleton: boolean;
  /** True when updating in the background while existing data stays visible. */
  isBackgroundRefreshing: boolean;
  /** True when data finished loading with no error and zero records. */
  isEmpty: boolean;
  /** True when loading failed with an error and no usable data is displayed. */
  isError: boolean;
}

export function useLoadingPhase({
  isLoading,
  hasData,
  error = null,
  delayMs = 170,
}: LoadingPhaseOptions): LoadingPhaseState {
  const isInitialWaiting = isLoading && !hasData && !error;
  const showSkeleton = useDelayedLoading(isInitialWaiting, delayMs);
  const isBackgroundRefreshing = isLoading && hasData;
  const isError = Boolean(error) && !isLoading && !hasData;
  const isEmpty = !isLoading && !error && !hasData;

  return {
    isInitialWaiting,
    showSkeleton,
    isBackgroundRefreshing,
    isEmpty,
    isError,
  };
}

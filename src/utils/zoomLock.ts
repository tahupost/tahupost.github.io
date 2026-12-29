let zoomLockInitialized = false;

const ZOOM_KEY_CODES = new Set([
  'Equal',
  'Minus',
  'NumpadAdd',
  'NumpadSubtract',
  'Digit0',
  'Numpad0',
]);

const ZOOM_KEYS = new Set(['+', '-', '=', '_', '0']);

/**
 * Globally disables browser pinch-zoom, trackpad pinch, Ctrl/Cmd+scroll zoom,
 * and Ctrl/Cmd + (+/- / 0) keyboard zoom across the entire SIAKAD application
 * while keeping normal single-finger scrolling, horizontal table scrolling,
 * and interactive controls completely unaffected.
 */
export function initGlobalZoomLock(): void {
  if (typeof window === 'undefined' || zoomLockInitialized) return;
  zoomLockInitialized = true;

  const preventPinchWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
    }
  };

  const preventZoomKey = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && (ZOOM_KEYS.has(e.key) || ZOOM_KEY_CODES.has(e.code))) {
      e.preventDefault();
    }
  };

  const preventMultiTouchZoom = (e: TouchEvent) => {
    if (e.touches.length > 1) {
      e.preventDefault();
    }
  };

  const preventGesture = (e: Event) => {
    e.preventDefault();
  };

  window.addEventListener('wheel', preventPinchWheel, { passive: false });
  window.addEventListener('keydown', preventZoomKey, { passive: false });
  document.addEventListener('touchstart', preventMultiTouchZoom, { passive: false });
  document.addEventListener('touchmove', preventMultiTouchZoom, { passive: false });
  document.addEventListener('gesturestart', preventGesture, { passive: false });
  document.addEventListener('gesturechange', preventGesture, { passive: false });
  document.addEventListener('gestureend', preventGesture, { passive: false });
}

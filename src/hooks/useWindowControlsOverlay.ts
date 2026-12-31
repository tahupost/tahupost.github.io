import { useSyncExternalStore } from 'react';

interface TitlebarGeometry {
  visible: boolean;
  x: number;
  width: number;
  height: number;
}

interface WindowControlsOverlayLike extends EventTarget {
  readonly visible: boolean;
  getTitlebarAreaRect(): DOMRect;
}

type NavigatorWithWCO = Navigator & {
  windowControlsOverlay?: WindowControlsOverlayLike;
};

const INACTIVE_SNAPSHOT: TitlebarGeometry = {
  visible: false,
  x: 0,
  width: 0,
  height: 0,
};

let currentSnapshot: TitlebarGeometry = INACTIVE_SNAPSHOT;
let initialized = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

function readCurrentOverlay(): TitlebarGeometry {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return INACTIVE_SNAPSHOT;
  }
  const wco = (navigator as NavigatorWithWCO).windowControlsOverlay;
  if (!wco || !wco.visible) {
    return INACTIVE_SNAPSHOT;
  }
  try {
    const rect = wco.getTitlebarAreaRect();
    const height = Math.max(0, Math.round(rect?.height || 0));
    if (height <= 0) {
      return INACTIVE_SNAPSHOT;
    }
    return {
      visible: true,
      x: Math.max(0, Math.round(rect.x || 0)),
      width: Math.max(0, Math.round(rect.width || 0)),
      height,
    };
  } catch {
    return INACTIVE_SNAPSHOT;
  }
}

function applyOverlayToDom(next: TitlebarGeometry) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (next.visible && next.height > 0) {
    root.dataset.wcoActive = 'true';
    root.style.setProperty('--wco-titlebar-height', `${next.height}px`);
    root.style.setProperty('--wco-titlebar-x', `${next.x}px`);
    root.style.setProperty('--wco-titlebar-width', `${next.width}px`);
  } else {
    delete root.dataset.wcoActive;
    root.style.setProperty('--wco-titlebar-height', '0px');
    root.style.removeProperty('--wco-titlebar-x');
    root.style.removeProperty('--wco-titlebar-width');
  }
}

function syncOverlayState() {
  const next = readCurrentOverlay();
  const changed =
    next.visible !== currentSnapshot.visible ||
    next.x !== currentSnapshot.x ||
    next.width !== currentSnapshot.width ||
    next.height !== currentSnapshot.height;

  applyOverlayToDom(next);
  if (changed) {
    currentSnapshot = next;
    notifyListeners();
  }
}

export function initWindowControlsOverlaySync(): () => void {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return () => {};
  }
  if (initialized) {
    syncOverlayState();
    return () => {};
  }
  initialized = true;

  syncOverlayState();

  const wco = (navigator as NavigatorWithWCO).windowControlsOverlay;
  const handleGeometryChange = () => {
    syncOverlayState();
  };

  wco?.addEventListener?.('geometrychange', handleGeometryChange);
  window.addEventListener('resize', handleGeometryChange, { passive: true });
  document.addEventListener('fullscreenchange', handleGeometryChange);

  return () => {
    initialized = false;
    wco?.removeEventListener?.('geometrychange', handleGeometryChange);
    window.removeEventListener('resize', handleGeometryChange);
    document.removeEventListener('fullscreenchange', handleGeometryChange);
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): TitlebarGeometry {
  return currentSnapshot;
}

export function useWindowControlsOverlay(): TitlebarGeometry {
  return useSyncExternalStore(subscribe, getSnapshot, () => INACTIVE_SNAPSHOT);
}

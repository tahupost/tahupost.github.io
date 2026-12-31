import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import type {BeforeInstallPromptEvent} from './hooks/usePWAInstall';
import {resolveSharedRouteFromLocation} from './types/academic';
import {setPwaInstallabilityEnabled} from './utils/pwaControl';
import {initStatusBarThemeSync} from './utils/statusBarSync';
import {initPwaViewportGuard} from './utils/pwaViewportGuard';
import {initGlobalZoomLock} from './utils/zoomLock';
import {initWindowControlsOverlaySync} from './hooks/useWindowControlsOverlay';

declare global {
  interface Window {
    __SIAKAD_ENABLE_PWA__?: boolean;
    __SIAKAD_DEFERRED_INSTALL_PROMPT__?: BeforeInstallPromptEvent | null;
  }
}

const initialRoute = resolveSharedRouteFromLocation(
  window.location.pathname,
  window.location.search,
);
setPwaInstallabilityEnabled(initialRoute.kind === 'app');

initWindowControlsOverlaySync();
initGlobalZoomLock();
initPwaViewportGuard();
createRoot(document.getElementById('root')!).render(<App />);

initStatusBarThemeSync();

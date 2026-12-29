import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initStatusBarThemeSync} from './utils/statusBarSync';
import {initPwaViewportGuard} from './utils/pwaViewportGuard';
import {initGlobalZoomLock} from './utils/zoomLock';

declare global {
  interface Window {
    __SIAKAD_ENABLE_PWA__?: boolean;
  }
}

initGlobalZoomLock();
initPwaViewportGuard();
createRoot(document.getElementById('root')!).render(<App />);

initStatusBarThemeSync();

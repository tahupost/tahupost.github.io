import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initStatusBarThemeSync} from './utils/statusBarSync';

declare global {
  interface Window {
    __SIAKAD_ENABLE_PWA__?: boolean;
  }
}

createRoot(document.getElementById('root')!).render(<App />);

initStatusBarThemeSync();

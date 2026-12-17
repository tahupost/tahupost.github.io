import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initStatusBarThemeSync} from './utils/statusBarSync';

createRoot(document.getElementById('root')!).render(<App />);

initStatusBarThemeSync();

if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', {scope: '/'}).catch(() => {
      // Ignore registration failures in restricted preview/iframe contexts
    });
  });
}

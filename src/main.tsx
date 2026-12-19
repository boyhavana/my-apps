import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  registerSW({
    immediate: true,
    onOfflineReady() {
      // Service worker cached app shell for offline use
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);

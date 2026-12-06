import { createRoot } from 'react-dom/client';
import { App } from './app';
import '@fontsource-variable/inter/index.css';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        const announce = () => {
          if (reg.waiting && navigator.serviceWorker.controller)
            window.dispatchEvent(new Event('doska-update'));
        };
        reg.addEventListener('updatefound', () =>
          reg.installing?.addEventListener('statechange', announce),
        );
        announce();
      })
      .catch((e) => console.warn('Service Worker:', e));
  });
}

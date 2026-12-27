import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Register the service worker for installability/offline shell (production
// only), and make sure new deploys actually reach the installed PWA:
// check for updates on load and whenever the app returns to foreground,
// activate waiting workers, and reload once when a new worker takes over
// (but not on first install, when there was no previous controller).
// No service worker inside the native Capacitor apps: assets are bundled
// locally and updates ship with the app, so a SW would only serve stale code.
const isNativeShell =
  typeof window !== 'undefined' &&
  Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
if (import.meta.env.PROD && !isNativeShell && 'serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then((registration) => {
        const checkForUpdate = () => {
          registration.update().catch(() => {});
          registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
        };
        checkForUpdate();
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') checkForUpdate();
        });
        registration.addEventListener('updatefound', () => {
          const worker = registration.installing;
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              worker.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        });
      })
      .catch(() => {
        /* PWA is progressive enhancement; ignore failures. */
      });
  });
}

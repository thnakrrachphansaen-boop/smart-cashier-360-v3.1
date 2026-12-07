import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';
import './safe-area-fix.css';

// Register PWA Service Worker in production HTTP/HTTPS web builds; clean up any stale dev SW in dev preview
try {
  const isHttpOrigin =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'https:' || window.location.protocol === 'http:');
  if (import.meta.env.PROD && isHttpOrigin && 'serviceWorker' in navigator) {
    registerSW({ immediate: true });
  } else if (isHttpOrigin && 'serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      for (const reg of regs) {
        if (reg.active?.scriptURL.includes('dev-sw.js')) {
          void reg.unregister();
        }
      }
    }).catch(() => {});
  }
} catch {
  // Ignore if service worker registration is unavailable in restricted contexts
}

function mountApp() {
  const rootEl = document.getElementById('root');
  if (!rootEl) return;
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountApp, { once: true });
} else {
  mountApp();
}

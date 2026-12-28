import React from 'react';
import ReactDOM from 'react-dom/client';
import { AuthProvider } from './context/AuthContext';
import { preloadRoute } from './lib/routePreload';
import App from './App';
import './index.css';

// Load institutional web fonts asynchronously after first paint (100% CSP-safe, zero render blocking)
if (typeof document !== 'undefined') {
  const fontLink = document.createElement('link');
  fontLink.rel = 'stylesheet';
  fontLink.href =
    'https://fonts.googleapis.com/css2?family=Great+Vibes&family=Inter:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,600;0,700;1,600&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap';
  document.head.appendChild(fontLink);

  // Warm the most common next routes during browser idle time so clicking Login/Verify feels instant
  const warmRoutes = () => {
    preloadRoute('/login');
    preloadRoute('/verify');
  };
  if ('requestIdleCallback' in window) {
    (window as Window & { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback(
      warmRoutes,
      { timeout: 1500 }
    );
  } else {
    setTimeout(warmRoutes, 800);
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </React.StrictMode>
);

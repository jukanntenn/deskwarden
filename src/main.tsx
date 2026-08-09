import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';

import App from './App';
import { OverlayApp } from './overlay/OverlayApp';
import { initI18n } from './lib/i18n';
import { queryClient } from './lib/state';
import './styles/index.css';

/**
 * Entry: routes `OverlayApp` / `App` by `window.location.hash` (spec 01 §3.3).
 * The Tauri overlay window's URL is `index.html#overlay`.
 */
const isOverlay = window.location.hash === '#overlay';
const rootEl = document.getElementById('root') as HTMLElement;
if (isOverlay) {
  rootEl.classList.add('overlay-root');
}

initI18n().finally(() => {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        {isOverlay ? <OverlayApp /> : <App />}
      </QueryClientProvider>
    </React.StrictMode>
  );
});

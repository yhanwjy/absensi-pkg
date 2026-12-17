import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installApiAuthInterceptor } from '@absensi/shared';
import App from './App';
import './index.css';

installApiAuthInterceptor();

// Register Service Worker for instant satset shell & asset caching
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

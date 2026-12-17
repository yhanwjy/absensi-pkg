import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installApiAuthInterceptor } from '@absensi/shared';
import App from './App';
import './index.css';

installApiAuthInterceptor();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

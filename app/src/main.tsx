import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
/* Geist Sans @font-face (woff2 only) lives in index.css — see the
   uiux-s3 perf note there; the Fontsource CSS imports also shipped
   unused .woff fallbacks. */
import './index.css';
import App from './App';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

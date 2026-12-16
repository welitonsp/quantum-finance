import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ThemeProvider } from './contexts/ThemeContext';
import { PrivacyProvider } from './contexts/PrivacyContext';
import './index.css';
import { installChunkReloadHandler, installServiceWorkerUpdateReload } from './shared/lib/chunkReload';

// Depois de um deploy, módulo antigo não encontrado → recarrega uma vez.
installChunkReloadHandler();
// Versão nova publicada: recarrega uma vez quando o service worker novo assume.
installServiceWorkerUpdateReload();

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Elemento #root não encontrado no DOM.');

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <ThemeProvider>
      <PrivacyProvider>
        <App />
      </PrivacyProvider>
    </ThemeProvider>
  </React.StrictMode>,
);

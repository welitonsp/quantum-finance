import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ThemeProvider } from './contexts/ThemeContext';
import { PrivacyProvider } from './contexts/PrivacyContext';
import './index.css';
import { showUpdateNotice } from './shared/lib/updateNotice';
import { installChunkReloadHandler, installServiceWorkerUpdateReload, installUpdateCheck } from './shared/lib/chunkReload';

// Depois de um deploy, módulo antigo não encontrado → recarrega uma vez.
installChunkReloadHandler();
// Versão nova publicada: recarrega ao abrir; com o app em uso, avisa.
installServiceWorkerUpdateReload(showUpdateNotice);
installUpdateCheck();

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

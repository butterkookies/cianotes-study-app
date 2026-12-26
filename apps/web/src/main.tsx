import React from 'react';
import { createRoot } from 'react-dom/client';
import '@cianotes/design-system/tokens.css';
import { CiaNotesApp } from './app/CiaNotesApp.js';
import { registerOfflinePwa, requestPersistentStorage } from './pwa.js';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <React.StrictMode>
    <CiaNotesApp />
  </React.StrictMode>,
);

void requestPersistentStorage();
void registerOfflinePwa();

import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@cianotes/design-system/tokens.css';
import { CiaNotesApp } from './app/CiaNotesApp.js';
import { registerOfflinePwa, requestPersistentStorage } from './pwa.js';

function AppRoot(): React.JSX.Element {
  const [pendingPwaReg, setPendingPwaReg] = useState<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    void requestPersistentStorage();
    void registerOfflinePwa((registration) => {
      setPendingPwaReg(registration);
    });
  }, []);

  return (
    <CiaNotesApp
      pendingPwaRegistration={pendingPwaReg}
      onDismissPwaUpdate={() => setPendingPwaReg(null)}
    />
  );
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <React.StrictMode>
    <AppRoot />
  </React.StrictMode>,
);

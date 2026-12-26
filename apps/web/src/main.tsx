import React from 'react';
import { createRoot } from 'react-dom/client';
import '@cianotes/design-system/tokens.css';
import { Phase1Shell } from './Phase1Shell.js';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <React.StrictMode>
    <Phase1Shell />
  </React.StrictMode>,
);

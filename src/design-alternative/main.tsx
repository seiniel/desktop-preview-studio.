import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AltStudioApp } from './AltStudioApp';
import '../index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AltStudioApp />
  </StrictMode>,
);

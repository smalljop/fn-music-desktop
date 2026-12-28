import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/globals.css';
import { PosterApp } from './PosterApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PosterApp />
  </StrictMode>,
);

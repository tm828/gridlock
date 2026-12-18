import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo';
import '@fontsource-variable/jetbrains-mono';
import './styles/index.css';
import { App } from './App';

const container = document.getElementById('root');
if (!container) throw new Error('GRIDLOCK: #root element not found');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

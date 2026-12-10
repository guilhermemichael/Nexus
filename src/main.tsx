import React from 'react';
import ReactDOM from 'react-dom/client';
import { NexusApplicationShell } from './ui/NexusApplicationShell';
import './styles/nexus.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <NexusApplicationShell />
  </React.StrictMode>
);

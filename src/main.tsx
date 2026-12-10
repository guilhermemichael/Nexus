import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/nexus.css';
import { NexusPerceptionLab } from './ui/NexusPerceptionLab';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <NexusPerceptionLab />
  </React.StrictMode>
);

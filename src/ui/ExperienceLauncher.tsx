import React from 'react';
import type { AppScreenId } from './NexusSessionController';

interface ExperienceLauncherProps {
  onLaunch: (screen: AppScreenId) => void;
}

const PLANNED_MODULES = [
  {
    name: 'Spatial OS',
    phase: 'Fase 06',
    desc: 'Ambiente operacional espacial com painéis flutuantes e janelas manipuláveis.',
  },
  {
    name: 'Motion Studio',
    phase: 'Fase 06',
    desc: 'Captura corporal completa (PoseLandmarker), timeline e retargeting glTF/BVH.',
  },
  {
    name: 'Spatial Sculpt',
    phase: 'Fase 06',
    desc: 'Modelagem geométrica tridimensional controlada por gestos e voz.',
  },
  {
    name: 'Attention Lab',
    phase: 'Fase 06',
    desc: 'Eye tracking probabilístico calibrado, fixação visual e mapas de calor.',
  },
  {
    name: 'Vision Lab',
    phase: 'Fase 06',
    desc: 'Inspeção de detecção de objetos, segmentação e profundidade estimada.',
  },
  {
    name: 'Air Instruments',
    phase: 'Fase 06',
    desc: 'Instrumentos musicais sem contato via Web Audio API e gestos contínuos.',
  },
  {
    name: 'AI Director (Gemini)',
    phase: 'Etapa 05',
    desc: 'Function calling multimodal sobre as 11 ações espaciais já registradas no ActionRegistry.',
  },
  {
    name: 'Digital Twin & SDK',
    phase: 'Fase 07',
    desc: 'Avatar multimodal unificado (corpo + mãos + rosto + olhar) e NEXUS SDK.',
  },
];

export const ExperienceLauncher: React.FC<ExperienceLauncherProps> = ({ onLaunch }) => {
  return (
    <div className="nexus-launcher">
      <div className="nexus-launcher-hero">
        <div className="nexus-pill live" style={{ alignSelf: 'flex-start' }}>
          NEXUS ENGINE v0.2 — OPERATION ASCENSION
        </div>
        <h1 className="nexus-hero-title">
          NEXUS — Human Interaction Engine
        </h1>
        <p className="nexus-hero-sub">
          <strong>PERCEIVE. UNDERSTAND. INTERACT.</strong> — Plataforma modular de computação espacial
          com processamento 100% local, núcleo agnóstico de UI, física Rapier WASM e renderização Three.js.
        </p>
      </div>

      <section className="nexus-launcher-section">
        <div className="nexus-section-title">Módulos Implementados (Prontos para Execução)</div>
        <div className="nexus-card-grid primary">
          <div className="nexus-module-card featured">
            <div className="nexus-card-head">
              <span className="nexus-card-title">Physics Playground</span>
              <span className="nexus-pill live">SPATIAL 3D • ATIVO</span>
            </div>
            <p className="nexus-card-desc">
              Motor espacial Three.js + Rapier WASM (fixed timestep 60Hz) com 5 experiências completas:
              Object Manipulation, Particle Field, Energy Sphere (9 estados), Gravity Laboratory e Orbital System.
              Inclui 11 ações espaciais validadas prontas para o AI Director.
            </p>
            <div className="nexus-card-tags">
              <span className="nexus-pill">Three.js r187</span>
              <span className="nexus-pill">Rapier WASM 0.21</span>
              <span className="nexus-pill">11 ActionRegistry Tools</span>
              <span className="nexus-pill">Immersive Mode</span>
            </div>
            <button
              className="nexus-btn primary"
              style={{ marginTop: 'auto', padding: '10px 14px', fontWeight: 600 }}
              onClick={() => onLaunch('physics-playground')}
            >
              Abrir Physics Playground 3D →
            </button>
          </div>

          <div className="nexus-module-card">
            <div className="nexus-card-head">
              <span className="nexus-card-title">NEXUS Perception Lab</span>
              <span className="nexus-pill live">GENESIS • ATIVO</span>
            </div>
            <p className="nexus-card-desc">
              Laboratório técnico de inspeção do pipeline de percepção: visualização dos 21 landmarks por mão,
              alinhamento de webcam espelhada, 6 modos operacionais, Gesture FSM Inspector e protocolo de
              validação com webcam física.
            </p>
            <div className="nexus-card-tags">
              <span className="nexus-pill">MediaPipe Tasks Vision</span>
              <span className="nexus-pill">1€ Filter</span>
              <span className="nexus-pill">Gesture FSM + Watchdog</span>
            </div>
            <button
              className="nexus-btn"
              style={{ marginTop: 'auto', padding: '10px 14px' }}
              onClick={() => onLaunch('perception-lab')}
            >
              Abrir Perception Lab →
            </button>
          </div>
        </div>
      </section>

      <section className="nexus-launcher-section">
        <div className="nexus-section-title">Ecossistema Futuro (Arquitetura Preparada — Planejado)</div>
        <div className="nexus-card-grid planned">
          {PLANNED_MODULES.map((m) => (
            <div className="nexus-module-card planned" key={m.name}>
              <div className="nexus-card-head">
                <span className="nexus-card-title" style={{ fontSize: 13 }}>{m.name}</span>
                <span className="nexus-pill planned">PLANEJADO • {m.phase}</span>
              </div>
              <p className="nexus-card-desc" style={{ fontSize: 11 }}>{m.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

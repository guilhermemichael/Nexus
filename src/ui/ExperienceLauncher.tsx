import React from 'react';
import type { PlaygroundExperienceId } from '../modules/physics-playground/contracts';
import type { AppScreenId } from './NexusSessionController';

interface ExperienceLauncherProps {
  onLaunch: (screen: AppScreenId) => void;
  onLaunchExperience: (expId: PlaygroundExperienceId) => void;
}

type ModuleStatus = 'IMPLEMENTADA' | 'EXPERIMENTAL' | 'EM VALIDAÇÃO' | 'PLANEJADA';

interface LauncherCard {
  readonly name: string;
  readonly status: ModuleStatus;
  readonly desc: string;
  readonly tags?: readonly string[];
  readonly action?: { readonly label: string; readonly onClick: () => void; readonly primary?: boolean };
}

export const ExperienceLauncher: React.FC<ExperienceLauncherProps> = ({
  onLaunch,
  onLaunchExperience,
}) => {
  const categories: readonly { readonly title: string; readonly items: readonly LauncherCard[] }[] = [
    {
      title: 'IMMERSION — Poderes Espaciais (Sovereign Hands)',
      items: [
        {
          name: 'NEXUS Telekinesis',
          status: 'EXPERIMENTAL',
          desc: 'Poder I: targeting espacial a distância, tether telecinético, levitação individual/múltipla, órbita manual, ondas de repulsão e arremesso físico Rapier.',
          tags: ['Power I', 'Rapier 60Hz', 'Hand Tracking'],
          action: {
            label: 'Ativar Telekinesis →',
            onClick: () => onLaunchExperience('telekinesis'),
            primary: true,
          },
        },
        {
          name: 'NEXUS Genesis Field',
          status: 'EXPERIMENTAL',
          desc: 'Poder II: 7 poderes energéticos procedurais (Energy Core, Energy Beam, Force Pulse, Gravity Well, Energy Shield, Spatial Portal, Lightning Field).',
          tags: ['Power II', 'GLSL Shaders', '7 Poderes'],
          action: {
            label: 'Ativar Genesis Field →',
            onClick: () => onLaunchExperience('genesis-field'),
            primary: true,
          },
        },
        {
          name: 'Digital Twin (MIMESIS)',
          status: 'PLANEJADA',
          desc: 'Avatar humanoide 3D com retargeting corporal completo (TRANSCENDENCE 02).',
        },
        {
          name: 'Supreme Mode',
          status: 'PLANEJADA',
          desc: 'Convergência cinematográfica de todas as modalidades validadas (TRANSCENDENCE 09).',
        },
      ],
    },
    {
      title: 'PERCEPTION — Laboratórios de Sensores',
      items: [
        {
          name: 'Perception Lab & Live Diagnostics',
          status: 'EM VALIDAÇÃO',
          desc: 'Rastreamento manual real (MediaPipe 0.10.18 local), pipeline de 9 etapas, Human Calibration, Sensor Matrix e exportação JSON/CSV/MD. H01/H02 confirmados.',
          tags: ['Hand Tracking', '9-Stage Pipeline', 'Export Report'],
          action: { label: 'Abrir Perception Lab →', onClick: () => onLaunch('perception-lab') },
        },
        { name: 'Body Lab (MIMESIS)', status: 'PLANEJADA', desc: 'PoseLandmarker 33 pontos e inspeção biomecânica (TRANSCENDENCE 02).' },
        { name: 'Face Lab (MORPH)', status: 'PLANEJADA', desc: 'FaceLandmarker, Head Pose e 52 blendshapes observáveis (TRANSCENDENCE 03).' },
        { name: 'Attention Lab (OCULUS)', status: 'PLANEJADA', desc: 'Eye tracking probabilístico calibrado em 9 pontos e Look + Pinch (TRANSCENDENCE 04).' },
        { name: 'Vision Lab (OMNIVISION)', status: 'PLANEJADA', desc: 'Object Detection, Person Segmentation e profundidade relativa (TRANSCENDENCE 05).' },
      ],
    },
    {
      title: 'CONTROL — Física & Interação Espacial',
      items: [
        {
          name: 'Physics Playground 3D',
          status: 'IMPLEMENTADA',
          desc: 'Object Manipulation, Particle Field, Energy Sphere (9 estados), Gravity Laboratory e Orbital System + 11 ações validadas no ActionRegistry.',
          tags: ['Three.js r187', 'Rapier 0.21', '11 Actions'],
          action: {
            label: 'Abrir Physics Playground →',
            onClick: () => onLaunchExperience('object-manipulation'),
          },
        },
        { name: 'Spatial OS', status: 'PLANEJADA', desc: 'Workspace interno de painéis flutuantes e dock espacial (TRANSCENDENCE 09).' },
        { name: 'Gesture Builder', status: 'PLANEJADA', desc: 'Regras declarativas para composição e macros de gestos (TRANSCENDENCE 08).' },
      ],
    },
    {
      title: 'CREATION & INTELLIGENCE',
      items: [
        { name: 'Spatial Sculpt (ARCHITECT)', status: 'PLANEJADA', desc: 'Desenho e modelagem 3D no ar com exportação (TRANSCENDENCE 08).' },
        { name: 'Motion Studio (CHRONOS)', status: 'PLANEJADA', desc: 'Timeline, playback, exportação JSON/CSV/BVH e MotionCraft Bridge (TRANSCENDENCE 02/08).' },
        { name: 'Air Instruments', status: 'PLANEJADA', desc: 'Piano, bateria, theremin e sintetizador via Web Audio API (TRANSCENDENCE 08).' },
        { name: 'AI Director (ORACLE — Gemini)', status: 'PLANEJADA', desc: 'Function calling seguro sobre o ActionRegistry + voz push-to-talk (TRANSCENDENCE 06).' },
      ],
    },
  ];

  return (
    <div className="nexus-launcher">
      <div className="nexus-launcher-hero">
        <div className="nexus-pill live" style={{ alignSelf: 'flex-start' }}>
          NEXUS ENGINE v0.4 — OPERATION TRANSCENDENCE 01 (SOVEREIGN HANDS)
        </div>
        <h1 className="nexus-hero-title">NEXUS — Human Interaction Engine</h1>
        <p className="nexus-hero-sub">
          <strong>PERCEIVE. UNDERSTAND. INTERACT.</strong> — Experience Launcher 2.0 com separação
          honesta entre módulos implementados, poderes experimentais em validação física e expansão
          multimodal planejada.
        </p>
      </div>

      {categories.map((cat) => (
        <section className="nexus-launcher-section" key={cat.title}>
          <div className="nexus-section-title">{cat.title}</div>
          <div className="nexus-card-grid planned">
            {cat.items.map((item) => {
              const isAvailable = Boolean(item.action);
              return (
                <div
                  className={`nexus-module-card ${
                    item.action?.primary ? 'featured' : isAvailable ? '' : 'planned'
                  }`}
                  key={item.name}
                >
                  <div className="nexus-card-head">
                    <span className="nexus-card-title" style={{ fontSize: 14 }}>
                      {item.name}
                    </span>
                    <span className={`nexus-pill ${isAvailable ? 'live' : 'planned'}`}>
                      {item.status}
                    </span>
                  </div>
                  <p className="nexus-card-desc">{item.desc}</p>
                  {item.tags && (
                    <div className="nexus-card-tags">
                      {item.tags.map((t) => (
                        <span className="nexus-pill" key={t}>
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                  {item.action && (
                    <button
                      className={`nexus-btn ${item.action.primary ? 'primary' : ''}`}
                      style={{ marginTop: 'auto', padding: '8px 12px', fontWeight: 600 }}
                      onClick={item.action.onClick}
                    >
                      {item.action.label}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
};

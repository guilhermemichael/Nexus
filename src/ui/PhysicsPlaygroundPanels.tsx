import React from 'react';
import type {
  GestureStateSnapshot,
  NexusEventLogItem,
  TelemetrySnapshot,
} from '@core/contracts';
import type {
  ParticleBehaviorMode,
  SpatialGeometryKind,
  SpatialMaterialPreset,
  SpatialMetrics,
} from '../spatial/types';
import type { SceneStateSnapshot } from '../spatial/scene/SceneSystem';
import type { PlaygroundExperienceId } from '../modules/physics-playground/contracts';
import type { PhysicsPlaygroundModule } from '../modules/physics-playground/PhysicsPlaygroundModule';
import type { HandForcePolarity } from '../modules/physics-playground/experiences/GravityLaboratoryExperience';
import type { OrbitalSimulationMode } from '../modules/physics-playground/experiences/OrbitalSystemExperience';
import type { TelekinesisMode } from '../modules/physics-playground/experiences/TelekinesisExperience';
import type { GenesisPowerId } from '../modules/physics-playground/experiences/GenesisFieldExperience';

export const EXPERIENCE_META: readonly {
  id: PlaygroundExperienceId;
  label: string;
  tag: string;
}[] = [
  { id: 'telekinesis', label: 'NEXUS Telekinesis', tag: 'POWER I' },
  { id: 'genesis-field', label: 'NEXUS Genesis Field', tag: 'POWER II' },
  { id: 'object-manipulation', label: 'Object Manipulation', tag: 'RAPIER' },
  { id: 'particle-field', label: 'Particle Field', tag: 'GLSL' },
  { id: 'energy-sphere', label: 'Energy Sphere', tag: '9 STATES' },
  { id: 'gravity-laboratory', label: 'Gravity Laboratory', tag: 'FORCES' },
  { id: 'orbital-system', label: 'Orbital System', tag: 'ORBIT' },
];

export const ExperienceSelector: React.FC<{
  activeId: PlaygroundExperienceId;
  onSelect: (id: PlaygroundExperienceId) => void;
}> = ({ activeId, onSelect }) => (
  <div className="nexus-section">
    <div className="nexus-section-title">Experiências &amp; Poderes ({EXPERIENCE_META.length})</div>
    {EXPERIENCE_META.map((exp) => (
      <button
        key={exp.id}
        className={`nexus-btn nexus-exp-btn ${activeId === exp.id ? 'active' : ''}`}
        onClick={() => onSelect(exp.id)}
      >
        <span>{exp.label}</span>
        <span className="nexus-pill">{exp.tag}</span>
      </button>
    ))}
  </div>
);

export const SceneControls: React.FC<{
  module: PhysicsPlaygroundModule;
  onRunAction: (name: string, args: Record<string, unknown>) => void;
  audioMuted: boolean;
  onToggleAudio: () => void;
  debugColliders: boolean;
  onToggleDebugColliders: () => void;
}> = ({
  module,
  onRunAction,
  audioMuted,
  onToggleAudio,
  debugColliders,
  onToggleDebugColliders,
}) => (
  <div className="nexus-section">
    <div className="nexus-section-title">Controles de Cena</div>
    <div className="nexus-btn-row">
      <button className="nexus-btn" onClick={() => module.camera.setPresetView('front')}>
        Front
      </button>
      <button className="nexus-btn" onClick={() => module.camera.setPresetView('elevated')}>
        Elevated
      </button>
      <button className="nexus-btn" onClick={() => module.camera.setPresetView('orbital')}>
        Orbital
      </button>
    </div>

    <div className="nexus-btn-row">
      {(['sphere', 'box', 'torus', 'icosahedron'] as SpatialGeometryKind[]).map((geo) => (
        <button
          key={geo}
          className="nexus-btn"
          onClick={() =>
            onRunAction('spawnObject', {
              geometry: geo,
              material: geo === 'sphere' ? 'glass' : geo === 'torus' ? 'emissive' : 'metal',
              color: geo === 'box' ? '#8B5CF6' : '#00E5FF',
              x: Number(((Math.random() - 0.5) * 3.2).toFixed(2)),
              y: 3.8,
              z: 0,
            })
          }
        >
          + {geo}
        </button>
      ))}
    </div>

    <div className="nexus-btn-row">
      <button className="nexus-btn" onClick={onToggleAudio}>
        {audioMuted ? 'Áudio: Mudo' : 'Áudio: Ativo'}
      </button>
      <button
        className={`nexus-btn ${debugColliders ? 'active' : ''}`}
        onClick={onToggleDebugColliders}
      >
        Colisores
      </button>
    </div>

    <button className="nexus-btn primary" onClick={() => onRunAction('resetScene', {})}>
      Restaurar Cena (resetScene)
    </button>
  </div>
);

export const ObjectInspector: React.FC<{
  sceneSnapshot: SceneStateSnapshot | null;
  selectedId: string | null;
  onSelectObject: (id: string) => void;
  onRunAction: (name: string, args: Record<string, unknown>) => void;
}> = ({ sceneSnapshot, selectedId, onSelectObject, onRunAction }) => {
  const objects = sceneSnapshot?.objects ?? [];
  const selected = objects.find((o) => o.id === selectedId) ?? null;

  return (
    <div className="nexus-section">
      <div className="nexus-section-title">Object Inspector (ActionRegistry Real)</div>
      {objects.length === 0 ? (
        <div className="nexus-mono" style={{ color: 'var(--nexus-muted)' }}>
          Nenhum corpo rígido ativo nesta experiência.
        </div>
      ) : (
        <div className="nexus-obj-list">
          {objects.map((o) => (
            <button
              key={o.id}
              className={`nexus-btn ${o.id === selectedId ? 'active' : ''}`}
              style={{ textAlign: 'left', display: 'flex', justifyContent: 'space-between' }}
              onClick={() => onSelectObject(o.id)}
            >
              <span>{o.name}</span>
              <span className="nexus-mono" style={{ color: 'var(--nexus-muted)' }}>
                {o.material}
              </span>
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
          <div className="nexus-kv">
            <span>Selecionado</span>
            <strong>{selected.id}</strong>
          </div>
          <div className="nexus-kv">
            <span>Escala</span>
            <strong>{selected.scale.toFixed(2)}x</strong>
          </div>
          <input
            type="range"
            min={0.4}
            max={2.4}
            step={0.1}
            value={selected.scale}
            onChange={(e) =>
              onRunAction('setObjectScale', {
                objectId: selected.id,
                scale: Number(e.target.value),
              })
            }
          />
          <div className="nexus-btn-row">
            {(['glass', 'metal', 'emissive', 'wireframe', 'fresnel-energy'] as SpatialMaterialPreset[]).map(
              (mat) => (
                <button
                  key={mat}
                  className={`nexus-btn ${selected.material === mat ? 'active' : ''}`}
                  onClick={() =>
                    onRunAction('setMaterial', { objectId: selected.id, material: mat })
                  }
                >
                  {mat}
                </button>
              )
            )}
          </div>
          <div className="nexus-btn-row">
            {['#00E5FF', '#8B5CF6', '#E8F4FF', '#F43F5E', '#F59E0B'].map((hex) => (
              <button
                key={hex}
                className="nexus-swatch"
                style={{ background: hex }}
                title={hex}
                onClick={() => onRunAction('setObjectColor', { objectId: selected.id, color: hex })}
              />
            ))}
          </div>
          <div className="nexus-btn-row">
            <button
              className="nexus-btn"
              onClick={() =>
                onRunAction('applyForce', {
                  objectId: selected.id,
                  mode: 'impulse',
                  fx: 0,
                  fy: 8,
                  fz: 0,
                })
              }
            >
              Impulso ↑ (N·s)
            </button>
            <button
              className="nexus-btn"
              onClick={() =>
                onRunAction('applyForce', {
                  objectId: selected.id,
                  mode: 'continuous',
                  fx: 0,
                  fy: 18,
                  fz: 0,
                  durationMs: 900,
                })
              }
            >
              Levitar (N)
            </button>
            <button
              className="nexus-btn danger"
              onClick={() => onRunAction('removeObject', { objectId: selected.id })}
            >
              Remover
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const PhysicsInspector: React.FC<{
  activeExperienceId: PlaygroundExperienceId;
  module: PhysicsPlaygroundModule;
  gravityY: number;
  onRunAction: (name: string, args: Record<string, unknown>) => void;
}> = ({ activeExperienceId, module, gravityY, onRunAction }) => {
  const sphereMetrics = module.energySphere.getMetrics();
  const orbitalParams = module.orbitalSystem.getParameters();

  return (
    <div className="nexus-section">
      <div className="nexus-section-title">Physics & Experience Controls</div>

      <div className="nexus-kv">
        <span>Gravidade Y (m/s²)</span>
        <strong>{gravityY.toFixed(2)}</strong>
      </div>
      <div className="nexus-btn-row">
        <button className="nexus-btn" onClick={() => onRunAction('setGravity', { y: -9.81 })}>
          Terra (-9.8)
        </button>
        <button className="nexus-btn" onClick={() => onRunAction('setGravity', { y: -1.62 })}>
          Lua (-1.6)
        </button>
        <button className="nexus-btn" onClick={() => onRunAction('setGravity', { y: 0 })}>
          Zero-G
        </button>
        <button className="nexus-btn" onClick={() => onRunAction('setGravity', { y: 4.5 })}>
          Invertida
        </button>
      </div>

      <div className="nexus-kv" style={{ marginTop: 4 }}>
        <span>Luz Principal (setLightColor)</span>
        <div style={{ display: 'flex', gap: 4 }}>
          {['#00E5FF', '#8B5CF6', '#E8F4FF', '#38BDF8', '#F59E0B'].map((c) => (
            <button
              key={c}
              className="nexus-swatch"
              style={{ background: c }}
              onClick={() => onRunAction('setLightColor', { color: c })}
            />
          ))}
        </div>
      </div>

      {activeExperienceId === 'telekinesis' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
          <div className="nexus-kv">
            <span>Modo Telecinético</span>
            <strong style={{ color: 'var(--nexus-cyan)' }}>
              {module.telekinesis.getMode().toUpperCase()}
            </strong>
          </div>
          <div className="nexus-btn-row">
            {(
              [
                ['precision-grab', 'Precision Grab'],
                ['multi-suspend', 'Levitar Todos'],
                ['orbital-ring', 'Órbita Manual'],
                ['force-wave', 'Force Wave'],
              ] as [TelekinesisMode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                className={`nexus-btn ${module.telekinesis.getMode() === m ? 'active' : ''}`}
                onClick={() => module.telekinesis.setMode(m)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="nexus-btn-row">
            <button
              className="nexus-btn primary"
              onClick={() => module.triggerTelekinesisPulse('repel')}
            >
              Onda de Repulsão
            </button>
            <button
              className="nexus-btn"
              onClick={() => module.triggerTelekinesisPulse('attract')}
            >
              Atração Central
            </button>
          </div>
        </div>
      )}

      {activeExperienceId === 'genesis-field' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
          <div className="nexus-kv">
            <span>Poder Ativo</span>
            <strong style={{ color: 'var(--nexus-cyan)' }}>
              {module.genesisField.getActivePower().toUpperCase()}
            </strong>
          </div>
          <div className="nexus-kv">
            <span>Estado</span>
            <strong>{String(module.genesisField.getMetrics().powerState)}</strong>
          </div>
          <div className="nexus-btn-row">
            {(
              [
                ['energy-core', 'Energy Core'],
                ['energy-beam', 'Energy Beam'],
                ['force-pulse', 'Force Pulse'],
                ['gravity-well', 'Gravity Well'],
                ['energy-shield', 'Energy Shield'],
                ['spatial-portal', 'Spatial Portal'],
                ['lightning-field', 'Lightning'],
              ] as [GenesisPowerId, string][]
            ).map(([p, label]) => (
              <button
                key={p}
                className={`nexus-btn ${module.genesisField.getActivePower() === p ? 'active' : ''}`}
                onClick={() => module.setGenesisPower(p)}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            className="nexus-btn primary"
            onClick={() => module.triggerGenesisPowerAction()}
          >
            Disparar Pulso / Ação do Poder
          </button>
        </div>
      )}

      {activeExperienceId === 'gravity-laboratory' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
          <div className="nexus-kv">
            <span>Campo das Mãos</span>
            <strong>{module.gravityLab.getHandPolarity().toUpperCase()}</strong>
          </div>
          <div className="nexus-btn-row">
            {(['attract', 'repel', 'off'] as HandForcePolarity[]).map((pol) => (
              <button
                key={pol}
                className={`nexus-btn ${module.gravityLab.getHandPolarity() === pol ? 'active' : ''}`}
                onClick={() => module.gravityLab.setHandPolarity(pol)}
              >
                {pol}
              </button>
            ))}
          </div>
        </div>
      )}

      {activeExperienceId === 'energy-sphere' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
          <div className="nexus-kv">
            <span>Estado da Esfera</span>
            <strong style={{ color: 'var(--nexus-cyan)' }}>{String(sphereMetrics.sphereState)}</strong>
          </div>
          <div className="nexus-kv">
            <span>Energia / Raio</span>
            <strong>
              {String(sphereMetrics.energy)} / {String(sphereMetrics.radius)}m
            </strong>
          </div>
          <div className="nexus-btn-row">
            {(['charge', 'compress', 'expand', 'launch', 'dissipate'] as const).map((act) => (
              <button
                key={act}
                className="nexus-btn"
                onClick={() => module.triggerEnergySphereState(act)}
              >
                {act}
              </button>
            ))}
          </div>
        </div>
      )}

      {activeExperienceId === 'orbital-system' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
          <div className="nexus-kv">
            <span>Modelo Orbital</span>
            <strong>
              {orbitalParams.mode === 'stylized-procedural'
                ? 'PROCEDURAL ESTILIZADO'
                : 'APROX. N-BODY'}
            </strong>
          </div>
          <div className="nexus-btn-row">
            {(
              [
                ['stylized-procedural', 'Procedural'],
                ['nbody-approximation', 'N-Body Aprox.'],
              ] as [OrbitalSimulationMode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                className={`nexus-btn ${orbitalParams.mode === m ? 'active' : ''}`}
                onClick={() => module.orbitalSystem.setSimulationMode(m)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="nexus-kv">
            <span>Velocidade Orbital</span>
            <strong>{orbitalParams.speedMultiplier.toFixed(2)}x</strong>
          </div>
          <input
            type="range"
            min={0.2}
            max={3.0}
            step={0.1}
            value={orbitalParams.speedMultiplier}
            onChange={(e) =>
              module.orbitalSystem.setParameters({ speedMultiplier: Number(e.target.value) })
            }
          />
        </div>
      )}
    </div>
  );
};

export const ParticleInspector: React.FC<{
  module: PhysicsPlaygroundModule;
  onRunAction: (name: string, args: Record<string, unknown>) => void;
}> = ({ module, onRunAction }) => (
  <div className="nexus-section">
    <div className="nexus-section-title">Particle Inspector (GLSL)</div>
    <div className="nexus-kv">
      <span>Ativas / Modo</span>
      <strong>
        {module.particles.getActiveCount()} • {module.particles.getBehavior()}
      </strong>
    </div>
    <div className="nexus-btn-row">
      {(['attract', 'repel', 'vortex', 'turbulence', 'orbital'] as ParticleBehaviorMode[]).map(
        (mode) => (
          <button
            key={mode}
            className={`nexus-btn ${module.particles.getBehavior() === mode ? 'active' : ''}`}
            onClick={() => onRunAction('setParticleBehavior', { behavior: mode })}
          >
            {mode}
          </button>
        )
      )}
    </div>
    <button
      className="nexus-btn"
      onClick={() => onRunAction('spawnParticles', { count: 350, color: '#00E5FF' })}
    >
      Emitir Pulso (spawnParticles)
    </button>
  </div>
);

export const SpatialTelemetry: React.FC<{
  telemetry: TelemetrySnapshot | null;
  spatialMetrics: SpatialMetrics | null;
  gestures: readonly GestureStateSnapshot[];
  events: readonly NexusEventLogItem[];
  activeSessionsCount: number;
}> = ({ telemetry, spatialMetrics, gestures, events, activeSessionsCount }) => {
  const fmt = (v: number | null | undefined, suffix = '') =>
    v === null || v === undefined || !Number.isFinite(v) ? 'N/A' : `${v.toFixed(1)}${suffix}`;

  const sourceLabel =
    telemetry?.telemetrySource === 'live-webcam'
      ? 'LIVE WEBCAM'
      : telemetry?.telemetrySource === 'test-playback'
        ? 'TEST PLAYBACK (SINTÉTICO)'
        : 'INATIVA';

  return (
    <>
      <div className="nexus-section">
        <div className="nexus-section-title">Telemetria Espacial (Real)</div>
        <div className="nexus-kv">
          <span>Fonte de Inferência</span>
          <strong
            style={{
              color:
                telemetry?.telemetrySource === 'live-webcam'
                  ? 'var(--nexus-cyan)'
                  : telemetry?.telemetrySource === 'test-playback'
                    ? 'var(--nexus-violet)'
                    : undefined,
            }}
          >
            {sourceLabel}
          </strong>
        </div>
        <div className="nexus-kv">
          <span>Render FPS / Frame</span>
          <strong>
            {fmt(spatialMetrics?.renderFps)} / {fmt(spatialMetrics?.frameTimeMs, ' ms')}
          </strong>
        </div>
        <div className="nexus-kv">
          <span>Physics Step (Rapier)</span>
          <strong>{fmt(spatialMetrics?.physicsStepTimeMs, ' ms')}</strong>
        </div>
        <div className="nexus-kv">
          <span>Inference FPS</span>
          <strong>{fmt(telemetry?.inferenceFps)}</strong>
        </div>
        <div className="nexus-kv">
          <span>Draw Calls / Tris</span>
          <strong>
            {spatialMetrics ? `${spatialMetrics.drawCalls} / ${spatialMetrics.triangles}` : '0 / 0'}
          </strong>
        </div>
        <div className="nexus-kv">
          <span>Objetos / Partículas</span>
          <strong>
            {spatialMetrics
              ? `${spatialMetrics.activeObjects} / ${spatialMetrics.activeParticles}`
              : '0 / 0'}
          </strong>
        </div>
        <div className="nexus-kv">
          <span>Sessões de Transform</span>
          <strong>{activeSessionsCount}</strong>
        </div>
      </div>

      <div className="nexus-section">
        <div className="nexus-section-title">Gesture Inspector (FSM)</div>
        {gestures
          .filter((g) => g.fsmState !== 'IDLE' || g.score > 0.25)
          .slice(0, 6)
          .map((g) => (
            <div className="nexus-kv" key={`${g.hand}-${g.type}`}>
              <span>
                {g.type} ({g.hand})
              </span>
              <strong style={{ color: g.fsmState === 'ACTIVE' ? 'var(--nexus-cyan)' : undefined }}>
                {g.fsmState} {g.score.toFixed(2)}
              </strong>
            </div>
          ))}
        {gestures.every((g) => g.fsmState === 'IDLE' && g.score <= 0.25) && (
          <div className="nexus-mono" style={{ color: 'var(--nexus-muted)' }}>
            Nenhum gesto ativo.
          </div>
        )}
      </div>

      <div className="nexus-section">
        <div className="nexus-section-title">Event Console</div>
        {events
          .slice(-6)
          .reverse()
          .map((ev) => (
            <div
              className="nexus-mono"
              key={ev.id}
              style={{ color: 'var(--nexus-muted)', wordBreak: 'break-word' }}
            >
              [{ev.type}]
            </div>
          ))}
      </div>
    </>
  );
};

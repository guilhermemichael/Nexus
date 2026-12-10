import React, { useEffect, useState } from 'react';
import type {
  GestureStateSnapshot,
  NexusEventLogItem,
  TelemetrySnapshot,
} from '@core/contracts';
import type { SpatialMetrics } from '../spatial/types';
import type { SceneStateSnapshot } from '../spatial/scene/SceneSystem';
import type { PlaygroundExperienceId } from '../modules/physics-playground/contracts';
import type { NexusSessionController } from './NexusSessionController';
import { SpatialViewport } from './SpatialViewport';
import {
  EXPERIENCE_META,
  ExperienceSelector,
  ObjectInspector,
  ParticleInspector,
  PhysicsInspector,
  SceneControls,
  SpatialTelemetry,
} from './PhysicsPlaygroundPanels';

interface PhysicsPlaygroundViewProps {
  session: NexusSessionController;
  immersive: boolean;
  onSetImmersive: (v: boolean) => void;
}

export const PhysicsPlaygroundView: React.FC<PhysicsPlaygroundViewProps> = ({
  session,
  immersive,
  onSetImmersive,
}) => {
  const module = session.playgroundModule!;

  const [activeExpId, setActiveExpId] = useState<PlaygroundExperienceId>('object-manipulation');
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<'scene' | 'physics' | 'telemetry'>('scene');
  const [audioMuted, setAudioMuted] = useState(module.audio.isMuted());
  const [debugColliders, setDebugColliders] = useState(module.debugRenderer.isVisible());
  const [lastActionMsg, setLastActionMsg] = useState<string | null>(null);

  const [sceneSnap, setSceneSnap] = useState<SceneStateSnapshot | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [spatialMetrics, setSpatialMetrics] = useState<SpatialMetrics | null>(null);
  const [gestures, setGestures] = useState<readonly GestureStateSnapshot[]>([]);
  const [events, setEvents] = useState<readonly NexusEventLogItem[]>([]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && immersive) {
        onSetImmersive(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [immersive, onSetImmersive]);

  useEffect(() => {
    // Snapshots controlados a 10Hz fora do loop 60Hz do WebGL
    const timer = setInterval(() => {
      const current = module.getExperienceController()?.getActiveId();
      if (current) setActiveExpId(current);
      setSceneSnap(module.sceneManager.getSnapshot());
      setSelectedId(module.selection.getSelectedId());
      setTelemetry(session.core.telemetry.getSnapshot());
      setSpatialMetrics(module.getSpatialMetrics());
      setGestures(session.interaction.getGestureSnapshots());
      setEvents(session.core.events.getRecentEvents(12));
    }, 100);
    return () => clearInterval(timer);
  }, [module, session]);

  const handleSelectExperience = async (id: PlaygroundExperienceId) => {
    await module.switchExperience(id);
    setActiveExpId(id);
    setSceneSnap(module.sceneManager.getSnapshot());
    setSelectedId(module.selection.getSelectedId());
  };

  const handleRunAction = async (name: string, args: Record<string, unknown>) => {
    const res = await session.core.actions.execute(name, args, 'user-ui', {
      activeModuleId: module.id,
    });
    setLastActionMsg(`${name}: ${res.message}`);
    setSceneSnap(module.sceneManager.getSnapshot());
    setSelectedId(module.selection.getSelectedId());
  };

  const handleToggleAudio = () => {
    const next = !audioMuted;
    module.audio.setMuted(next);
    setAudioMuted(next);
    if (!next) module.audio.procedural.playPing(520, 0.1, 0.04);
  };

  const handleToggleDebugColliders = () => {
    const next = !debugColliders;
    module.debugRenderer.setVisible(next);
    setDebugColliders(next);
  };

  const expMeta = EXPERIENCE_META.find((e) => e.id === activeExpId) ?? EXPERIENCE_META[0];
  const sensorStatus = session.getSensorStatus();

  return (
    <div
      className={`nexus-main ${
        immersive ? 'immersive-grid' : inspectorOpen ? '' : 'inspector-collapsed'
      }`}
    >
      {!immersive && (
        <aside className="nexus-sidebar">
          <ExperienceSelector
            activeId={activeExpId}
            onSelect={(id) => void handleSelectExperience(id)}
          />
          <SceneControls
            module={module}
            onRunAction={(name, args) => void handleRunAction(name, args)}
            audioMuted={audioMuted}
            onToggleAudio={handleToggleAudio}
            debugColliders={debugColliders}
            onToggleDebugColliders={handleToggleDebugColliders}
          />
          <div className="nexus-section">
            <div className="nexus-section-title">Visualização</div>
            <button className="nexus-btn primary" onClick={() => onSetImmersive(true)}>
              Modo Imersivo (Tela Cheia)
            </button>
            <button className="nexus-btn" onClick={() => setInspectorOpen((v) => !v)}>
              {inspectorOpen ? 'Ocultar Inspetor' : 'Mostrar Inspetor'}
            </button>
          </div>
          {lastActionMsg && (
            <div className="nexus-section">
              <div className="nexus-section-title">Última Ação (ActionRegistry)</div>
              <div className="nexus-mono" style={{ color: 'var(--nexus-muted)' }}>
                {lastActionMsg}
              </div>
            </div>
          )}
        </aside>
      )}

      <SpatialViewport
        module={module}
        activeExperienceId={activeExpId}
        activeExperienceName={expMeta.label}
        isTestPlayback={session.testPlaybackActive}
        isLiveCamera={sensorStatus.cameraActive}
        immersive={immersive}
        onExitImmersive={() => onSetImmersive(false)}
        onSelectionChanged={() => setSelectedId(module.selection.getSelectedId())}
      />

      {!immersive && inspectorOpen && (
        <aside className="nexus-inspector">
          <div className="nexus-btn-row">
            <button
              className={`nexus-btn ${inspectorTab === 'scene' ? 'active' : ''}`}
              onClick={() => setInspectorTab('scene')}
            >
              Objetos
            </button>
            <button
              className={`nexus-btn ${inspectorTab === 'physics' ? 'active' : ''}`}
              onClick={() => setInspectorTab('physics')}
            >
              Física
            </button>
            <button
              className={`nexus-btn ${inspectorTab === 'telemetry' ? 'active' : ''}`}
              onClick={() => setInspectorTab('telemetry')}
            >
              Telemetria
            </button>
          </div>

          {inspectorTab === 'scene' && (
            <>
              <ObjectInspector
                sceneSnapshot={sceneSnap}
                selectedId={selectedId}
                onSelectObject={(id) => {
                  module.selection.select(id);
                  setSelectedId(id);
                }}
                onRunAction={(name, args) => void handleRunAction(name, args)}
              />
              <ParticleInspector
                module={module}
                onRunAction={(name, args) => void handleRunAction(name, args)}
              />
            </>
          )}

          {inspectorTab === 'physics' && (
            <>
              <PhysicsInspector
                activeExperienceId={activeExpId}
                module={module}
                gravityY={sceneSnap?.gravity.y ?? -9.81}
                onRunAction={(name, args) => void handleRunAction(name, args)}
              />
              <ParticleInspector
                module={module}
                onRunAction={(name, args) => void handleRunAction(name, args)}
              />
            </>
          )}

          {inspectorTab === 'telemetry' && (
            <SpatialTelemetry
              telemetry={telemetry}
              spatialMetrics={spatialMetrics}
              gestures={gestures}
              events={events}
              activeSessionsCount={module.transform.arbitrator.listSessions().length}
            />
          )}
        </aside>
      )}
    </div>
  );
};

import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { PerformancePresetId } from '@core/contracts';
import type { PlaygroundExperienceId } from '../modules/physics-playground/contracts';
import {
  NexusSessionController,
  type AppScreenId,
} from './NexusSessionController';
import { ExperienceLauncher } from './ExperienceLauncher';
import { NexusPerceptionLab } from './NexusPerceptionLab';

// Lazy loading da camada 3D (Three.js + Rapier WASM): Perception Lab não baixa o bundle espacial 3D
const LazyPhysicsPlaygroundView = lazy(() =>
  import('./PhysicsPlaygroundView').then((m) => ({ default: m.PhysicsPlaygroundView }))
);

export const NexusApplicationShell: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [session, setSession] = useState<NexusSessionController | null>(null);
  // Abre por padrão no Perception Lab (com Live Diagnostics) para validação real de percepção sem carregar 3D
  const [screen, setScreen] = useState<AppScreenId>('perception-lab');
  const [immersive, setImmersive] = useState(false);
  const [loading3D, setLoading3D] = useState(false);
  const [, setVersion] = useState(0);

  useEffect(() => {
    const ctrl = new NexusSessionController('balanced');
    ctrl.attachVideoElement(videoRef.current);
    const unsub = ctrl.subscribe(() => setVersion((v) => v + 1));
    setSession(ctrl);

    void ctrl.activateScreen('perception-lab').catch(() => {
      // Ignora rejeição benigna em StrictMode
    });

    return () => {
      unsub();
      setSession((curr) => (curr === ctrl ? null : curr));
      void ctrl.dispose();
    };
  }, []);

  const handleNavigate = async (next: AppScreenId) => {
    if (!session) return;
    setImmersive(false);
    if (next === 'physics-playground' && !session.playgroundModule) {
      setLoading3D(true);
    }
    try {
      await session.activateScreen(next);
      setScreen(next);
    } finally {
      setLoading3D(false);
    }
  };

  const handleLaunchExperience = async (expId: PlaygroundExperienceId) => {
    if (!session) return;
    setImmersive(false);
    if (!session.playgroundModule) setLoading3D(true);
    try {
      await session.openSpatialExperience(expId);
      setScreen('physics-playground');
    } finally {
      setLoading3D(false);
    }
  };

  const sensorStatus = session?.getSensorStatus() ?? null;
  const profile = session?.core.getPerformanceProfile() ?? null;
  const sourceBadge = session?.testPlaybackActive
    ? 'TEST PLAYBACK'
    : sensorStatus?.cameraActive || sensorStatus?.cameraPhase === 'initializing'
      ? 'LIVE WEBCAM'
      : 'NO ACTIVE SOURCE';

  return (
    <div className={`nexus-shell ${immersive ? 'immersive-shell' : ''}`}>
      {/* Elemento de vídeo persistente no compositor (sem display:none) para trocar de módulo sem perder stream */}
      <video
        ref={videoRef}
        playsInline
        muted
        style={{
          position: 'fixed',
          width: 1,
          height: 1,
          opacity: 0,
          pointerEvents: 'none',
        }}
      />

      {!immersive && (
        <header className="nexus-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              className="nexus-brand"
              style={{ cursor: 'pointer' }}
              onClick={() => void handleNavigate('launcher')}
            >
              <span style={{ color: 'var(--nexus-cyan)' }}>◈</span>
              <span>NEXUS</span>
              <span className="nexus-pill live">TRANSCENDENCE 01</span>
            </div>

            <nav className="nexus-nav">
              <button
                className={`nexus-btn ${screen === 'perception-lab' ? 'active' : ''}`}
                onClick={() => void handleNavigate('perception-lab')}
              >
                Perception Lab
              </button>
              <button
                className={`nexus-btn ${screen === 'physics-playground' ? 'active' : ''}`}
                onClick={() => void handleNavigate('physics-playground')}
              >
                Physics Playground 3D
              </button>
              <button
                className={`nexus-btn ${screen === 'launcher' ? 'active' : ''}`}
                onClick={() => void handleNavigate('launcher')}
              >
                Launcher
              </button>
            </nav>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span
              className={`nexus-pill ${
                sourceBadge === 'LIVE WEBCAM'
                  ? 'stage-processing'
                  : sourceBadge === 'TEST PLAYBACK'
                    ? 'stage-init'
                    : 'stage-offline'
              }`}
            >
              {sourceBadge}
            </span>
            <div className="nexus-mono nexus-status-line">
              {session?.statusMessage ?? 'Inicializando NEXUS Engine...'}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <select
              className="nexus-select"
              aria-label="Perfil de Desempenho"
              value={profile?.id ?? 'balanced'}
              onChange={(e) => session?.setPerformancePreset(e.target.value as PerformancePresetId)}
            >
              <option value="eco">ECO</option>
              <option value="balanced">BALANCED</option>
              <option value="performance">PERFORMANCE</option>
              <option value="ultra">ULTRA</option>
            </select>

            <button
              className={`nexus-btn ${sensorStatus?.cameraActive ? 'danger' : 'primary'}`}
              onClick={() => void session?.toggleCamera()}
            >
              {sensorStatus?.cameraActive ? 'Desligar Webcam' : 'Ativar Webcam'}
            </button>

            <button
              className={`nexus-btn ${session?.testPlaybackActive ? 'active' : ''}`}
              onClick={() => session?.toggleTestPlayback()}
            >
              {session?.testPlaybackActive ? 'Parar Test Playback' : 'Test Playback'}
            </button>
          </div>
        </header>
      )}

      {session && screen === 'launcher' && (
        <ExperienceLauncher
          onLaunch={(target) => void handleNavigate(target)}
          onLaunchExperience={(expId) => void handleLaunchExperience(expId)}
        />
      )}

      {session && screen === 'perception-lab' && <NexusPerceptionLab session={session} />}

      {session && screen === 'physics-playground' && (
        <Suspense
          fallback={
            <div className="nexus-loading-3d nexus-mono">
              Carregando Spatial Engine 3D (Three.js + Rapier WASM)...
            </div>
          }
        >
          {loading3D || !session.playgroundModule ? (
            <div className="nexus-loading-3d nexus-mono">
              Inicializando Rapier WASM e cena 3D...
            </div>
          ) : (
            <LazyPhysicsPlaygroundView
              session={session}
              immersive={immersive}
              onSetImmersive={setImmersive}
            />
          )}
        </Suspense>
      )}
    </div>
  );
};

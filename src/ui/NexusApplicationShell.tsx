import React, { useEffect, useRef, useState } from 'react';
import type { PerformancePresetId } from '@core/contracts';
import {
  NexusSessionController,
  type AppScreenId,
} from './NexusSessionController';
import { ExperienceLauncher } from './ExperienceLauncher';
import { PhysicsPlaygroundView } from './PhysicsPlaygroundView';
import { NexusPerceptionLab } from './NexusPerceptionLab';

export const NexusApplicationShell: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [session, setSession] = useState<NexusSessionController | null>(null);
  const [screen, setScreen] = useState<AppScreenId>('physics-playground');
  const [immersive, setImmersive] = useState(false);
  const [, setVersion] = useState(0);

  useEffect(() => {
    const ctrl = new NexusSessionController('balanced');
    ctrl.attachVideoElement(videoRef.current);
    const unsub = ctrl.subscribe(() => setVersion((v) => v + 1));
    setSession(ctrl);

    void ctrl.activateScreen('physics-playground').catch(() => {
      // Ignora rejeição benigna caso StrictMode descarte a primeira instância durante ativação assíncrona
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
    await session.activateScreen(next);
    setScreen(next);
  };

  const sensorStatus = session?.getSensorStatus() ?? null;
  const profile = session?.core.getPerformanceProfile() ?? null;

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
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              className="nexus-brand"
              style={{ cursor: 'pointer' }}
              onClick={() => void handleNavigate('launcher')}
            >
              <span style={{ color: 'var(--nexus-cyan)' }}>◈</span>
              <span>NEXUS</span>
              <span className="nexus-pill live">ASCENSION v0.2</span>
            </div>

            <nav className="nexus-nav">
              <button
                className={`nexus-btn ${screen === 'launcher' ? 'active' : ''}`}
                onClick={() => void handleNavigate('launcher')}
              >
                Launcher
              </button>
              <button
                className={`nexus-btn ${screen === 'physics-playground' ? 'active' : ''}`}
                onClick={() => void handleNavigate('physics-playground')}
              >
                Physics Playground 3D
              </button>
              <button
                className={`nexus-btn ${screen === 'perception-lab' ? 'active' : ''}`}
                onClick={() => void handleNavigate('perception-lab')}
              >
                Perception Lab
              </button>
            </nav>
          </div>

          <div className="nexus-mono nexus-status-line">
            {session?.statusMessage ?? 'Inicializando NEXUS Engine...'}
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
        <ExperienceLauncher onLaunch={(target) => void handleNavigate(target)} />
      )}

      {session && screen === 'physics-playground' && (
        <PhysicsPlaygroundView
          session={session}
          immersive={immersive}
          onSetImmersive={setImmersive}
        />
      )}

      {session && screen === 'perception-lab' && <NexusPerceptionLab session={session} />}
    </div>
  );
};

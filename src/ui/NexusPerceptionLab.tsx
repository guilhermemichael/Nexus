import React, { useEffect, useRef, useState } from 'react';
import type {
  GestureStateSnapshot,
  NexusEventLogItem,
} from '@core/contracts';
import type { LiveDiagnosticsSnapshot } from '@core/diagnostics/LiveDiagnostics';
import { ManipulationStage, type LabViewMode } from '../perception-lab/ManipulationStage';
import type { NexusSessionController } from './NexusSessionController';
import { LiveDiagnosticsPanel } from './LiveDiagnosticsPanel';

const VIEW_MODES: readonly { id: LabViewMode; label: string }[] = [
  { id: 'HYBRID', label: 'HYBRID' },
  { id: 'LIVE_CAMERA', label: 'LIVE CAMERA' },
  { id: 'SKELETON', label: 'SKELETON' },
  { id: 'GHOST_HAND', label: 'GHOST HAND' },
  { id: 'DEVELOPER', label: 'DEVELOPER' },
  { id: 'TEST_PLAYBACK', label: 'TEST PLAYBACK' },
];

const HUMAN_TESTS = [
  'H01 Camera Init',
  'H02 Single Hand (21)',
  'H03 Two Hands (42)',
  'H04 Spatial Coverage',
  'H05 Distance Variation',
  'H06 Handedness',
  'H07 Pinch',
  'H08 Point',
  'H09 Open Palm',
  'H10 Grab & Release',
  'H11 Swipe',
  'H12 Two-Hand Scale',
  'H13 Two-Hand Rotate',
  'H14 Tracking Loss',
];

interface NexusPerceptionLabProps {
  session: NexusSessionController;
}

export const NexusPerceptionLab: React.FC<NexusPerceptionLabProps> = ({ session }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<ManipulationStage>(new ManipulationStage(400));

  const [mode, setMode] = useState<LabViewMode>('HYBRID');
  const modeRef = useRef<LabViewMode>('HYBRID');
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<'diagnostics' | 'gestures'>('diagnostics');
  const [diagnostics, setDiagnostics] = useState<LiveDiagnosticsSnapshot>(() =>
    session.getLiveDiagnostics()
  );
  const [gestures, setGestures] = useState<readonly GestureStateSnapshot[]>([]);
  const [eventLog, setEventLog] = useState<readonly NexusEventLogItem[]>([]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const unsubGesture = session.core.events.on('gesture:event', (evt) => {
      stageRef.current.handleGestureEvent(evt);
    });
    const unsubSensor = session.core.events.on('sensor:status', (snap) => {
      if (!snap.cameraActive && !session.testPlaybackActive) {
        stageRef.current.clearInteractionState();
      }
    });

    let rafId = 0;
    let lastRaf = performance.now();
    const renderLoop = (now: number) => {
      const dtMs = now - lastRaf;
      lastRaf = now;
      session.core.telemetry.recordRenderTick(dtMs);
      session.core.tickWatchdog();

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(
          window.devicePixelRatio || 1,
          session.core.getPerformanceProfile().pixelRatioCap
        );
        const cssW = canvas.clientWidth;
        const cssH = canvas.clientHeight;
        const targetW = Math.max(1, Math.round(cssW * dpr));
        const targetH = Math.max(1, Math.round(cssH * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          stageRef.current.stepPhysics(dtMs / 1000, session.latestFrame);
          stageRef.current.render(
            ctx,
            cssW,
            cssH,
            modeRef.current,
            session.getVideoElement(),
            session.latestFrame,
            session.core.getPerformanceProfile()
          );
        }
      }
      rafId = requestAnimationFrame(renderLoop);
    };
    rafId = requestAnimationFrame(renderLoop);

    const uiTimer = setInterval(() => {
      setDiagnostics(session.getLiveDiagnostics());
      setGestures(session.interaction.getGestureSnapshots());
      setEventLog(session.core.events.getRecentEvents(14));
    }, 125);

    return () => {
      cancelAnimationFrame(rafId);
      clearInterval(uiTimer);
      unsubGesture();
      unsubSensor();
      stageRef.current.clearInteractionState();
    };
  }, [session]);

  return (
    <div className={`nexus-main ${inspectorOpen ? '' : 'inspector-collapsed'}`}>
      <aside className="nexus-sidebar">
        <div className="nexus-section">
          <div className="nexus-section-title">Modos Operacionais</div>
          {VIEW_MODES.map((m) => (
            <button
              key={m.id}
              className={`nexus-btn ${mode === m.id ? 'active' : ''}`}
              style={{ textAlign: 'left' }}
              onClick={() => {
                if (m.id === 'TEST_PLAYBACK') {
                  session.toggleTestPlayback();
                  if (session.testPlaybackActive) setMode('TEST_PLAYBACK');
                } else {
                  setMode(m.id);
                }
              }}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="nexus-section">
          <div className="nexus-section-title">Ações Rápidas</div>
          <button
            className="nexus-btn primary"
            onClick={() => void session.reinitializePipeline()}
          >
            Reinicializar Câmera + MediaPipe
          </button>
          <button className="nexus-btn" onClick={() => stageRef.current.resetArtifact()}>
            Restaurar Artefato 2D
          </button>
          <button className="nexus-btn" onClick={() => setInspectorOpen((v) => !v)}>
            {inspectorOpen ? 'Recolher Diagnósticos' : 'Abrir Diagnósticos'}
          </button>
        </div>

        <div className="nexus-section">
          <div className="nexus-section-title">Protocolo Humano (H01–H14)</div>
          {HUMAN_TESTS.map((step) => (
            <div
              className="nexus-mono"
              key={step}
              style={{ color: 'var(--nexus-muted)', fontSize: 10 }}
            >
              [ ] {step}
            </div>
          ))}
        </div>
      </aside>

      <main className="nexus-viewport-wrap">
        <canvas ref={canvasRef} className="nexus-canvas" />
        <div className="nexus-viewport-hud-top">
          <div className="nexus-hud-chip">
            <span style={{ color: 'var(--nexus-cyan)' }}>◈</span>
            <span>PERCEPTION LAB • {mode}</span>
          </div>
          <div
            className={`nexus-hud-chip ${
              diagnostics.sourceDisplayLabel === 'LIVE WEBCAM'
                ? 'live'
                : diagnostics.sourceDisplayLabel === 'TEST PLAYBACK'
                  ? 'playback'
                  : ''
            }`}
          >
            FONTE: {diagnostics.sourceDisplayLabel} • PIPELINE: {diagnostics.overallStatus}
          </div>
        </div>
      </main>

      {inspectorOpen && (
        <aside className="nexus-inspector">
          <div className="nexus-btn-row">
            <button
              className={`nexus-btn ${inspectorTab === 'diagnostics' ? 'active' : ''}`}
              onClick={() => setInspectorTab('diagnostics')}
            >
              Live Diagnostics & Calib.
            </button>
            <button
              className={`nexus-btn ${inspectorTab === 'gestures' ? 'active' : ''}`}
              onClick={() => setInspectorTab('gestures')}
            >
              Gestos & Eventos
            </button>
          </div>

          {inspectorTab === 'diagnostics' ? (
            <LiveDiagnosticsPanel session={session} diagnostics={diagnostics} />
          ) : (
            <>
              <div className="nexus-section">
                <div className="nexus-section-title">Gesture Inspector (FSM)</div>
                {gestures
                  .filter((g) => g.fsmState !== 'IDLE' || g.score > 0.2)
                  .slice(0, 10)
                  .map((g) => (
                    <div className="nexus-kv" key={`${g.hand}-${g.type}`}>
                      <span>
                        {g.type} ({g.hand})
                      </span>
                      <strong
                        style={{
                          color: g.fsmState === 'ACTIVE' ? 'var(--nexus-cyan)' : undefined,
                        }}
                      >
                        {g.fsmState} {g.score.toFixed(2)}
                      </strong>
                    </div>
                  ))}
                {gestures.every((g) => g.fsmState === 'IDLE' && g.score <= 0.2) && (
                  <div className="nexus-mono" style={{ color: 'var(--nexus-muted)' }}>
                    Nenhum gesto ativo.
                  </div>
                )}
              </div>

              <div className="nexus-section">
                <div className="nexus-section-title">Event Console</div>
                {eventLog
                  .slice(-10)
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
          )}
        </aside>
      )}
    </div>
  );
};

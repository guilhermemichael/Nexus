import React, { useEffect, useRef, useState } from 'react';
import type {
  GestureStateSnapshot,
  NexusEventLogItem,
  SensorStatusSnapshot,
  TelemetrySnapshot,
} from '@core/contracts';
import { ManipulationStage, type LabViewMode } from '../perception-lab/ManipulationStage';
import type { NexusSessionController } from './NexusSessionController';

const VIEW_MODES: readonly { id: LabViewMode; label: string }[] = [
  { id: 'HYBRID', label: 'HYBRID' },
  { id: 'LIVE_CAMERA', label: 'LIVE CAMERA' },
  { id: 'SKELETON', label: 'SKELETON' },
  { id: 'GHOST_HAND', label: 'GHOST HAND' },
  { id: 'DEVELOPER', label: 'DEVELOPER' },
  { id: 'TEST_PLAYBACK', label: 'TEST PLAYBACK' },
];

const WEBCAM_VALIDATION_STEPS = [
  '1 mão (21 landmarks alinhados)',
  '2 mãos simultâneas (42 landmarks)',
  'Espelhamento e lateralidade corretos',
  'PINCH / OPEN_PALM / POINT',
  'TWO_HAND_SCALE e TWO_HAND_ROTATE',
  'Perda + recuperação de tracking',
  'Desligamento seguro da câmera',
  'Alternância Webcam ↔ Test Playback',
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
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [sensorStatus, setSensorStatus] = useState<SensorStatusSnapshot>(session.getSensorStatus());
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
      setSensorStatus(snap);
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
      setTelemetry(session.core.telemetry.getSnapshot());
      setSensorStatus(session.getSensorStatus());
      setGestures(session.interaction.getGestureSnapshots());
      setEventLog(session.core.events.getRecentEvents(12));
    }, 100);

    return () => {
      cancelAnimationFrame(rafId);
      clearInterval(uiTimer);
      unsubGesture();
      unsubSensor();
      stageRef.current.clearInteractionState();
    };
  }, [session]);

  const fmt = (v: number | null | undefined, suffix = '') =>
    v === null || v === undefined || !Number.isFinite(v) ? 'N/A' : `${v.toFixed(1)}${suffix}`;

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
          <div className="nexus-section-title">Ações do Laboratório</div>
          <button className="nexus-btn" onClick={() => stageRef.current.resetArtifact()}>
            Restaurar Artefato 2D
          </button>
          <button className="nexus-btn" onClick={() => setInspectorOpen((v) => !v)}>
            {inspectorOpen ? 'Recolher Inspetor' : 'Abrir Inspetor'}
          </button>
        </div>

        <div className="nexus-section">
          <div className="nexus-section-title">Checklist Webcam Física</div>
          {WEBCAM_VALIDATION_STEPS.map((step) => (
            <div className="nexus-mono" key={step} style={{ color: 'var(--nexus-muted)', fontSize: 10 }}>
              [ ] {step}
            </div>
          ))}
        </div>
      </aside>

      <main className="nexus-viewport-wrap">
        <canvas ref={canvasRef} className="nexus-canvas" />
      </main>

      {inspectorOpen && (
        <aside className="nexus-inspector">
          <div className="nexus-section">
            <div className="nexus-section-title">Performance Monitor (Real)</div>
            <div className="nexus-kv">
              <span>Fonte</span>
              <strong>{telemetry?.telemetrySource ?? 'none'}</strong>
            </div>
            <div className="nexus-kv">
              <span>Render FPS</span>
              <strong>{fmt(telemetry?.renderFps)}</strong>
            </div>
            <div className="nexus-kv">
              <span>Inference FPS</span>
              <strong>{fmt(telemetry?.inferenceFps)}</strong>
            </div>
            <div className="nexus-kv">
              <span>Inference Time</span>
              <strong>{fmt(telemetry?.inferenceTimeMs, ' ms')}</strong>
            </div>
            <div className="nexus-kv">
              <span>Internal Fusion/FSM</span>
              <strong>{fmt(telemetry?.internalProcessingLatencyMs, ' ms')}</strong>
            </div>
            <div className="nexus-kv">
              <span>Frame→Interaction</span>
              <strong>{fmt(telemetry?.browserFrameToInteractionLatencyMs, ' ms')}</strong>
            </div>
            <div className="nexus-kv">
              <span>Funil (Cap/Sub/Drop/Val)</span>
              <strong>
                {telemetry
                  ? `${telemetry.funnel.captured}/${telemetry.funnel.submitted}/${telemetry.funnel.droppedByScheduler}/${telemetry.funnel.valid}`
                  : '0/0/0/0'}
              </strong>
            </div>
            <div className="nexus-kv">
              <span>Worker / Delegate</span>
              <strong>
                {telemetry ? `${telemetry.workerState} (${telemetry.delegateUsed ?? 'N/A'})` : 'idle'}
              </strong>
            </div>
          </div>

          <div className="nexus-section">
            <div className="nexus-section-title">Sensor Inspector & Privacidade</div>
            <div className="nexus-kv">
              <span>Processamento</span>
              <strong>100% LOCAL</strong>
            </div>
            <div className="nexus-kv">
              <span>Webcam</span>
              <strong>{sensorStatus.cameraActive ? 'ATIVA' : sensorStatus.cameraPhase}</strong>
            </div>
            <div className="nexus-kv">
              <span>Permissão</span>
              <strong>{sensorStatus.cameraPermission}</strong>
            </div>
            <div className="nexus-kv">
              <span>Sensores Solicitados</span>
              <strong>{telemetry?.requestedSensors.join(', ') || 'nenhum'}</strong>
            </div>
            <div className="nexus-kv">
              <span>Sensores Efetivos</span>
              <strong>{telemetry?.activeSensors.join(', ') || 'nenhum'}</strong>
            </div>
            <div className="nexus-kv">
              <span>Mãos / Landmarks</span>
              <strong>
                {telemetry ? `${telemetry.handsDetected} / ${telemetry.landmarksCount}` : '0 / 0'}
              </strong>
            </div>
          </div>

          <div className="nexus-section">
            <div className="nexus-section-title">Gesture Inspector (FSM)</div>
            {gestures
              .filter((g) => g.fsmState !== 'IDLE' || g.score > 0.25)
              .slice(0, 8)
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
            {eventLog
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
        </aside>
      )}
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { NexusCore } from '@core/NexusCore';
import { SensorFusionEngine } from '@core/fusion/SensorFusionEngine';
import { InteractionEngine } from '@core/interaction/InteractionEngine';
import {
  DEFAULT_HAND_MODEL_URL,
  DEFAULT_MEDIAPIPE_WASM_URL,
  VisionWorkerClient,
} from '@core/perception/VisionWorkerClient';
import { FrameScheduler } from '@core/perception/FrameScheduler';
import { TestPlaybackProvider } from '@core/perception/TestPlaybackProvider';
import { sharedClock } from '@core/time/Clock';
import type {
  GestureStateSnapshot,
  NexusEventLogItem,
  NexusFrame,
  PerformancePresetId,
  SensorStatusSnapshot,
  TelemetrySnapshot,
} from '@core/contracts';
import { ManipulationStage, type LabViewMode } from '../perception-lab/ManipulationStage';

const PLANNED_MODULES = [
  'Spatial OS',
  'Motion Studio',
  'Physics Playground (3D/Rapier)',
  'Spatial Sculpt',
  'Attention Lab',
  'Vision Lab',
  'Air Instruments',
  'Motion Arcade',
  'Gesture Builder',
  'Digital Twin',
];

const VIEW_MODES: readonly { id: LabViewMode; label: string }[] = [
  { id: 'HYBRID', label: 'HYBRID' },
  { id: 'LIVE_CAMERA', label: 'LIVE CAMERA' },
  { id: 'SKELETON', label: 'SKELETON' },
  { id: 'GHOST_HAND', label: 'GHOST HAND' },
  { id: 'DEVELOPER', label: 'DEVELOPER' },
  { id: 'TEST_PLAYBACK', label: 'TEST PLAYBACK' },
];

export const NexusPerceptionLab: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const coreRef = useRef<NexusCore | null>(null);
  const workerRef = useRef<VisionWorkerClient | null>(null);
  const schedulerRef = useRef<FrameScheduler | null>(null);
  const playbackRef = useRef<TestPlaybackProvider | null>(null);
  const stageRef = useRef<ManipulationStage>(new ManipulationStage(400));
  const latestFrameRef = useRef<NexusFrame | null>(null);
  const fusionRef = useRef<SensorFusionEngine | null>(null);
  const interactionRef = useRef<InteractionEngine | null>(null);

  const [mode, setMode] = useState<LabViewMode>('HYBRID');
  const modeRef = useRef<LabViewMode>('HYBRID');
  const [testPlaybackActive, setTestPlaybackActive] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [preset, setPreset] = useState<PerformancePresetId>('balanced');
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [sensorStatus, setSensorStatus] = useState<SensorStatusSnapshot | null>(null);
  const [gestures, setGestures] = useState<readonly GestureStateSnapshot[]>([]);
  const [eventLog, setEventLog] = useState<readonly NexusEventLogItem[]>([]);
  const [statusMessage, setStatusMessage] = useState<string>('Motor pronto. Ative a webcam ou Test Playback.');

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const core = new NexusCore('balanced');
    const fusion = new SensorFusionEngine();
    const interaction = new InteractionEngine({ watchdogTimeoutMs: 450 });
    const worker = new VisionWorkerClient();
    const scheduler = new FrameScheduler(worker, core.telemetry, core.getPerformanceProfile().targetInferenceFps);
    const playback = new TestPlaybackProvider();

    core.attachFusionEngine(fusion);
    core.attachInteractionEngine(interaction);
    core.registerPlugin({
      id: 'perception-lab',
      name: 'NEXUS Perception Lab',
      description: 'Laboratório de percepção manual, fusão sensorial e manipulação espacial.',
      status: 'implemented',
      requiredSensors: ['hands'],
    });
    void core.activatePlugin('perception-lab');

    coreRef.current = core;
    workerRef.current = worker;
    schedulerRef.current = scheduler;
    playbackRef.current = playback;
    fusionRef.current = fusion;
    interactionRef.current = interaction;

    worker.onStatus((state, detail) => {
      core.telemetry.updateRuntimeStatus({
        workerState: state,
        delegateUsed: worker.delegateUsed,
      });
      if (detail) setStatusMessage(detail);
    });

    worker.onError((err) => {
      core.events.emit('system:error', {
        source: 'VisionWorker',
        message: err.message,
        timestampEpochMs: sharedClock.nowEpochMs(),
      });
      setStatusMessage(`Erro Worker: ${err.message}`);
    });

    worker.onResult((raw) => {
      const frame = core.ingestRawPerception(raw, false);
      if (frame) latestFrameRef.current = frame;
    });

    core.events.on('gesture:event', (evt) => {
      stageRef.current.handleGestureEvent(evt);
    });

    core.events.on('sensor:status', (snap) => {
      setSensorStatus(snap);
    });

    core.events.on('performance:profile-changed', (profile) => {
      scheduler.setTargetFps(profile.targetInferenceFps);
    });

    setSensorStatus(core.sensors.getStatus());

    let rafId = 0;
    let lastRaf = performance.now();
    const renderLoop = (now: number) => {
      const dtMs = now - lastRaf;
      lastRaf = now;
      core.telemetry.recordRenderTick(dtMs);
      core.tickWatchdog();

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, core.getPerformanceProfile().pixelRatioCap);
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
          stageRef.current.stepPhysics(dtMs / 1000, latestFrameRef.current);
          stageRef.current.render(
            ctx,
            cssW,
            cssH,
            modeRef.current,
            videoRef.current,
            latestFrameRef.current,
            core.getPerformanceProfile()
          );
        }
      }

      rafId = requestAnimationFrame(renderLoop);
    };
    rafId = requestAnimationFrame(renderLoop);

    const uiTimer = setInterval(() => {
      setTelemetry(core.telemetry.getSnapshot());
      setGestures(interaction.getGestureSnapshots());
      setEventLog(core.events.getRecentEvents(12));
    }, 100);

    const adaptTimer = setInterval(() => {
      core.evaluateAdaptivePerformance();
    }, 2000);

    return () => {
      cancelAnimationFrame(rafId);
      clearInterval(uiTimer);
      clearInterval(adaptTimer);
      playback.stop();
      scheduler.stop();
      worker.dispose();
      void core.dispose();
    };
  }, []);

  const clearLiveInteraction = (core: NexusCore) => {
    const cancelled = interactionRef.current?.cancelAll(sharedClock.nowEpochMs(), 'tracking-lost');
    cancelled?.forEach((e) => core.events.emit('gesture:event', e));
    fusionRef.current?.reset();
    stageRef.current.clearInteractionState();
    latestFrameRef.current = null;
  };

  const handleToggleCamera = async () => {
    const core = coreRef.current;
    const worker = workerRef.current;
    const scheduler = schedulerRef.current;
    const playback = playbackRef.current;
    if (!core || !worker || !scheduler || !playback) return;

    if (core.sensors.getStatus().cameraActive || core.sensors.getStatus().cameraPhase === 'initializing') {
      scheduler.stop();
      core.sensors.stopCamera();
      clearLiveInteraction(core);
      if (videoRef.current) videoRef.current.srcObject = null;
      setStatusMessage('Webcam desligada. Streams liberadas.');
      return;
    }

    playback.stop();
    setTestPlaybackActive(false);
    clearLiveInteraction(core);
    const profile = core.getPerformanceProfile();
    setStatusMessage('Solicitando permissão de webcam e inicializando MediaPipe...');

    try {
      const stream = await core.sensors.startCamera({
        width: profile.captureWidth,
        height: profile.captureHeight,
        frameRate: 30,
      });
      if (!stream) return;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      if (worker.state !== 'ready') {
        await worker.initialize({
          wasmBaseUrl: DEFAULT_MEDIAPIPE_WASM_URL,
          handModelUrl: DEFAULT_HAND_MODEL_URL,
          numHands: profile.maxHands,
          delegate: 'GPU',
        });
      }

      if (videoRef.current && core.sensors.getStatus().cameraActive) {
        scheduler.setTargetFps(profile.targetInferenceFps);
        scheduler.start(videoRef.current);
        if (mode === 'TEST_PLAYBACK') setMode('HYBRID');
      }
    } catch (err) {
      setStatusMessage(`Falha ao iniciar percepção: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleToggleTestPlayback = () => {
    const core = coreRef.current;
    const playback = playbackRef.current;
    const scheduler = schedulerRef.current;
    if (!core || !playback || !scheduler) return;

    if (playback.isRunning()) {
      playback.stop();
      setTestPlaybackActive(false);
      clearLiveInteraction(core);
      if (mode === 'TEST_PLAYBACK') setMode('HYBRID');
      setStatusMessage('Test Playback encerrado.');
      return;
    }

    scheduler.stop();
    core.sensors.stopCamera();
    clearLiveInteraction(core);
    if (videoRef.current) videoRef.current.srcObject = null;
    setMode('TEST_PLAYBACK');
    setTestPlaybackActive(true);
    setStatusMessage('Executando TEST PLAYBACK (dados sintéticos determinísticos — NÃO é câmera ao vivo).');
    playback.start((raw) => {
      const frame = core.ingestRawPerception(raw, true);
      if (frame) latestFrameRef.current = frame;
    }, 30);
  };

  const handlePresetChange = (next: PerformancePresetId) => {
    setPreset(next);
    coreRef.current?.setPerformancePreset(next);
  };

  const fmt = (v: number | null | undefined, suffix = '') =>
    v === null || v === undefined || !Number.isFinite(v) ? 'N/A' : `${v.toFixed(1)}${suffix}`;

  return (
    <div className="nexus-shell">
      <header className="nexus-topbar">
        <div className="nexus-brand">
          <span style={{ color: 'var(--nexus-cyan)' }}>◈</span>
          <span>NEXUS</span>
          <span className="nexus-pill live">PERCEPTION LAB v0.1</span>
        </div>

        <div className="nexus-mono" style={{ color: 'var(--nexus-muted)' }}>
          {statusMessage}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button
            className={`nexus-btn ${sensorStatus?.cameraActive ? 'danger' : 'primary'}`}
            onClick={() => void handleToggleCamera()}
          >
            {sensorStatus?.cameraActive ? 'Desligar Webcam' : 'Ativar Webcam'}
          </button>
          <button
            className={`nexus-btn ${testPlaybackActive ? 'active' : ''}`}
            onClick={handleToggleTestPlayback}
          >
            {testPlaybackActive ? 'Parar Test Playback' : 'Test Playback'}
          </button>
          <button className="nexus-btn" onClick={() => stageRef.current.resetArtifact()}>
            Restaurar Objeto
          </button>
          <button className="nexus-btn" onClick={() => setInspectorOpen((v) => !v)}>
            {inspectorOpen ? 'Recolher Inspetor' : 'Abrir Inspetor'}
          </button>
        </div>
      </header>

      <div className={`nexus-main ${inspectorOpen ? '' : 'inspector-collapsed'}`}>
        <aside className="nexus-sidebar">
          <div className="nexus-section">
            <div className="nexus-section-title">Modos Operacionais</div>
            {VIEW_MODES.map((m) => (
              <button
                key={m.id}
                className={`nexus-btn ${mode === m.id ? 'active' : ''}`}
                style={{ textAlign: 'left' }}
                onClick={() => (m.id === 'TEST_PLAYBACK' ? handleToggleTestPlayback() : setMode(m.id))}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="nexus-section">
            <div className="nexus-section-title">Perfil de Desempenho</div>
            {(['eco', 'balanced', 'performance', 'ultra'] as const).map((p) => (
              <button
                key={p}
                className={`nexus-btn ${preset === p ? 'active' : ''}`}
                style={{ textAlign: 'left', textTransform: 'uppercase' }}
                onClick={() => handlePresetChange(p)}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="nexus-section">
            <div className="nexus-section-title">Ecossistema NEXUS</div>
            <div className="nexus-kv">
              <span>Perception Lab</span>
              <span className="nexus-pill live">ATIVO</span>
            </div>
            {PLANNED_MODULES.map((name) => (
              <div className="nexus-kv" key={name}>
                <span>{name}</span>
                <span className="nexus-pill planned">PLANEJADO</span>
              </div>
            ))}
          </div>
        </aside>

        <main className="nexus-viewport-wrap">
          {/* Mantém o vídeo no compositor sem display:none para evitar suspensão de decodificação no Chromium */}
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
          <canvas ref={canvasRef} className="nexus-canvas" />
        </main>

        {inspectorOpen && (
          <aside className="nexus-inspector">
            <div className="nexus-section">
              <div className="nexus-section-title">Performance Monitor (Real)</div>
              <div className="nexus-kv"><span>Render FPS</span><strong>{fmt(telemetry?.renderFps)}</strong></div>
              <div className="nexus-kv"><span>Inference FPS</span><strong>{fmt(telemetry?.inferenceFps)}</strong></div>
              <div className="nexus-kv"><span>Inference Time</span><strong>{fmt(telemetry?.inferenceTimeMs, ' ms')}</strong></div>
              <div className="nexus-kv"><span>Internal Fusion/FSM</span><strong>{fmt(telemetry?.internalProcessingLatencyMs, ' ms')}</strong></div>
              <div className="nexus-kv"><span>Frame→Interaction</span><strong>{fmt(telemetry?.browserFrameToInteractionLatencyMs, ' ms')}</strong></div>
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
                <strong>{telemetry ? `${telemetry.workerState} (${telemetry.delegateUsed ?? 'N/A'})` : 'idle'}</strong>
              </div>
            </div>

            <div className="nexus-section">
              <div className="nexus-section-title">Sensor Inspector & Privacidade</div>
              <div className="nexus-kv"><span>Processamento</span><strong>100% LOCAL</strong></div>
              <div className="nexus-kv"><span>Webcam</span><strong>{sensorStatus?.cameraActive ? 'ATIVA' : sensorStatus?.cameraPhase ?? 'idle'}</strong></div>
              <div className="nexus-kv"><span>Permissão</span><strong>{sensorStatus?.cameraPermission ?? 'unknown'}</strong></div>
              <div className="nexus-kv"><span>Sensores Solicitados</span><strong>{telemetry?.requestedSensors.join(', ') || 'nenhum'}</strong></div>
              <div className="nexus-kv"><span>Sensores Efetivos</span><strong>{telemetry?.activeSensors.join(', ') || 'nenhum'}</strong></div>
              <div className="nexus-kv"><span>Mãos / Landmarks</span><strong>{telemetry ? `${telemetry.handsDetected} / ${telemetry.landmarksCount}` : '0 / 0'}</strong></div>
            </div>

            <div className="nexus-section">
              <div className="nexus-section-title">Gesture Inspector (FSM)</div>
              {gestures
                .filter((g) => g.fsmState !== 'IDLE' || g.score > 0.25)
                .slice(0, 8)
                .map((g) => (
                  <div className="nexus-kv" key={`${g.hand}-${g.type}`}>
                    <span>{g.type} ({g.hand})</span>
                    <strong style={{ color: g.fsmState === 'ACTIVE' ? 'var(--nexus-cyan)' : undefined }}>
                      {g.fsmState} {g.score.toFixed(2)}
                    </strong>
                  </div>
                ))}
              {gestures.every((g) => g.fsmState === 'IDLE' && g.score <= 0.25) && (
                <div className="nexus-mono" style={{ color: 'var(--nexus-muted)' }}>Nenhum gesto ativo.</div>
              )}
            </div>

            <div className="nexus-section">
              <div className="nexus-section-title">Event Console</div>
              {eventLog.slice(-6).reverse().map((ev) => (
                <div className="nexus-mono" key={ev.id} style={{ color: 'var(--nexus-muted)', wordBreak: 'break-word' }}>
                  [{ev.type}]
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};

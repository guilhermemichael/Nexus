import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  HumanCalibrationManager,
  sanitizeCalibration,
} from '../../src/core/calibration/HumanCalibration';
import {
  LiveDiagnosticsEngine,
  evaluatePipelineStages,
} from '../../src/core/diagnostics/LiveDiagnostics';
import { SensorFusionEngine } from '../../src/core/fusion/SensorFusionEngine';
import { InteractionEngine } from '../../src/core/interaction/InteractionEngine';
import { FrameScheduler } from '../../src/core/perception/FrameScheduler';
import { TelemetryEngine } from '../../src/core/telemetry/TelemetryEngine';
import { VisionWorkerClient } from '../../src/core/perception/VisionWorkerClient';
import type { SensorStatusSnapshot, VisionWorker } from '../../src/core/contracts';

function makeSensorStatus(partial?: Partial<SensorStatusSnapshot>): SensorStatusSnapshot {
  return {
    cameraPermission: 'unknown',
    microphonePermission: 'unknown',
    cameraPhase: 'idle',
    microphonePhase: 'idle',
    cameraActive: false,
    microphoneActive: false,
    activeDeviceId: null,
    resolution: null,
    actualStreamFps: null,
    lastError: null,
    ...partial,
  };
}

describe('Operation VERITAS — Perception Hardening, Live Diagnostics & Human Calibration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('1. Live Diagnostics — 9 Etapas & Separação Real vs Simulado', () => {
    it('NUNCA reporta READY quando a câmera está ativa mas o VisionWorker/MediaPipe falhou', () => {
      const telemetry = new TelemetryEngine();
      const workerClient = new VisionWorkerClient();
      const workerDiag = {
        ...workerClient.getDiagnostics(),
        state: 'error' as const,
        lastError: 'Falha ao carregar hand_landmarker.task (HTTP 404)',
      };

      const res = evaluatePipelineStages({
        sensorStatus: makeSensorStatus({
          cameraPermission: 'granted',
          cameraPhase: 'active',
          cameraActive: true,
          resolution: { width: 640, height: 360 },
        }),
        videoReadyState: 4,
        videoWidth: 640,
        videoHeight: 360,
        workerDiag,
        telemetry: telemetry.getSnapshot(),
        latestFrame: null,
        gestures: [],
        isTestPlayback: false,
        activeModuleId: 'perception-lab',
        activeExperienceName: 'Standby',
        spatialRenderFps: null,
        activeTransformSessions: 0,
      });

      expect(res.stages).toHaveLength(9);
      expect(res.overallStatus).toBe('ERROR');
      expect(res.activeErrorStage?.id).toBe('VISION_WORKER');
      expect(res.sourceDisplayLabel).toBe('LIVE WEBCAM');
      expect(res.stages.find((s) => s.id === 'MEDIAPIPE_INFERENCE')?.status).toBe('ERROR');
    });

    it('identifica inequivocamente TEST PLAYBACK e mantém MediaPipe/Camera como OFFLINE', () => {
      const telemetry = new TelemetryEngine();
      telemetry.setTelemetrySource('test-playback');
      const now = 50000;
      telemetry.recordInferenceSample({
        inferenceTimeMs: 3,
        internalProcessingLatencyMs: 0.2,
        browserFrameToInteractionLatencyMs: 4,
        handsDetected: 1,
        landmarksCount: 21,
        nowEpochMs: now,
      });

      const workerDiag = new VisionWorkerClient().getDiagnostics();
      const res = evaluatePipelineStages({
        sensorStatus: makeSensorStatus(),
        videoReadyState: 0,
        videoWidth: 0,
        videoHeight: 0,
        workerDiag,
        telemetry: telemetry.getSnapshot(now + 50),
        latestFrame: null,
        gestures: [],
        isTestPlayback: true,
        activeModuleId: 'perception-lab',
        activeExperienceName: 'Standby',
        spatialRenderFps: null,
        activeTransformSessions: 0,
        nowEpochMs: now + 50,
      });

      expect(res.sourceDisplayLabel).toBe('TEST PLAYBACK');
      expect(res.stages.find((s) => s.id === 'CAMERA')?.status).toBe('OFFLINE');
      expect(res.stages.find((s) => s.id === 'MEDIAPIPE_INFERENCE')?.status).toBe('OFFLINE');
      expect(res.stages.find((s) => s.id === 'LANDMARK_DETECTION')?.status).toBe('PROCESSING');
    });

    it('detecta estado STALE quando o worker para de produzir inferências ao vivo', () => {
      const telemetry = new TelemetryEngine();
      const workerClient = new VisionWorkerClient();
      const now = 80000;
      const workerDiag = {
        ...workerClient.getDiagnostics(),
        state: 'ready' as const,
        delegateUsed: 'CPU' as const,
        framesProcessed: 15,
        lastInferenceEpochMs: now - 3000, // 3s sem inferência
      };

      const res = evaluatePipelineStages({
        sensorStatus: makeSensorStatus({ cameraActive: true, cameraPhase: 'active', cameraPermission: 'granted' }),
        videoReadyState: 4,
        videoWidth: 640,
        videoHeight: 360,
        workerDiag,
        telemetry: telemetry.getSnapshot(now),
        latestFrame: null,
        gestures: [],
        isTestPlayback: false,
        activeModuleId: 'perception-lab',
        activeExperienceName: 'Standby',
        spatialRenderFps: null,
        activeTransformSessions: 0,
        nowEpochMs: now,
      });

      expect(res.stages.find((s) => s.id === 'MEDIAPIPE_INFERENCE')?.status).toBe('STALE');
      expect(res.overallStatus).toBe('STALE');
    });
  });

  describe('2. Diagnostic Session Recorder & Export (JSON / CSV / Markdown)', () => {
    it('calcula estatísticas reais (média, mediana, p95, min, max) e exporta JSON, CSV e Markdown sem vídeo', () => {
      const diag = new LiveDiagnosticsEngine();
      const telemetry = new TelemetryEngine();
      const workerDiag = new VisionWorkerClient().getDiagnostics();
      const base = 100000;

      for (let i = 0; i < 25; i++) {
        telemetry.recordRenderTick(16 + (i % 4), base + i * 20);
        telemetry.setTelemetrySource('live-webcam');
        telemetry.recordInferenceSample({
          inferenceTimeMs: 10 + i * 0.5,
          internalProcessingLatencyMs: 0.4,
          browserFrameToInteractionLatencyMs: 18,
          handsDetected: 1,
          landmarksCount: 21,
          nowEpochMs: base + i * 20,
        });
        diag.recordSample({
          telemetry: telemetry.getSnapshot(base + i * 20),
          workerDiag,
          latestFrame: null,
          activeExperience: 'perception-lab',
          qualityProfile: 'balanced',
        });
      }

      const snap = diag.buildSnapshot({
        sensorStatus: makeSensorStatus({ cameraActive: true, cameraPhase: 'active' }),
        videoReadyState: 4,
        videoWidth: 640,
        videoHeight: 360,
        workerDiag: { ...workerDiag, state: 'ready', framesProcessed: 25, lastInferenceEpochMs: base + 480 },
        telemetry: telemetry.getSnapshot(base + 500),
        latestFrame: null,
        gestures: [],
        isTestPlayback: false,
        activeModuleId: 'perception-lab',
        activeExperienceName: 'Standby',
        spatialRenderFps: null,
        activeTransformSessions: 0,
        nowEpochMs: base + 500,
      });

      expect(snap.recordedSamplesCount).toBe(25);
      expect(snap.stats.inferenceLatencyMs.sampleCount).toBe(25);
      expect(snap.stats.inferenceLatencyMs.p95).not.toBeNull();
      expect(snap.stats.inferenceLatencyMs.p99).not.toBeNull();

      const json = JSON.parse(diag.exportJSON(snap));
      expect(json.schema).toBe('nexus-diagnostic-report/v1');
      expect(json.samples).toHaveLength(25);
      expect(json.samples[0].detailedLandmarks).toBeUndefined();

      const csvLines = diag.exportCSV().split('\n');
      expect(csvLines).toHaveLength(26); // header + 25 rows

      const md = diag.exportMarkdownReport(snap);
      expect(md).toContain('# NEXUS — Live Diagnostic Report');
      expect(md).toContain('MEDIAPIPE INFERENCE');
    });
  });

  describe('3. NEXUS Human Calibration — Perfis, Histerese e Aplicação Real', () => {
    it('garante histerese estrita na pinça, sanitiza limites e aplica parâmetros ao Fusion e Recognizer', () => {
      const sanitized = sanitizeCalibration({
        pinchActivationThreshold: 0.5,
        pinchDeactivationThreshold: 0.9, // inválido: maior que ativação!
        minCutoff: Number.NaN,
        referencePalmScale: 99,
      });
      expect(sanitized.pinchDeactivationThreshold).toBeLessThan(sanitized.pinchActivationThreshold);
      expect(sanitized.minCutoff).toBe(1.5);
      expect(sanitized.referencePalmScale).toBe(0.35);

      const calib = new HumanCalibrationManager('test.calib.key');
      const fusion = new SensorFusionEngine();
      const interaction = new InteractionEngine();

      calib.selectProfile('responsive');
      calib.applyToEngines(fusion, interaction.recognizer);
      expect(fusion.getConfig().minCutoff).toBeCloseTo(2.2, 2);
      expect(interaction.recognizer.getConfigs().PINCH.activationThreshold).toBeCloseTo(0.62, 2);

      calib.update({ swipeMinVelocity: 2.8 });
      calib.applyToEngines(fusion, interaction.recognizer);
      expect(calib.getSettings().profileId).toBe('personalized');
      expect(interaction.recognizer.getConfigs().SWIPE.activationThreshold).toBeCloseTo(2.8, 2);

      calib.resetToDefault();
      expect(calib.getSettings().profileId).toBe('default');
    });
  });

  describe('4. VisionWorkerClient & FrameScheduler — Timeout, Backpressure e Descarte', () => {
    it('dispara timeout explícito se o Worker nunca responder durante initialize()', async () => {
      vi.useFakeTimers();

      class HangingWorker {
        onmessage: ((e: MessageEvent) => void) | null = null;
        onerror: ((e: ErrorEvent) => void) | null = null;
        onmessageerror: (() => void) | null = null;
        postMessage = vi.fn();
        terminate = vi.fn();
      }
      vi.stubGlobal('Worker', HangingWorker as unknown as typeof Worker);

      const client = new VisionWorkerClient(500);
      const initPromise = client.initialize({
        wasmBaseUrl: '/mediapipe/wasm',
        handModelUrl: '/mediapipe/models/hand_landmarker.task',
        numHands: 2,
        delegate: 'GPU',
      });
      // Anexa handler antes de avançar timers para evitar unhandled rejection
      const caught = initPromise.catch((e) => e as Error);

      await vi.advanceTimersByTimeAsync(600);
      const err = await caught;
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toMatch(/Timeout \(500ms\)/);
      expect(client.getDiagnostics().state).toBe('error');
      expect(client.getDiagnostics().lastError).toMatch(/Timeout/);

      client.dispose();
    });

    it('aplica backpressure no FrameScheduler descartando frames quando worker está ocupado', async () => {
      const telemetry = new TelemetryEngine();
      const fakeWorker: VisionWorker = {
        state: 'ready',
        delegateUsed: 'CPU',
        isBusy: () => true,
        initialize: async () => {},
        submitFrame: () => false,
        onResult: () => () => {},
        onStatus: () => () => {},
        onError: () => () => {},
        dispose: () => {},
      };

      let scheduledCb: (() => void) | null = null;
      const fakeVideo = {
        readyState: 4,
        videoWidth: 640,
        videoHeight: 360,
        requestVideoFrameCallback: (cb: () => void) => {
          scheduledCb = cb;
          return 1;
        },
        cancelVideoFrameCallback: vi.fn(),
      } as unknown as HTMLVideoElement;

      const scheduler = new FrameScheduler(fakeWorker, telemetry, 30);
      scheduler.start(fakeVideo);
      expect(scheduledCb).not.toBeNull();
      scheduledCb!();
      await Promise.resolve();

      const snap = telemetry.getSnapshot();
      expect(snap.funnel.captured).toBe(1);
      expect(snap.funnel.droppedByScheduler).toBe(1);
      expect(snap.funnel.submitted).toBe(0);

      scheduler.stop();
    });
  });
});

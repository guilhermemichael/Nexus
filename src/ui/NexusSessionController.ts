import { NexusCore } from '@core/NexusCore';
import { SensorFusionEngine } from '@core/fusion/SensorFusionEngine';
import { InteractionEngine } from '@core/interaction/InteractionEngine';
import {
  DEFAULT_HAND_MODEL_URL,
  DEFAULT_MEDIAPIPE_WASM_URL,
  VisionWorkerClient,
  type WorkerDiagnosticsSnapshot,
} from '@core/perception/VisionWorkerClient';
import { FrameScheduler } from '@core/perception/FrameScheduler';
import { TestPlaybackProvider } from '@core/perception/TestPlaybackProvider';
import {
  HumanCalibrationManager,
  type CalibrationProfileId,
  type HumanCalibrationSettings,
} from '@core/calibration/HumanCalibration';
import {
  LiveDiagnosticsEngine,
  type LiveDiagnosticsSnapshot,
} from '@core/diagnostics/LiveDiagnostics';
import {
  SensorRuntimeRegistry,
  type SensorRuntimeDescriptor,
} from '@core/perception/SensorRuntimeRegistry';
import { sharedClock } from '@core/time/Clock';
import type {
  NexusFrame,
  PerformancePresetId,
  SensorStatusSnapshot,
} from '@core/contracts';
import type { PlaygroundExperienceId } from '../modules/physics-playground/contracts';
import type { PhysicsPlaygroundModule } from '../modules/physics-playground/PhysicsPlaygroundModule';

export type AppScreenId = 'launcher' | 'physics-playground' | 'perception-lab';

async function waitForVideoReady(video: HTMLVideoElement, timeoutMs = 6000): Promise<void> {
  if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timeout aguardando vídeo da webcam (readyState=${video.readyState}).`));
    }, timeoutMs);

    const onReady = () => {
      if (video.readyState >= 2 && video.videoWidth > 0) {
        cleanup();
        resolve();
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener('loadedmetadata', onReady);
      video.removeEventListener('canplay', onReady);
      video.removeEventListener('loadeddata', onReady);
    };

    video.addEventListener('loadedmetadata', onReady);
    video.addEventListener('canplay', onReady);
    video.addEventListener('loadeddata', onReady);
  });
}

/**
 * Controlador compartilhado do ciclo de vida do motor, sensores, calibração e diagnósticos.
 * Carrega o módulo 3D (Three.js + Rapier WASM) sob demanda via dynamic import() para que
 * o Perception Lab inicialize rapidamente sem baixar o bundle espacial 3D.
 */
export class NexusSessionController {
  readonly core: NexusCore;
  readonly fusion: SensorFusionEngine;
  readonly interaction: InteractionEngine;
  readonly worker: VisionWorkerClient;
  readonly scheduler: FrameScheduler;
  readonly playback: TestPlaybackProvider;
  readonly calibration: HumanCalibrationManager;
  readonly diagnostics: LiveDiagnosticsEngine;
  readonly sensorMatrix: SensorRuntimeRegistry;

  playgroundModule: PhysicsPlaygroundModule | null = null;
  latestFrame: NexusFrame | null = null;
  statusMessage = 'Motor NEXUS pronto. Ative a webcam ou Test Playback.';
  testPlaybackActive = false;

  private videoEl: HTMLVideoElement | null = null;
  private readonly statusListeners = new Set<() => void>();
  private adaptTimer: ReturnType<typeof setInterval> | null = null;
  private diagSampleTimer: ReturnType<typeof setInterval> | null = null;
  private playgroundLoadPromise: Promise<PhysicsPlaygroundModule> | null = null;
  private disposed = false;

  constructor(initialPreset: Exclude<PerformancePresetId, 'custom'> = 'balanced') {
    this.core = new NexusCore(initialPreset);
    this.fusion = new SensorFusionEngine();
    this.interaction = new InteractionEngine({ watchdogTimeoutMs: 450 });
    this.worker = new VisionWorkerClient(20000);
    this.scheduler = new FrameScheduler(
      this.worker,
      this.core.telemetry,
      this.core.getPerformanceProfile().targetInferenceFps
    );
    this.playback = new TestPlaybackProvider();
    this.calibration = new HumanCalibrationManager();
    this.diagnostics = new LiveDiagnosticsEngine();
    this.sensorMatrix = new SensorRuntimeRegistry();

    this.calibration.applyToEngines(this.fusion, this.interaction.recognizer);
    this.core.attachFusionEngine(this.fusion);
    this.core.attachInteractionEngine(this.interaction);

    this.core.registerPlugin({
      id: 'perception-lab',
      name: 'NEXUS Perception Lab',
      description: 'Laboratório técnico de percepção manual, diagnósticos ao vivo e calibração humana.',
      status: 'implemented',
      requiredSensors: ['hands'],
    });

    this.worker.onStatus((state, detail) => {
      this.core.telemetry.updateRuntimeStatus({
        workerState: state,
        delegateUsed: this.worker.delegateUsed,
      });
      if (detail) this.setStatus(detail);
      else this.notify();
    });

    this.worker.onError((err) => {
      this.core.events.emit('system:error', {
        source: 'VisionWorker',
        message: err.message,
        timestampEpochMs: sharedClock.nowEpochMs(),
      });
      this.setStatus(`ERRO WORKER: ${err.message}`);
    });

    this.worker.onResult((raw) => {
      const frame = this.core.ingestRawPerception(raw, false);
      if (frame) this.latestFrame = frame;
    });

    this.core.events.on('performance:profile-changed', (profile) => {
      this.scheduler.setTargetFps(profile.targetInferenceFps);
      this.notify();
    });

    this.core.events.on('sensor:status', () => {
      this.notify();
    });

    this.adaptTimer = setInterval(() => {
      this.core.evaluateAdaptivePerformance();
    }, 2000);

    // Amostragem de diagnóstico a 2 Hz para histórico exportável (baixo custo, zero vídeo)
    this.diagSampleTimer = setInterval(() => {
      if (this.disposed) return;
      const telemetry = this.core.telemetry.getSnapshot();
      const workerDiag = this.worker.getDiagnostics();
      const activeExp =
        this.core.getActivePluginId() === 'physics-playground'
          ? this.playgroundModule?.getExperienceController()?.getActiveId() ?? 'physics-playground'
          : this.core.getActivePluginId() ?? 'launcher';

      this.diagnostics.recordSample({
        telemetry,
        workerDiag,
        latestFrame: this.latestFrame,
        activeExperience: activeExp,
        qualityProfile: this.core.getPerformanceProfile().id,
      });
    }, 500);
  }

  async ensurePlaygroundModuleLoaded(): Promise<PhysicsPlaygroundModule> {
    if (this.playgroundModule) return this.playgroundModule;
    if (!this.playgroundLoadPromise) {
      this.playgroundLoadPromise = import(
        '../modules/physics-playground/PhysicsPlaygroundModule'
      ).then(({ PhysicsPlaygroundModule: Mod }) => {
        const inst = new Mod();
        if (this.disposed) {
          inst.dispose();
          return inst;
        }
        this.playgroundModule = inst;
        this.core.registerPlugin(inst);
        this.notify();
        return inst;
      });
    }
    return this.playgroundLoadPromise;
  }

  attachVideoElement(video: HTMLVideoElement | null): void {
    this.videoEl = video;
  }

  getVideoElement(): HTMLVideoElement | null {
    return this.videoEl;
  }

  subscribe(listener: () => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  getSensorStatus(): SensorStatusSnapshot {
    return this.core.sensors.getStatus();
  }

  getWorkerDiagnostics(): WorkerDiagnosticsSnapshot {
    return this.worker.getDiagnostics();
  }

  getSensorMatrix(): readonly SensorRuntimeDescriptor[] {
    return this.sensorMatrix.buildMatrix({
      telemetry: this.core.telemetry.getSnapshot(),
      workerDiag: this.worker.getDiagnostics(),
      cameraActive: this.core.sensors.getStatus().cameraActive,
      isTestPlayback: this.testPlaybackActive,
    });
  }

  async openSpatialExperience(expId: PlaygroundExperienceId): Promise<void> {
    await this.activateScreen('physics-playground');
    await this.playgroundModule?.switchExperience(expId);
    this.notify();
  }

  getLiveDiagnostics(): LiveDiagnosticsSnapshot {
    const telemetry = this.core.telemetry.getSnapshot();
    const activeMod = this.core.getActivePluginId();
    const spatialMetrics =
      activeMod === 'physics-playground' ? this.playgroundModule?.getSpatialMetrics() ?? null : null;

    return this.diagnostics.buildSnapshot({
      sensorStatus: this.core.sensors.getStatus(),
      videoReadyState: this.videoEl?.readyState ?? 0,
      videoWidth: this.videoEl?.videoWidth ?? 0,
      videoHeight: this.videoEl?.videoHeight ?? 0,
      workerDiag: this.worker.getDiagnostics(),
      telemetry,
      latestFrame: this.latestFrame,
      gestures: this.interaction.getGestureSnapshots(),
      isTestPlayback: this.testPlaybackActive,
      activeModuleId: activeMod,
      activeExperienceName:
        this.playgroundModule?.getExperienceController()?.getActive()?.name ?? 'Standby',
      spatialRenderFps: spatialMetrics?.renderFps ?? null,
      activeTransformSessions:
        this.playgroundModule?.transform.arbitrator.listSessions().length ?? 0,
    });
  }

  selectCalibrationProfile(profileId: CalibrationProfileId): HumanCalibrationSettings {
    const next = this.calibration.selectProfile(profileId);
    this.calibration.applyToEngines(this.fusion, this.interaction.recognizer);
    this.notify();
    return next;
  }

  updateCalibration(partial: Partial<HumanCalibrationSettings>): HumanCalibrationSettings {
    const next = this.calibration.update(partial);
    this.calibration.applyToEngines(this.fusion, this.interaction.recognizer);
    this.notify();
    return next;
  }

  resetCalibration(): HumanCalibrationSettings {
    const next = this.calibration.resetToDefault();
    this.calibration.applyToEngines(this.fusion, this.interaction.recognizer);
    this.notify();
    return next;
  }

  async activateScreen(screen: AppScreenId): Promise<void> {
    if (this.disposed) return;
    if (screen === 'launcher') {
      await this.core.deactivateActivePlugin();
      this.notify();
      return;
    }
    if (screen === 'physics-playground') {
      await this.ensurePlaygroundModuleLoaded();
    }
    if (this.core.getActivePluginId() === screen) return;
    await this.core.activatePlugin(screen);
    this.notify();
  }

  async toggleCamera(): Promise<void> {
    const status = this.core.sensors.getStatus();
    if (status.cameraActive || status.cameraPhase === 'initializing') {
      this.stopCameraPipeline();
      this.setStatus('Webcam desligada. Streams liberadas.');
      return;
    }
    await this.startCameraPipeline();
  }

  async reinitializePipeline(): Promise<void> {
    this.stopCameraPipeline();
    this.worker.dispose();
    this.diagnostics.reset();
    await this.startCameraPipeline();
  }

  /**
   * Executa um teste real do runtime MediaPipe (VisionWorker + WASM + hand_landmarker.task + 1 frame real)
   * sem depender da webcam física e sem injetar landmarks sintéticos.
   */
  async verifyMediaPipeRuntime(): Promise<{
    ok: boolean;
    delegate: 'GPU' | 'CPU' | null;
    inferenceMs: number | null;
    message: string;
  }> {
    try {
      const profile = this.core.getPerformanceProfile();
      this.setStatus('Testando runtime MediaPipe (Worker + WASM + hand_landmarker.task)...');
      if (this.worker.state !== 'ready') {
        await this.worker.initialize({
          wasmBaseUrl: DEFAULT_MEDIAPIPE_WASM_URL,
          handModelUrl: DEFAULT_HAND_MODEL_URL,
          numHands: profile.maxHands,
          delegate: 'GPU',
        });
      }

      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#080B10';
        ctx.fillRect(0, 0, 320, 180);
      }
      const bitmap = await createImageBitmap(canvas);

      const res = await new Promise<{ inferenceMs: number; hands: number }>((resolve, reject) => {
        const timer = setTimeout(() => {
          unsubRes();
          unsubErr();
          reject(new Error('Timeout (8000ms) aguardando 1ª inferência do MediaPipe.'));
        }, 8000);

        const unsubRes = this.worker.onResult((payload) => {
          clearTimeout(timer);
          unsubRes();
          unsubErr();
          resolve({
            inferenceMs: Math.max(0, payload.inferenceEndEpochMs - payload.inferenceStartEpochMs),
            hands: payload.hands.length,
          });
        });
        const unsubErr = this.worker.onError((err) => {
          clearTimeout(timer);
          unsubRes();
          unsubErr();
          reject(new Error(err.message));
        });

        const submitted = this.worker.submitFrame(bitmap, {
          frameId: 999001,
          width: 320,
          height: 180,
          browserFrameAcquiredEpochMs: sharedClock.nowEpochMs(),
        });
        if (!submitted) {
          clearTimeout(timer);
          unsubRes();
          unsubErr();
          reject(new Error('Worker ocupado ou indisponível para submissão de teste.'));
        }
      });

      const delegate = this.worker.delegateUsed;
      const msg = `MediaPipe OK (${delegate ?? 'N/A'}) • 1ª inferência real: ${res.inferenceMs.toFixed(1)}ms • ${res.hands} mãos (quadro de teste vazio)`;
      this.setStatus(msg);
      return { ok: true, delegate, inferenceMs: res.inferenceMs, message: msg };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.setStatus(`FALHA RUNTIME MEDIAPIPE: ${msg}`);
      return { ok: false, delegate: this.worker.delegateUsed, inferenceMs: null, message: msg };
    }
  }

  toggleTestPlayback(): void {
    if (this.playback.isRunning()) {
      this.stopTestPlaybackInternal();
      this.clearLiveInteraction();
      this.setStatus('Test Playback encerrado.');
      return;
    }

    this.stopCameraPipeline();
    this.testPlaybackActive = true;
    this.setStatus(
      'TEST PLAYBACK ativo (dados sintéticos determinísticos — NÃO é câmera ao vivo).'
    );
    this.playback.start((raw) => {
      const frame = this.core.ingestRawPerception(raw, true);
      if (frame) this.latestFrame = frame;
    }, 30);
  }

  setPerformancePreset(preset: PerformancePresetId): void {
    this.core.setPerformancePreset(preset);
  }

  clearLiveInteraction(): void {
    const cancelled = this.interaction.cancelAll(sharedClock.nowEpochMs(), 'tracking-lost');
    cancelled.forEach((e) => this.core.events.emit('gesture:event', e));
    this.fusion.reset();
    this.playgroundModule?.cancelInteractionsForSourceSwitch();
    this.latestFrame = null;
    this.notify();
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    if (this.adaptTimer) clearInterval(this.adaptTimer);
    if (this.diagSampleTimer) clearInterval(this.diagSampleTimer);
    this.playback.stop();
    this.scheduler.stop();
    this.worker.dispose();
    this.playgroundModule?.dispose();
    await this.core.dispose();
    this.statusListeners.clear();
  }

  private async startCameraPipeline(): Promise<void> {
    this.stopTestPlaybackInternal();
    this.clearLiveInteraction();

    const profile = this.core.getPerformanceProfile();
    this.setStatus('Solicitando permissão da webcam e carregando MediaPipe local...');

    try {
      const stream = await this.core.sensors.startCamera({
        width: profile.captureWidth,
        height: profile.captureHeight,
        frameRate: 30,
      });
      if (!stream || this.disposed) return;

      if (this.videoEl) {
        this.videoEl.srcObject = stream;
        await this.videoEl.play();
        await waitForVideoReady(this.videoEl);
      }

      if (this.worker.state !== 'ready') {
        await this.worker.initialize({
          wasmBaseUrl: DEFAULT_MEDIAPIPE_WASM_URL,
          handModelUrl: DEFAULT_HAND_MODEL_URL,
          numHands: profile.maxHands,
          delegate: 'GPU',
        });
      }

      if (this.videoEl && this.core.sensors.getStatus().cameraActive && !this.disposed) {
        this.scheduler.setTargetFps(profile.targetInferenceFps);
        this.scheduler.start(this.videoEl);
        this.setStatus(
          `Webcam + MediaPipe ativos (${this.worker.delegateUsed ?? 'WASM'}). Rastreamento 100% local.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.core.events.emit('system:error', {
        source: 'PerceptionPipeline',
        message: msg,
        timestampEpochMs: sharedClock.nowEpochMs(),
      });
      this.setStatus(`FALHA NA PERCEPÇÃO: ${msg}`);
    }
  }

  private stopCameraPipeline(): void {
    this.scheduler.stop();
    this.core.sensors.stopCamera();
    this.clearLiveInteraction();
    if (this.videoEl) this.videoEl.srcObject = null;
  }

  private stopTestPlaybackInternal(): void {
    this.playback.stop();
    this.testPlaybackActive = false;
  }

  private setStatus(message: string): void {
    this.statusMessage = message;
    this.notify();
  }

  private notify(): void {
    this.statusListeners.forEach((l) => l());
  }
}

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
  NexusFrame,
  PerformancePresetId,
  SensorStatusSnapshot,
} from '@core/contracts';
import { PhysicsPlaygroundModule } from '../modules/physics-playground/PhysicsPlaygroundModule';

export type AppScreenId = 'launcher' | 'physics-playground' | 'perception-lab';

/**
 * Controlador compartilhado do ciclo de vida do motor e dos sensores na sessão do navegador.
 * Garante que alternar entre Launcher, Perception Lab e Physics Playground preserve
 * a mesma instância de NexusCore, câmera, VisionWorker e TestPlayback sem duplicação.
 */
export class NexusSessionController {
  readonly core: NexusCore;
  readonly fusion: SensorFusionEngine;
  readonly interaction: InteractionEngine;
  readonly worker: VisionWorkerClient;
  readonly scheduler: FrameScheduler;
  readonly playback: TestPlaybackProvider;
  readonly playgroundModule: PhysicsPlaygroundModule;

  latestFrame: NexusFrame | null = null;
  statusMessage = 'Motor NEXUS pronto. Ative a webcam ou Test Playback.';
  testPlaybackActive = false;

  private videoEl: HTMLVideoElement | null = null;
  private readonly statusListeners = new Set<() => void>();
  private adaptTimer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  constructor(initialPreset: Exclude<PerformancePresetId, 'custom'> = 'balanced') {
    this.core = new NexusCore(initialPreset);
    this.fusion = new SensorFusionEngine();
    this.interaction = new InteractionEngine({ watchdogTimeoutMs: 450 });
    this.worker = new VisionWorkerClient();
    this.scheduler = new FrameScheduler(
      this.worker,
      this.core.telemetry,
      this.core.getPerformanceProfile().targetInferenceFps
    );
    this.playback = new TestPlaybackProvider();
    this.playgroundModule = new PhysicsPlaygroundModule();

    this.core.attachFusionEngine(this.fusion);
    this.core.attachInteractionEngine(this.interaction);

    this.core.registerPlugin({
      id: 'perception-lab',
      name: 'NEXUS Perception Lab',
      description: 'Laboratório técnico de percepção manual, fusão sensorial e inspeção de gestos.',
      status: 'implemented',
      requiredSensors: ['hands'],
    });
    this.core.registerPlugin(this.playgroundModule);

    this.worker.onStatus((state, detail) => {
      this.core.telemetry.updateRuntimeStatus({
        workerState: state,
        delegateUsed: this.worker.delegateUsed,
      });
      if (detail) this.setStatus(detail);
    });

    this.worker.onError((err) => {
      this.core.events.emit('system:error', {
        source: 'VisionWorker',
        message: err.message,
        timestampEpochMs: sharedClock.nowEpochMs(),
      });
      this.setStatus(`Erro Worker: ${err.message}`);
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

  async activateScreen(screen: AppScreenId): Promise<void> {
    if (this.disposed) return;
    if (screen === 'launcher') {
      await this.core.deactivateActivePlugin();
      this.notify();
      return;
    }
    if (this.core.getActivePluginId() === screen) return;
    await this.core.activatePlugin(screen);
    this.notify();
  }

  async toggleCamera(): Promise<void> {
    const status = this.core.sensors.getStatus();
    if (status.cameraActive || status.cameraPhase === 'initializing') {
      this.scheduler.stop();
      this.core.sensors.stopCamera();
      this.clearLiveInteraction();
      if (this.videoEl) this.videoEl.srcObject = null;
      this.setStatus('Webcam desligada. Streams liberadas.');
      return;
    }

    this.stopTestPlaybackInternal();
    this.clearLiveInteraction();

    const profile = this.core.getPerformanceProfile();
    this.setStatus('Solicitando permissão de webcam e inicializando MediaPipe...');

    try {
      const stream = await this.core.sensors.startCamera({
        width: profile.captureWidth,
        height: profile.captureHeight,
        frameRate: 30,
      });
      if (!stream) return;

      if (this.videoEl) {
        this.videoEl.srcObject = stream;
        await this.videoEl.play();
      }

      if (this.worker.state !== 'ready') {
        await this.worker.initialize({
          wasmBaseUrl: DEFAULT_MEDIAPIPE_WASM_URL,
          handModelUrl: DEFAULT_HAND_MODEL_URL,
          numHands: profile.maxHands,
          delegate: 'GPU',
        });
      }

      if (this.videoEl && this.core.sensors.getStatus().cameraActive) {
        this.scheduler.setTargetFps(profile.targetInferenceFps);
        this.scheduler.start(this.videoEl);
        this.setStatus(`Webcam ativa (${this.worker.delegateUsed ?? 'WASM'}). Rastreamento 100% local.`);
      }
    } catch (err) {
      this.setStatus(
        `Falha ao iniciar percepção: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  toggleTestPlayback(): void {
    if (this.playback.isRunning()) {
      this.stopTestPlaybackInternal();
      this.clearLiveInteraction();
      this.setStatus('Test Playback encerrado.');
      return;
    }

    this.scheduler.stop();
    this.core.sensors.stopCamera();
    this.clearLiveInteraction();
    if (this.videoEl) this.videoEl.srcObject = null;

    this.testPlaybackActive = true;
    this.setStatus(
      'Executando TEST PLAYBACK (dados sintéticos determinísticos — NÃO é câmera ao vivo).'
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
    this.playgroundModule.cancelInteractionsForSourceSwitch();
    this.latestFrame = null;
    this.notify();
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    if (this.adaptTimer) clearInterval(this.adaptTimer);
    this.playback.stop();
    this.scheduler.stop();
    this.worker.dispose();
    this.playgroundModule.dispose();
    await this.core.dispose();
    this.statusListeners.clear();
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

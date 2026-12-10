import type { SensorLifecycleState, SensorModality, TelemetrySnapshot } from '../contracts';
import type { WorkerDiagnosticsSnapshot } from './VisionWorkerClient';

export interface SensorRuntimeDescriptor {
  readonly modality: SensorModality;
  readonly label: string;
  readonly modelName: string;
  readonly runtimeVersion: string;
  readonly targetPhase: string;
  readonly state: SensorLifecycleState;
  readonly delegate: 'GPU' | 'CPU' | null;
  readonly frequencyHz: number | null;
  readonly latencyMs: number | null;
  readonly provenance: 'live-webcam' | 'test-playback' | 'none';
  readonly quality: number | null;
  readonly enabledByUser: boolean;
  readonly suspensionReason: string | null;
  readonly lastError: string | null;
}

/**
 * Registro unificado da NEXUS Sensor Matrix (Perception Engine 2.0).
 * Expõe o estado operacional real de cada modalidade sem jamais declarar sensores planejados como ativos.
 */
export class SensorRuntimeRegistry {
  private readonly userEnabled = new Map<SensorModality, boolean>([
    ['hands', true],
    ['pose', false],
    ['face', false],
    ['gaze', false],
    ['objects', false],
    ['segmentation', false],
    ['depth', false],
    ['audio', false],
  ]);

  setUserEnabled(modality: SensorModality, enabled: boolean): void {
    this.userEnabled.set(modality, enabled);
  }

  isUserEnabled(modality: SensorModality): boolean {
    return this.userEnabled.get(modality) ?? false;
  }

  buildMatrix(params: {
    telemetry: TelemetrySnapshot;
    workerDiag: WorkerDiagnosticsSnapshot;
    cameraActive: boolean;
    isTestPlayback: boolean;
  }): readonly SensorRuntimeDescriptor[] {
    const { telemetry, workerDiag, cameraActive, isTestPlayback } = params;

    const handsEnabled = this.isUserEnabled('hands');
    const handsState: SensorLifecycleState = !handsEnabled
      ? 'unavailable'
      : isTestPlayback
        ? 'producing'
        : workerDiag.state === 'error'
          ? 'error'
          : workerDiag.state === 'loading-model'
            ? 'initializing'
            : cameraActive && workerDiag.framesProcessed > 0
              ? 'producing'
              : cameraActive
                ? 'active'
                : 'available';

    const handsEntry: SensorRuntimeDescriptor = {
      modality: 'hands',
      label: 'Hand Tracking (21 pts/mão)',
      modelName: 'HandLandmarker (float16)',
      runtimeVersion: `@mediapipe/tasks-vision@${workerDiag.runtimeVersion}`,
      targetPhase: 'GENESIS / VERITAS / TRANSCENDENCE 01',
      state: handsState,
      delegate: isTestPlayback ? null : workerDiag.delegateUsed,
      frequencyHz: telemetry.inferenceFps !== null ? Number(telemetry.inferenceFps.toFixed(1)) : null,
      latencyMs: telemetry.inferenceTimeMs !== null ? Number(telemetry.inferenceTimeMs.toFixed(1)) : null,
      provenance: telemetry.telemetrySource,
      quality: telemetry.handsDetected > 0 ? 1 : null,
      enabledByUser: handsEnabled,
      suspensionReason: !handsEnabled ? 'Desativado manualmente na Sensor Matrix' : null,
      lastError: workerDiag.lastError,
    };

    const planned: readonly SensorRuntimeDescriptor[] = [
      {
        modality: 'pose',
        label: 'Body Tracking (MIMESIS — 33 pts)',
        modelName: 'PoseLandmarker',
        runtimeVersion: 'Planejado',
        targetPhase: 'TRANSCENDENCE 02',
        state: 'planned',
        delegate: null,
        frequencyHz: null,
        latencyMs: null,
        provenance: 'none',
        quality: null,
        enabledByUser: false,
        suspensionReason: 'Aguardando implementação da Fase 02 (Human Form)',
        lastError: null,
      },
      {
        modality: 'face',
        label: 'Face Tracking (MORPH — Mesh + Blendshapes)',
        modelName: 'FaceLandmarker',
        runtimeVersion: 'Planejado',
        targetPhase: 'TRANSCENDENCE 03',
        state: 'planned',
        delegate: null,
        frequencyHz: null,
        latencyMs: null,
        provenance: 'none',
        quality: null,
        enabledByUser: false,
        suspensionReason: 'Aguardando implementação da Fase 03 (Human Expression)',
        lastError: null,
      },
      {
        modality: 'gaze',
        label: 'Eye Tracking (OCULUS — Probabilístico)',
        modelName: 'Iris + Calibração 9 Pontos',
        runtimeVersion: 'Planejado',
        targetPhase: 'TRANSCENDENCE 04',
        state: 'planned',
        delegate: null,
        frequencyHz: null,
        latencyMs: null,
        provenance: 'none',
        quality: null,
        enabledByUser: false,
        suspensionReason: 'Aguardando implementação da Fase 04 (Human Vision)',
        lastError: null,
      },
      {
        modality: 'objects',
        label: 'Object Detection (OMNIVISION)',
        modelName: 'ObjectDetector',
        runtimeVersion: 'Planejado',
        targetPhase: 'TRANSCENDENCE 05',
        state: 'planned',
        delegate: null,
        frequencyHz: null,
        latencyMs: null,
        provenance: 'none',
        quality: null,
        enabledByUser: false,
        suspensionReason: 'Aguardando implementação da Fase 05 (Environmental Perception)',
        lastError: null,
      },
      {
        modality: 'segmentation',
        label: 'Person Segmentation (OMNIVISION)',
        modelName: 'ImageSegmenter',
        runtimeVersion: 'Planejado',
        targetPhase: 'TRANSCENDENCE 05',
        state: 'planned',
        delegate: null,
        frequencyHz: null,
        latencyMs: null,
        provenance: 'none',
        quality: null,
        enabledByUser: false,
        suspensionReason: 'Aguardando implementação da Fase 05 (Environmental Perception)',
        lastError: null,
      },
      {
        modality: 'depth',
        label: 'Monocular Depth Estimation',
        modelName: 'Modelo WebGPU/WASM leve',
        runtimeVersion: 'Planejado',
        targetPhase: 'TRANSCENDENCE 05',
        state: 'planned',
        delegate: null,
        frequencyHz: null,
        latencyMs: null,
        provenance: 'none',
        quality: null,
        enabledByUser: false,
        suspensionReason: 'Sob demanda — Fase 05',
        lastError: null,
      },
    ];

    return [handsEntry, ...planned];
  }
}

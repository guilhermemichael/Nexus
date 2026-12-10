import type {
  GestureStateSnapshot,
  NexusFrame,
  PerformancePresetId,
  SensorStatusSnapshot,
  TelemetrySnapshot,
  TelemetrySource,
} from '../contracts';
import type { WorkerDiagnosticsSnapshot } from '../perception/VisionWorkerClient';
import { sharedClock } from '../time/Clock';

export type PipelineStageId =
  | 'CAMERA'
  | 'FRAME_ACQUISITION'
  | 'VISION_WORKER'
  | 'MEDIAPIPE_INFERENCE'
  | 'LANDMARK_DETECTION'
  | 'SENSOR_FUSION'
  | 'GESTURE_RECOGNITION'
  | 'INTERACTION_ENGINE'
  | 'SPATIAL_ENGINE';

export type PipelineStageStatus =
  | 'OFFLINE'
  | 'INITIALIZING'
  | 'READY'
  | 'PROCESSING'
  | 'DEGRADED'
  | 'ERROR'
  | 'STALE';

export interface PipelineStageState {
  readonly id: PipelineStageId;
  readonly label: string;
  readonly status: PipelineStageStatus;
  readonly detail: string;
  readonly errorCode?: string;
  readonly possibleCause?: string;
  readonly recommendedAction?: string;
  readonly updatedAtIso?: string;
}

export interface StatisticalSummary {
  readonly sampleCount: number;
  readonly mean: number | null;
  readonly median: number | null;
  readonly p95: number | null;
  readonly p99: number | null;
  readonly min: number | null;
  readonly max: number | null;
}

export interface DiagnosticTimelineSample {
  readonly timestampIso: string;
  readonly source: TelemetrySource;
  readonly activeExperience: string;
  readonly qualityProfile: PerformancePresetId;
  readonly renderFps: number | null;
  readonly inferenceFps: number | null;
  readonly inferenceLatencyMs: number | null;
  readonly fusionLatencyMs: number | null;
  readonly physicsStepMs: number | null;
  readonly handsDetected: number;
  readonly landmarksCount: number;
  readonly framesDropped: number;
  readonly activeGestures: readonly string[];
  readonly workerState: string;
  readonly delegateUsed: string | null;
  readonly lastError: string | null;
  readonly detailedLandmarks?: readonly { hand: string; points: number[] }[];
}

export interface LiveDiagnosticsSnapshot {
  readonly generatedAtIso: string;
  readonly source: TelemetrySource;
  readonly sourceDisplayLabel: 'LIVE WEBCAM' | 'TEST PLAYBACK' | 'RECORDED SESSION' | 'NO ACTIVE SOURCE';
  readonly overallStatus: PipelineStageStatus;
  readonly stages: readonly PipelineStageState[];
  readonly activeErrorStage: PipelineStageState | null;
  readonly stats: {
    readonly sampleDurationSec: number;
    readonly renderFps: StatisticalSummary;
    readonly inferenceFps: StatisticalSummary;
    readonly inferenceLatencyMs: StatisticalSummary;
    readonly fusionLatencyMs: StatisticalSummary;
    readonly physicsStepMs: StatisticalSummary;
  };
  readonly recordedSamplesCount: number;
  readonly includeDetailedLandmarks: boolean;
}

class MetricWindow {
  private readonly values: number[] = [];

  constructor(private readonly maxSamples = 300) {}

  push(v: number | null | undefined): void {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return;
    this.values.push(v);
    if (this.values.length > this.maxSamples) this.values.shift();
  }

  summarize(): StatisticalSummary {
    const n = this.values.length;
    if (n === 0) {
      return { sampleCount: 0, mean: null, median: null, p95: null, p99: null, min: null, max: null };
    }
    const sorted = [...this.values].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const pct = (p: number) => sorted[Math.min(n - 1, Math.floor((n - 1) * p))];
    return {
      sampleCount: n,
      mean: Number((sum / n).toFixed(2)),
      median: Number(pct(0.5).toFixed(2)),
      p95: Number(pct(0.95).toFixed(2)),
      p99: n >= 20 ? Number(pct(0.99).toFixed(2)) : null,
      min: Number(sorted[0].toFixed(2)),
      max: Number(sorted[n - 1].toFixed(2)),
    };
  }

  clear(): void {
    this.values.length = 0;
  }
}

export interface PipelineEvaluationInput {
  readonly sensorStatus: SensorStatusSnapshot;
  readonly videoReadyState: number;
  readonly videoWidth: number;
  readonly videoHeight: number;
  readonly workerDiag: WorkerDiagnosticsSnapshot;
  readonly telemetry: TelemetrySnapshot;
  readonly latestFrame: NexusFrame | null;
  readonly gestures: readonly GestureStateSnapshot[];
  readonly isTestPlayback: boolean;
  readonly activeModuleId: string | null;
  readonly activeExperienceName: string;
  readonly spatialRenderFps: number | null;
  readonly activeTransformSessions: number;
  readonly nowEpochMs?: number;
}

export function evaluatePipelineStages(input: PipelineEvaluationInput): {
  readonly stages: readonly PipelineStageState[];
  readonly overallStatus: PipelineStageStatus;
  readonly activeErrorStage: PipelineStageState | null;
  readonly sourceDisplayLabel: LiveDiagnosticsSnapshot['sourceDisplayLabel'];
} {
  const now = input.nowEpochMs ?? sharedClock.nowEpochMs();
  const iso = new Date().toISOString();
  const { sensorStatus, workerDiag, telemetry, latestFrame, isTestPlayback } = input;

  const sourceDisplayLabel: LiveDiagnosticsSnapshot['sourceDisplayLabel'] = isTestPlayback
    ? 'TEST PLAYBACK'
    : sensorStatus.cameraActive || sensorStatus.cameraPhase === 'initializing'
      ? 'LIVE WEBCAM'
      : 'NO ACTIVE SOURCE';

  // 1. CAMERA
  let camStage: PipelineStageState;
  if (isTestPlayback) {
    camStage = {
      id: 'CAMERA',
      label: 'CAMERA',
      status: 'OFFLINE',
      detail: 'Desligada (usando TEST PLAYBACK sintético)',
    };
  } else if (sensorStatus.cameraPermission === 'denied' || sensorStatus.cameraPermission === 'revoked') {
    camStage = {
      id: 'CAMERA',
      label: 'CAMERA',
      status: 'ERROR',
      detail: sensorStatus.lastError ?? 'Permissão de câmera negada.',
      errorCode: 'CAM_PERMISSION_DENIED',
      possibleCause: 'Permissão bloqueada pelo navegador ou pelo Windows.',
      recommendedAction: 'Autorize o acesso à câmera no cadeado da barra de endereços e clique em Reinicializar.',
      updatedAtIso: iso,
    };
  } else if (sensorStatus.cameraPhase === 'initializing') {
    camStage = {
      id: 'CAMERA',
      label: 'CAMERA',
      status: 'INITIALIZING',
      detail: 'Solicitando stream da webcam...',
    };
  } else if (sensorStatus.lastError && !sensorStatus.cameraActive) {
    camStage = {
      id: 'CAMERA',
      label: 'CAMERA',
      status: 'ERROR',
      detail: sensorStatus.lastError,
      errorCode: 'CAM_ACQUISITION_ERROR',
      possibleCause: 'Webcam desconectada ou ocupada por outro aplicativo.',
      recommendedAction: 'Feche outros apps que usam a câmera e clique em Ativar Webcam.',
      updatedAtIso: iso,
    };
  } else if (sensorStatus.cameraActive) {
    const res = sensorStatus.resolution
      ? `${sensorStatus.resolution.width}x${sensorStatus.resolution.height}`
      : `${input.videoWidth}x${input.videoHeight}`;
    camStage = {
      id: 'CAMERA',
      label: 'CAMERA',
      status: 'PROCESSING',
      detail: `Stream ativa (${res}${sensorStatus.actualStreamFps ? ` @ ${sensorStatus.actualStreamFps.toFixed(0)}fps` : ''})`,
    };
  } else {
    camStage = { id: 'CAMERA', label: 'CAMERA', status: 'OFFLINE', detail: 'Aguardando ativação do usuário' };
  }

  // 2. FRAME ACQUISITION
  let frameStage: PipelineStageState;
  if (isTestPlayback) {
    frameStage = {
      id: 'FRAME_ACQUISITION',
      label: 'FRAME ACQUISITION',
      status: 'PROCESSING',
      detail: 'Frames sintéticos 640x360 (30 Hz)',
    };
  } else if (!sensorStatus.cameraActive) {
    frameStage = { id: 'FRAME_ACQUISITION', label: 'FRAME ACQUISITION', status: 'OFFLINE', detail: 'Sem stream ativa' };
  } else if (input.videoReadyState < 2 || input.videoWidth === 0) {
    frameStage = {
      id: 'FRAME_ACQUISITION',
      label: 'FRAME ACQUISITION',
      status: 'INITIALIZING',
      detail: `Aguardando metadados de vídeo (readyState=${input.videoReadyState})`,
    };
  } else if (telemetry.funnel.submitted === 0 && workerDiag.state === 'ready') {
    frameStage = {
      id: 'FRAME_ACQUISITION',
      label: 'FRAME ACQUISITION',
      status: 'DEGRADED',
      detail: `Capturados: ${telemetry.funnel.captured} / Submetidos: 0`,
    };
  } else {
    frameStage = {
      id: 'FRAME_ACQUISITION',
      label: 'FRAME ACQUISITION',
      status: telemetry.funnel.submitted > 0 ? 'PROCESSING' : 'READY',
      detail: `Cap:${telemetry.funnel.captured} Sub:${telemetry.funnel.submitted} Drop:${telemetry.funnel.droppedByScheduler}`,
    };
  }

  // 3. VISION WORKER
  let workerStage: PipelineStageState;
  if (isTestPlayback) {
    workerStage = {
      id: 'VISION_WORKER',
      label: 'VISION WORKER',
      status: 'OFFLINE',
      detail: 'Bypass ativo (Test Playback)',
    };
  } else if (workerDiag.state === 'error') {
    workerStage = {
      id: 'VISION_WORKER',
      label: 'VISION WORKER',
      status: 'ERROR',
      detail: workerDiag.lastError ?? 'Erro no VisionWorker',
      errorCode: 'WORKER_INIT_OR_RUNTIME_ERROR',
      possibleCause: 'Falha ao carregar WASM, modelo .task ou compatibilidade do worker.',
      recommendedAction: 'Verifique a mensagem acima e clique em Reinicializar Pipeline.',
      updatedAtIso: iso,
    };
  } else if (workerDiag.state === 'loading-model') {
    workerStage = {
      id: 'VISION_WORKER',
      label: 'VISION WORKER',
      status: 'INITIALIZING',
      detail: workerDiag.lastStatusDetail ?? 'Carregando WASM e modelo...',
    };
  } else if (workerDiag.state === 'ready') {
    workerStage = {
      id: 'VISION_WORKER',
      label: 'VISION WORKER',
      status: workerDiag.framesProcessed > 0 ? 'PROCESSING' : 'READY',
      detail: `Gen #${workerDiag.generation} • Proc:${workerDiag.framesProcessed} Drop:${workerDiag.framesDropped}`,
    };
  } else {
    workerStage = { id: 'VISION_WORKER', label: 'VISION WORKER', status: 'OFFLINE', detail: `Estado: ${workerDiag.state}` };
  }

  // 4. MEDIAPIPE INFERENCE
  let mpStage: PipelineStageState;
  const infAgeMs =
    workerDiag.lastInferenceEpochMs !== null ? now - workerDiag.lastInferenceEpochMs : null;

  if (isTestPlayback) {
    mpStage = {
      id: 'MEDIAPIPE_INFERENCE',
      label: 'MEDIAPIPE INFERENCE',
      status: 'OFFLINE',
      detail: 'Não executado em Test Playback',
    };
  } else if (workerDiag.state === 'error') {
    mpStage = {
      id: 'MEDIAPIPE_INFERENCE',
      label: 'MEDIAPIPE INFERENCE',
      status: 'ERROR',
      detail: workerDiag.lastError ?? 'HandLandmarker indisponível',
      errorCode: 'MEDIAPIPE_UNAVAILABLE',
      possibleCause: 'WASM ou hand_landmarker.task falhou durante a inicialização.',
      recommendedAction: 'Verifique /mediapipe/wasm e /mediapipe/models/hand_landmarker.task e reinicie.',
      updatedAtIso: iso,
    };
  } else if (workerDiag.state === 'loading-model') {
    mpStage = {
      id: 'MEDIAPIPE_INFERENCE',
      label: 'MEDIAPIPE INFERENCE',
      status: 'INITIALIZING',
      detail: `v${workerDiag.runtimeVersion} • carregando modelo...`,
    };
  } else if (workerDiag.state === 'ready' && sensorStatus.cameraActive) {
    if (infAgeMs !== null && infAgeMs > 1500) {
      mpStage = {
        id: 'MEDIAPIPE_INFERENCE',
        label: 'MEDIAPIPE INFERENCE',
        status: 'STALE',
        detail: `Sem inferência há ${(infAgeMs / 1000).toFixed(1)}s (${workerDiag.delegateUsed ?? 'N/A'})`,
      };
    } else if (workerDiag.framesProcessed > 0) {
      const fpsTxt = telemetry.inferenceFps !== null ? `${telemetry.inferenceFps.toFixed(1)} FPS` : '...';
      const msTxt = telemetry.inferenceTimeMs !== null ? `${telemetry.inferenceTimeMs.toFixed(1)}ms` : '...';
      mpStage = {
        id: 'MEDIAPIPE_INFERENCE',
        label: 'MEDIAPIPE INFERENCE',
        status: 'PROCESSING',
        detail: `v${workerDiag.runtimeVersion} (${workerDiag.delegateUsed ?? 'N/A'}) • ${fpsTxt} • ${msTxt}`,
      };
    } else {
      mpStage = {
        id: 'MEDIAPIPE_INFERENCE',
        label: 'MEDIAPIPE INFERENCE',
        status: 'READY',
        detail: `Pronto (${workerDiag.delegateUsed ?? 'N/A'}), aguardando 1º frame`,
      };
    }
  } else {
    mpStage = {
      id: 'MEDIAPIPE_INFERENCE',
      label: 'MEDIAPIPE INFERENCE',
      status: 'OFFLINE',
      detail: `v${workerDiag.runtimeVersion} inativo`,
    };
  }

  // 5. LANDMARK DETECTION
  const hasLiveFlow = isTestPlayback || (sensorStatus.cameraActive && workerDiag.state === 'ready' && workerDiag.framesProcessed > 0);
  const landmarkStage: PipelineStageState = !hasLiveFlow
    ? { id: 'LANDMARK_DETECTION', label: 'LANDMARK DETECTION', status: 'OFFLINE', detail: '0 mãos / 0 landmarks' }
    : telemetry.isInferenceStreamStale
      ? { id: 'LANDMARK_DETECTION', label: 'LANDMARK DETECTION', status: 'STALE', detail: 'Fluxo de landmarks expirado' }
      : {
          id: 'LANDMARK_DETECTION',
          label: 'LANDMARK DETECTION',
          status: telemetry.handsDetected > 0 ? 'PROCESSING' : 'READY',
          detail:
            telemetry.handsDetected > 0
              ? `${telemetry.handsDetected} mão(s) • ${telemetry.landmarksCount} landmarks`
              : '0 mãos detectadas (mostre uma mão à câmera)',
        };

  // 6. SENSOR FUSION
  const fusionStage: PipelineStageState = !hasLiveFlow
    ? { id: 'SENSOR_FUSION', label: 'SENSOR FUSION', status: 'OFFLINE', detail: 'Aguardando percepção' }
    : telemetry.isInferenceStreamStale
      ? { id: 'SENSOR_FUSION', label: 'SENSOR FUSION', status: 'STALE', detail: 'Último frame obsoleto' }
      : {
          id: 'SENSOR_FUSION',
          label: 'SENSOR FUSION',
          status: 'PROCESSING',
          detail: `Tracks:${latestFrame?.hands.list.length ?? 0} • Rejeitados:${telemetry.funnel.rejectedStaleOrOutOfOrder} • ${
            telemetry.internalProcessingLatencyMs !== null
              ? `${telemetry.internalProcessingLatencyMs.toFixed(2)}ms`
              : 'N/A'
          }`,
        };

  // 7. GESTURE RECOGNITION
  const activeGestures = input.gestures.filter((g) => g.fsmState === 'ACTIVE');
  const candidateGestures = input.gestures.filter((g) => g.fsmState === 'CANDIDATE');
  const gestureStage: PipelineStageState = !hasLiveFlow
    ? { id: 'GESTURE_RECOGNITION', label: 'GESTURE RECOGNITION', status: 'OFFLINE', detail: 'FSM ociosa' }
    : {
        id: 'GESTURE_RECOGNITION',
        label: 'GESTURE RECOGNITION',
        status: activeGestures.length > 0 ? 'PROCESSING' : 'READY',
        detail:
          activeGestures.length > 0
            ? activeGestures.map((g) => `${g.type}(${g.hand})`).join(', ')
            : candidateGestures.length > 0
              ? `Candidato: ${candidateGestures[0].type}`
              : 'Monitorando 8 gestos (IDLE)',
      };

  // 8. INTERACTION ENGINE
  const interactionStage: PipelineStageState = !hasLiveFlow
    ? { id: 'INTERACTION_ENGINE', label: 'INTERACTION ENGINE', status: 'OFFLINE', detail: 'Sem eventos ativos' }
    : {
        id: 'INTERACTION_ENGINE',
        label: 'INTERACTION ENGINE',
        status: input.activeTransformSessions > 0 || activeGestures.length > 0 ? 'PROCESSING' : 'READY',
        detail: `Sessões ativas: ${input.activeTransformSessions}`,
      };

  // 9. SPATIAL ENGINE
  const spatialStage: PipelineStageState =
    input.activeModuleId === 'physics-playground'
      ? {
          id: 'SPATIAL_ENGINE',
          label: 'SPATIAL ENGINE',
          status: input.spatialRenderFps !== null ? 'PROCESSING' : 'INITIALIZING',
          detail: `${input.activeExperienceName} • ${
            input.spatialRenderFps !== null ? `${input.spatialRenderFps.toFixed(1)} FPS` : 'N/A'
          }`,
        }
      : {
          id: 'SPATIAL_ENGINE',
          label: 'SPATIAL ENGINE',
          status: 'OFFLINE',
          detail: 'Em standby (Perception Lab ativo)',
        };

  const stages: readonly PipelineStageState[] = [
    camStage,
    frameStage,
    workerStage,
    mpStage,
    landmarkStage,
    fusionStage,
    gestureStage,
    interactionStage,
    spatialStage,
  ];

  // Nunca declara READY se câmera está ligada mas worker/MediaPipe deu erro ou ainda carrega!
  const activeErrorStage = stages.find((s) => s.status === 'ERROR') ?? null;
  let overallStatus: PipelineStageStatus = 'OFFLINE';
  if (activeErrorStage) {
    overallStatus = 'ERROR';
  } else if (stages.some((s) => s.status === 'INITIALIZING')) {
    overallStatus = 'INITIALIZING';
  } else if (stages.some((s) => s.status === 'STALE')) {
    overallStatus = 'STALE';
  } else if (stages.some((s) => s.status === 'DEGRADED')) {
    overallStatus = 'DEGRADED';
  } else if (hasLiveFlow) {
    overallStatus = 'PROCESSING';
  } else if (input.activeModuleId) {
    overallStatus = 'READY';
  }

  return { stages, overallStatus, activeErrorStage, sourceDisplayLabel };
}

export class LiveDiagnosticsEngine {
  private readonly renderFpsWin = new MetricWindow(300);
  private readonly inferenceFpsWin = new MetricWindow(300);
  private readonly inferenceLatWin = new MetricWindow(300);
  private readonly fusionLatWin = new MetricWindow(300);
  private readonly physicsStepWin = new MetricWindow(300);

  private readonly samples: DiagnosticTimelineSample[] = [];
  private readonly maxRecordedSamples = 600;
  private startedAtEpochMs = sharedClock.nowEpochMs();
  private includeDetailedLandmarks = false;

  setIncludeDetailedLandmarks(enabled: boolean): void {
    this.includeDetailedLandmarks = enabled;
  }

  getIncludeDetailedLandmarks(): boolean {
    return this.includeDetailedLandmarks;
  }

  recordSample(params: {
    telemetry: TelemetrySnapshot;
    workerDiag: WorkerDiagnosticsSnapshot;
    latestFrame: NexusFrame | null;
    activeExperience: string;
    qualityProfile: PerformancePresetId;
  }): void {
    const { telemetry, workerDiag, latestFrame } = params;
    this.renderFpsWin.push(telemetry.renderFps);
    this.inferenceFpsWin.push(telemetry.inferenceFps);
    this.inferenceLatWin.push(telemetry.inferenceTimeMs);
    this.fusionLatWin.push(telemetry.internalProcessingLatencyMs);
    this.physicsStepWin.push(telemetry.physicsStepTimeMs);

    const sample: DiagnosticTimelineSample = {
      timestampIso: new Date().toISOString(),
      source: telemetry.telemetrySource,
      activeExperience: params.activeExperience,
      qualityProfile: params.qualityProfile,
      renderFps: telemetry.renderFps !== null ? Number(telemetry.renderFps.toFixed(1)) : null,
      inferenceFps: telemetry.inferenceFps !== null ? Number(telemetry.inferenceFps.toFixed(1)) : null,
      inferenceLatencyMs:
        telemetry.inferenceTimeMs !== null ? Number(telemetry.inferenceTimeMs.toFixed(2)) : null,
      fusionLatencyMs:
        telemetry.internalProcessingLatencyMs !== null
          ? Number(telemetry.internalProcessingLatencyMs.toFixed(2))
          : null,
      physicsStepMs:
        telemetry.physicsStepTimeMs !== null ? Number(telemetry.physicsStepTimeMs.toFixed(2)) : null,
      handsDetected: telemetry.handsDetected,
      landmarksCount: telemetry.landmarksCount,
      framesDropped: telemetry.funnel.droppedByScheduler + workerDiag.framesDropped,
      activeGestures: [...telemetry.activeGestures],
      workerState: workerDiag.state,
      delegateUsed: workerDiag.delegateUsed,
      lastError: workerDiag.lastError,
      detailedLandmarks:
        this.includeDetailedLandmarks && latestFrame
          ? latestFrame.hands.list.map((h) => ({
              hand: h.handedness,
              points: Array.from(h.landmarksDisplay, (v) => Number(v.toFixed(4))),
            }))
          : undefined,
    };

    this.samples.push(sample);
    if (this.samples.length > this.maxRecordedSamples) {
      this.samples.shift();
    }
  }

  buildSnapshot(input: PipelineEvaluationInput): LiveDiagnosticsSnapshot {
    const evaluated = evaluatePipelineStages(input);
    const now = input.nowEpochMs ?? sharedClock.nowEpochMs();
    return {
      generatedAtIso: new Date().toISOString(),
      source: input.telemetry.telemetrySource,
      sourceDisplayLabel: evaluated.sourceDisplayLabel,
      overallStatus: evaluated.overallStatus,
      stages: evaluated.stages,
      activeErrorStage: evaluated.activeErrorStage,
      stats: {
        sampleDurationSec: Number(Math.max(0, (now - this.startedAtEpochMs) / 1000).toFixed(1)),
        renderFps: this.renderFpsWin.summarize(),
        inferenceFps: this.inferenceFpsWin.summarize(),
        inferenceLatencyMs: this.inferenceLatWin.summarize(),
        fusionLatencyMs: this.fusionLatWin.summarize(),
        physicsStepMs: this.physicsStepWin.summarize(),
      },
      recordedSamplesCount: this.samples.length,
      includeDetailedLandmarks: this.includeDetailedLandmarks,
    };
  }

  exportJSON(snapshot: LiveDiagnosticsSnapshot): string {
    return JSON.stringify(
      {
        schema: 'nexus-diagnostic-report/v1',
        snapshot,
        samples: this.samples,
      },
      null,
      2
    );
  }

  exportCSV(): string {
    const header = [
      'timestampIso',
      'source',
      'activeExperience',
      'qualityProfile',
      'renderFps',
      'inferenceFps',
      'inferenceLatencyMs',
      'fusionLatencyMs',
      'physicsStepMs',
      'handsDetected',
      'landmarksCount',
      'framesDropped',
      'activeGestures',
      'workerState',
      'delegateUsed',
      'lastError',
    ].join(',');

    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = this.samples.map((s) =>
      [
        s.timestampIso,
        s.source,
        s.activeExperience,
        s.qualityProfile,
        s.renderFps ?? '',
        s.inferenceFps ?? '',
        s.inferenceLatencyMs ?? '',
        s.fusionLatencyMs ?? '',
        s.physicsStepMs ?? '',
        s.handsDetected,
        s.landmarksCount,
        s.framesDropped,
        s.activeGestures.join('|'),
        s.workerState,
        s.delegateUsed ?? '',
        s.lastError ?? '',
      ]
        .map(esc)
        .join(',')
    );
    return [header, ...rows].join('\n');
  }

  exportMarkdownReport(snapshot: LiveDiagnosticsSnapshot): string {
    const fmt = (s: StatisticalSummary, unit = '') =>
      s.sampleCount === 0
        ? 'N/A (0 amostras)'
        : `média=${s.mean}${unit} | mediana=${s.median}${unit} | p95=${s.p95}${unit} | min=${s.min}${unit} | max=${s.max}${unit} (n=${s.sampleCount})`;

    const lines = [
      '# NEXUS — Live Diagnostic Report',
      '',
      `- **Gerado em:** ${snapshot.generatedAtIso}`,
      `- **Fonte de Dados:** ${snapshot.sourceDisplayLabel} (\`${snapshot.source}\`)`,
      `- **Status Geral do Pipeline:** ${snapshot.overallStatus}`,
      `- **Janela de Amostragem:** ${snapshot.stats.sampleDurationSec}s (${snapshot.recordedSamplesCount} registros)`,
      '',
      '## Pipeline em Tempo Real (9 Etapas)',
      '',
      '| Etapa | Status | Detalhe |',
      '| --- | --- | --- |',
      ...snapshot.stages.map((st) => `| ${st.label} | **${st.status}** | ${st.detail} |`),
      '',
      '## Estatísticas Reais Medidas',
      '',
      `- **Render FPS:** ${fmt(snapshot.stats.renderFps)}`,
      `- **Inference FPS:** ${fmt(snapshot.stats.inferenceFps)}`,
      `- **Inference Latency:** ${fmt(snapshot.stats.inferenceLatencyMs, 'ms')}`,
      `- **Sensor Fusion Latency:** ${fmt(snapshot.stats.fusionLatencyMs, 'ms')}`,
      `- **Physics Step:** ${fmt(snapshot.stats.physicsStepMs, 'ms')}`,
    ];

    if (snapshot.activeErrorStage) {
      lines.push(
        '',
        '## Erro Ativo Detectado',
        `- **Etapa:** ${snapshot.activeErrorStage.label}`,
        `- **Código:** ${snapshot.activeErrorStage.errorCode ?? 'UNKNOWN'}`,
        `- **Mensagem:** ${snapshot.activeErrorStage.detail}`,
        `- **Possível causa:** ${snapshot.activeErrorStage.possibleCause ?? 'N/A'}`,
        `- **Ação recomendada:** ${snapshot.activeErrorStage.recommendedAction ?? 'N/A'}`
      );
    }

    return lines.join('\n');
  }

  reset(): void {
    this.renderFpsWin.clear();
    this.inferenceFpsWin.clear();
    this.inferenceLatWin.clear();
    this.fusionLatWin.clear();
    this.physicsStepWin.clear();
    this.samples.length = 0;
    this.startedAtEpochMs = sharedClock.nowEpochMs();
  }
}

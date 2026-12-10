import type {
  IntelligenceAvailability,
  SensorLifecycleState,
  SensorModality,
  TelemetryEngine as ITelemetryEngine,
  TelemetrySnapshot,
  TelemetrySource,
  WorkerLifecycleState,
} from '../contracts';
import { sharedClock } from '../time/Clock';

class RollingAverage {
  private readonly buffer: Float64Array;
  private index = 0;
  private count = 0;
  private sum = 0;

  constructor(private readonly capacity: number) {
    this.buffer = new Float64Array(capacity);
  }

  push(value: number): void {
    if (!Number.isFinite(value) || value < 0) return;
    if (this.count < this.capacity) {
      this.buffer[this.index] = value;
      this.sum += value;
      this.count++;
    } else {
      this.sum -= this.buffer[this.index];
      this.buffer[this.index] = value;
      this.sum += value;
    }
    this.index = (this.index + 1) % this.capacity;
  }

  average(): number | null {
    return this.count > 0 ? this.sum / this.count : null;
  }

  reset(): void {
    this.buffer.fill(0);
    this.index = 0;
    this.count = 0;
    this.sum = 0;
  }
}

const DEFAULT_SENSOR_STATES: Record<SensorModality, SensorLifecycleState> = {
  hands: 'available',
  pose: 'planned',
  face: 'planned',
  gaze: 'planned',
  objects: 'planned',
  segmentation: 'planned',
  depth: 'planned',
  audio: 'available',
};

export class TelemetryEngine implements ITelemetryEngine {
  private readonly renderFrameTime = new RollingAverage(30);
  private readonly physicsStepTime = new RollingAverage(30);
  private readonly inferenceInterval = new RollingAverage(20);
  private readonly inferenceTime = new RollingAverage(20);
  private readonly internalProcessingLatency = new RollingAverage(20);
  private readonly browserToInteractionLatency = new RollingAverage(20);

  private readonly metricTtlMs: number;
  private lastRenderSampleEpochMs: number | null = null;
  private lastPhysicsSampleEpochMs: number | null = null;
  private lastInferenceSampleEpochMs: number | null = null;
  private telemetrySource: TelemetrySource = 'none';

  private framesCaptured = 0;
  private framesSubmitted = 0;
  private framesDroppedByScheduler = 0;
  private framesProcessed = 0;
  private resultsRejectedStale = 0;
  private resultsValid = 0;

  private handsDetected = 0;
  private landmarksCount = 0;

  private requestedSensors: readonly SensorModality[] = [];
  private sensorStates: Record<SensorModality, SensorLifecycleState> = { ...DEFAULT_SENSOR_STATES };
  private activeGestures: readonly string[] = [];
  private activeObjectsCount: number | null = null;
  private activeParticlesCount: number | null = null;
  private workerState: WorkerLifecycleState = 'idle';
  private delegateUsed: 'GPU' | 'CPU' | null = null;
  private geminiStatus: IntelligenceAvailability = 'unconfigured';
  private readonly recentErrors: { timestampEpochMs: number; source: string; message: string }[] = [];

  constructor(options?: { metricTtlMs?: number }) {
    this.metricTtlMs = options?.metricTtlMs ?? 1500;
  }

  recordRenderTick(frameTimeMs: number, nowEpochMs = sharedClock.nowEpochMs()): void {
    if (Number.isFinite(frameTimeMs) && frameTimeMs > 0 && frameTimeMs < 5000) {
      this.renderFrameTime.push(frameTimeMs);
      this.lastRenderSampleEpochMs = nowEpochMs;
    }
  }

  recordPhysicsStep(stepTimeMs: number, nowEpochMs = sharedClock.nowEpochMs()): void {
    if (Number.isFinite(stepTimeMs) && stepTimeMs >= 0 && stepTimeMs < 5000) {
      this.physicsStepTime.push(stepTimeMs);
      this.lastPhysicsSampleEpochMs = nowEpochMs;
    }
  }

  setTelemetrySource(source: TelemetrySource): void {
    this.telemetrySource = source;
  }

  recordFrameCaptured(): void {
    this.framesCaptured++;
  }

  recordFrameSubmitted(): void {
    this.framesSubmitted++;
  }

  recordFrameDroppedByScheduler(): void {
    this.framesDroppedByScheduler++;
  }

  recordResultRejected(): void {
    this.resultsRejectedStale++;
  }

  recordInferenceSample(params: {
    inferenceTimeMs: number;
    internalProcessingLatencyMs: number;
    browserFrameToInteractionLatencyMs: number;
    handsDetected: number;
    landmarksCount: number;
    nowEpochMs?: number;
  }): void {
    const now = params.nowEpochMs ?? sharedClock.nowEpochMs();
    if (this.lastInferenceSampleEpochMs !== null) {
      const dt = now - this.lastInferenceSampleEpochMs;
      if (dt > 0 && dt < 5000) {
        this.inferenceInterval.push(dt);
      }
    }
    this.lastInferenceSampleEpochMs = now;

    this.inferenceTime.push(params.inferenceTimeMs);
    this.internalProcessingLatency.push(params.internalProcessingLatencyMs);
    this.browserToInteractionLatency.push(params.browserFrameToInteractionLatencyMs);

    this.framesProcessed++;
    this.resultsValid++;
    this.handsDetected = params.handsDetected;
    this.landmarksCount = params.landmarksCount;
  }

  setRequestedSensors(sensors: readonly SensorModality[]): void {
    this.requestedSensors = [...sensors];
  }

  setSensorState(modality: SensorModality, state: SensorLifecycleState): void {
    this.sensorStates[modality] = state;
  }

  updateRuntimeStatus(partial: {
    activeGestures?: readonly string[];
    activeObjectsCount?: number | null;
    activeParticlesCount?: number | null;
    workerState?: WorkerLifecycleState;
    delegateUsed?: 'GPU' | 'CPU' | null;
    geminiStatus?: IntelligenceAvailability;
  }): void {
    if (partial.activeGestures !== undefined) this.activeGestures = partial.activeGestures;
    if (partial.activeObjectsCount !== undefined) this.activeObjectsCount = partial.activeObjectsCount;
    if (partial.activeParticlesCount !== undefined) this.activeParticlesCount = partial.activeParticlesCount;
    if (partial.workerState !== undefined) this.workerState = partial.workerState;
    if (partial.delegateUsed !== undefined) this.delegateUsed = partial.delegateUsed;
    if (partial.geminiStatus !== undefined) this.geminiStatus = partial.geminiStatus;
  }

  recordError(source: string, message: string): void {
    this.recentErrors.push({
      timestampEpochMs: sharedClock.nowEpochMs(),
      source,
      message,
    });
    if (this.recentErrors.length > 30) this.recentErrors.shift();
  }

  getSnapshot(nowEpochMs = sharedClock.nowEpochMs()): TelemetrySnapshot {
    const renderExpired =
      this.lastRenderSampleEpochMs === null ||
      nowEpochMs - this.lastRenderSampleEpochMs > this.metricTtlMs;

    const physicsExpired =
      this.lastPhysicsSampleEpochMs === null ||
      nowEpochMs - this.lastPhysicsSampleEpochMs > this.metricTtlMs;

    const inferenceExpired =
      this.lastInferenceSampleEpochMs === null ||
      nowEpochMs - this.lastInferenceSampleEpochMs > this.metricTtlMs;

    const avgFrameTime = renderExpired ? null : this.renderFrameTime.average();
    const avgInfInterval = inferenceExpired ? null : this.inferenceInterval.average();

    const activeSensors = (Object.entries(this.sensorStates) as [SensorModality, SensorLifecycleState][])
      .filter(([, st]) => st === 'active' || st === 'producing')
      .map(([mod]) => mod);

    return {
      timestampEpochMs: nowEpochMs,
      telemetrySource: inferenceExpired ? 'none' : this.telemetrySource,
      renderFps: avgFrameTime && avgFrameTime > 0 ? 1000 / avgFrameTime : null,
      frameTimeMs: avgFrameTime,
      physicsStepTimeMs: physicsExpired ? null : this.physicsStepTime.average(),
      inferenceFps: avgInfInterval && avgInfInterval > 0 ? 1000 / avgInfInterval : null,
      inferenceTimeMs: inferenceExpired ? null : this.inferenceTime.average(),
      internalProcessingLatencyMs: inferenceExpired
        ? null
        : this.internalProcessingLatency.average(),
      browserFrameToInteractionLatencyMs: inferenceExpired
        ? null
        : this.browserToInteractionLatency.average(),
      isInferenceStreamStale: inferenceExpired,
      funnel: {
        captured: this.framesCaptured,
        submitted: this.framesSubmitted,
        droppedByScheduler: this.framesDroppedByScheduler,
        processed: this.framesProcessed,
        rejectedStaleOrOutOfOrder: this.resultsRejectedStale,
        valid: this.resultsValid,
      },
      requestedSensors: [...this.requestedSensors],
      sensorStates: { ...this.sensorStates },
      activeSensors,
      handsDetected: inferenceExpired ? 0 : this.handsDetected,
      landmarksCount: inferenceExpired ? 0 : this.landmarksCount,
      activeGestures: inferenceExpired ? [] : this.activeGestures,
      activeObjectsCount: this.activeObjectsCount,
      activeParticlesCount: this.activeParticlesCount,
      workerState: this.workerState,
      delegateUsed: this.delegateUsed,
      geminiStatus: this.geminiStatus,
      recentErrors: [...this.recentErrors],
    };
  }

  reset(): void {
    this.renderFrameTime.reset();
    this.physicsStepTime.reset();
    this.inferenceInterval.reset();
    this.inferenceTime.reset();
    this.internalProcessingLatency.reset();
    this.browserToInteractionLatency.reset();
    this.lastRenderSampleEpochMs = null;
    this.lastPhysicsSampleEpochMs = null;
    this.lastInferenceSampleEpochMs = null;
    this.telemetrySource = 'none';
    this.framesCaptured = 0;
    this.framesSubmitted = 0;
    this.framesDroppedByScheduler = 0;
    this.framesProcessed = 0;
    this.resultsRejectedStale = 0;
    this.resultsValid = 0;
    this.handsDetected = 0;
    this.landmarksCount = 0;
    this.recentErrors.length = 0;
  }
}

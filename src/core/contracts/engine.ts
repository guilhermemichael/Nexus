import type {
  Handedness,
  NexusFrame,
  SensorLifecycleState,
  SensorModality,
} from './frame';
import type { Vec3 } from './coordinates';

export type PerformancePresetId = 'eco' | 'balanced' | 'performance' | 'ultra' | 'custom';

export interface PerformanceProfile {
  readonly id: PerformancePresetId;
  readonly label: string;
  readonly targetRenderFps: number;
  readonly targetInferenceFps: number;
  readonly captureWidth: number;
  readonly captureHeight: number;
  readonly maxParticles: number;
  readonly shadowsEnabled: boolean;
  readonly pixelRatioCap: number;
  readonly postProcessingEnabled: boolean;
  readonly maxHands: 1 | 2;
  readonly adaptiveQualityEnabled: boolean;
}

export type PermissionStatusState = 'unknown' | 'prompt' | 'granted' | 'denied' | 'revoked' | 'error';
export type StreamPhase = 'idle' | 'initializing' | 'active' | 'stopping';

export interface BrowserCapabilities {
  readonly hasMediaDevices: boolean;
  readonly hasWebWorker: boolean;
  readonly hasOffscreenCanvas: boolean;
  readonly hasMediaStreamTrackProcessor: boolean;
  readonly hasRequestVideoFrameCallback: boolean;
  readonly hasWebGL2: boolean;
  readonly hasWebGPU: boolean;
  readonly hasSpeechRecognition: boolean;
  readonly hardwareConcurrency: number;
}

export interface VideoDeviceInfo {
  readonly deviceId: string;
  readonly label: string;
}

export interface SensorStatusSnapshot {
  readonly cameraPermission: PermissionStatusState;
  readonly microphonePermission: PermissionStatusState;
  readonly cameraPhase: StreamPhase;
  readonly microphonePhase: StreamPhase;
  readonly cameraActive: boolean;
  readonly microphoneActive: boolean;
  readonly activeDeviceId: string | null;
  readonly resolution: { width: number; height: number } | null;
  readonly actualStreamFps: number | null;
  readonly lastError: string | null;
}

export interface SensorProvider {
  readonly id: string;
  readonly modality: SensorModality;
  initialize(): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
  getLifecycleState(): SensorLifecycleState;
}

export interface SensorManager {
  readonly capabilities: BrowserCapabilities;
  getStatus(): SensorStatusSnapshot;
  listVideoDevices(): Promise<readonly VideoDeviceInfo[]>;
  startCamera(options?: {
    deviceId?: string;
    width?: number;
    height?: number;
    frameRate?: number;
  }): Promise<MediaStream | null>;
  stopCamera(): void;
  startMicrophone(): Promise<MediaStream | null>;
  stopMicrophone(): void;
  getActiveVideoStream(): MediaStream | null;
  getActiveAudioStream(): MediaStream | null;
  registerProvider(provider: SensorProvider): void;
  unregisterProvider(id: string): void;
  disposeAll(): Promise<void>;
}

export type WorkerLifecycleState = 'idle' | 'loading-model' | 'ready' | 'processing' | 'error' | 'terminated';

export interface RawHandDetection {
  readonly handedness: Handedness;
  /** Score específico do classificador de lateralidade retornado pelo modelo. */
  readonly handednessScore: number;
  /** 21 * 3 floats em camera-raw-normalized [0..1] */
  readonly landmarks: Float32Array;
  /** 21 * 3 floats em hand-world-estimated-meters, ou null */
  readonly worldLandmarks: Float32Array | null;
}

export interface RawPerceptionResult {
  readonly frameId: number;
  readonly sourceImageWidth: number;
  readonly sourceImageHeight: number;
  readonly browserFrameAcquiredEpochMs: number;
  readonly inferenceStartEpochMs: number;
  readonly inferenceEndEpochMs: number;
  readonly hands: readonly RawHandDetection[];
}

export type VisionWorkerInboundMessage =
  | {
      readonly type: 'INIT';
      readonly wasmBaseUrl: string;
      readonly handModelUrl: string;
      readonly numHands: 1 | 2;
      readonly delegate: 'GPU' | 'CPU';
    }
  | {
      readonly type: 'PROCESS_FRAME';
      readonly frameId: number;
      readonly sourceImageWidth: number;
      readonly sourceImageHeight: number;
      readonly browserFrameAcquiredEpochMs: number;
      readonly bitmap: ImageBitmap;
    }
  | {
      readonly type: 'UPDATE_CONFIG';
      readonly numHands?: 1 | 2;
    }
  | { readonly type: 'DISPOSE' };

export type VisionWorkerOutboundMessage =
  | {
      readonly type: 'STATUS';
      readonly state: WorkerLifecycleState;
      readonly detail?: string;
      readonly delegateUsed?: 'GPU' | 'CPU';
    }
  | { readonly type: 'RESULT'; readonly payload: RawPerceptionResult }
  | { readonly type: 'ERROR'; readonly message: string; readonly recoverable: boolean };

export interface VisionWorker {
  readonly state: WorkerLifecycleState;
  readonly delegateUsed: 'GPU' | 'CPU' | null;
  isBusy(): boolean;
  initialize(config: {
    wasmBaseUrl: string;
    handModelUrl: string;
    numHands: 1 | 2;
    delegate: 'GPU' | 'CPU';
  }): Promise<void>;
  submitFrame(
    bitmap: ImageBitmap,
    meta: { frameId: number; width: number; height: number; browserFrameAcquiredEpochMs: number }
  ): boolean;
  onResult(listener: (result: RawPerceptionResult) => void): () => void;
  onStatus(listener: (state: WorkerLifecycleState, detail?: string) => void): () => void;
  onError(listener: (error: { message: string; recoverable: boolean }) => void): () => void;
  dispose(): void;
}

export interface SensorFusionConfig {
  readonly minCutoff: number;
  readonly beta: number;
  readonly dCutoff: number;
  readonly maxOcclusionGraceMs: number;
  readonly staleThresholdMs: number;
  readonly mirrorHorizontal: boolean;
  readonly referencePalmScale: number;
  readonly trackAssociationMaxDist: number;
}

export interface SensorFusionEngine {
  getConfig(): SensorFusionConfig;
  updateConfig(partial: Partial<SensorFusionConfig>): void;
  ingest(raw: RawPerceptionResult, isTestPlayback?: boolean): {
    readonly accepted: boolean;
    readonly reason?: 'duplicate' | 'out-of-order' | 'invalid-timestamp';
    readonly frame: NexusFrame | null;
  };
  getLatestFrame(): NexusFrame | null;
  reset(): void;
}

export type GestureType =
  | 'PINCH'
  | 'OPEN_PALM'
  | 'POINT'
  | 'GRAB'
  | 'RELEASE'
  | 'SWIPE'
  | 'TWO_HAND_SCALE'
  | 'TWO_HAND_ROTATE';

export type GestureFsmState = 'IDLE' | 'CANDIDATE' | 'ACTIVE' | 'COOLDOWN';
export type GestureEventPhase = 'START' | 'UPDATE' | 'END' | 'CANCEL';

export interface GestureConfig {
  readonly enabled: boolean;
  readonly activationThreshold: number;
  readonly deactivationThreshold: number;
  readonly minActivationMs: number;
  readonly cooldownMs: number;
  readonly priority: number;
  readonly sensitivity: number;
}

export type GestureConfigMap = Record<GestureType, GestureConfig>;

export interface GestureStateSnapshot {
  readonly type: GestureType;
  readonly hand: Handedness | 'both';
  readonly trackId: string | null;
  readonly fsmState: GestureFsmState;
  readonly score: number;
  readonly stateEnteredEpochMs: number;
  readonly activeDurationMs: number;
  readonly value?: number;
  readonly vector?: Vec3;
}

export interface GestureEventPayload {
  readonly type: GestureType;
  readonly phase: GestureEventPhase;
  readonly hand: Handedness | 'both';
  readonly trackId: string | null;
  readonly timestampEpochMs: number;
  readonly score: number;
  readonly position: Vec3 | null;
  readonly value?: number;
  readonly vector?: Vec3;
  readonly reason?:
    | 'completed'
    | 'tracking-lost'
    | 'watchdog-timeout'
    | 'preempted'
    | 'disabled'
    | 'module-switch';
}

export interface GestureStateMachine {
  readonly type: GestureType;
  readonly hand: Handedness | 'both';
  getState(): GestureStateSnapshot;
  update(
    signalValue: number,
    options: {
      isSignalValid: boolean;
      canInitiate: boolean;
      nowEpochMs: number;
      config: GestureConfig;
      trackId: string | null;
      position?: Vec3 | null;
      value?: number;
      vector?: Vec3;
    }
  ): GestureEventPayload | null;
  cancel(
    nowEpochMs: number,
    reason: NonNullable<GestureEventPayload['reason']>
  ): GestureEventPayload | null;
  reset(): void;
}

export interface GestureRecognizer {
  getConfigs(): GestureConfigMap;
  updateConfig(type: GestureType, partial: Partial<GestureConfig>): void;
  evaluate(frame: NexusFrame): {
    readonly events: readonly GestureEventPayload[];
    readonly snapshots: readonly GestureStateSnapshot[];
  };
  cancelAll(
    nowEpochMs: number,
    reason: NonNullable<GestureEventPayload['reason']>
  ): readonly GestureEventPayload[];
  reset(): void;
}

export interface InteractionEngine {
  readonly recognizer: GestureRecognizer;
  processFrame(frame: NexusFrame): readonly GestureEventPayload[];
  checkWatchdog(nowEpochMs: number): readonly GestureEventPayload[];
  cancelAll(
    nowEpochMs: number,
    reason: NonNullable<GestureEventPayload['reason']>
  ): readonly GestureEventPayload[];
  getGestureSnapshots(): readonly GestureStateSnapshot[];
  reset(): void;
}

export type ActionParamType = 'string' | 'number' | 'boolean' | 'enum' | 'color' | 'objectId';

export interface ActionParamSchema {
  readonly type: ActionParamType;
  readonly description: string;
  readonly required?: boolean;
  readonly min?: number;
  readonly max?: number;
  readonly maxLength?: number;
  readonly enumValues?: readonly string[];
}

export interface ActionDefinition<TArgs extends Record<string, unknown> = Record<string, unknown>> {
  readonly name: string;
  readonly moduleId?: string;
  readonly description: string;
  readonly timeoutMs?: number;
  readonly parameters: Readonly<Record<string, ActionParamSchema>>;
  readonly execute: (args: TArgs) => Promise<ActionExecutionResult> | ActionExecutionResult;
}

export interface ActionExecutionResult {
  readonly ok: boolean;
  readonly message: string;
  readonly data?: Record<string, unknown>;
}

export interface ActionAuditEntry {
  readonly id: string;
  readonly timestampEpochMs: number;
  readonly source: 'ai-director' | 'user-ui' | 'gesture' | 'system';
  readonly actionName: string;
  readonly moduleId: string | null;
  readonly args: Record<string, unknown>;
  readonly result: ActionExecutionResult;
}

export interface ActionRegistry {
  register<TArgs extends Record<string, unknown>>(definition: ActionDefinition<TArgs>): void;
  unregister(name: string): void;
  unregisterByModule(moduleId: string): void;
  listDefinitions(activeModuleId?: string | null): readonly Omit<ActionDefinition, 'execute'>[];
  validateArgs(
    name: string,
    rawArgs: unknown
  ): { valid: boolean; errors: string[]; sanitized: Record<string, unknown> };
  execute(
    name: string,
    rawArgs: unknown,
    source: ActionAuditEntry['source'],
    context?: { activeModuleId?: string | null }
  ): Promise<ActionExecutionResult>;
  getAuditLog(): readonly ActionAuditEntry[];
}

export type IntelligenceAvailability = 'unconfigured' | 'ready' | 'busy' | 'error' | 'offline';

export interface SpatialSceneContext {
  readonly activeModuleId: string;
  readonly selectedObjectId: string | null;
  readonly selectedObjectSummary: Record<string, unknown> | null;
  readonly sceneObjects: readonly { id: string; name: string; type: string; material: string; color: string }[];
  readonly gravity: Vec3;
  readonly activeGestures: readonly string[];
}

export interface IntelligenceResponse {
  readonly ok: boolean;
  readonly text: string;
  readonly executedActions: readonly ActionAuditEntry[];
  readonly error?: string;
}

export interface IntelligenceProvider {
  readonly id: string;
  getAvailability(): IntelligenceAvailability;
  interpretAndExecute(prompt: string, context: SpatialSceneContext): Promise<IntelligenceResponse>;
}

export interface FrameFunnelMetrics {
  readonly captured: number;
  readonly submitted: number;
  readonly droppedByScheduler: number;
  readonly processed: number;
  readonly rejectedStaleOrOutOfOrder: number;
  readonly valid: number;
}

export type TelemetrySource = 'live-webcam' | 'test-playback' | 'none';

export interface TelemetrySnapshot {
  readonly timestampEpochMs: number;
  readonly telemetrySource: TelemetrySource;
  readonly renderFps: number | null;
  readonly frameTimeMs: number | null;
  readonly physicsStepTimeMs: number | null;
  readonly inferenceFps: number | null;
  readonly inferenceTimeMs: number | null;
  readonly internalProcessingLatencyMs: number | null;
  readonly browserFrameToInteractionLatencyMs: number | null;
  readonly isInferenceStreamStale: boolean;
  readonly funnel: FrameFunnelMetrics;
  readonly requestedSensors: readonly SensorModality[];
  readonly sensorStates: Readonly<Record<SensorModality, SensorLifecycleState>>;
  readonly activeSensors: readonly SensorModality[];
  readonly handsDetected: number;
  readonly landmarksCount: number;
  readonly activeGestures: readonly string[];
  readonly activeObjectsCount: number | null;
  readonly activeParticlesCount: number | null;
  readonly workerState: WorkerLifecycleState;
  readonly delegateUsed: 'GPU' | 'CPU' | null;
  readonly geminiStatus: IntelligenceAvailability;
  readonly recentErrors: readonly { timestampEpochMs: number; source: string; message: string }[];
}

export interface TelemetryEngine {
  recordRenderTick(frameTimeMs: number, nowEpochMs?: number): void;
  recordPhysicsStep(stepTimeMs: number, nowEpochMs?: number): void;
  setTelemetrySource(source: TelemetrySource): void;
  recordFrameCaptured(): void;
  recordFrameSubmitted(): void;
  recordFrameDroppedByScheduler(): void;
  recordResultRejected(): void;
  recordInferenceSample(params: {
    inferenceTimeMs: number;
    internalProcessingLatencyMs: number;
    browserFrameToInteractionLatencyMs: number;
    handsDetected: number;
    landmarksCount: number;
    nowEpochMs?: number;
  }): void;
  setRequestedSensors(sensors: readonly SensorModality[]): void;
  setSensorState(modality: SensorModality, state: SensorLifecycleState): void;
  updateRuntimeStatus(partial: {
    activeGestures?: readonly string[];
    activeObjectsCount?: number | null;
    activeParticlesCount?: number | null;
    workerState?: WorkerLifecycleState;
    delegateUsed?: 'GPU' | 'CPU' | null;
    geminiStatus?: IntelligenceAvailability;
  }): void;
  recordError(source: string, message: string): void;
  getSnapshot(nowEpochMs?: number): TelemetrySnapshot;
  reset(): void;
}

export interface ExperiencePlugin {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly status: 'implemented' | 'planned';
  readonly requiredSensors: readonly SensorModality[];
  onActivate?(core: NexusCore): void | Promise<void>;
  onDeactivate?(core: NexusCore): void | Promise<void>;
  onFrame?(frame: NexusFrame): void;
}

export interface RecordedSession {
  readonly id: string;
  readonly createdAtIso: string;
  readonly durationMs: number;
  readonly frameCount: number;
  readonly frames: readonly NexusFrame[];
}

export interface SessionRecorder {
  isRecording(): boolean;
  startRecording(): void;
  stopRecording(): RecordedSession | null;
  captureFrame(frame: NexusFrame): void;
  getRecordedSessions(): readonly RecordedSession[];
  clearSessions(): void;
}

export interface NexusEventMap {
  'frame:updated': NexusFrame;
  'gesture:event': GestureEventPayload;
  'tracking:lost': { hand: Handedness; trackId: string; timestampEpochMs: number };
  'tracking:recovered': { hand: Handedness; trackId: string; timestampEpochMs: number };
  'sensor:status': SensorStatusSnapshot;
  'performance:profile-changed': PerformanceProfile;
  'action:executed': ActionAuditEntry;
  'system:error': { source: string; message: string; timestampEpochMs: number };
  'module:changed': { previousId: string | null; activeId: string | null };
}

export type NexusEventType = keyof NexusEventMap;

export interface NexusEventLogItem<K extends NexusEventType = NexusEventType> {
  readonly id: number;
  readonly type: K;
  readonly timestampEpochMs: number;
  readonly payload: NexusEventMap[K];
}

export interface NexusEventBus {
  on<K extends NexusEventType>(type: K, listener: (payload: NexusEventMap[K]) => void): () => void;
  emit<K extends NexusEventType>(type: K, payload: NexusEventMap[K]): void;
  getRecentEvents(limit?: number): readonly NexusEventLogItem[];
  clearHistory(): void;
  removeAllListeners(): void;
}

export type CoreLifecycleState = 'idle' | 'activating' | 'active' | 'deactivating' | 'disposed';

export interface NexusCore {
  readonly events: NexusEventBus;
  readonly sensors: SensorManager;
  readonly telemetry: TelemetryEngine;
  readonly actions: ActionRegistry;
  getLifecycleState(): CoreLifecycleState;
  getPerformanceProfile(): PerformanceProfile;
  setPerformancePreset(presetId: PerformancePresetId): void;
  updateCustomPerformance(partial: Partial<PerformanceProfile>): void;
  registerPlugin(plugin: ExperiencePlugin): void;
  listPlugins(): readonly ExperiencePlugin[];
  activatePlugin(pluginId: string): Promise<void>;
  deactivateActivePlugin(): Promise<void>;
  getActivePluginId(): string | null;
  attachFusionEngine(fusion: SensorFusionEngine): void;
  attachInteractionEngine(interaction: InteractionEngine): void;
  ingestRawPerception(raw: RawPerceptionResult, isTestPlayback?: boolean): NexusFrame | null;
  tickWatchdog(nowEpochMs?: number): void;
  dispose(): Promise<void>;
}

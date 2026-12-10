import type {
  RawPerceptionResult,
  VisionWorker as IVisionWorker,
  VisionWorkerInboundMessage,
  VisionWorkerOutboundMessage,
  WorkerLifecycleState,
} from '../contracts';
import { sharedClock } from '../time/Clock';

/** Mantida em paridade estrita com package.json ("@mediapipe/tasks-vision"). Validar via npm run check:wasm. */
export const MEDIAPIPE_TASKS_VISION_VERSION = '0.10.18';

/** Assets versionados na mesma origem (public/mediapipe/<versão>/) para cache imutável seguro em localhost e Vercel HTTPS. */
export const DEFAULT_MEDIAPIPE_WASM_URL = `/mediapipe/${MEDIAPIPE_TASKS_VISION_VERSION}/wasm`;
export const DEFAULT_HAND_MODEL_URL = `/mediapipe/${MEDIAPIPE_TASKS_VISION_VERSION}/models/hand_landmarker.task`;

export interface WorkerDiagnosticsSnapshot {
  readonly state: WorkerLifecycleState;
  readonly generation: number;
  readonly runtimeVersion: string;
  readonly wasmUrl: string | null;
  readonly modelUrl: string | null;
  readonly delegateRequested: 'GPU' | 'CPU' | null;
  readonly delegateUsed: 'GPU' | 'CPU' | null;
  readonly framesReceived: number;
  readonly framesProcessed: number;
  readonly framesDropped: number;
  readonly lastInferenceEpochMs: number | null;
  readonly lastStatusDetail: string | null;
  readonly lastError: string | null;
  readonly lastErrorEpochMs: number | null;
}

function resolveAssetUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return new URL(url, window.location.origin).href;
  }
  return url;
}

export class VisionWorkerClient implements IVisionWorker {
  private worker: Worker | null = null;
  private _state: WorkerLifecycleState = 'idle';
  private _delegateRequested: 'GPU' | 'CPU' | null = null;
  private _delegateUsed: 'GPU' | 'CPU' | null = null;
  private _generation = 0;
  private inFlight = false;

  private wasmUrl: string | null = null;
  private modelUrl: string | null = null;
  private framesReceived = 0;
  private framesProcessed = 0;
  private framesDropped = 0;
  private lastInferenceEpochMs: number | null = null;
  private lastStatusDetail: string | null = null;
  private lastError: string | null = null;
  private lastErrorEpochMs: number | null = null;

  private readonly resultListeners = new Set<(result: RawPerceptionResult) => void>();
  private readonly statusListeners = new Set<(state: WorkerLifecycleState, detail?: string) => void>();
  private readonly errorListeners = new Set<(error: { message: string; recoverable: boolean }) => void>();

  constructor(private readonly initTimeoutMs = 20000) {}

  get state(): WorkerLifecycleState {
    return this._state;
  }

  get delegateUsed(): 'GPU' | 'CPU' | null {
    return this._delegateUsed;
  }

  isBusy(): boolean {
    return this.inFlight || this._state !== 'ready';
  }

  getDiagnostics(): WorkerDiagnosticsSnapshot {
    return {
      state: this._state,
      generation: this._generation,
      runtimeVersion: MEDIAPIPE_TASKS_VISION_VERSION,
      wasmUrl: this.wasmUrl,
      modelUrl: this.modelUrl,
      delegateRequested: this._delegateRequested,
      delegateUsed: this._delegateUsed,
      framesReceived: this.framesReceived,
      framesProcessed: this.framesProcessed,
      framesDropped: this.framesDropped,
      lastInferenceEpochMs: this.lastInferenceEpochMs,
      lastStatusDetail: this.lastStatusDetail,
      lastError: this.lastError,
      lastErrorEpochMs: this.lastErrorEpochMs,
    };
  }

  async initialize(config: {
    wasmBaseUrl: string;
    handModelUrl: string;
    numHands: 1 | 2;
    delegate: 'GPU' | 'CPU';
  }): Promise<void> {
    this.dispose();

    const myGen = ++this._generation;
    const resolvedWasmUrl = resolveAssetUrl(config.wasmBaseUrl);
    const resolvedModelUrl = resolveAssetUrl(config.handModelUrl);

    this.wasmUrl = resolvedWasmUrl;
    this.modelUrl = resolvedModelUrl;
    this._delegateRequested = config.delegate;
    this._delegateUsed = null;
    this.lastError = null;
    this.lastErrorEpochMs = null;
    this.framesReceived = 0;
    this.framesProcessed = 0;
    this.framesDropped = 0;
    this.inFlight = false;

    this.worker = new Worker(new URL('./handTracking.worker.ts', import.meta.url), {
      type: 'module',
    });
    this._state = 'loading-model';
    this.lastStatusDetail = 'Inicializando VisionWorker...';
    this.statusListeners.forEach((l) => l(this._state, this.lastStatusDetail ?? undefined));

    return new Promise<void>((resolve, reject) => {
      if (!this.worker) {
        reject(new Error('Falha ao instanciar VisionWorker.'));
        return;
      }

      let settled = false;
      const timer = setTimeout(() => {
        if (settled || myGen !== this._generation) return;
        settled = true;
        this._state = 'error';
        const message = `Timeout (${this.initTimeoutMs}ms) ao inicializar MediaPipe HandLandmarker.`;
        this.lastError = message;
        this.lastErrorEpochMs = sharedClock.nowEpochMs();
        this.lastStatusDetail = message;
        this.errorListeners.forEach((l) => l({ message, recoverable: true }));
        this.statusListeners.forEach((l) => l('error', message));
        reject(new Error(message));
      }, this.initTimeoutMs);

      const finishOk = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };

      const finishErr = (message: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(message));
      };

      this.worker.onmessage = (event: MessageEvent<VisionWorkerOutboundMessage>) => {
        if (myGen !== this._generation) return;
        const msg = event.data;

        if (msg.type === 'STATUS') {
          this._state = msg.state;
          if (msg.delegateUsed) this._delegateUsed = msg.delegateUsed;
          if (msg.detail) this.lastStatusDetail = msg.detail;
          this.statusListeners.forEach((l) => l(msg.state, msg.detail));
          if (msg.state === 'ready') {
            finishOk();
          } else if (msg.state === 'error') {
            const detail = msg.detail ?? this.lastError ?? 'Worker entrou em estado de erro durante INIT.';
            this.lastError = detail;
            this.lastErrorEpochMs = sharedClock.nowEpochMs();
            finishErr(detail);
          }
        } else if (msg.type === 'RESULT') {
          this.inFlight = false;
          this.framesProcessed++;
          this.lastInferenceEpochMs = msg.payload.inferenceEndEpochMs;
          this.resultListeners.forEach((l) => l(msg.payload));
        } else if (msg.type === 'ERROR') {
          this.inFlight = false;
          this.lastError = msg.message;
          this.lastErrorEpochMs = sharedClock.nowEpochMs();
          this.errorListeners.forEach((l) => l({ message: msg.message, recoverable: msg.recoverable }));
          if (!settled) {
            this._state = 'error';
            finishErr(msg.message);
          }
        }
      };

      this.worker.onerror = (ev) => {
        if (myGen !== this._generation) return;
        this.inFlight = false;
        this._state = 'error';
        const message = ev.message || 'Erro fatal no VisionWorker (script/CORS/syntax).';
        this.lastError = message;
        this.lastErrorEpochMs = sharedClock.nowEpochMs();
        this.lastStatusDetail = message;
        this.errorListeners.forEach((l) => l({ message, recoverable: false }));
        this.statusListeners.forEach((l) => l('error', message));
        finishErr(message);
      };

      this.worker.onmessageerror = () => {
        if (myGen !== this._generation) return;
        this.inFlight = false;
        const message = 'Erro de desserialização na mensagem do VisionWorker.';
        this.lastError = message;
        this.lastErrorEpochMs = sharedClock.nowEpochMs();
        this.errorListeners.forEach((l) => l({ message, recoverable: true }));
      };

      const initMsg: VisionWorkerInboundMessage = {
        type: 'INIT',
        wasmBaseUrl: resolvedWasmUrl,
        handModelUrl: resolvedModelUrl,
        numHands: config.numHands,
        delegate: config.delegate,
      };
      this.worker.postMessage(initMsg);
    });
  }

  submitFrame(
    bitmap: ImageBitmap,
    meta: { frameId: number; width: number; height: number; browserFrameAcquiredEpochMs: number }
  ): boolean {
    if (!this.worker || this.inFlight || this._state !== 'ready') {
      this.framesDropped++;
      bitmap.close();
      return false;
    }

    this.framesReceived++;
    this.inFlight = true;
    const msg: VisionWorkerInboundMessage = {
      type: 'PROCESS_FRAME',
      frameId: meta.frameId,
      sourceImageWidth: meta.width,
      sourceImageHeight: meta.height,
      browserFrameAcquiredEpochMs: meta.browserFrameAcquiredEpochMs,
      bitmap,
    };

    try {
      this.worker.postMessage(msg, [bitmap]);
      return true;
    } catch {
      this.inFlight = false;
      this.framesDropped++;
      bitmap.close();
      return false;
    }
  }

  onResult(listener: (result: RawPerceptionResult) => void): () => void {
    this.resultListeners.add(listener);
    return () => this.resultListeners.delete(listener);
  }

  onStatus(listener: (state: WorkerLifecycleState, detail?: string) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  onError(listener: (error: { message: string; recoverable: boolean }) => void): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  dispose(): void {
    this._generation++;
    if (this.worker) {
      try {
        this.worker.postMessage({ type: 'DISPOSE' } satisfies VisionWorkerInboundMessage);
      } catch {
        // ignora
      }
      this.worker.terminate();
      this.worker = null;
    }
    this.inFlight = false;
    this._state = 'terminated';
    this._delegateUsed = null;
  }
}

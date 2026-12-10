import type {
  RawPerceptionResult,
  VisionWorker as IVisionWorker,
  VisionWorkerInboundMessage,
  VisionWorkerOutboundMessage,
  WorkerLifecycleState,
} from '../contracts';

/** Mantida em paridade estrita com package.json ("@mediapipe/tasks-vision"). Validar via npm run check:wasm. */
export const MEDIAPIPE_TASKS_VISION_VERSION = '0.10.18';

export const DEFAULT_MEDIAPIPE_WASM_URL =
  `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_TASKS_VISION_VERSION}/wasm`;

export const DEFAULT_HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export class VisionWorkerClient implements IVisionWorker {
  private worker: Worker | null = null;
  private _state: WorkerLifecycleState = 'idle';
  private _delegateUsed: 'GPU' | 'CPU' | null = null;
  private inFlight = false;

  private readonly resultListeners = new Set<(result: RawPerceptionResult) => void>();
  private readonly statusListeners = new Set<(state: WorkerLifecycleState, detail?: string) => void>();
  private readonly errorListeners = new Set<(error: { message: string; recoverable: boolean }) => void>();

  get state(): WorkerLifecycleState {
    return this._state;
  }

  get delegateUsed(): 'GPU' | 'CPU' | null {
    return this._delegateUsed;
  }

  isBusy(): boolean {
    return this.inFlight || this._state !== 'ready';
  }

  async initialize(config: {
    wasmBaseUrl: string;
    handModelUrl: string;
    numHands: 1 | 2;
    delegate: 'GPU' | 'CPU';
  }): Promise<void> {
    this.dispose();

    this.worker = new Worker(new URL('./handTracking.worker.ts', import.meta.url), {
      type: 'module',
    });
    this._state = 'loading-model';
    this.inFlight = false;

    return new Promise<void>((resolve, reject) => {
      if (!this.worker) {
        reject(new Error('Falha ao instanciar VisionWorker.'));
        return;
      }

      let settled = false;

      this.worker.onmessage = (event: MessageEvent<VisionWorkerOutboundMessage>) => {
        const msg = event.data;
        if (msg.type === 'STATUS') {
          this._state = msg.state;
          if (msg.delegateUsed) this._delegateUsed = msg.delegateUsed;
          this.statusListeners.forEach((l) => l(msg.state, msg.detail));
          if (!settled && msg.state === 'ready') {
            settled = true;
            resolve();
          } else if (!settled && msg.state === 'error') {
            settled = true;
            reject(new Error(msg.detail ?? 'Worker entrou em estado de erro durante INIT.'));
          }
        } else if (msg.type === 'RESULT') {
          this.inFlight = false;
          this.resultListeners.forEach((l) => l(msg.payload));
        } else if (msg.type === 'ERROR') {
          this.inFlight = false;
          this.errorListeners.forEach((l) => l({ message: msg.message, recoverable: msg.recoverable }));
          if (!settled) {
            settled = true;
            reject(new Error(msg.message));
          }
        }
      };

      this.worker.onerror = (ev) => {
        this.inFlight = false;
        this._state = 'error';
        const message = ev.message || 'Erro fatal no VisionWorker.';
        this.errorListeners.forEach((l) => l({ message, recoverable: false }));
        if (!settled) {
          settled = true;
          reject(new Error(message));
        }
      };

      const initMsg: VisionWorkerInboundMessage = {
        type: 'INIT',
        wasmBaseUrl: config.wasmBaseUrl,
        handModelUrl: config.handModelUrl,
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
      bitmap.close();
      return false;
    }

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

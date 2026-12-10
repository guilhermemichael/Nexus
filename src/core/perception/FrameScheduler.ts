import type { TelemetryEngine, VisionWorker } from '../contracts';
import { sharedClock } from '../time/Clock';

type VideoWithRVFC = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, metadata: unknown) => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

export class FrameScheduler {
  private running = false;
  private targetFps: number;
  private lastSubmitEpochMs = 0;
  private nextFrameId = 1;
  private rafHandle: number | null = null;
  private rvfcHandle: number | null = null;
  private videoEl: VideoWithRVFC | null = null;
  private creatingBitmap = false;

  constructor(
    private readonly worker: VisionWorker,
    private readonly telemetry: TelemetryEngine,
    targetFps = 24
  ) {
    this.targetFps = Math.max(5, targetFps);
  }

  setTargetFps(fps: number): void {
    if (Number.isFinite(fps) && fps >= 5) this.targetFps = fps;
  }

  start(video: HTMLVideoElement): void {
    this.stop();
    this.videoEl = video as VideoWithRVFC;
    this.running = true;
    this.lastSubmitEpochMs = 0;
    this.scheduleNext();
  }

  stop(): void {
    this.running = false;
    if (this.rafHandle !== null) {
      cancelAnimationFrame(this.rafHandle);
      this.rafHandle = null;
    }
    if (this.rvfcHandle !== null && this.videoEl?.cancelVideoFrameCallback) {
      this.videoEl.cancelVideoFrameCallback(this.rvfcHandle);
      this.rvfcHandle = null;
    }
    this.videoEl = null;
  }

  private scheduleNext(): void {
    if (!this.running || !this.videoEl) return;
    if (typeof this.videoEl.requestVideoFrameCallback === 'function') {
      this.rvfcHandle = this.videoEl.requestVideoFrameCallback(() => {
        this.rvfcHandle = null;
        void this.onVideoTick();
      });
    } else {
      this.rafHandle = requestAnimationFrame(() => {
        this.rafHandle = null;
        void this.onVideoTick();
      });
    }
  }

  private async onVideoTick(): Promise<void> {
    if (!this.running || !this.videoEl) return;

    const video = this.videoEl;
    if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      this.scheduleNext();
      return;
    }

    this.telemetry.recordFrameCaptured();
    const nowEpochMs = sharedClock.nowEpochMs();
    const minIntervalMs = 1000 / this.targetFps;

    if (this.creatingBitmap || this.worker.isBusy() || nowEpochMs - this.lastSubmitEpochMs < minIntervalMs) {
      this.telemetry.recordFrameDroppedByScheduler();
      this.scheduleNext();
      return;
    }

    this.creatingBitmap = true;
    try {
      const bitmap = await createImageBitmap(video);
      if (!this.running) {
        bitmap.close();
        return;
      }
      const submitted = this.worker.submitFrame(bitmap, {
        frameId: this.nextFrameId++,
        width: video.videoWidth,
        height: video.videoHeight,
        browserFrameAcquiredEpochMs: nowEpochMs,
      });
      if (submitted) {
        this.lastSubmitEpochMs = nowEpochMs;
        this.telemetry.recordFrameSubmitted();
      } else {
        this.telemetry.recordFrameDroppedByScheduler();
      }
    } catch {
      this.telemetry.recordFrameDroppedByScheduler();
    } finally {
      this.creatingBitmap = false;
      this.scheduleNext();
    }
  }
}

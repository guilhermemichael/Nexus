import type { Handedness, RawHandDetection, RawPerceptionResult } from '../contracts';
import { sharedClock } from '../time/Clock';

/** Gera 21 landmarks anatomicamente plausíveis em camera-raw-normalized [0..1]. */
export function buildSyntheticHandLandmarks(opts: {
  cx: number;
  cy: number;
  scale?: number;
  pinchAmount?: number;
  curlAll?: number;
  pointMode?: boolean;
}): Float32Array {
  const s = opts.scale ?? 0.14;
  const pinch = opts.pinchAmount ?? 0;
  const curl = opts.curlAll ?? 0;
  const arr = new Float32Array(21 * 3);

  const set = (i: number, x: number, y: number, z = 0) => {
    arr[i * 3] = x;
    arr[i * 3 + 1] = y;
    arr[i * 3 + 2] = z;
  };

  set(0, opts.cx, opts.cy + s * 0.9, 0);

  set(1, opts.cx - s * 0.35, opts.cy + s * 0.55);
  set(2, opts.cx - s * 0.52, opts.cy + s * 0.25);
  set(3, opts.cx - s * 0.55 + pinch * s * 0.25, opts.cy - s * 0.05);
  const thumbTipX = opts.cx - s * 0.5 + pinch * s * 0.36;
  const thumbTipY = opts.cy - s * 0.32 + pinch * s * 0.05;
  set(4, thumbTipX, thumbTipY, -0.02);

  const fingerBaseX = [-0.28, -0.08, 0.12, 0.3];
  const fingerLen = [0.95, 1.05, 0.96, 0.78];

  for (let f = 0; f < 4; f++) {
    const baseIdx = 5 + f * 4;
    const fx = opts.cx + fingerBaseX[f] * s;
    const mcpY = opts.cy + s * 0.05;
    const localCurl = opts.pointMode ? (f === 0 ? 0.0 : 0.95) : curl;
    const ext = (1 - localCurl * 0.78) * fingerLen[f] * s;

    set(baseIdx, fx, mcpY);
    set(baseIdx + 1, fx, mcpY - ext * 0.42);
    set(baseIdx + 2, fx, mcpY - ext * 0.75);

    if (f === 0 && pinch > 0.05) {
      set(
        baseIdx + 3,
        fx + (thumbTipX - fx) * pinch * 0.92,
        mcpY - ext + (thumbTipY - (mcpY - ext)) * pinch * 0.92,
        -0.02
      );
    } else {
      set(baseIdx + 3, fx, mcpY - ext);
    }
  }

  return arr;
}

export class TestPlaybackProvider {
  private timer: ReturnType<typeof setInterval> | null = null;
  private frameId = 1;
  private startEpochMs = 0;

  start(onFrame: (raw: RawPerceptionResult) => void, fps = 30): void {
    this.stop();
    this.startEpochMs = sharedClock.nowEpochMs();
    const intervalMs = Math.round(1000 / Math.max(5, fps));

    this.timer = setInterval(() => {
      const now = sharedClock.nowEpochMs();
      const elapsedSec = (now - this.startEpochMs) / 1000;
      const cycle = elapsedSec % 12;
      const hands: RawHandDetection[] = [];

      const pushHand = (handedness: Handedness, lm: Float32Array) => {
        hands.push({ handedness, handednessScore: 0.96, landmarks: lm, worldLandmarks: null });
      };

      if (cycle < 3.5) {
        const t = cycle / 3.5;
        pushHand(
          'right',
          buildSyntheticHandLandmarks({
            cx: 0.35 + t * 0.3,
            cy: 0.5 + Math.sin(t * Math.PI) * 0.12,
            pinchAmount: cycle > 0.4 && cycle < 3.1 ? 0.95 : 0.0,
          })
        );
      } else if (cycle < 7.0) {
        const t = (cycle - 3.5) / 3.5;
        const spread = 0.14 + Math.sin(t * Math.PI) * 0.14;
        const angle = (t - 0.5) * 0.7;
        const dx = Math.cos(angle) * spread;
        const dy = Math.sin(angle) * spread;
        pushHand('left', buildSyntheticHandLandmarks({ cx: 0.5 - dx, cy: 0.5 - dy, pinchAmount: 0.92 }));
        pushHand('right', buildSyntheticHandLandmarks({ cx: 0.5 + dx, cy: 0.5 + dy, pinchAmount: 0.92 }));
      } else if (cycle < 9.5) {
        const t = (cycle - 7.0) / 2.5;
        pushHand(
          'right',
          buildSyntheticHandLandmarks({
            cx: 0.5 + Math.cos(t * Math.PI * 2) * 0.18,
            cy: 0.5,
            curlAll: 0,
          })
        );
      }

      onFrame({
        frameId: this.frameId++,
        sourceImageWidth: 640,
        sourceImageHeight: 360,
        browserFrameAcquiredEpochMs: now - 4,
        inferenceStartEpochMs: now - 3,
        inferenceEndEpochMs: now,
        hands,
      });
    }, intervalMs);
  }

  isRunning(): boolean {
    return this.timer !== null;
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

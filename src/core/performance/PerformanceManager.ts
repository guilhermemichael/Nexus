import type { PerformancePresetId, PerformanceProfile } from '../contracts';
import { sharedClock } from '../time/Clock';

export const PERFORMANCE_PRESETS: Readonly<Record<Exclude<PerformancePresetId, 'custom'>, PerformanceProfile>> = {
  eco: {
    id: 'eco',
    label: 'Eco (CPU/iGPU Safe)',
    targetRenderFps: 30,
    targetInferenceFps: 15,
    captureWidth: 480,
    captureHeight: 270,
    maxParticles: 400,
    shadowsEnabled: false,
    pixelRatioCap: 1.0,
    postProcessingEnabled: false,
    maxHands: 2,
    adaptiveQualityEnabled: true,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced (Iris Xe Target)',
    targetRenderFps: 60,
    targetInferenceFps: 24,
    captureWidth: 640,
    captureHeight: 360,
    maxParticles: 900,
    shadowsEnabled: true,
    pixelRatioCap: 1.25,
    postProcessingEnabled: false,
    maxHands: 2,
    adaptiveQualityEnabled: true,
  },
  performance: {
    id: 'performance',
    label: 'Performance (Low Latency)',
    targetRenderFps: 60,
    targetInferenceFps: 30,
    captureWidth: 640,
    captureHeight: 360,
    maxParticles: 600,
    shadowsEnabled: false,
    pixelRatioCap: 1.0,
    postProcessingEnabled: false,
    maxHands: 2,
    adaptiveQualityEnabled: true,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra (Dedicated GPU)',
    targetRenderFps: 60,
    targetInferenceFps: 30,
    captureWidth: 960,
    captureHeight: 540,
    maxParticles: 2500,
    shadowsEnabled: true,
    pixelRatioCap: 2.0,
    postProcessingEnabled: true,
    maxHands: 2,
    adaptiveQualityEnabled: false,
  },
};

function sanitizeInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.round(Math.min(max, Math.max(min, value)));
}

function sanitizeFloat(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Number(Math.min(max, Math.max(min, value)).toFixed(2));
}

export class PerformanceManager {
  private baseline: PerformanceProfile;
  private current: PerformanceProfile;
  private consecutiveRenderOverload = 0;
  private consecutiveInferenceOverload = 0;
  private consecutiveHealthy = 0;
  private lastAdaptationEpochMs = 0;
  private readonly minAdaptationIntervalMs: number;

  constructor(
    initialPreset: Exclude<PerformancePresetId, 'custom'> = 'balanced',
    options?: { minAdaptationIntervalMs?: number }
  ) {
    this.baseline = { ...PERFORMANCE_PRESETS[initialPreset] };
    this.current = { ...this.baseline };
    this.minAdaptationIntervalMs = options?.minAdaptationIntervalMs ?? 3000;
  }

  getProfile(): PerformanceProfile {
    return { ...this.current };
  }

  setPreset(presetId: PerformancePresetId): PerformanceProfile {
    this.resetCounters();
    if (presetId === 'custom') {
      this.baseline = { ...this.current, id: 'custom' };
    } else {
      this.baseline = { ...PERFORMANCE_PRESETS[presetId] };
    }
    this.current = { ...this.baseline };
    return this.getProfile();
  }

  updateCustom(partial: Partial<PerformanceProfile>): PerformanceProfile {
    this.resetCounters();
    const next: PerformanceProfile = {
      ...this.current,
      id: 'custom',
      label: typeof partial.label === 'string' && partial.label.trim() ? partial.label.trim() : 'Custom',
      targetRenderFps: sanitizeInt(partial.targetRenderFps, this.current.targetRenderFps, 15, 120),
      targetInferenceFps: sanitizeInt(partial.targetInferenceFps, this.current.targetInferenceFps, 5, 60),
      captureWidth: sanitizeInt(partial.captureWidth, this.current.captureWidth, 160, 1920),
      captureHeight: sanitizeInt(partial.captureHeight, this.current.captureHeight, 120, 1080),
      maxParticles: sanitizeInt(partial.maxParticles, this.current.maxParticles, 50, 10000),
      pixelRatioCap: sanitizeFloat(partial.pixelRatioCap, this.current.pixelRatioCap, 0.5, 2.0),
      shadowsEnabled:
        typeof partial.shadowsEnabled === 'boolean' ? partial.shadowsEnabled : this.current.shadowsEnabled,
      postProcessingEnabled:
        typeof partial.postProcessingEnabled === 'boolean'
          ? partial.postProcessingEnabled
          : this.current.postProcessingEnabled,
      maxHands: partial.maxHands === 1 || partial.maxHands === 2 ? partial.maxHands : this.current.maxHands,
      adaptiveQualityEnabled:
        typeof partial.adaptiveQualityEnabled === 'boolean'
          ? partial.adaptiveQualityEnabled
          : this.current.adaptiveQualityEnabled,
    };
    this.baseline = { ...next };
    this.current = { ...next };
    return this.getProfile();
  }

  evaluateAdaptation(
    metrics: {
      renderFps: number | null;
      inferenceTimeMs: number | null;
      internalProcessingLatencyMs?: number | null;
    },
    nowEpochMs = sharedClock.nowEpochMs()
  ): PerformanceProfile | null {
    if (!this.current.adaptiveQualityEnabled) return null;
    if (
      this.lastAdaptationEpochMs > 0 &&
      nowEpochMs - this.lastAdaptationEpochMs < this.minAdaptationIntervalMs
    ) {
      return null;
    }

    const renderOverloaded =
      metrics.renderFps !== null &&
      Number.isFinite(metrics.renderFps) &&
      metrics.renderFps < this.current.targetRenderFps * 0.72;

    const inferenceBudgetMs = 1000 / this.current.targetInferenceFps;
    const inferenceOverloaded =
      metrics.inferenceTimeMs !== null &&
      Number.isFinite(metrics.inferenceTimeMs) &&
      metrics.inferenceTimeMs > inferenceBudgetMs * 0.9;

    this.consecutiveRenderOverload = renderOverloaded ? this.consecutiveRenderOverload + 1 : 0;
    this.consecutiveInferenceOverload = inferenceOverloaded ? this.consecutiveInferenceOverload + 1 : 0;

    const isHealthy =
      !renderOverloaded &&
      !inferenceOverloaded &&
      (metrics.renderFps === null || metrics.renderFps >= this.current.targetRenderFps * 0.92);

    this.consecutiveHealthy = isHealthy ? this.consecutiveHealthy + 1 : 0;

    let changed = false;
    let next = { ...this.current };

    if (this.consecutiveRenderOverload >= 3) {
      this.consecutiveRenderOverload = 0;
      const reducedParticles = Math.min(
        next.maxParticles,
        Math.max(50, Math.floor(next.maxParticles * 0.75))
      );
      const reducedPixelRatio = Math.min(
        next.pixelRatioCap,
        Number(Math.max(0.5, next.pixelRatioCap - 0.25).toFixed(2))
      );

      if (next.postProcessingEnabled || next.shadowsEnabled) {
        next = { ...next, postProcessingEnabled: false, shadowsEnabled: false };
        changed = true;
      } else if (reducedPixelRatio < next.pixelRatioCap) {
        next = { ...next, pixelRatioCap: reducedPixelRatio };
        changed = true;
      } else if (reducedParticles < next.maxParticles) {
        next = { ...next, maxParticles: reducedParticles };
        changed = true;
      }
    }

    if (this.consecutiveInferenceOverload >= 3) {
      this.consecutiveInferenceOverload = 0;
      const reducedInfFps = Math.min(
        next.targetInferenceFps,
        Math.max(5, Math.floor(next.targetInferenceFps * 0.8))
      );
      if (reducedInfFps < next.targetInferenceFps) {
        next = { ...next, targetInferenceFps: reducedInfFps };
        changed = true;
      }
    }

    if (!changed && this.consecutiveHealthy >= 6) {
      this.consecutiveHealthy = 0;
      if (next.targetInferenceFps < this.baseline.targetInferenceFps) {
        next = {
          ...next,
          targetInferenceFps: Math.min(this.baseline.targetInferenceFps, next.targetInferenceFps + 2),
        };
        changed = true;
      } else if (next.maxParticles < this.baseline.maxParticles) {
        next = {
          ...next,
          maxParticles: Math.min(this.baseline.maxParticles, Math.ceil(next.maxParticles * 1.15)),
        };
        changed = true;
      } else if (next.pixelRatioCap < this.baseline.pixelRatioCap) {
        next = {
          ...next,
          pixelRatioCap: Math.min(
            this.baseline.pixelRatioCap,
            Number((next.pixelRatioCap + 0.25).toFixed(2))
          ),
        };
        changed = true;
      }
    }

    if (!changed) return null;
    this.current = next;
    this.lastAdaptationEpochMs = nowEpochMs;
    return this.getProfile();
  }

  private resetCounters(): void {
    this.consecutiveRenderOverload = 0;
    this.consecutiveInferenceOverload = 0;
    this.consecutiveHealthy = 0;
    this.lastAdaptationEpochMs = 0;
  }
}

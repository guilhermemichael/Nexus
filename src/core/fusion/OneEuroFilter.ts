import type { Vec3 } from '../contracts';

class LowPassFilter {
  private initialized = false;
  private lastRaw = 0;
  private lastFiltered = 0;

  filter(value: number, alpha: number): number {
    if (!Number.isFinite(value)) return this.lastFiltered;
    const clampedAlpha = Math.min(1, Math.max(0.0001, alpha));
    if (!this.initialized) {
      this.initialized = true;
      this.lastRaw = value;
      this.lastFiltered = value;
      return value;
    }
    const result = clampedAlpha * value + (1 - clampedAlpha) * this.lastFiltered;
    this.lastRaw = value;
    this.lastFiltered = result;
    return result;
  }

  getLastRaw(): number {
    return this.lastRaw;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  reset(): void {
    this.initialized = false;
    this.lastRaw = 0;
    this.lastFiltered = 0;
  }
}

export class OneEuroFilter {
  private readonly xFilter = new LowPassFilter();
  private readonly dxFilter = new LowPassFilter();
  private lastTimestampSec: number | null = null;
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;
  private readonly maxGapSec: number;

  constructor(params?: { minCutoff?: number; beta?: number; dCutoff?: number; maxGapSec?: number }) {
    this.minCutoff = Math.max(0.01, params?.minCutoff ?? 1.4);
    this.beta = Math.max(0, params?.beta ?? 0.35);
    this.dCutoff = Math.max(0.01, params?.dCutoff ?? 1.0);
    this.maxGapSec = Math.max(0.05, params?.maxGapSec ?? 0.5);
  }

  setParams(params: { minCutoff?: number; beta?: number; dCutoff?: number }): void {
    if (typeof params.minCutoff === 'number' && Number.isFinite(params.minCutoff) && params.minCutoff > 0) {
      this.minCutoff = params.minCutoff;
    }
    if (typeof params.beta === 'number' && Number.isFinite(params.beta) && params.beta >= 0) {
      this.beta = params.beta;
    }
    if (typeof params.dCutoff === 'number' && Number.isFinite(params.dCutoff) && params.dCutoff > 0) {
      this.dCutoff = params.dCutoff;
    }
  }

  filter(value: number, timestampSec: number): number {
    if (!Number.isFinite(value) || !Number.isFinite(timestampSec)) {
      return this.xFilter.isInitialized() ? this.xFilter.filter(this.xFilter.getLastRaw(), 1) : 0;
    }

    if (this.lastTimestampSec !== null) {
      const dt = timestampSec - this.lastTimestampSec;
      if (dt <= 0) {
        return this.xFilter.filter(value, 1);
      }
      if (dt > this.maxGapSec) {
        this.reset();
      }
    }

    let freq = 30;
    if (this.lastTimestampSec !== null) {
      const dt = Math.max(1e-4, timestampSec - this.lastTimestampSec);
      freq = 1 / dt;
    }
    this.lastTimestampSec = timestampSec;

    const dValue = this.xFilter.isInitialized()
      ? (value - this.xFilter.getLastRaw()) * freq
      : 0;
    const edValue = this.dxFilter.filter(dValue, this.alpha(this.dCutoff, freq));
    const cutoff = this.minCutoff + this.beta * Math.abs(edValue);
    return this.xFilter.filter(value, this.alpha(cutoff, freq));
  }

  reset(): void {
    this.xFilter.reset();
    this.dxFilter.reset();
    this.lastTimestampSec = null;
  }

  private alpha(cutoff: number, freq: number): number {
    const te = 1 / Math.max(1e-4, freq);
    const tau = 1 / (2 * Math.PI * Math.max(1e-4, cutoff));
    return 1 / (1 + tau / te);
  }
}

export class OneEuroVec3Filter {
  private readonly fx: OneEuroFilter;
  private readonly fy: OneEuroFilter;
  private readonly fz: OneEuroFilter;

  constructor(params?: { minCutoff?: number; beta?: number; dCutoff?: number; maxGapSec?: number }) {
    this.fx = new OneEuroFilter(params);
    this.fy = new OneEuroFilter(params);
    this.fz = new OneEuroFilter(params);
  }

  setParams(params: { minCutoff?: number; beta?: number; dCutoff?: number }): void {
    this.fx.setParams(params);
    this.fy.setParams(params);
    this.fz.setParams(params);
  }

  filter(v: Vec3, timestampSec: number): Vec3 {
    return {
      x: this.fx.filter(v.x, timestampSec),
      y: this.fy.filter(v.y, timestampSec),
      z: this.fz.filter(v.z, timestampSec),
    };
  }

  reset(): void {
    this.fx.reset();
    this.fy.reset();
    this.fz.reset();
  }
}

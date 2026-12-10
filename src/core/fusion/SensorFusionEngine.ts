import {
  HAND_LANDMARK_COUNT,
  HAND_LANDMARK_STRIDE,
  aspectCorrectedDistance2D,
  displayNormalizedToInteractionXY,
  type FingerCurlMetrics,
  type Handedness,
  type HandState,
  type NexusFrame,
  type RawHandDetection,
  type RawPerceptionResult,
  type SensorFusionConfig,
  type SensorFusionEngine as ISensorFusionEngine,
  type TwoHandRelation,
  type Vec3,
} from '../contracts';
import { OneEuroFilter, OneEuroVec3Filter } from './OneEuroFilter';
import { sharedClock } from '../time/Clock';

const DEFAULT_FUSION_CONFIG: SensorFusionConfig = {
  minCutoff: 1.5,
  beta: 0.4,
  dCutoff: 1.0,
  maxOcclusionGraceMs: 140,
  staleThresholdMs: 500,
  mirrorHorizontal: true,
  referencePalmScale: 0.16,
  trackAssociationMaxDist: 0.28,
};

interface TrackedHandSlot {
  readonly trackId: string;
  handedness: Handedness;
  handednessVoteBalance: number;
  lastSeenEpochMs: number;
  palmFilter: OneEuroVec3Filter;
  indexFilter: OneEuroVec3Filter;
  thumbFilter: OneEuroVec3Filter;
  pinchFilter: OneEuroFilter;
  lastPalmPos: Vec3;
  lastVelocity: Vec3;
  lastState: HandState;
  pooledLandmarks: Float32Array;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function computePalmNormal(lm: Float32Array): Vec3 {
  const wx = lm[0], wy = lm[1], wz = lm[2];
  const ax = lm[5 * 3] - wx, ay = lm[5 * 3 + 1] - wy, az = lm[5 * 3 + 2] - wz;
  const bx = lm[17 * 3] - wx, by = lm[17 * 3 + 1] - wy, bz = lm[17 * 3 + 2] - wz;
  const nx = ay * bz - az * by;
  const ny = az * bx - ax * bz;
  const nz = ax * by - ay * bx;
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-6) return { x: 0, y: 0, z: 1 };
  return { x: nx / len, y: ny / len, z: nz / len };
}

function computeFingerCurl(lm: Float32Array, aspect: number, palmScale: number): FingerCurlMetrics {
  const safeScale = Math.max(0.02, palmScale);
  const wx = lm[0], wy = lm[1];
  const distToWrist = (idx: number) =>
    aspectCorrectedDistance2D(wx, wy, lm[idx * 3], lm[idx * 3 + 1], aspect);

  const curlFor = (mcp: number, tip: number) => {
    const dMcp = Math.max(0.01, distToWrist(mcp));
    const dTip = distToWrist(tip);
    const ratio = dTip / dMcp;
    return clamp01((1.82 - ratio) / 0.95);
  };

  const thumbSpan =
    aspectCorrectedDistance2D(lm[4 * 3], lm[4 * 3 + 1], lm[17 * 3], lm[17 * 3 + 1], aspect) /
    safeScale;
  const thumbCurl = clamp01((1.25 - thumbSpan) / 0.75);

  return {
    thumb: thumbCurl,
    index: curlFor(5, 8),
    middle: curlFor(9, 12),
    ring: curlFor(13, 16),
    pinky: curlFor(17, 20),
  };
}

export class SensorFusionEngine implements ISensorFusionEngine {
  private config: SensorFusionConfig;
  private readonly slots = new Map<string, TrackedHandSlot>();
  private nextSlotNumber = 1;
  private lastAcceptedAcquiredEpochMs = 0;
  private lastTwoHandDist: number | null = null;
  private lastTwoHandAngle: number | null = null;
  private latestFrame: NexusFrame | null = null;

  constructor(initial?: Partial<SensorFusionConfig>) {
    this.config = { ...DEFAULT_FUSION_CONFIG, ...initial };
  }

  getConfig(): SensorFusionConfig {
    return { ...this.config };
  }

  updateConfig(partial: Partial<SensorFusionConfig>): void {
    this.config = { ...this.config, ...partial };
    const filterParams = {
      minCutoff: this.config.minCutoff,
      beta: this.config.beta,
      dCutoff: this.config.dCutoff,
    };
    for (const slot of this.slots.values()) {
      slot.palmFilter.setParams(filterParams);
      slot.indexFilter.setParams(filterParams);
      slot.thumbFilter.setParams(filterParams);
      slot.pinchFilter.setParams(filterParams);
    }
  }

  ingest(
    raw: RawPerceptionResult,
    isTestPlayback = false
  ): {
    readonly accepted: boolean;
    readonly reason?: 'duplicate' | 'out-of-order' | 'invalid-timestamp';
    readonly frame: NexusFrame | null;
  } {
    if (
      !Number.isFinite(raw.browserFrameAcquiredEpochMs) ||
      !Number.isFinite(raw.inferenceEndEpochMs) ||
      raw.browserFrameAcquiredEpochMs <= 0
    ) {
      return { accepted: false, reason: 'invalid-timestamp', frame: null };
    }

    if (this.lastAcceptedAcquiredEpochMs > 0) {
      if (raw.browserFrameAcquiredEpochMs === this.lastAcceptedAcquiredEpochMs) {
        return { accepted: false, reason: 'duplicate', frame: null };
      }
      if (raw.browserFrameAcquiredEpochMs < this.lastAcceptedAcquiredEpochMs) {
        return { accepted: false, reason: 'out-of-order', frame: null };
      }
    }

    const nowEpochMs = sharedClock.nowEpochMs();
    const signalEpochMs = raw.inferenceEndEpochMs;
    const dtSec =
      this.lastAcceptedAcquiredEpochMs > 0
        ? Math.min(
            0.25,
            Math.max(0.001, (raw.browserFrameAcquiredEpochMs - this.lastAcceptedAcquiredEpochMs) / 1000)
          )
        : 1 / 30;

    this.lastAcceptedAcquiredEpochMs = raw.browserFrameAcquiredEpochMs;

    const width = raw.sourceImageWidth > 0 ? raw.sourceImageWidth : 640;
    const height = raw.sourceImageHeight > 0 ? raw.sourceImageHeight : 360;
    const aspectRatio = width / height;
    const tsSec = raw.browserFrameAcquiredEpochMs / 1000;

    const matchedSlotIds = new Set<string>();
    const activeHands: HandState[] = [];

    for (const detection of raw.hands) {
      if (
        !detection.landmarks ||
        detection.landmarks.length !== HAND_LANDMARK_COUNT * HAND_LANDMARK_STRIDE
      ) {
        continue;
      }

      const displayLm = this.toDisplayLandmarks(detection.landmarks);
      const palmDisplay = {
        x: (displayLm[0] + displayLm[5 * 3] + displayLm[9 * 3] + displayLm[17 * 3]) / 4,
        y: (displayLm[1] + displayLm[5 * 3 + 1] + displayLm[9 * 3 + 1] + displayLm[17 * 3 + 1]) / 4,
      };

      const slot = this.findOrCreateSlot(
        detection,
        palmDisplay,
        aspectRatio,
        matchedSlotIds,
        signalEpochMs,
        width,
        height
      );
      matchedSlotIds.add(slot.trackId);

      slot.pooledLandmarks.set(displayLm);

      const observedHand = this.config.mirrorHorizontal
        ? detection.handedness === 'left'
          ? 'right'
          : 'left'
        : detection.handedness;
      if (observedHand === slot.handedness) {
        slot.handednessVoteBalance = Math.min(5, slot.handednessVoteBalance + 1);
      } else {
        slot.handednessVoteBalance--;
        if (slot.handednessVoteBalance <= -3) {
          slot.handedness = observedHand;
          slot.handednessVoteBalance = 2;
        }
      }

      const palmScale = Math.max(
        0.025,
        aspectCorrectedDistance2D(displayLm[0], displayLm[1], displayLm[9 * 3], displayLm[9 * 3 + 1], aspectRatio)
      );

      const pseudoZ = Math.max(
        -1,
        Math.min(1, (palmScale - this.config.referencePalmScale) / this.config.referencePalmScale)
      );

      const rawPalmXY = displayNormalizedToInteractionXY(palmDisplay.x, palmDisplay.y);
      const rawIndexXY = displayNormalizedToInteractionXY(displayLm[8 * 3], displayLm[8 * 3 + 1]);
      const rawThumbXY = displayNormalizedToInteractionXY(displayLm[4 * 3], displayLm[4 * 3 + 1]);

      const palmFiltered = slot.palmFilter.filter({ x: rawPalmXY.x, y: rawPalmXY.y, z: pseudoZ }, tsSec);
      const indexFiltered = slot.indexFilter.filter({ x: rawIndexXY.x, y: rawIndexXY.y, z: pseudoZ }, tsSec);
      const thumbFiltered = slot.thumbFilter.filter({ x: rawThumbXY.x, y: rawThumbXY.y, z: pseudoZ }, tsSec);

      const vel: Vec3 = {
        x: (palmFiltered.x - slot.lastPalmPos.x) / dtSec,
        y: (palmFiltered.y - slot.lastPalmPos.y) / dtSec,
        z: (palmFiltered.z - slot.lastPalmPos.z) / dtSec,
      };
      const acc: Vec3 = {
        x: (vel.x - slot.lastVelocity.x) / dtSec,
        y: (vel.y - slot.lastVelocity.y) / dtSec,
        z: (vel.z - slot.lastVelocity.z) / dtSec,
      };

      const pinchDistAspect = aspectCorrectedDistance2D(
        displayLm[4 * 3],
        displayLm[4 * 3 + 1],
        displayLm[8 * 3],
        displayLm[8 * 3 + 1],
        aspectRatio
      );
      const pinchRatio = slot.pinchFilter.filter(pinchDistAspect / palmScale, tsSec);
      const pinchStrength = clamp01((0.85 - pinchRatio) / 0.55);

      const fingerCurl = computeFingerCurl(displayLm, aspectRatio, palmScale);
      const openness = clamp01(
        1 - (fingerCurl.index + fingerCurl.middle + fingerCurl.ring + fingerCurl.pinky) / 4
      );

      const handState: HandState = {
        trackId: slot.trackId,
        handedness: slot.handedness,
        handednessScore: {
          value: clamp01(detection.handednessScore),
          origin: 'handedness-classifier-score',
        },
        handednessDisambiguated: false,
        provenance: 'filtered',
        displaySpace: 'camera-display-normalized',
        bufferOwnership: 'pooled-ephemeral',
        sourceImageWidth: width,
        sourceImageHeight: height,
        sourceAspectRatio: aspectRatio,
        isMirrored: this.config.mirrorHorizontal,
        landmarksDisplay: slot.pooledLandmarks,
        landmarksWorldEstimated: detection.worldLandmarks,
        indexTipInteraction: indexFiltered,
        thumbTipInteraction: thumbFiltered,
        palmCenterInteraction: palmFiltered,
        palmCenterDisplay: palmDisplay,
        palmScaleAspectCorrected: palmScale,
        palmNormal: computePalmNormal(displayLm),
        velocity: vel,
        acceleration: acc,
        pinchRatioNormalized: pinchRatio,
        pinchStrength,
        openness,
        fingerCurl,
        trackingQuality: {
          value: clamp01(1 - Math.min(1, Math.hypot(acc.x, acc.y) / 60)),
          origin: 'derived-temporal-stability',
        },
        occlusionMs: 0,
      };

      slot.lastSeenEpochMs = signalEpochMs;
      slot.lastPalmPos = palmFiltered;
      slot.lastVelocity = vel;
      slot.lastState = handState;
      activeHands.push(handState);
    }

    // Compensação de oclusão breve (EXTRAPOLADA — timeline determinística do sinal)
    for (const [slotId, slot] of this.slots.entries()) {
      if (matchedSlotIds.has(slotId)) continue;
      const missingMs = Math.max(0, signalEpochMs - slot.lastSeenEpochMs);
      if (missingMs <= this.config.maxOcclusionGraceMs) {
        const decay = clamp01(1 - missingMs / this.config.maxOcclusionGraceMs);
        const dtExtrap = Math.min(0.03, missingMs / 1000) * 0.4;
        const dampedVel = {
          x: slot.lastVelocity.x * decay * 0.5,
          y: slot.lastVelocity.y * decay * 0.5,
          z: slot.lastVelocity.z * decay * 0.5,
        };
        const extrapolatedHand: HandState = {
          ...slot.lastState,
          provenance: 'extrapolated',
          palmCenterInteraction: {
            x: slot.lastState.palmCenterInteraction.x + dampedVel.x * dtExtrap,
            y: slot.lastState.palmCenterInteraction.y + dampedVel.y * dtExtrap,
            z: slot.lastState.palmCenterInteraction.z + dampedVel.z * dtExtrap,
          },
          velocity: dampedVel,
          trackingQuality: { value: decay * 0.6, origin: 'derived-extrapolation-decay' },
          occlusionMs: missingMs,
        };
        activeHands.push(extrapolatedHand);
      } else {
        this.slots.delete(slotId);
      }
    }

    // Desempate de colisão de lateralidade (Audit Fix #4):
    // Quando 2 mãos colidem no mesmo rótulo (ex: ambas 'right'), impede perda silenciosa no canal left/right.
    const resolvedHands = this.disambiguateHandednessCollisions(activeHands);

    let relation: TwoHandRelation | null = null;
    if (resolvedHands.length >= 2) {
      const a = resolvedHands[0];
      const b = resolvedHands[1];
      const dist = aspectCorrectedDistance2D(
        a.palmCenterDisplay.x,
        a.palmCenterDisplay.y,
        b.palmCenterDisplay.x,
        b.palmCenterDisplay.y,
        aspectRatio
      );
      const angle = Math.atan2(
        b.palmCenterInteraction.y - a.palmCenterInteraction.y,
        b.palmCenterInteraction.x - a.palmCenterInteraction.x
      );
      const deltaDist = this.lastTwoHandDist !== null ? (dist - this.lastTwoHandDist) / dtSec : 0;
      let dAngle = this.lastTwoHandAngle !== null ? angle - this.lastTwoHandAngle : 0;
      if (dAngle > Math.PI) dAngle -= Math.PI * 2;
      if (dAngle < -Math.PI) dAngle += Math.PI * 2;

      this.lastTwoHandDist = dist;
      this.lastTwoHandAngle = angle;

      relation = {
        primaryTrackId: a.trackId,
        secondaryTrackId: b.trackId,
        distanceAspectCorrected: dist,
        midpointInteraction: {
          x: (a.palmCenterInteraction.x + b.palmCenterInteraction.x) / 2,
          y: (a.palmCenterInteraction.y + b.palmCenterInteraction.y) / 2,
          z: (a.palmCenterInteraction.z + b.palmCenterInteraction.z) / 2,
        },
        midpointDisplay: {
          x: (a.palmCenterDisplay.x + b.palmCenterDisplay.x) / 2,
          y: (a.palmCenterDisplay.y + b.palmCenterDisplay.y) / 2,
        },
        rollAngleRad: angle,
        deltaDistancePerSec: deltaDist,
        deltaAngleRadPerSec: dAngle / dtSec,
        provenance:
          a.provenance === 'extrapolated' || b.provenance === 'extrapolated'
            ? 'extrapolated'
            : 'math-derived',
      };
    } else {
      this.lastTwoHandDist = null;
      this.lastTwoHandAngle = null;
    }

    const left = resolvedHands.find((h) => h.handedness === 'left') ?? null;
    const right = resolvedHands.find((h) => h.handedness === 'right') ?? null;

    const frame: NexusFrame = {
      frameId: raw.frameId,
      temporal: {
        browserFrameAcquiredEpochMs: raw.browserFrameAcquiredEpochMs,
        inferenceStartEpochMs: raw.inferenceStartEpochMs,
        inferenceEndEpochMs: raw.inferenceEndEpochMs,
        fusionCompleteEpochMs: nowEpochMs,
        deltaTimeSec: dtSec,
        maxAgeMs: this.config.staleThresholdMs,
        isStale: nowEpochMs - raw.browserFrameAcquiredEpochMs > this.config.staleThresholdMs,
      },
      tracking: {
        isLive: !isTestPlayback,
        isTestPlayback,
        handsDetectedCount: resolvedHands.filter((h) => h.provenance !== 'extrapolated').length,
        totalLandmarksCount:
          resolvedHands.filter((h) => h.provenance !== 'extrapolated').length * HAND_LANDMARK_COUNT,
        mirrored: this.config.mirrorHorizontal,
      },
      hands: { list: resolvedHands, left, right, relation },
      body: {
        provenance: 'unavailable',
        space: 'camera-display-normalized',
        bufferOwnership: 'owned-snapshot',
        landmarks3D: null,
        trackingQuality: { value: 0, origin: 'unavailable' },
      },
      face: {
        provenance: 'unavailable',
        headPose: null,
        blendshapes: null,
        trackingQuality: { value: 0, origin: 'unavailable' },
      },
      gaze: {
        provenance: 'unavailable',
        screenPoint: null,
        angularErrorDegEstimated: null,
        fixationMs: 0,
        isCalibrated: false,
        trackingQuality: { value: 0, origin: 'unavailable' },
      },
      environment: { provenance: 'unavailable', objects: [] },
    };

    this.latestFrame = frame;
    return { accepted: true, frame };
  }

  getLatestFrame(): NexusFrame | null {
    return this.latestFrame;
  }

  reset(): void {
    this.slots.clear();
    this.lastAcceptedAcquiredEpochMs = 0;
    this.lastTwoHandDist = null;
    this.lastTwoHandAngle = null;
    this.latestFrame = null;
  }

  private disambiguateHandednessCollisions(hands: HandState[]): HandState[] {
    if (hands.length !== 2) return hands;
    const [a, b] = hands;
    if (a.handedness !== b.handedness) return hands;

    // Critério geométrico secundário: no display espelhado, a mão esquerda tende a estar em X menor.
    const aIsLeftByPosition = this.config.mirrorHorizontal
      ? a.palmCenterDisplay.x <= b.palmCenterDisplay.x
      : a.palmCenterDisplay.x > b.palmCenterDisplay.x;

    const desiredA: Handedness = aIsLeftByPosition ? 'left' : 'right';
    const desiredB: Handedness = aIsLeftByPosition ? 'right' : 'left';

    return [
      desiredA === a.handedness
        ? a
        : { ...a, handedness: desiredA, handednessDisambiguated: true },
      desiredB === b.handedness
        ? b
        : { ...b, handedness: desiredB, handednessDisambiguated: true },
    ];
  }

  private toDisplayLandmarks(raw: Float32Array): Float32Array {
    const out = new Float32Array(raw.length);
    for (let i = 0; i < HAND_LANDMARK_COUNT; i++) {
      const base = i * 3;
      out[base] = this.config.mirrorHorizontal ? 1 - raw[base] : raw[base];
      out[base + 1] = raw[base + 1];
      out[base + 2] = raw[base + 2];
    }
    return out;
  }

  private findOrCreateSlot(
    detection: RawHandDetection,
    palmDisplay: { x: number; y: number },
    aspectRatio: number,
    alreadyMatched: Set<string>,
    signalEpochMs: number,
    width: number,
    height: number
  ): TrackedHandSlot {
    let bestSlot: TrackedHandSlot | null = null;
    let bestDist = this.config.trackAssociationMaxDist;

    for (const slot of this.slots.values()) {
      if (alreadyMatched.has(slot.trackId)) continue;
      const d = aspectCorrectedDistance2D(
        palmDisplay.x,
        palmDisplay.y,
        slot.lastState.palmCenterDisplay.x,
        slot.lastState.palmCenterDisplay.y,
        aspectRatio
      );
      if (d < bestDist) {
        bestDist = d;
        bestSlot = slot;
      }
    }

    if (bestSlot) return bestSlot;

    const trackId = `hand-track-${this.nextSlotNumber++}`;
    const initialHand: Handedness = this.config.mirrorHorizontal
      ? detection.handedness === 'left'
        ? 'right'
        : 'left'
      : detection.handedness;

    const filterOpts = {
      minCutoff: this.config.minCutoff,
      beta: this.config.beta,
      dCutoff: this.config.dCutoff,
    };

    const xy = displayNormalizedToInteractionXY(palmDisplay.x, palmDisplay.y);
    const pooled = new Float32Array(HAND_LANDMARK_COUNT * HAND_LANDMARK_STRIDE);

    const slot: TrackedHandSlot = {
      trackId,
      handedness: initialHand,
      handednessVoteBalance: 2,
      lastSeenEpochMs: signalEpochMs,
      palmFilter: new OneEuroVec3Filter(filterOpts),
      indexFilter: new OneEuroVec3Filter(filterOpts),
      thumbFilter: new OneEuroVec3Filter(filterOpts),
      pinchFilter: new OneEuroFilter(filterOpts),
      lastPalmPos: { x: xy.x, y: xy.y, z: 0 },
      lastVelocity: { x: 0, y: 0, z: 0 },
      pooledLandmarks: pooled,
      lastState: {
        trackId,
        handedness: initialHand,
        handednessScore: { value: detection.handednessScore, origin: 'handedness-classifier-score' },
        handednessDisambiguated: false,
        provenance: 'model-predicted',
        displaySpace: 'camera-display-normalized',
        bufferOwnership: 'pooled-ephemeral',
        sourceImageWidth: width,
        sourceImageHeight: height,
        sourceAspectRatio: aspectRatio,
        isMirrored: this.config.mirrorHorizontal,
        landmarksDisplay: pooled,
        landmarksWorldEstimated: null,
        indexTipInteraction: { x: xy.x, y: xy.y, z: 0 },
        thumbTipInteraction: { x: xy.x, y: xy.y, z: 0 },
        palmCenterInteraction: { x: xy.x, y: xy.y, z: 0 },
        palmCenterDisplay: palmDisplay,
        palmScaleAspectCorrected: this.config.referencePalmScale,
        palmNormal: { x: 0, y: 0, z: 1 },
        velocity: { x: 0, y: 0, z: 0 },
        acceleration: { x: 0, y: 0, z: 0 },
        pinchRatioNormalized: 1,
        pinchStrength: 0,
        openness: 1,
        fingerCurl: { thumb: 0, index: 0, middle: 0, ring: 0, pinky: 0 },
        trackingQuality: { value: 1, origin: 'derived-temporal-stability' },
        occlusionMs: 0,
      },
    };
    this.slots.set(trackId, slot);
    return slot;
  }
}

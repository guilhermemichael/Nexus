import type {
  GestureConfig,
  GestureConfigMap,
  GestureEventPayload,
  GestureRecognizer as IGestureRecognizer,
  GestureStateSnapshot,
  GestureType,
  Handedness,
  HandState,
  InteractionEngine as IInteractionEngine,
  NexusFrame,
} from '../contracts';
import { GestureStateMachine } from './GestureStateMachine';

export const DEFAULT_GESTURE_CONFIGS: GestureConfigMap = {
  TWO_HAND_SCALE: {
    enabled: true,
    activationThreshold: 0.72,
    deactivationThreshold: 0.45,
    minActivationMs: 70,
    cooldownMs: 140,
    priority: 100,
    sensitivity: 1.0,
  },
  TWO_HAND_ROTATE: {
    enabled: true,
    activationThreshold: 0.72,
    deactivationThreshold: 0.45,
    minActivationMs: 70,
    cooldownMs: 140,
    priority: 95,
    sensitivity: 1.0,
  },
  PINCH: {
    enabled: true,
    activationThreshold: 0.72,
    deactivationThreshold: 0.48,
    minActivationMs: 55,
    cooldownMs: 110,
    priority: 80,
    sensitivity: 1.0,
  },
  GRAB: {
    enabled: true,
    activationThreshold: 0.78,
    deactivationThreshold: 0.52,
    minActivationMs: 85,
    cooldownMs: 140,
    priority: 70,
    sensitivity: 1.0,
  },
  RELEASE: {
    enabled: true,
    activationThreshold: 0.75,
    deactivationThreshold: 0.45,
    minActivationMs: 40,
    cooldownMs: 250,
    priority: 65,
    sensitivity: 1.0,
  },
  SWIPE: {
    enabled: true,
    activationThreshold: 1.8,
    deactivationThreshold: 0.7,
    minActivationMs: 35,
    cooldownMs: 420,
    priority: 60,
    sensitivity: 1.0,
  },
  POINT: {
    enabled: true,
    activationThreshold: 0.75,
    deactivationThreshold: 0.5,
    minActivationMs: 75,
    cooldownMs: 90,
    priority: 50,
    sensitivity: 1.0,
  },
  OPEN_PALM: {
    enabled: true,
    activationThreshold: 0.78,
    deactivationThreshold: 0.55,
    minActivationMs: 80,
    cooldownMs: 100,
    priority: 40,
    sensitivity: 1.0,
  },
};

type SingleHandGestureType = 'PINCH' | 'GRAB' | 'RELEASE' | 'SWIPE' | 'POINT' | 'OPEN_PALM';

const SINGLE_HAND_GESTURES: readonly SingleHandGestureType[] = [
  'PINCH',
  'GRAB',
  'RELEASE',
  'SWIPE',
  'POINT',
  'OPEN_PALM',
];

export class NexusGestureRecognizer implements IGestureRecognizer {
  private readonly configs: GestureConfigMap;
  private readonly singleMachines = new Map<string, GestureStateMachine>();
  private readonly twoHandScale = new GestureStateMachine('TWO_HAND_SCALE', 'both');
  private readonly twoHandRotate = new GestureStateMachine('TWO_HAND_ROTATE', 'both');
  private readonly wasGripping = new Map<Handedness, boolean>([
    ['left', false],
    ['right', false],
  ]);

  constructor(initial?: Partial<GestureConfigMap>) {
    this.configs = { ...DEFAULT_GESTURE_CONFIGS, ...initial };
    for (const hand of ['left', 'right'] as const) {
      for (const type of SINGLE_HAND_GESTURES) {
        this.singleMachines.set(`${hand}:${type}`, new GestureStateMachine(type, hand));
      }
    }
  }

  getConfigs(): GestureConfigMap {
    return { ...this.configs };
  }

  updateConfig(type: GestureType, partial: Partial<GestureConfig>): void {
    this.configs[type] = { ...this.configs[type], ...partial };
  }

  evaluate(frame: NexusFrame): {
    readonly events: readonly GestureEventPayload[];
    readonly snapshots: readonly GestureStateSnapshot[];
  } {
    const now = frame.temporal.inferenceEndEpochMs;
    const events: GestureEventPayload[] = [];

    const rel = frame.hands.relation;
    const twoHandsBothPinch =
      rel !== null &&
      frame.hands.list.length >= 2 &&
      Math.min(frame.hands.list[0].pinchStrength, frame.hands.list[1].pinchStrength);

    const twoHandCanInitiate = rel !== null && rel.provenance !== 'extrapolated';

    const scaleEvt = this.twoHandScale.update(twoHandsBothPinch || 0, {
      isSignalValid: rel !== null,
      canInitiate: twoHandCanInitiate,
      nowEpochMs: now,
      config: this.configs.TWO_HAND_SCALE,
      trackId: rel ? `${rel.primaryTrackId}+${rel.secondaryTrackId}` : null,
      position: rel?.midpointInteraction ?? null,
      value: rel?.distanceAspectCorrected,
    });
    if (scaleEvt) events.push(scaleEvt);

    const rotateEvt = this.twoHandRotate.update(twoHandsBothPinch || 0, {
      isSignalValid: rel !== null,
      canInitiate: twoHandCanInitiate,
      nowEpochMs: now,
      config: this.configs.TWO_HAND_ROTATE,
      trackId: rel ? `${rel.primaryTrackId}+${rel.secondaryTrackId}` : null,
      position: rel?.midpointInteraction ?? null,
      value: rel?.rollAngleRad,
    });
    if (rotateEvt) events.push(rotateEvt);

    const twoHandActive =
      this.twoHandScale.getState().fsmState === 'ACTIVE' ||
      this.twoHandRotate.getState().fsmState === 'ACTIVE';

    for (const handSide of ['left', 'right'] as const) {
      const hand: HandState | null = frame.hands[handSide];
      const valid = hand !== null && hand.provenance !== 'unavailable';
      const canInitiate = valid && hand!.provenance !== 'extrapolated';

      if (twoHandActive) {
        for (const gType of ['PINCH', 'GRAB', 'POINT'] as const) {
          const cancelled = this.singleMachines.get(`${handSide}:${gType}`)?.cancel(now, 'preempted');
          if (cancelled) events.push(cancelled);
        }
        continue;
      }

      const signals = hand ? this.computeSingleHandSignals(hand, handSide) : null;

      const ordered = [...SINGLE_HAND_GESTURES].sort(
        (a, b) => this.configs[b].priority - this.configs[a].priority
      );

      let dominantActive: SingleHandGestureType | null = null;
      for (const gType of ordered) {
        const fsm = this.singleMachines.get(`${handSide}:${gType}`)!;
        const exclusiveGroup: readonly SingleHandGestureType[] = ['PINCH', 'GRAB', 'POINT', 'OPEN_PALM'];
        if (dominantActive && exclusiveGroup.includes(gType) && exclusiveGroup.includes(dominantActive)) {
          const cancelled = fsm.cancel(now, 'preempted');
          if (cancelled) events.push(cancelled);
          continue;
        }

        const sig = signals ? signals[gType] : { score: 0, value: undefined, vector: undefined };
        const evt = fsm.update(sig.score, {
          isSignalValid: valid,
          canInitiate,
          nowEpochMs: now,
          config: this.configs[gType],
          trackId: hand?.trackId ?? null,
          position: gType === 'POINT' ? hand?.indexTipInteraction ?? null : hand?.palmCenterInteraction ?? null,
          value: sig.value,
          vector: sig.vector,
        });
        if (evt) events.push(evt);
        if (fsm.getState().fsmState === 'ACTIVE' && exclusiveGroup.includes(gType)) {
          dominantActive = gType;
        }
      }

      const grippingNow =
        this.singleMachines.get(`${handSide}:PINCH`)!.getState().fsmState === 'ACTIVE' ||
        this.singleMachines.get(`${handSide}:GRAB`)!.getState().fsmState === 'ACTIVE';
      if (grippingNow) {
        this.wasGripping.set(handSide, true);
      } else if (!valid || (hand && hand.openness > 0.78)) {
        this.wasGripping.set(handSide, false);
      }
    }

    return { events, snapshots: this.collectSnapshots() };
  }

  cancelAll(
    nowEpochMs: number,
    reason: NonNullable<GestureEventPayload['reason']>
  ): readonly GestureEventPayload[] {
    const out: GestureEventPayload[] = [];
    for (const fsm of [this.twoHandScale, this.twoHandRotate, ...this.singleMachines.values()]) {
      const evt = fsm.cancel(nowEpochMs, reason);
      if (evt) out.push(evt);
    }
    this.wasGripping.set('left', false);
    this.wasGripping.set('right', false);
    return out;
  }

  reset(): void {
    this.twoHandScale.reset();
    this.twoHandRotate.reset();
    for (const fsm of this.singleMachines.values()) fsm.reset();
    this.wasGripping.set('left', false);
    this.wasGripping.set('right', false);
  }

  collectSnapshots(): readonly GestureStateSnapshot[] {
    return [
      this.twoHandScale.getState(),
      this.twoHandRotate.getState(),
      ...Array.from(this.singleMachines.values(), (m) => m.getState()),
    ];
  }

  private computeSingleHandSignals(hand: HandState, side: Handedness) {
    const fc = hand.fingerCurl;
    const grabScore = (fc.index + fc.middle + fc.ring + fc.pinky) / 4;
    const pointScore = (1 - fc.index) * ((fc.middle + fc.ring + fc.pinky) / 3);
    const swipeSpeed = Math.hypot(hand.velocity.x, hand.velocity.y);
    const releaseScore = this.wasGripping.get(side) && hand.openness > 0.75 ? hand.openness : 0;

    return {
      PINCH: { score: hand.pinchStrength, value: hand.pinchRatioNormalized, vector: undefined },
      GRAB: { score: grabScore, value: grabScore, vector: undefined },
      RELEASE: { score: releaseScore, value: hand.openness, vector: undefined },
      POINT: { score: pointScore, value: pointScore, vector: undefined },
      OPEN_PALM: { score: hand.openness, value: hand.openness, vector: undefined },
      SWIPE: { score: swipeSpeed, value: swipeSpeed, vector: hand.velocity },
    };
  }
}

export class InteractionEngine implements IInteractionEngine {
  readonly recognizer: NexusGestureRecognizer;
  private lastProcessedEpochMs = 0;
  private readonly watchdogTimeoutMs: number;

  constructor(options?: { watchdogTimeoutMs?: number; initialConfigs?: Partial<GestureConfigMap> }) {
    this.recognizer = new NexusGestureRecognizer(options?.initialConfigs);
    this.watchdogTimeoutMs = options?.watchdogTimeoutMs ?? 450;
  }

  processFrame(frame: NexusFrame): readonly GestureEventPayload[] {
    this.lastProcessedEpochMs = frame.temporal.inferenceEndEpochMs;
    return this.recognizer.evaluate(frame).events;
  }

  checkWatchdog(nowEpochMs: number): readonly GestureEventPayload[] {
    if (this.lastProcessedEpochMs === 0) return [];
    if (nowEpochMs - this.lastProcessedEpochMs > this.watchdogTimeoutMs) {
      return this.recognizer.cancelAll(nowEpochMs, 'watchdog-timeout');
    }
    return [];
  }

  cancelAll(
    nowEpochMs: number,
    reason: NonNullable<GestureEventPayload['reason']>
  ): readonly GestureEventPayload[] {
    return this.recognizer.cancelAll(nowEpochMs, reason);
  }

  getGestureSnapshots(): readonly GestureStateSnapshot[] {
    return this.recognizer.collectSnapshots();
  }

  reset(): void {
    this.lastProcessedEpochMs = 0;
    this.recognizer.reset();
  }
}

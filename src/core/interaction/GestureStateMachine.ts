import type {
  GestureConfig,
  GestureEventPayload,
  GestureFsmState,
  GestureStateMachine as IGestureStateMachine,
  GestureStateSnapshot,
  GestureType,
  Handedness,
  Vec3,
} from '../contracts';

export class GestureStateMachine implements IGestureStateMachine {
  private fsmState: GestureFsmState = 'IDLE';
  private score = 0;
  private stateEnteredEpochMs = 0;
  private activeStartEpochMs = 0;
  private lastUpdateEpochMs = 0;
  private trackId: string | null = null;
  private lastPosition: Vec3 | null = null;
  private lastValue: number | undefined;
  private lastVector: Vec3 | undefined;

  constructor(
    readonly type: GestureType,
    readonly hand: Handedness | 'both'
  ) {}

  getState(): GestureStateSnapshot {
    const activeDurationMs =
      this.fsmState === 'ACTIVE' && this.activeStartEpochMs > 0
        ? Math.max(0, this.lastUpdateEpochMs - this.activeStartEpochMs)
        : 0;
    return {
      type: this.type,
      hand: this.hand,
      trackId: this.trackId,
      fsmState: this.fsmState,
      score: this.score,
      stateEnteredEpochMs: this.stateEnteredEpochMs,
      activeDurationMs,
      value: this.lastValue,
      vector: this.lastVector,
    };
  }

  update(
    rawSignal: number,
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
  ): GestureEventPayload | null {
    const { isSignalValid, canInitiate, nowEpochMs, config, trackId, position = null, value, vector } = options;
    this.lastUpdateEpochMs = nowEpochMs;

    if (!config.enabled) {
      return this.fsmState === 'ACTIVE' ? this.cancel(nowEpochMs, 'disabled') : this.transitionIdle(nowEpochMs);
    }

    if (!isSignalValid) {
      if (this.fsmState === 'ACTIVE') return this.cancel(nowEpochMs, 'tracking-lost');
      if (this.fsmState === 'CANDIDATE') this.transitionIdle(nowEpochMs);
      this.score = 0;
      return null;
    }

    const calibratedScore = Number.isFinite(rawSignal) ? rawSignal * config.sensitivity : 0;
    this.score = calibratedScore;
    this.trackId = trackId;
    this.lastPosition = position;
    this.lastValue = value;
    this.lastVector = vector;

    switch (this.fsmState) {
      case 'IDLE': {
        if (canInitiate && calibratedScore >= config.activationThreshold) {
          this.fsmState = 'CANDIDATE';
          this.stateEnteredEpochMs = nowEpochMs;
          if (config.minActivationMs <= 0) return this.enterActive(nowEpochMs);
        }
        return null;
      }

      case 'CANDIDATE': {
        if (!canInitiate || calibratedScore < config.deactivationThreshold) {
          this.transitionIdle(nowEpochMs);
          return null;
        }
        if (nowEpochMs - this.stateEnteredEpochMs >= config.minActivationMs) {
          return this.enterActive(nowEpochMs);
        }
        return null;
      }

      case 'ACTIVE': {
        if (calibratedScore < config.deactivationThreshold) {
          this.fsmState = config.cooldownMs > 0 ? 'COOLDOWN' : 'IDLE';
          this.stateEnteredEpochMs = nowEpochMs;
          this.activeStartEpochMs = 0;
          return {
            type: this.type,
            phase: 'END',
            hand: this.hand,
            trackId: this.trackId,
            timestampEpochMs: nowEpochMs,
            score: calibratedScore,
            position: this.lastPosition,
            value: this.lastValue,
            vector: this.lastVector,
            reason: 'completed',
          };
        }
        return {
          type: this.type,
          phase: 'UPDATE',
          hand: this.hand,
          trackId: this.trackId,
          timestampEpochMs: nowEpochMs,
          score: calibratedScore,
          position: this.lastPosition,
          value: this.lastValue,
          vector: this.lastVector,
        };
      }

      case 'COOLDOWN': {
        if (nowEpochMs - this.stateEnteredEpochMs >= config.cooldownMs) {
          this.fsmState = 'IDLE';
          this.stateEnteredEpochMs = nowEpochMs;
        }
        return null;
      }
    }
  }

  cancel(
    nowEpochMs: number,
    reason: NonNullable<GestureEventPayload['reason']>
  ): GestureEventPayload | null {
    const wasActive = this.fsmState === 'ACTIVE';
    this.fsmState = 'IDLE';
    this.stateEnteredEpochMs = nowEpochMs;
    this.lastUpdateEpochMs = nowEpochMs;
    this.activeStartEpochMs = 0;
    this.score = 0;
    if (!wasActive) return null;

    return {
      type: this.type,
      phase: 'CANCEL',
      hand: this.hand,
      trackId: this.trackId,
      timestampEpochMs: nowEpochMs,
      score: 0,
      position: this.lastPosition,
      value: this.lastValue,
      vector: this.lastVector,
      reason,
    };
  }

  reset(): void {
    this.fsmState = 'IDLE';
    this.score = 0;
    this.stateEnteredEpochMs = 0;
    this.activeStartEpochMs = 0;
    this.lastUpdateEpochMs = 0;
    this.trackId = null;
    this.lastPosition = null;
    this.lastValue = undefined;
    this.lastVector = undefined;
  }

  private enterActive(nowEpochMs: number): GestureEventPayload {
    this.fsmState = 'ACTIVE';
    this.stateEnteredEpochMs = nowEpochMs;
    this.activeStartEpochMs = nowEpochMs;
    this.lastUpdateEpochMs = nowEpochMs;
    return {
      type: this.type,
      phase: 'START',
      hand: this.hand,
      trackId: this.trackId,
      timestampEpochMs: nowEpochMs,
      score: this.score,
      position: this.lastPosition,
      value: this.lastValue,
      vector: this.lastVector,
    };
  }

  private transitionIdle(nowEpochMs: number): null {
    this.fsmState = 'IDLE';
    this.stateEnteredEpochMs = nowEpochMs;
    this.activeStartEpochMs = 0;
    return null;
  }
}

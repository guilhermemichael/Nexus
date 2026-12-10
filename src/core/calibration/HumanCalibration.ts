import type { GestureRecognizer, SensorFusionEngine } from '../contracts';

export type CalibrationProfileId =
  | 'default'
  | 'precision'
  | 'responsive'
  | 'stable'
  | 'personalized';

export interface HumanCalibrationSettings {
  readonly profileId: CalibrationProfileId;
  /** Escala aparente de referência da palma (distância normalizada pulso→base dedo médio) */
  readonly referencePalmScale: number;
  /** Threshold de ativação da pinça [0.4..0.95] */
  readonly pinchActivationThreshold: number;
  /** Threshold de desativação da pinça (histerese < ativação) */
  readonly pinchDeactivationThreshold: number;
  /** Zona morta de movimento fino [0..0.08] */
  readonly deadzone: number;
  /** One Euro Filter minCutoff (menor = mais suave quando parado) */
  readonly minCutoff: number;
  /** One Euro Filter beta (maior = menos atraso em movimentos rápidos) */
  readonly beta: number;
  /** Velocidade mínima para disparar SWIPE */
  readonly swipeMinVelocity: number;
  /** Tempo mínimo de sustentação (ms) para confirmar PINCH/GRAB */
  readonly minActivationMs: number;
  /** Tempo de cooldown (ms) após encerramento de gesto */
  readonly cooldownMs: number;
  /** Sensibilidade de escala bimanual [0.5..2.0] */
  readonly twoHandScaleSensitivity: number;
  /** Sensibilidade de rotação bimanual [0.5..2.0] */
  readonly twoHandRotateSensitivity: number;
  /** Espelhar horizontalmente o feed da webcam */
  readonly mirrorHorizontal: boolean;
}

export const CALIBRATION_PRESETS: Readonly<
  Record<Exclude<CalibrationProfileId, 'personalized'>, HumanCalibrationSettings>
> = {
  default: {
    profileId: 'default',
    referencePalmScale: 0.16,
    pinchActivationThreshold: 0.7,
    pinchDeactivationThreshold: 0.45,
    deadzone: 0.012,
    minCutoff: 1.5,
    beta: 0.4,
    swipeMinVelocity: 1.75,
    minActivationMs: 55,
    cooldownMs: 110,
    twoHandScaleSensitivity: 1.0,
    twoHandRotateSensitivity: 1.0,
    mirrorHorizontal: true,
  },
  precision: {
    profileId: 'precision',
    referencePalmScale: 0.16,
    pinchActivationThreshold: 0.76,
    pinchDeactivationThreshold: 0.5,
    deadzone: 0.02,
    minCutoff: 1.0,
    beta: 0.25,
    swipeMinVelocity: 2.1,
    minActivationMs: 75,
    cooldownMs: 140,
    twoHandScaleSensitivity: 0.85,
    twoHandRotateSensitivity: 0.85,
    mirrorHorizontal: true,
  },
  responsive: {
    profileId: 'responsive',
    referencePalmScale: 0.16,
    pinchActivationThreshold: 0.62,
    pinchDeactivationThreshold: 0.4,
    deadzone: 0.005,
    minCutoff: 2.2,
    beta: 0.65,
    swipeMinVelocity: 1.45,
    minActivationMs: 35,
    cooldownMs: 85,
    twoHandScaleSensitivity: 1.2,
    twoHandRotateSensitivity: 1.2,
    mirrorHorizontal: true,
  },
  stable: {
    profileId: 'stable',
    referencePalmScale: 0.16,
    pinchActivationThreshold: 0.78,
    pinchDeactivationThreshold: 0.52,
    deadzone: 0.025,
    minCutoff: 0.85,
    beta: 0.2,
    swipeMinVelocity: 2.25,
    minActivationMs: 90,
    cooldownMs: 170,
    twoHandScaleSensitivity: 0.9,
    twoHandRotateSensitivity: 0.9,
    mirrorHorizontal: true,
  },
};

const STORAGE_KEY = 'nexus.humanCalibration.v1';

function clamp(v: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

export function sanitizeCalibration(
  raw: Partial<HumanCalibrationSettings>,
  base: HumanCalibrationSettings = CALIBRATION_PRESETS.default
): HumanCalibrationSettings {
  const pinchAct = clamp(raw.pinchActivationThreshold ?? base.pinchActivationThreshold, 0.4, 0.95, base.pinchActivationThreshold);
  const rawDeact = clamp(raw.pinchDeactivationThreshold ?? base.pinchDeactivationThreshold, 0.2, 0.9, base.pinchDeactivationThreshold);
  // Garante histerese estrita (desativação sempre abaixo de ativação em pelo menos 0.08)
  const pinchDeact = Math.min(rawDeact, Number((pinchAct - 0.08).toFixed(2)));

  return {
    profileId: raw.profileId ?? base.profileId,
    referencePalmScale: clamp(raw.referencePalmScale ?? base.referencePalmScale, 0.06, 0.35, base.referencePalmScale),
    pinchActivationThreshold: pinchAct,
    pinchDeactivationThreshold: Math.max(0.15, pinchDeact),
    deadzone: clamp(raw.deadzone ?? base.deadzone, 0, 0.08, base.deadzone),
    minCutoff: clamp(raw.minCutoff ?? base.minCutoff, 0.4, 4.0, base.minCutoff),
    beta: clamp(raw.beta ?? base.beta, 0.05, 1.5, base.beta),
    swipeMinVelocity: clamp(raw.swipeMinVelocity ?? base.swipeMinVelocity, 0.8, 4.5, base.swipeMinVelocity),
    minActivationMs: Math.round(clamp(raw.minActivationMs ?? base.minActivationMs, 15, 250, base.minActivationMs)),
    cooldownMs: Math.round(clamp(raw.cooldownMs ?? base.cooldownMs, 40, 600, base.cooldownMs)),
    twoHandScaleSensitivity: clamp(raw.twoHandScaleSensitivity ?? base.twoHandScaleSensitivity, 0.5, 2.0, base.twoHandScaleSensitivity),
    twoHandRotateSensitivity: clamp(raw.twoHandRotateSensitivity ?? base.twoHandRotateSensitivity, 0.5, 2.0, base.twoHandRotateSensitivity),
    mirrorHorizontal: typeof raw.mirrorHorizontal === 'boolean' ? raw.mirrorHorizontal : base.mirrorHorizontal,
  };
}

export class HumanCalibrationManager {
  private settings: HumanCalibrationSettings;

  constructor(private readonly storageKey = STORAGE_KEY) {
    this.settings = this.loadFromStorage() ?? { ...CALIBRATION_PRESETS.default };
  }

  getSettings(): HumanCalibrationSettings {
    return { ...this.settings };
  }

  selectProfile(profileId: CalibrationProfileId): HumanCalibrationSettings {
    if (profileId === 'personalized') {
      this.settings = { ...this.settings, profileId: 'personalized' };
    } else {
      this.settings = { ...CALIBRATION_PRESETS[profileId] };
    }
    this.saveToStorage();
    return this.getSettings();
  }

  update(partial: Partial<HumanCalibrationSettings>): HumanCalibrationSettings {
    this.settings = sanitizeCalibration({ ...partial, profileId: 'personalized' }, this.settings);
    this.saveToStorage();
    return this.getSettings();
  }

  resetToDefault(): HumanCalibrationSettings {
    this.settings = { ...CALIBRATION_PRESETS.default };
    this.saveToStorage();
    return this.getSettings();
  }

  /** Aplica os parâmetros calibrados diretamente ao SensorFusionEngine e ao GestureRecognizer. */
  applyToEngines(fusion: SensorFusionEngine, recognizer: GestureRecognizer): void {
    const s = this.settings;
    fusion.updateConfig({
      referencePalmScale: s.referencePalmScale,
      minCutoff: s.minCutoff,
      beta: s.beta,
      mirrorHorizontal: s.mirrorHorizontal,
    });

    recognizer.updateConfig('PINCH', {
      activationThreshold: s.pinchActivationThreshold,
      deactivationThreshold: s.pinchDeactivationThreshold,
      minActivationMs: s.minActivationMs,
      cooldownMs: s.cooldownMs,
    });
    recognizer.updateConfig('GRAB', {
      minActivationMs: Math.round(s.minActivationMs * 1.3),
      cooldownMs: s.cooldownMs,
    });
    recognizer.updateConfig('SWIPE', {
      activationThreshold: s.swipeMinVelocity,
      cooldownMs: Math.max(250, s.cooldownMs * 3),
    });
    recognizer.updateConfig('TWO_HAND_SCALE', {
      sensitivity: s.twoHandScaleSensitivity,
      minActivationMs: s.minActivationMs,
      cooldownMs: s.cooldownMs,
    });
    recognizer.updateConfig('TWO_HAND_ROTATE', {
      sensitivity: s.twoHandRotateSensitivity,
      minActivationMs: s.minActivationMs,
      cooldownMs: s.cooldownMs,
    });
  }

  private loadFromStorage(): HumanCalibrationSettings | null {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<HumanCalibrationSettings>;
      return sanitizeCalibration(parsed);
    } catch {
      return null;
    }
  }

  private saveToStorage(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      window.localStorage.setItem(this.storageKey, JSON.stringify(this.settings));
    } catch {
      // ignora erro de quota/privacidade
    }
  }
}

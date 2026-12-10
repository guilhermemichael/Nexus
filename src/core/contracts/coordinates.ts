/**
 * Espaços de coordenadas oficiais do NEXUS.
 *
 * 1. camera-raw-normalized: [0,1]x[0,1] direto da imagem da câmera (X: esq→dir raw, Y: topo→base).
 *    Z é profundidade RELATIVA monocular na escala aproximada de X (NÃO métrica, NÃO equivalente a X/Y).
 * 2. camera-display-normalized: mesmo espaço após espelhamento horizontal (quando ativo) para alinhamento visual.
 * 3. image-aspect-corrected: espaço isotrópico onde dx é multiplicado pelo aspectRatio (width/height),
 *    exigido para distâncias euclidianas, ângulos e escala anatômica sem distorção widescreen.
 * 4. hand-world-estimated-meters: coordenadas locais estimadas pelo modelo em metros centradas na mão.
 * 5. nexus-interaction-plane: espaço canônico de manipulação: X ∈ [-1,1] (dir+), Y ∈ [-1,1] (cima+),
 *    Z_pseudo ∈ [-1,1] derivado da escala anatômica da palma (explicitamente estimado, não profundidade 3D absoluta).
 */
export type CoordinateSpace =
  | 'camera-raw-normalized'
  | 'camera-display-normalized'
  | 'image-aspect-corrected'
  | 'hand-world-estimated-meters'
  | 'nexus-interaction-plane';

/**
 * Distinção formal de proveniência — nunca misturar predição de rede neural com medição física.
 */
export type DataProvenance =
  | 'physical-measured'
  | 'model-predicted'
  | 'math-derived'
  | 'filtered'
  | 'interpolated'
  | 'extrapolated'
  | 'unavailable';

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Quaternion {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface QualityIndicator {
  readonly value: number; // [0, 1]
  readonly origin:
    | 'handedness-classifier-score'
    | 'derived-temporal-stability'
    | 'derived-extrapolation-decay'
    | 'unavailable';
}

export interface TemporalMetadata {
  readonly browserFrameAcquiredEpochMs: number;
  readonly inferenceStartEpochMs: number;
  readonly inferenceEndEpochMs: number;
  readonly fusionCompleteEpochMs: number;
  readonly deltaTimeSec: number;
  readonly maxAgeMs: number;
  readonly isStale: boolean;
}

/**
 * Contrato de propriedade e retenção de TypedArrays de alta frequência:
 * - pooled-ephemeral: buffer reutilizado internamente entre frames (NÃO armazenar referência sem .slice()).
 * - owned-snapshot: cópia imutável segura para retenção (Recorder/Testes).
 */
export type BufferOwnership = 'pooled-ephemeral' | 'owned-snapshot';

/** Distância euclidiana 2D corrigida pela proporção (width / height) da imagem de origem. */
export function aspectCorrectedDistance2D(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  aspectRatio: number
): number {
  const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
  const dx = (bx - ax) * safeAspect;
  const dy = by - ay;
  return Math.hypot(dx, dy);
}

/** Mapeia coordenada normalizada de display [0..1] para plano de interação [-1..1] (Y positivo para cima). */
export function displayNormalizedToInteractionXY(x: number, y: number): Vec2 {
  return {
    x: x * 2 - 1,
    y: 1 - y * 2,
  };
}

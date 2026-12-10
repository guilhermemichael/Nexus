import type {
  BufferOwnership,
  CoordinateSpace,
  DataProvenance,
  QualityIndicator,
  Quaternion,
  TemporalMetadata,
  Vec2,
  Vec3,
} from './coordinates';

export type Handedness = 'left' | 'right';

export type SensorModality =
  | 'hands'
  | 'pose'
  | 'face'
  | 'gaze'
  | 'objects'
  | 'segmentation'
  | 'depth'
  | 'audio';

export type SensorLifecycleState =
  | 'requested'
  | 'available'
  | 'awaiting-permission'
  | 'initializing'
  | 'active'
  | 'producing'
  | 'unavailable'
  | 'error'
  | 'planned';

export const HAND_LANDMARK_COUNT = 21;
export const HAND_LANDMARK_STRIDE = 3;

export interface FingerCurlMetrics {
  readonly thumb: number;
  readonly index: number;
  readonly middle: number;
  readonly ring: number;
  readonly pinky: number;
}

export interface HandState {
  /** Identificador espacial contínuo entre frames (resistente a inversão pontual de lateralidade). */
  readonly trackId: string;
  readonly handedness: Handedness;
  /** Score específico do classificador de lateralidade — NÃO representa confiança global dos 21 landmarks. */
  readonly handednessScore: QualityIndicator;
  /** Indica se a lateralidade foi desempatada geometricamente por colisão de duas mãos com mesmo rótulo. */
  readonly handednessDisambiguated: boolean;
  readonly provenance: DataProvenance;
  readonly displaySpace: CoordinateSpace;
  readonly bufferOwnership: BufferOwnership;
  readonly sourceImageWidth: number;
  readonly sourceImageHeight: number;
  readonly sourceAspectRatio: number;
  readonly isMirrored: boolean;
  /** 21 * 3 floats (x, y em camera-display-normalized; z relativo monocular). */
  readonly landmarksDisplay: Float32Array;
  /** 21 * 3 floats em hand-world-estimated-meters (quando fornecido pelo modelo). */
  readonly landmarksWorldEstimated: Float32Array | null;
  /** Posições filtradas em nexus-interaction-plane (X,Y ∈ [-1,1], Z pseudo-profundidade estimada). */
  readonly indexTipInteraction: Vec3;
  readonly thumbTipInteraction: Vec3;
  readonly palmCenterInteraction: Vec3;
  /** Posição do centro da palma em camera-display-normalized [0..1] para alinhamento exato de overlays. */
  readonly palmCenterDisplay: Vec2;
  /** Escala anatômica da palma (distância pulso→base médio, corrigida pelo aspectRatio). */
  readonly palmScaleAspectCorrected: number;
  /** Normal aproximada da palma em espaço local da câmera. */
  readonly palmNormal: Vec3;
  /** Velocidade e aceleração derivadas matematicamente em unidades de interaction-plane / s (e / s²). */
  readonly velocity: Vec3;
  readonly acceleration: Vec3;
  /** Distância polegar-indicador (corrigida pelo aspectRatio) dividida por palmScaleAspectCorrected. */
  readonly pinchRatioNormalized: number;
  /** Força derivada da pinça [0..1]. */
  readonly pinchStrength: number;
  /** Grau derivado de abertura da mão [0..1]. */
  readonly openness: number;
  readonly fingerCurl: FingerCurlMetrics;
  readonly trackingQuality: QualityIndicator;
  /** Tempo contínuo em extrapolação durante perda breve de rastreamento (0 quando predito neste frame). */
  readonly occlusionMs: number;
}

export interface BodyState {
  readonly provenance: DataProvenance;
  readonly space: CoordinateSpace;
  readonly bufferOwnership: BufferOwnership;
  readonly landmarks3D: Float32Array | null;
  readonly trackingQuality: QualityIndicator;
}

export interface FaceState {
  readonly provenance: DataProvenance;
  readonly headPose: { readonly position: Vec3; readonly rotation: Quaternion } | null;
  readonly blendshapes: Readonly<Record<string, number>> | null;
  readonly trackingQuality: QualityIndicator;
}

export interface GazeState {
  readonly provenance: DataProvenance;
  readonly screenPoint: Vec2 | null;
  readonly angularErrorDegEstimated: number | null;
  readonly fixationMs: number;
  readonly isCalibrated: boolean;
  readonly trackingQuality: QualityIndicator;
}

export interface EnvironmentState {
  readonly provenance: DataProvenance;
  readonly objects: readonly {
    readonly id: string;
    readonly label: string;
    readonly bboxNormalized: { x: number; y: number; width: number; height: number };
    readonly score: number;
  }[];
}

export interface TwoHandRelation {
  readonly primaryTrackId: string;
  readonly secondaryTrackId: string;
  readonly distanceAspectCorrected: number;
  readonly midpointInteraction: Vec3;
  readonly midpointDisplay: Vec2;
  readonly rollAngleRad: number;
  readonly deltaDistancePerSec: number;
  readonly deltaAngleRadPerSec: number;
  readonly provenance: DataProvenance;
}

export interface TrackingState {
  readonly isLive: boolean;
  /** True estritamente no modo de reprodução sintética/testes. */
  readonly isTestPlayback: boolean;
  readonly handsDetectedCount: number;
  readonly totalLandmarksCount: number;
  readonly mirrored: boolean;
}

export interface NexusFrame {
  readonly frameId: number;
  readonly temporal: TemporalMetadata;
  readonly tracking: TrackingState;
  /** Lista estável de até 2 mãos rastreadas + acesso por lateralidade sem descarte em caso de colisão. */
  readonly hands: {
    readonly list: readonly HandState[];
    readonly left: HandState | null;
    readonly right: HandState | null;
    readonly relation: TwoHandRelation | null;
  };
  readonly body: BodyState;
  readonly face: FaceState;
  readonly gaze: GazeState;
  readonly environment: EnvironmentState;
}

import type * as THREE from 'three';
import type { GestureType, Vec3 } from '@core/contracts';

export type SpatialGeometryKind =
  | 'sphere'
  | 'box'
  | 'torus'
  | 'icosahedron'
  | 'octahedron'
  | 'cylinder';

export type SpatialMaterialPreset =
  | 'glass'
  | 'metal'
  | 'emissive'
  | 'wireframe'
  | 'obsidian-matte'
  | 'fresnel-energy';

export type PhysicsBodyKind = 'dynamic' | 'static' | 'kinematic';
export type ParticleBehaviorMode = 'attract' | 'repel' | 'vortex' | 'turbulence' | 'orbital';

export interface SpatialObjectDescriptor {
  readonly id?: string;
  readonly name?: string;
  readonly geometry: SpatialGeometryKind;
  readonly material: SpatialMaterialPreset;
  readonly color: string;
  readonly position: Vec3;
  readonly scale?: number;
  readonly bodyKind: PhysicsBodyKind;
  readonly mass?: number;
  readonly friction?: number;
  readonly restitution?: number;
}

export interface SpatialMetrics {
  readonly renderFps: number | null;
  readonly frameTimeMs: number | null;
  readonly physicsStepTimeMs: number | null;
  readonly activeObjects: number;
  readonly activeParticles: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly qualityTier: 'eco' | 'balanced' | 'performance' | 'ultra' | 'custom';
}

export type TransformKind = 'grab' | 'two-hand-scale' | 'two-hand-rotate';

export type InteractionTerminationReason =
  | 'completed'
  | 'tracking-lost'
  | 'watchdog'
  | 'camera-stopped'
  | 'experience-switch'
  | 'source-switch'
  | 'object-removed'
  | 'scene-reset'
  | 'module-dispose'
  | 'engine-error'
  | 'render-interrupted'
  | 'preempted';

export interface TransformSession {
  readonly sessionId: string;
  readonly objectId: string;
  readonly trackIds: readonly string[];
  readonly gestureType: GestureType;
  readonly kind: TransformKind;
  readonly owner: 'hand-gesture' | 'ui-command' | 'ai-action';
  readonly startedAtEpochMs: number;
  readonly initialPosition: THREE.Vector3;
  readonly initialRotation: THREE.Quaternion;
  readonly initialScale: number;
  currentScale: number;
  terminationReason?: InteractionTerminationReason;
}

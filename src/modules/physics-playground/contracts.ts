import type {
  GestureEventPayload,
  NexusCore,
  NexusFrame,
  SensorModality,
} from '@core/contracts';
import type { SceneManager } from '../../spatial/scene/SceneSystem';
import type { PhysicsDebugRenderer, PhysicsWorld } from '../../spatial/physics/PhysicsWorld';
import type { ParticleEngine } from '../../spatial/particles/ParticleEngine';
import type { TransformController, SelectionManager } from '../../spatial/interaction/InteractionSystem';
import type { CameraController, CoordinateMapper } from '../../spatial/camera/CameraSystem';
import type { ResourceManager } from '../../spatial/resources/ResourceManager';
import type { SpatialAudioEngine } from '../../spatial/audio/SpatialAudioEngine';

export type PlaygroundExperienceId =
  | 'telekinesis'
  | 'genesis-field'
  | 'object-manipulation'
  | 'particle-field'
  | 'energy-sphere'
  | 'gravity-laboratory'
  | 'orbital-system';

export type ExperienceOperationalState = 'idle' | 'initialized' | 'active' | 'disposed';

export interface SpatialEngineContext {
  readonly core: NexusCore;
  readonly sceneManager: SceneManager;
  readonly physics: PhysicsWorld;
  readonly debugRenderer: PhysicsDebugRenderer;
  readonly particles: ParticleEngine;
  readonly selection: SelectionManager;
  readonly transform: TransformController;
  readonly camera: CameraController;
  readonly mapper: CoordinateMapper;
  readonly resources: ResourceManager;
  readonly audio: SpatialAudioEngine;
}

export interface SpatialExperience {
  readonly id: PlaygroundExperienceId;
  readonly name: string;
  readonly description: string;
  readonly requiredSensors: readonly SensorModality[];
  getState(): ExperienceOperationalState;
  getMetrics(): Readonly<Record<string, string | number | boolean>>;
  initialize(ctx: SpatialEngineContext): void | Promise<void>;
  activate(ctx: SpatialEngineContext): void | Promise<void>;
  update(dtSec: number, frame: NexusFrame | null, ctx: SpatialEngineContext): void;
  onGestureEvent(evt: GestureEventPayload, ctx: SpatialEngineContext): void;
  deactivate(ctx: SpatialEngineContext): void | Promise<void>;
  reset(ctx: SpatialEngineContext): void;
  dispose(ctx: SpatialEngineContext): void;
}

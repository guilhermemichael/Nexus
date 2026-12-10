import type { GestureEventPayload, NexusFrame, SensorModality } from '@core/contracts';
import type {
  ExperienceOperationalState,
  SpatialEngineContext,
  SpatialExperience,
} from '../contracts';

export class ObjectManipulationExperience implements SpatialExperience {
  readonly id = 'object-manipulation' as const;
  readonly name = 'Object Manipulation';
  readonly description =
    'Manipulação física de sólidos 3D com materiais autorais (vidro, metal, emissivo, wireframe): selecione, agarre, empilhe, redimensione, rotacione e arremesse.';
  readonly requiredSensors: readonly SensorModality[] = ['hands'];

  private state: ExperienceOperationalState = 'idle';
  private objectCount = 0;

  getState(): ExperienceOperationalState {
    return this.state;
  }

  getMetrics(): Readonly<Record<string, string | number | boolean>> {
    return {
      objects: this.objectCount,
      mode: 'Rapier Fixed 60Hz',
    };
  }

  initialize(): void {
    this.state = 'initialized';
  }

  activate(ctx: SpatialEngineContext): void {
    this.state = 'active';
    ctx.sceneManager.setFloorVisible(true);
    ctx.camera.setPresetView('front');
    ctx.physics.setGravity({ x: 0, y: -9.81, z: 0 });
    ctx.particles.setVisible(true);
    ctx.particles.setBehavior('attract');
    ctx.particles.setColor('#00E5FF');
    this.populateScene(ctx);
  }

  update(dtSec: number, frame: NexusFrame | null, ctx: SpatialEngineContext): void {
    this.objectCount = ctx.sceneManager.registry.count();
    const attractors = (frame?.hands.list ?? []).map((h) => {
      const pt = ctx.mapper.projectToDefaultPlane(h.palmCenterInteraction);
      return { x: pt.x, y: pt.y, z: pt.z };
    });
    ctx.particles.step(dtSec, attractors);
  }

  onGestureEvent(evt: GestureEventPayload, ctx: SpatialEngineContext): void {
    ctx.transform.handleGestureEvent(evt);
    if (evt.phase === 'START' && (evt.type === 'PINCH' || evt.type === 'GRAB')) {
      ctx.audio.procedural.playPing(520, 0.08, 0.04);
    } else if (evt.phase === 'END' && (evt.type === 'PINCH' || evt.type === 'GRAB')) {
      ctx.audio.procedural.playPing(360, 0.08, 0.03);
    }
  }

  deactivate(ctx: SpatialEngineContext): void {
    ctx.sceneManager.clearAllObjects();
    this.objectCount = 0;
    this.state = 'initialized';
  }

  reset(ctx: SpatialEngineContext): void {
    ctx.sceneManager.clearAllObjects();
    ctx.physics.setGravity({ x: 0, y: -9.81, z: 0 });
    ctx.sceneManager.lighting.reset();
    this.populateScene(ctx);
  }

  dispose(ctx: SpatialEngineContext): void {
    if (this.state === 'active') this.deactivate(ctx);
    this.state = 'disposed';
  }

  private populateScene(ctx: SpatialEngineContext): void {
    const items = [
      {
        id: 'sphere-core',
        name: 'Glass Sphere',
        geometry: 'sphere' as const,
        material: 'glass' as const,
        color: '#00E5FF',
        position: { x: 0, y: 2.2, z: 0 },
        scale: 1.15,
        mass: 1.4,
        friction: 0.4,
        restitution: 0.55,
      },
      {
        id: 'icosa-violet',
        name: 'Metallic Icosahedron',
        geometry: 'icosahedron' as const,
        material: 'metal' as const,
        color: '#8B5CF6',
        position: { x: -1.8, y: 2.5, z: 0.2 },
        scale: 1.0,
        mass: 2.2,
        friction: 0.55,
        restitution: 0.35,
      },
      {
        id: 'cube-obsidian',
        name: 'Obsidian Cube',
        geometry: 'box' as const,
        material: 'obsidian-matte' as const,
        color: '#3B82F6',
        position: { x: 1.8, y: 1.1, z: 0.1 },
        scale: 1.0,
        mass: 2.8,
        friction: 0.72,
        restitution: 0.2,
      },
      {
        id: 'torus-cyan',
        name: 'Emissive Torus',
        geometry: 'torus' as const,
        material: 'emissive' as const,
        color: '#00E5FF',
        position: { x: 1.8, y: 2.6, z: 0.1 },
        scale: 0.95,
        mass: 1.1,
        friction: 0.45,
        restitution: 0.5,
      },
      {
        id: 'octa-ice',
        name: 'Fresnel Octahedron',
        geometry: 'octahedron' as const,
        material: 'fresnel-energy' as const,
        color: '#E8F4FF',
        position: { x: -0.9, y: 3.4, z: -0.4 },
        scale: 0.9,
        mass: 0.9,
        friction: 0.35,
        restitution: 0.65,
      },
      {
        id: 'cyl-wire',
        name: 'Wireframe Cylinder',
        geometry: 'cylinder' as const,
        material: 'wireframe' as const,
        color: '#8B5CF6',
        position: { x: 0.9, y: 3.6, z: -0.5 },
        scale: 0.9,
        mass: 1.6,
        friction: 0.5,
        restitution: 0.35,
      },
    ];

    for (const item of items) {
      ctx.sceneManager.spawnObject({ ...item, bodyKind: 'dynamic' });
    }
    ctx.selection.select('sphere-core');
    this.objectCount = ctx.sceneManager.registry.count();
  }
}

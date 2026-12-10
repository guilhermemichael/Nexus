import type { GestureEventPayload, NexusFrame, SensorModality } from '@core/contracts';
import { sharedClock } from '@core/time/Clock';
import type {
  ExperienceOperationalState,
  SpatialEngineContext,
  SpatialExperience,
} from '../contracts';

export type HandForcePolarity = 'attract' | 'repel' | 'off';

export class GravityLaboratoryExperience implements SpatialExperience {
  readonly id = 'gravity-laboratory' as const;
  readonly name = 'Gravity Laboratory';
  readonly description =
    'Laboratório de gravidade vetorial (Terra, Lua, Zero-G, Invertida) com campos de força radiais das mãos integrados em fixed timestep 60Hz e debug de colisores Rapier.';
  readonly requiredSensors: readonly SensorModality[] = ['hands'];

  private state: ExperienceOperationalState = 'idle';
  private handPolarity: HandForcePolarity = 'attract';
  private handForceStrength = 22; // Newtons

  getState(): ExperienceOperationalState {
    return this.state;
  }

  getHandPolarity(): HandForcePolarity {
    return this.handPolarity;
  }

  setHandPolarity(polarity: HandForcePolarity): void {
    this.handPolarity = polarity;
  }

  getHandForceStrength(): number {
    return this.handForceStrength;
  }

  setHandForceStrength(strengthN: number): void {
    this.handForceStrength = Math.max(4, Math.min(50, strengthN));
  }

  getMetrics(): Readonly<Record<string, string | number | boolean>> {
    return {
      handField: this.handPolarity,
      fieldStrengthN: this.handForceStrength,
    };
  }

  initialize(): void {
    this.state = 'initialized';
  }

  activate(ctx: SpatialEngineContext): void {
    this.state = 'active';
    ctx.sceneManager.setFloorVisible(true);
    ctx.camera.setPresetView('elevated');
    ctx.physics.setGravity({ x: 0, y: -1.62, z: 0 }); // Inicia em gravidade lunar para efeito imediato
    ctx.particles.setVisible(true);
    ctx.particles.setBehavior('attract');
    ctx.particles.setColor('#00E5FF');
    this.populateLab(ctx);
  }

  update(dtSec: number, frame: NexusFrame | null, ctx: SpatialEngineContext): void {
    const hands = frame?.hands.list ?? [];
    const now = sharedClock.nowEpochMs();
    const attractors: { x: number; y: number; z: number }[] = [];

    if (this.handPolarity !== 'off' && !ctx.transform.arbitrator.hasAnySession()) {
      const sign = this.handPolarity === 'attract' ? 1 : -1;
      for (const h of hands) {
        const origin = ctx.mapper.projectToDefaultPlane(h.palmCenterInteraction);
        attractors.push({ x: origin.x, y: origin.y, z: origin.z });
        ctx.physics.forceFields.upsertField({
          id: `gravity-lab-hand-${h.trackId}`,
          kind: 'radial',
          origin: { x: origin.x, y: origin.y, z: origin.z },
          strength: sign * this.handForceStrength,
          radius: 5.0,
          expiresAtEpochMs: now + 220,
        });
      }
    }

    ctx.particles.setBehavior(this.handPolarity === 'repel' ? 'repel' : 'attract');
    ctx.particles.step(dtSec, attractors);
  }

  onGestureEvent(evt: GestureEventPayload, ctx: SpatialEngineContext): void {
    if (evt.type === 'OPEN_PALM' && evt.phase === 'START') {
      this.handPolarity = 'repel';
    } else if (evt.type === 'GRAB' && evt.phase === 'START') {
      this.handPolarity = 'attract';
    }
    ctx.transform.handleGestureEvent(evt);
  }

  deactivate(ctx: SpatialEngineContext): void {
    ctx.physics.forceFields.clear();
    ctx.debugRenderer.setVisible(false);
    ctx.sceneManager.clearAllObjects();
    this.state = 'initialized';
  }

  reset(ctx: SpatialEngineContext): void {
    ctx.physics.forceFields.clear();
    ctx.sceneManager.clearAllObjects();
    ctx.physics.setGravity({ x: 0, y: -1.62, z: 0 });
    this.handPolarity = 'attract';
    this.populateLab(ctx);
  }

  dispose(ctx: SpatialEngineContext): void {
    if (this.state === 'active') this.deactivate(ctx);
    this.state = 'disposed';
  }

  private populateLab(ctx: SpatialEngineContext): void {
    const specs = [
      { id: 'grav-heavy-1', name: 'Heavy Tungsten Sphere', geometry: 'sphere' as const, material: 'metal' as const, color: '#8B5CF6', position: { x: -2.0, y: 3.5, z: 0 }, scale: 1.0, mass: 12.0, friction: 0.6, restitution: 0.25 },
      { id: 'grav-light-1', name: 'Light Glass Cube', geometry: 'box' as const, material: 'glass' as const, color: '#00E5FF', position: { x: -0.7, y: 4.1, z: 0.4 }, scale: 0.85, mass: 0.6, friction: 0.35, restitution: 0.72 },
      { id: 'grav-elastic-1', name: 'Elastic Torus', geometry: 'torus' as const, material: 'emissive' as const, color: '#00E5FF', position: { x: 0.8, y: 3.8, z: -0.3 }, scale: 0.95, mass: 1.2, friction: 0.3, restitution: 0.92 },
      { id: 'grav-poly-1', name: 'Dense Octahedron', geometry: 'octahedron' as const, material: 'obsidian-matte' as const, color: '#E8F4FF', position: { x: 2.0, y: 3.0, z: 0.2 }, scale: 0.95, mass: 5.5, friction: 0.75, restitution: 0.3 },
      { id: 'grav-core-1', name: 'Mid-Mass Icosahedron', geometry: 'icosahedron' as const, material: 'fresnel-energy' as const, color: '#8B5CF6', position: { x: 0, y: 2.4, z: 0 }, scale: 1.0, mass: 2.0, friction: 0.45, restitution: 0.55 },
    ];
    for (const s of specs) {
      ctx.sceneManager.spawnObject({ ...s, bodyKind: 'dynamic' });
    }
    ctx.selection.select('grav-core-1');
  }
}

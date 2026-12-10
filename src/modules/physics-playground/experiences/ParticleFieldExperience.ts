import * as THREE from 'three';
import type { GestureEventPayload, NexusFrame, SensorModality, Vec3 } from '@core/contracts';
import type {
  ExperienceOperationalState,
  SpatialEngineContext,
  SpatialExperience,
} from '../contracts';

export class ParticleFieldExperience implements SpatialExperience {
  readonly id = 'particle-field' as const;
  readonly name = 'Particle Field';
  readonly description =
    'Campo vetorial de partículas em BufferGeometry + GLSL responsivo às mãos (atração, repulsão, vórtice, turbulência e pulsos por gestos).';
  readonly requiredSensors: readonly SensorModality[] = ['hands'];

  private state: ExperienceOperationalState = 'idle';
  private elapsedSec = 0;
  private beaconGroup: THREE.Group | null = null;
  private beacons: THREE.Mesh[] = [];
  private activeAttractorsCount = 0;

  getState(): ExperienceOperationalState {
    return this.state;
  }

  getMetrics(): Readonly<Record<string, string | number | boolean>> {
    return {
      attractors: this.activeAttractorsCount,
      shader: 'GLSL BufferGeometry Additive',
    };
  }

  initialize(ctx: SpatialEngineContext): void {
    const group = new THREE.Group();
    const geo = ctx.resources.acquireGeometry(new THREE.RingGeometry(0.18, 0.24, 32));
    const matCyan = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#00E5FF',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    const matViolet = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#8B5CF6',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );

    const b1 = new THREE.Mesh(geo, matCyan);
    const b2 = new THREE.Mesh(ctx.resources.acquireGeometry(geo), matViolet);
    b1.visible = false;
    b2.visible = false;
    group.add(b1, b2);
    group.visible = false;
    ctx.sceneManager.scene.add(group);

    this.beaconGroup = group;
    this.beacons = [b1, b2];
    this.state = 'initialized';
  }

  activate(ctx: SpatialEngineContext): void {
    this.state = 'active';
    ctx.sceneManager.clearAllObjects();
    ctx.sceneManager.setFloorVisible(true);
    ctx.camera.setPresetView('front');
    ctx.particles.setVisible(true);
    ctx.particles.setActiveCount(ctx.core.getPerformanceProfile().maxParticles);
    ctx.particles.setBehavior('vortex');
    ctx.particles.setColor('#00E5FF');
    ctx.particles.field.intensity = 1.25;
    if (this.beaconGroup) this.beaconGroup.visible = true;
  }

  update(dtSec: number, frame: NexusFrame | null, ctx: SpatialEngineContext): void {
    this.elapsedSec += dtSec;
    const hands = frame?.hands.list ?? [];
    const attractors: Vec3[] = [];

    if (hands.length > 0) {
      hands.forEach((h, idx) => {
        const pt = ctx.mapper.projectToDefaultPlane(h.palmCenterInteraction);
        attractors.push({ x: pt.x, y: pt.y, z: pt.z });
        const beacon = this.beacons[idx];
        if (beacon) {
          beacon.visible = true;
          beacon.position.copy(pt);
          beacon.quaternion.copy(ctx.camera.camera.quaternion);
          beacon.scale.setScalar(1 + h.pinchStrength * 0.5);
        }
      });
      for (let i = hands.length; i < this.beacons.length; i++) {
        this.beacons[i].visible = false;
      }
    } else {
      // Atrator orbital suave para feedback visual contínuo mesmo em idle
      const ax = Math.cos(this.elapsedSec * 0.7) * 2.1;
      const ay = 2.4 + Math.sin(this.elapsedSec * 1.1) * 0.65;
      const az = Math.sin(this.elapsedSec * 0.7) * 1.4;
      attractors.push({ x: ax, y: ay, z: az });
      if (this.beacons[0]) {
        this.beacons[0].visible = true;
        this.beacons[0].position.set(ax, ay, az);
        this.beacons[0].quaternion.copy(ctx.camera.camera.quaternion);
      }
      if (this.beacons[1]) this.beacons[1].visible = false;
    }

    this.activeAttractorsCount = attractors.length;
    ctx.particles.step(dtSec, attractors);
  }

  onGestureEvent(evt: GestureEventPayload, ctx: SpatialEngineContext): void {
    if (evt.phase !== 'START') return;
    if (evt.type === 'PINCH' || evt.type === 'GRAB') {
      ctx.particles.setBehavior('attract');
      ctx.particles.setColor('#00E5FF');
    } else if (evt.type === 'OPEN_PALM') {
      ctx.particles.setBehavior('repel');
      ctx.particles.setColor('#8B5CF6');
    } else if (evt.type === 'TWO_HAND_ROTATE' || evt.type === 'TWO_HAND_SCALE') {
      ctx.particles.setBehavior('vortex');
      ctx.particles.setColor('#00E5FF');
    } else if (evt.type === 'SWIPE' && evt.position) {
      const center = ctx.mapper.projectToDefaultPlane(evt.position);
      ctx.particles.spawnBurst({ x: center.x, y: center.y, z: center.z }, 320, '#E8F4FF');
      ctx.audio.procedural.playPing(620, 0.14, 0.045);
    }
  }

  deactivate(): void {
    if (this.beaconGroup) this.beaconGroup.visible = false;
    this.state = 'initialized';
  }

  reset(ctx: SpatialEngineContext): void {
    ctx.particles.reset();
    ctx.particles.setBehavior('vortex');
  }

  dispose(ctx: SpatialEngineContext): void {
    if (this.beaconGroup) {
      ctx.sceneManager.scene.remove(this.beaconGroup);
      ctx.resources.releaseObject3D(this.beaconGroup);
      this.beaconGroup = null;
      this.beacons = [];
    }
    this.state = 'disposed';
  }
}

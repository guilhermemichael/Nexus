import * as THREE from 'three';
import type { GestureEventPayload, NexusFrame, SensorModality } from '@core/contracts';
import type {
  ExperienceOperationalState,
  SpatialEngineContext,
  SpatialExperience,
} from '../contracts';

export type OrbitalSimulationMode = 'stylized-procedural' | 'nbody-approximation';

interface OrbitalBody {
  readonly mesh: THREE.Mesh;
  readonly trailLine: THREE.Line;
  readonly trailPositions: Float32Array;
  readonly baseRadius: number;
  readonly eccentricity: number;
  readonly baseSpeed: number;
  readonly inclinationRad: number;
  angleRad: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  trailWriteIndex: number;
  trailFilled: boolean;
}

const TRAIL_POINTS = 64;

export class OrbitalSystemExperience implements SpatialExperience {
  readonly id = 'orbital-system' as const;
  readonly name = 'Orbital System';
  readonly description =
    'Sistema orbital interativo com diferenciação explícita entre órbita procedural estilizada e aproximação simplética N-Body; controle velocidade, escala, inclinação e atração com as mãos.';
  readonly requiredSensors: readonly SensorModality[] = ['hands'];

  private state: ExperienceOperationalState = 'idle';
  private mode: OrbitalSimulationMode = 'stylized-procedural';
  private rootGroup: THREE.Group | null = null;
  private starMesh: THREE.Mesh | null = null;
  private diskRing: THREE.Mesh | null = null;
  private bodies: OrbitalBody[] = [];

  private centerPos = new THREE.Vector3(0, 2.5, 0);
  private targetCenter = new THREE.Vector3(0, 2.5, 0);
  private radiusScale = 1.0;
  private speedMultiplier = 1.0;
  private inclinationBoostRad = 0.0;
  private centralGravityStrength = 9.5;

  getState(): ExperienceOperationalState {
    return this.state;
  }

  getSimulationMode(): OrbitalSimulationMode {
    return this.mode;
  }

  setSimulationMode(mode: OrbitalSimulationMode): void {
    this.mode = mode;
    if (mode === 'nbody-approximation') {
      this.syncNBodyVelocities();
    }
  }

  getParameters(): {
    mode: OrbitalSimulationMode;
    speedMultiplier: number;
    radiusScale: number;
    centralGravityStrength: number;
  } {
    return {
      mode: this.mode,
      speedMultiplier: this.speedMultiplier,
      radiusScale: this.radiusScale,
      centralGravityStrength: this.centralGravityStrength,
    };
  }

  setParameters(partial: Partial<{ speedMultiplier: number; radiusScale: number; centralGravityStrength: number }>): void {
    if (partial.speedMultiplier !== undefined) {
      this.speedMultiplier = Math.max(0.2, Math.min(3.5, partial.speedMultiplier));
    }
    if (partial.radiusScale !== undefined) {
      this.radiusScale = Math.max(0.55, Math.min(2.0, partial.radiusScale));
    }
    if (partial.centralGravityStrength !== undefined) {
      this.centralGravityStrength = Math.max(2.0, Math.min(24.0, partial.centralGravityStrength));
    }
  }

  getMetrics(): Readonly<Record<string, string | number | boolean>> {
    return {
      model: this.mode === 'stylized-procedural' ? 'Estilizado Procedural (Não-Físico)' : 'Aproximação Simplética N-Body',
      orbitalBodies: this.bodies.length,
      speedX: Number(this.speedMultiplier.toFixed(2)),
      scaleX: Number(this.radiusScale.toFixed(2)),
    };
  }

  initialize(ctx: SpatialEngineContext): void {
    const group = new THREE.Group();

    const starGeo = ctx.resources.acquireGeometry(new THREE.SphereGeometry(0.46, 32, 24));
    const starMat = ctx.resources.acquireMaterial(
      new THREE.MeshStandardMaterial({
        color: '#E8F4FF',
        emissive: '#00E5FF',
        emissiveIntensity: 1.4,
        roughness: 0.2,
      })
    );
    const starMesh = new THREE.Mesh(starGeo, starMat);
    group.add(starMesh);

    const ringGeo = ctx.resources.acquireGeometry(new THREE.RingGeometry(1.15, 3.4, 64));
    const ringMat = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#8B5CF6',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      })
    );
    const diskRing = new THREE.Mesh(ringGeo, ringMat);
    diskRing.rotation.x = Math.PI / 2;
    group.add(diskRing);

    const specs = [
      { r: 1.25, e: 0.08, speed: 1.55, inc: 0.08, size: 0.14, color: '#00E5FF' },
      { r: 1.85, e: 0.16, speed: 1.12, inc: -0.18, size: 0.19, color: '#8B5CF6' },
      { r: 2.45, e: 0.12, speed: 0.82, inc: 0.22, size: 0.24, color: '#E8F4FF' },
      { r: 3.1, e: 0.22, speed: 0.58, inc: -0.14, size: 0.17, color: '#00E5FF' },
      { r: 3.65, e: 0.1, speed: 0.44, inc: 0.3, size: 0.21, color: '#8B5CF6' },
    ];

    const bodies: OrbitalBody[] = [];
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      const geo = ctx.resources.acquireGeometry(new THREE.SphereGeometry(s.size, 20, 16));
      const mat = ctx.resources.acquireMaterial(
        new THREE.MeshStandardMaterial({
          color: s.color,
          emissive: s.color,
          emissiveIntensity: 0.38,
          roughness: 0.3,
          metalness: 0.5,
        })
      );
      const mesh = new THREE.Mesh(geo, mat);

      const trailPositions = new Float32Array(TRAIL_POINTS * 3);
      const trailGeo = ctx.resources.acquireGeometry(new THREE.BufferGeometry());
      trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
      const trailMat = ctx.resources.acquireMaterial(
        new THREE.LineBasicMaterial({ color: s.color, transparent: true, opacity: 0.45 })
      );
      const trailLine = new THREE.Line(trailGeo, trailMat);
      trailLine.frustumCulled = false;

      group.add(mesh, trailLine);
      const angle = (i / specs.length) * Math.PI * 2;
      bodies.push({
        mesh,
        trailLine,
        trailPositions,
        baseRadius: s.r,
        eccentricity: s.e,
        baseSpeed: s.speed,
        inclinationRad: s.inc,
        angleRad: angle,
        pos: new THREE.Vector3(Math.cos(angle) * s.r, 0, Math.sin(angle) * s.r),
        vel: new THREE.Vector3(),
        trailWriteIndex: 0,
        trailFilled: false,
      });
    }

    group.visible = false;
    ctx.sceneManager.scene.add(group);

    this.rootGroup = group;
    this.starMesh = starMesh;
    this.diskRing = diskRing;
    this.bodies = bodies;
    this.syncNBodyVelocities();
    this.state = 'initialized';
  }

  activate(ctx: SpatialEngineContext): void {
    this.state = 'active';
    ctx.sceneManager.clearAllObjects();
    ctx.sceneManager.setFloorVisible(false);
    ctx.camera.setPresetView('orbital');
    ctx.particles.setVisible(true);
    ctx.particles.setBehavior('orbital');
    ctx.particles.setColor('#00E5FF');
    this.resetInternal();
    if (this.rootGroup) this.rootGroup.visible = true;
  }

  update(dtSec: number, frame: NexusFrame | null, ctx: SpatialEngineContext): void {
    if (!this.rootGroup) return;
    const dt = Math.min(0.05, Math.max(0.001, dtSec));

    const hands = frame?.hands.list ?? [];
    const rel = frame?.hands.relation ?? null;

    if (rel && hands.length >= 2) {
      const mid = ctx.mapper.projectToDefaultPlane(rel.midpointInteraction);
      this.targetCenter.copy(mid);
      this.radiusScale = Math.max(0.6, Math.min(1.85, rel.distanceAspectCorrected * 2.3));
      this.inclinationBoostRad = Math.max(-0.55, Math.min(0.55, rel.rollAngleRad * 0.5));
    } else if (hands.length === 1) {
      const h = hands[0];
      const pt = ctx.mapper.projectToDefaultPlane(h.palmCenterInteraction);
      this.targetCenter.lerp(pt, 0.25);
      this.inclinationBoostRad = h.palmCenterInteraction.y * 0.38;
    } else {
      this.targetCenter.set(0, 2.5, 0);
    }

    this.centerPos.lerp(this.targetCenter, Math.min(1, dt * 5));
    this.rootGroup.position.copy(this.centerPos);

    if (this.starMesh) {
      this.starMesh.rotation.y += dt * 0.7;
    }
    if (this.diskRing) {
      this.diskRing.rotation.y = this.inclinationBoostRad;
      this.diskRing.scale.setScalar(this.radiusScale);
    }

    for (const b of this.bodies) {
      if (this.mode === 'stylized-procedural') {
        b.angleRad += dt * b.baseSpeed * this.speedMultiplier;
        const a = b.baseRadius * this.radiusScale;
        const r = (a * (1 - b.eccentricity * b.eccentricity)) / (1 + b.eccentricity * Math.cos(b.angleRad));
        const inc = b.inclinationRad + this.inclinationBoostRad;
        const x = Math.cos(b.angleRad) * r;
        const z = Math.sin(b.angleRad) * r;
        const y = Math.sin(b.angleRad) * r * Math.sin(inc);
        b.pos.set(x, y, z);
      } else {
        // Integração simplética aproximada sob atração central (-GM * r / (|r|^2 + eps)^(3/2))
        const r2 = b.pos.lengthSq() + 0.18;
        const invR3 = 1 / (r2 * Math.sqrt(r2));
        const accelMag = -this.centralGravityStrength * invR3;
        b.vel.addScaledVector(b.pos, accelMag * dt * this.speedMultiplier);
        b.pos.addScaledVector(b.vel, dt * this.speedMultiplier);
        if (b.pos.length() > 7.5 || b.pos.length() < 0.55) {
          this.resetBodyNBody(b);
        }
      }

      b.mesh.position.copy(b.pos);
      this.pushTrailPoint(b, b.pos);
    }

    ctx.particles.step(dt, [{ x: this.centerPos.x, y: this.centerPos.y, z: this.centerPos.z }]);
  }

  onGestureEvent(evt: GestureEventPayload): void {
    if (evt.type === 'TWO_HAND_ROTATE' && evt.phase === 'UPDATE' && typeof evt.value === 'number') {
      this.speedMultiplier = Math.max(0.3, Math.min(3.0, 1.0 + Math.abs(evt.value)));
    } else if (evt.type === 'SWIPE' && evt.phase === 'START') {
      this.setSimulationMode(
        this.mode === 'stylized-procedural' ? 'nbody-approximation' : 'stylized-procedural'
      );
    }
  }

  deactivate(ctx: SpatialEngineContext): void {
    if (this.rootGroup) this.rootGroup.visible = false;
    ctx.sceneManager.setFloorVisible(true);
    this.state = 'initialized';
  }

  reset(): void {
    this.resetInternal();
  }

  dispose(ctx: SpatialEngineContext): void {
    if (this.rootGroup) {
      ctx.sceneManager.scene.remove(this.rootGroup);
      ctx.resources.releaseObject3D(this.rootGroup);
      this.rootGroup = null;
      this.bodies = [];
    }
    this.starMesh = null;
    this.diskRing = null;
    this.state = 'disposed';
  }

  private pushTrailPoint(b: OrbitalBody, p: THREE.Vector3): void {
    if (!b.trailFilled) {
      for (let i = 0; i < TRAIL_POINTS; i++) {
        b.trailPositions[i * 3] = p.x;
        b.trailPositions[i * 3 + 1] = p.y;
        b.trailPositions[i * 3 + 2] = p.z;
      }
      b.trailFilled = true;
    } else {
      b.trailPositions.copyWithin(0, 3);
      const last = (TRAIL_POINTS - 1) * 3;
      b.trailPositions[last] = p.x;
      b.trailPositions[last + 1] = p.y;
      b.trailPositions[last + 2] = p.z;
    }
    b.trailLine.geometry.attributes.position.needsUpdate = true;
  }

  private syncNBodyVelocities(): void {
    for (const b of this.bodies) {
      this.resetBodyNBody(b);
    }
  }

  private resetBodyNBody(b: OrbitalBody): void {
    const r = b.baseRadius * this.radiusScale;
    const speed = Math.sqrt(this.centralGravityStrength / Math.max(0.5, r));
    const c = Math.cos(b.angleRad);
    const s = Math.sin(b.angleRad);
    b.pos.set(c * r, Math.sin(b.inclinationRad) * s * r * 0.5, s * r);
    b.vel.set(-s * speed, Math.sin(b.inclinationRad) * c * speed * 0.4, c * speed);
    b.trailFilled = false;
  }

  private resetInternal(): void {
    this.centerPos.set(0, 2.5, 0);
    this.targetCenter.set(0, 2.5, 0);
    this.radiusScale = 1.0;
    this.speedMultiplier = 1.0;
    this.inclinationBoostRad = 0;
    this.centralGravityStrength = 9.5;
    this.syncNBodyVelocities();
  }
}

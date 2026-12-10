import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Vec3 } from '@core/contracts';
import { sharedClock } from '@core/time/Clock';
import type { PhysicsBodyKind, SpatialGeometryKind } from '../types';
import type { ResourceManager } from '../resources/ResourceManager';

export interface ContinuousForceField {
  readonly id: string;
  readonly kind: 'radial' | 'directional-body';
  readonly origin?: Vec3;
  readonly targetBodyId?: string;
  readonly forceVec?: Vec3; // Newtons (N)
  readonly strength?: number; // + atrai, - repele (N)
  readonly radius?: number;
  readonly expiresAtEpochMs: number;
}

export interface PhysicsBodyRecord {
  readonly id: string;
  readonly geometry: SpatialGeometryKind;
  readonly body: RAPIER.RigidBody;
  readonly originalKind: PhysicsBodyKind;
  appliedColliderScale: number;
  baseMass: number;
  friction: number;
  restitution: number;
  prevPos: THREE.Vector3;
  currPos: THREE.Vector3;
  prevRot: THREE.Quaternion;
  currRot: THREE.Quaternion;
  isKinematicOverride: boolean;
}

export class ColliderManager {
  private readonly scaleRebuildThreshold = 0.06;

  buildColliderDesc(geometry: SpatialGeometryKind, scale: number): RAPIER.ColliderDesc {
    const s = Math.max(0.25, Math.min(3.0, scale));
    switch (geometry) {
      case 'sphere':
      case 'icosahedron':
      case 'octahedron':
        return RAPIER.ColliderDesc.ball(0.45 * s);
      case 'box':
        return RAPIER.ColliderDesc.cuboid(0.42 * s, 0.42 * s, 0.42 * s);
      case 'cylinder':
        return RAPIER.ColliderDesc.cylinder(0.45 * s, 0.35 * s);
      case 'torus':
        return RAPIER.ColliderDesc.cylinder(0.18 * s, 0.55 * s);
    }
  }

  estimateHalfHeight(geometry: SpatialGeometryKind, scale: number): number {
    const s = Math.max(0.25, Math.min(3.0, scale));
    return geometry === 'torus' ? 0.22 * s : 0.46 * s;
  }

  /**
   * Estratégia de atualização controlada de colisor no Rapier:
   * - Evita recriação a cada frame durante escala bimanual exigindo delta relativo >= 6% (ou forceCommit=true).
   * - Preserva atrito, restituição, velocidade linear/angular e impede interpenetração com o solo (y=0).
   */
  updateScaleControlled(
    world: RAPIER.World,
    rec: PhysicsBodyRecord,
    targetScale: number,
    forceCommit = false
  ): boolean {
    const clamped = Math.max(0.35, Math.min(3.0, targetScale));
    const relDelta =
      Math.abs(clamped - rec.appliedColliderScale) / Math.max(0.1, rec.appliedColliderScale);
    if (!forceCommit && relDelta < this.scaleRebuildThreshold) {
      return false;
    }

    const linvel = rec.body.linvel();
    const angvel = rec.body.angvel();
    const pos = rec.body.translation();

    for (let i = rec.body.numColliders() - 1; i >= 0; i--) {
      world.removeCollider(rec.body.collider(i), false);
    }

    const desc = this.buildColliderDesc(rec.geometry, clamped)
      .setFriction(rec.friction)
      .setRestitution(rec.restitution);

    if (rec.originalKind === 'dynamic') {
      const scaledMass = Math.max(0.2, Math.min(80, rec.baseMass * Math.pow(clamped, 1.5)));
      desc.setMass(scaledMass);
    }

    world.createCollider(desc, rec.body);
    rec.appliedColliderScale = clamped;

    const minY = this.estimateHalfHeight(rec.geometry, clamped) + 0.02;
    if (pos.y < minY) {
      rec.body.setTranslation({ x: pos.x, y: minY, z: pos.z }, true);
      rec.currPos.y = minY;
      rec.prevPos.y = minY;
    }

    if (!rec.isKinematicOverride) {
      rec.body.setLinvel(linvel, true);
      rec.body.setAngvel(angvel, true);
    }
    rec.body.wakeUp();
    return true;
  }
}

export class ForceFieldManager {
  private readonly fields = new Map<string, ContinuousForceField>();

  upsertField(field: ContinuousForceField): void {
    this.fields.set(field.id, field);
  }

  removeField(id: string): void {
    this.fields.delete(id);
  }

  clear(): void {
    this.fields.clear();
  }

  listActive(nowEpochMs = sharedClock.nowEpochMs()): readonly ContinuousForceField[] {
    const out: ContinuousForceField[] = [];
    for (const [id, f] of this.fields.entries()) {
      if (f.expiresAtEpochMs <= nowEpochMs) {
        this.fields.delete(id);
      } else {
        out.push(f);
      }
    }
    return out;
  }

  /** Executado estritamente dentro de cada substep de fixed timestep (1/60s) para consistência entre 15/24/30 Hz. */
  applyAll(bodies: Map<string, PhysicsBodyRecord>, fixedStepSec: number, nowEpochMs: number): void {
    for (const [id, field] of this.fields.entries()) {
      if (field.expiresAtEpochMs <= nowEpochMs) {
        this.fields.delete(id);
        continue;
      }

      if (field.kind === 'directional-body' && field.targetBodyId && field.forceVec) {
        const rec = bodies.get(field.targetBodyId);
        if (!rec || rec.originalKind !== 'dynamic' || rec.isKinematicOverride) continue;
        rec.body.applyImpulse(
          {
            x: clamp(field.forceVec.x * fixedStepSec, -15, 15),
            y: clamp(field.forceVec.y * fixedStepSec, -15, 15),
            z: clamp(field.forceVec.z * fixedStepSec, -15, 15),
          },
          true
        );
      } else if (field.kind === 'radial' && field.origin && field.strength && field.radius) {
        for (const rec of bodies.values()) {
          if (rec.originalKind !== 'dynamic' || rec.isKinematicOverride) continue;
          const t = rec.body.translation();
          const dx = field.origin.x - t.x;
          const dy = field.origin.y - t.y;
          const dz = field.origin.z - t.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > field.radius * field.radius || d2 < 0.04) continue;
          const dist = Math.sqrt(d2);
          const falloff = 1 - dist / field.radius;
          const impulseMag = clamp(field.strength * falloff * fixedStepSec, -12, 12);
          rec.body.applyImpulse(
            { x: (dx / dist) * impulseMag, y: (dy / dist) * impulseMag, z: (dz / dist) * impulseMag },
            true
          );
        }
      }
    }
  }
}

export class PhysicsDebugRenderer {
  readonly lines: THREE.LineSegments;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.LineBasicMaterial;

  constructor(private readonly resources: ResourceManager) {
    this.geometry = resources.acquireGeometry(new THREE.BufferGeometry());
    this.material = resources.acquireMaterial(
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.78 })
    );
    this.lines = new THREE.LineSegments(this.geometry, this.material);
    this.lines.visible = false;
    this.lines.frustumCulled = false;
  }

  setVisible(visible: boolean): void {
    this.lines.visible = visible;
  }

  isVisible(): boolean {
    return this.lines.visible;
  }

  update(world: RAPIER.World | null): void {
    if (!this.lines.visible || !world) return;
    const buffers = world.debugRender();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(buffers.vertices, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(buffers.colors, 4));
  }

  dispose(): void {
    this.resources.releaseGeometry(this.geometry);
    this.resources.releaseMaterial(this.material);
  }
}

export class PhysicsWorld {
  readonly colliders = new ColliderManager();
  readonly forceFields = new ForceFieldManager();

  private world: RAPIER.World | null = null;
  private initGen = 0;
  private initPromise: Promise<void> | null = null;
  private disposed = false;
  private readonly bodies = new Map<string, PhysicsBodyRecord>();
  private readonly fixedStepSec = 1 / 60;
  private accumulatorSec = 0;
  private readonly maxSubsteps = 4;
  private readonly maxThrowSpeed = 14;
  private lastStepTimeMs = 0;
  private gravity: Vec3 = { x: 0, y: -9.81, z: 0 };

  /** Inicialização assíncrona concorrente segura com proteção contra dispose() em trânsito. */
  async initialize(initialGravity: Vec3 = { x: 0, y: -9.81, z: 0 }): Promise<void> {
    if (this.disposed) {
      throw new Error('PhysicsWorld já foi descartado e não pode ser reinicializado.');
    }
    if (this.world) return;
    if (this.initPromise) return this.initPromise;

    const myGen = ++this.initGen;
    this.gravity = { ...initialGravity };

    this.initPromise = (async () => {
      await RAPIER.init();
      if (this.disposed || myGen !== this.initGen) {
        return;
      }
      const w = new RAPIER.World(this.gravity);
      w.timestep = this.fixedStepSec;
      this.world = w;
      this.createArenaBounds();
    })();

    try {
      await this.initPromise;
    } finally {
      if (myGen === this.initGen) {
        this.initPromise = null;
      }
    }
  }

  isReady(): boolean {
    return !this.disposed && this.world !== null;
  }

  getRawWorld(): RAPIER.World | null {
    return this.world;
  }

  getGravity(): Vec3 {
    return { ...this.gravity };
  }

  setGravity(g: Vec3): void {
    this.gravity = {
      x: clamp(Number.isFinite(g.x) ? g.x : 0, -25, 25),
      y: clamp(Number.isFinite(g.y) ? g.y : -9.81, -25, 25),
      z: clamp(Number.isFinite(g.z) ? g.z : 0, -25, 25),
    };
    if (this.world) {
      this.world.gravity = this.gravity;
      for (const rec of this.bodies.values()) rec.body.wakeUp();
    }
  }

  createBody(params: {
    id: string;
    geometry: SpatialGeometryKind;
    kind: PhysicsBodyKind;
    position: Vec3;
    scale: number;
    mass: number;
    friction: number;
    restitution: number;
  }): number {
    if (!this.world) throw new Error('PhysicsWorld não inicializado.');

    const desc =
      params.kind === 'static'
        ? RAPIER.RigidBodyDesc.fixed()
        : params.kind === 'kinematic'
          ? RAPIER.RigidBodyDesc.kinematicPositionBased()
          : RAPIER.RigidBodyDesc.dynamic()
              .setLinearDamping(0.28)
              .setAngularDamping(0.35)
              .setCcdEnabled(true);

    desc.setTranslation(params.position.x, params.position.y, params.position.z);
    const body = this.world.createRigidBody(desc);
    const safeMass = clamp(params.mass, 0.1, 100);
    const safeFriction = clamp(params.friction, 0, 2);
    const safeRestitution = clamp(params.restitution, 0, 1.05);

    const colliderDesc = this.colliders
      .buildColliderDesc(params.geometry, params.scale)
      .setFriction(safeFriction)
      .setRestitution(safeRestitution);
    if (params.kind === 'dynamic') colliderDesc.setMass(safeMass);
    this.world.createCollider(colliderDesc, body);

    const pos = new THREE.Vector3(params.position.x, params.position.y, params.position.z);
    const rot = new THREE.Quaternion();
    this.bodies.set(params.id, {
      id: params.id,
      geometry: params.geometry,
      body,
      originalKind: params.kind,
      appliedColliderScale: params.scale,
      baseMass: safeMass,
      friction: safeFriction,
      restitution: safeRestitution,
      prevPos: pos.clone(),
      currPos: pos.clone(),
      prevRot: rot.clone(),
      currRot: rot.clone(),
      isKinematicOverride: false,
    });
    return body.handle;
  }

  updateBodyScale(id: string, targetScale: number, forceCommit = false): boolean {
    const rec = this.bodies.get(id);
    if (!rec || !this.world) return false;
    return this.colliders.updateScaleControlled(this.world, rec, targetScale, forceCommit);
  }

  isBodyKinematicOverride(id: string): boolean {
    return this.bodies.get(id)?.isKinematicOverride ?? false;
  }

  beginKinematicControl(id: string): void {
    const rec = this.bodies.get(id);
    if (!rec || rec.originalKind === 'static') return;
    rec.isKinematicOverride = true;
    rec.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    rec.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  setKinematicTarget(id: string, position: Vec3, rotation?: THREE.Quaternion): void {
    const rec = this.bodies.get(id);
    if (!rec || !rec.isKinematicOverride) return;
    const minY = this.colliders.estimateHalfHeight(rec.geometry, rec.appliedColliderScale) + 0.02;
    const clamped = {
      x: clamp(Number.isFinite(position.x) ? position.x : rec.currPos.x, -5.4, 5.4),
      y: clamp(Number.isFinite(position.y) ? position.y : rec.currPos.y, minY, 6.4),
      z: clamp(Number.isFinite(position.z) ? position.z : rec.currPos.z, -4.6, 4.6),
    };
    rec.body.setNextKinematicTranslation(clamped);
    if (rotation) {
      rec.body.setNextKinematicRotation({
        x: rotation.x,
        y: rotation.y,
        z: rotation.z,
        w: rotation.w,
      });
    }
  }

  endKinematicControl(id: string, releaseVelocity?: Vec3): void {
    const rec = this.bodies.get(id);
    if (!rec || !rec.isKinematicOverride) return;
    rec.isKinematicOverride = false;

    if (rec.originalKind === 'dynamic') {
      rec.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      if (releaseVelocity) {
        const vx = Number.isFinite(releaseVelocity.x) ? releaseVelocity.x : 0;
        const vy = Number.isFinite(releaseVelocity.y) ? releaseVelocity.y : 0;
        const vz = Number.isFinite(releaseVelocity.z) ? releaseVelocity.z : 0;
        const speed = Math.hypot(vx, vy, vz);
        const factor = speed > this.maxThrowSpeed ? this.maxThrowSpeed / speed : 1;
        rec.body.setLinvel({ x: vx * factor, y: vy * factor, z: vz * factor }, true);
      } else {
        rec.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      }
      rec.body.wakeUp();
    }
  }

  /** Impulso instantâneo (N·s). Diferenciado explicitamente de força contínua via ForceFieldManager. */
  applyImpulse(id: string, impulseNs: Vec3): boolean {
    const rec = this.bodies.get(id);
    if (!rec || rec.originalKind !== 'dynamic' || rec.isKinematicOverride) return false;
    rec.body.applyImpulse(
      {
        x: clamp(impulseNs.x, -40, 40),
        y: clamp(impulseNs.y, -40, 40),
        z: clamp(impulseNs.z, -40, 40),
      },
      true
    );
    return true;
  }

  getBodyPosition(id: string): Vec3 | null {
    const rec = this.bodies.get(id);
    if (!rec) return null;
    const t = rec.body.translation();
    return { x: t.x, y: t.y, z: t.z };
  }

  getBodyLinearVelocity(id: string): Vec3 | null {
    const rec = this.bodies.get(id);
    if (!rec) return null;
    const v = rec.body.linvel();
    return { x: v.x, y: v.y, z: v.z };
  }

  removeBody(id: string): void {
    const rec = this.bodies.get(id);
    if (!rec || !this.world) return;
    this.world.removeRigidBody(rec.body);
    this.bodies.delete(id);
  }

  step(frameDeltaSec: number, nowEpochMs = sharedClock.nowEpochMs()): { alpha: number; stepTimeMs: number } {
    if (!this.world) return { alpha: 0, stepTimeMs: 0 };
    const t0 = performance.now();
    this.accumulatorSec += Math.min(0.1, Math.max(0, frameDeltaSec));

    let substeps = 0;
    while (this.accumulatorSec >= this.fixedStepSec && substeps < this.maxSubsteps) {
      for (const rec of this.bodies.values()) {
        rec.prevPos.copy(rec.currPos);
        rec.prevRot.copy(rec.currRot);
      }

      this.forceFields.applyAll(this.bodies, this.fixedStepSec, nowEpochMs);
      this.world.step();

      for (const rec of this.bodies.values()) {
        const t = rec.body.translation();
        const r = rec.body.rotation();
        rec.currPos.set(t.x, t.y, t.z);
        rec.currRot.set(r.x, r.y, r.z, r.w);
      }

      this.accumulatorSec -= this.fixedStepSec;
      substeps++;
    }

    if (substeps === this.maxSubsteps) this.accumulatorSec = 0;
    this.lastStepTimeMs = performance.now() - t0;
    return { alpha: this.accumulatorSec / this.fixedStepSec, stepTimeMs: this.lastStepTimeMs };
  }

  syncMeshInterpolated(id: string, mesh: THREE.Object3D, alpha: number): void {
    const rec = this.bodies.get(id);
    if (!rec) return;
    mesh.position.lerpVectors(rec.prevPos, rec.currPos, alpha);
    mesh.quaternion.slerpQuaternions(rec.prevRot, rec.currRot, alpha);
  }

  getLastStepTimeMs(): number {
    return this.lastStepTimeMs;
  }

  clearAllBodies(): void {
    this.forceFields.clear();
    for (const id of [...this.bodies.keys()]) {
      this.removeBody(id);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.initGen++;
    this.forceFields.clear();
    this.bodies.clear();
    if (this.world) {
      this.world.free();
      this.world = null;
    }
    this.initPromise = null;
  }

  private createArenaBounds(): void {
    if (!this.world) return;
    const addWall = (px: number, py: number, pz: number, hx: number, hy: number, hz: number) => {
      const rb = this.world!.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(px, py, pz));
      this.world!.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz).setFriction(0.6).setRestitution(0.35),
        rb
      );
    };
    addWall(0, -0.25, 0, 7, 0.25, 6);
    addWall(-6.2, 3.5, 0, 0.25, 4, 6);
    addWall(6.2, 3.5, 0, 0.25, 4, 6);
    addWall(0, 3.5, -5.2, 7, 4, 0.25);
    addWall(0, 3.5, 5.2, 7, 4, 0.25);
    addWall(0, 7.2, 0, 7, 0.25, 6);
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

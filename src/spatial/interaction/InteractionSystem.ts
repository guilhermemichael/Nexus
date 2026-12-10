import * as THREE from 'three';
import type { GestureEventPayload, Vec3 } from '@core/contracts';
import { sharedClock } from '@core/time/Clock';
import type {
  InteractionTerminationReason,
  TransformKind,
  TransformSession,
} from '../types';
import type { CameraController, CoordinateMapper } from '../camera/CameraSystem';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { ResourceManager } from '../resources/ResourceManager';
import type { SceneManager, SpatialObject } from '../scene/SceneSystem';

export class SpatialCursor {
  readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.RingGeometry;
  private readonly material: THREE.MeshBasicMaterial;

  constructor(private readonly resources: ResourceManager) {
    this.geometry = resources.acquireGeometry(new THREE.RingGeometry(0.11, 0.16, 28));
    this.material = resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#00E5FF',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
        depthTest: false,
      })
    );
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.visible = false;
    this.mesh.renderOrder = 10;
  }

  update(worldPos: THREE.Vector3 | null, camera: THREE.Camera, isEngaged: boolean): void {
    if (!worldPos) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    this.mesh.position.copy(worldPos);
    this.mesh.quaternion.copy(camera.quaternion);
    this.material.color.set(isEngaged ? '#8B5CF6' : '#00E5FF');
    this.mesh.scale.setScalar(isEngaged ? 1.25 : 1.0);
  }

  dispose(): void {
    this.resources.releaseGeometry(this.geometry);
    this.resources.releaseMaterial(this.material);
  }
}

export class RaycastingService {
  constructor(private readonly mapper: CoordinateMapper) {}

  pickObject(
    interactionPos: Vec3,
    objects: readonly SpatialObject[]
  ): { object: SpatialObject; hitPoint: THREE.Vector3; distance: number } | null {
    const ray = this.mapper.getRayFromInteraction(interactionPos);
    const raycaster = new THREE.Raycaster(ray.origin, ray.direction, 0.1, 100);
    const hits = raycaster.intersectObjects(
      objects.map((o) => o.mesh),
      false
    );
    if (hits.length === 0) return null;
    const hit = hits[0];
    const matched = objects.find((o) => o.mesh === hit.object);
    return matched ? { object: matched, hitPoint: hit.point.clone(), distance: hit.distance } : null;
  }
}

export class SelectionManager {
  private selectedId: string | null = null;
  private readonly selectionHalo: THREE.LineSegments;
  private readonly haloGeo: THREE.EdgesGeometry;
  private readonly haloMat: THREE.LineBasicMaterial;

  constructor(
    private readonly sceneManager: SceneManager,
    private readonly resources: ResourceManager
  ) {
    const box = new THREE.BoxGeometry(1.12, 1.12, 1.12);
    this.haloGeo = resources.acquireGeometry(new THREE.EdgesGeometry(box));
    box.dispose();
    this.haloMat = resources.acquireMaterial(
      new THREE.LineBasicMaterial({ color: '#00E5FF', transparent: true, opacity: 0.72 })
    );
    this.selectionHalo = new THREE.LineSegments(this.haloGeo, this.haloMat);
    this.selectionHalo.visible = false;
    this.sceneManager.scene.add(this.selectionHalo);
  }

  getSelectedId(): string | null {
    return this.selectedId;
  }

  select(objectId: string | null): void {
    if (this.selectedId) {
      const prev = this.sceneManager.registry.get(this.selectedId);
      if (prev) prev.selected = false;
    }
    this.selectedId = objectId;
    if (objectId) {
      const next = this.sceneManager.registry.get(objectId);
      if (next) next.selected = true;
      else this.selectedId = null;
    }
  }

  updateVisual(): void {
    const obj = this.selectedId ? this.sceneManager.registry.get(this.selectedId) : null;
    if (!obj) {
      this.selectionHalo.visible = false;
      return;
    }
    this.selectionHalo.visible = true;
    this.selectionHalo.position.copy(obj.mesh.position);
    this.selectionHalo.quaternion.copy(obj.mesh.quaternion);
    this.selectionHalo.scale.copy(obj.mesh.scale);
    this.haloMat.color.set(obj.lockedBySessionId ? '#8B5CF6' : '#00E5FF');
  }

  dispose(): void {
    this.sceneManager.scene.remove(this.selectionHalo);
    this.resources.releaseGeometry(this.haloGeo);
    this.resources.releaseMaterial(this.haloMat);
  }
}

export class InteractionArbitrator {
  private readonly sessions = new Map<string, TransformSession>();

  canAcquireObject(objectId: string, requestedKind: TransformKind): boolean {
    for (const s of this.sessions.values()) {
      if (s.objectId !== objectId) continue;
      if (
        (s.kind === 'two-hand-scale' && requestedKind === 'two-hand-rotate') ||
        (s.kind === 'two-hand-rotate' && requestedKind === 'two-hand-scale')
      ) {
        return true;
      }
      return false;
    }
    return true;
  }

  hasAnySession(): boolean {
    return this.sessions.size > 0;
  }

  isObjectLocked(objectId: string): boolean {
    for (const s of this.sessions.values()) {
      if (s.objectId === objectId) return true;
    }
    return false;
  }

  registerSession(session: TransformSession): void {
    this.sessions.set(session.sessionId, session);
  }

  getSessionByKind(kind: TransformKind): TransformSession | null {
    for (const s of this.sessions.values()) {
      if (s.kind === kind) return s;
    }
    return null;
  }

  getSessionsForObject(objectId: string): readonly TransformSession[] {
    return Array.from(this.sessions.values()).filter((s) => s.objectId === objectId);
  }

  listSessions(): readonly TransformSession[] {
    return Array.from(this.sessions.values());
  }

  removeSession(sessionId: string): TransformSession | null {
    const s = this.sessions.get(sessionId) ?? null;
    if (s) this.sessions.delete(sessionId);
    return s;
  }
}

interface ActiveGrabRuntime {
  sessionId: string;
  anchorPlanePoint: THREE.Vector3;
  grabOffset: THREE.Vector3;
  smoothedTarget: THREE.Vector3;
  lastTarget: THREE.Vector3;
  filteredVelocity: THREE.Vector3;
  lastUpdateEpochMs: number;
}

export class TransformController {
  readonly arbitrator = new InteractionArbitrator();
  private nextSessionNum = 1;
  private grabRuntime: ActiveGrabRuntime | null = null;
  private twoHandScaleInitialDist: number | null = null;
  private twoHandRotateInitialAngle: number | null = null;

  constructor(
    private readonly sceneManager: SceneManager,
    private readonly physics: PhysicsWorld,
    private readonly selection: SelectionManager,
    private readonly raycaster: RaycastingService,
    private readonly mapper: CoordinateMapper,
    private readonly cameraController: CameraController,
    private readonly cursor: SpatialCursor
  ) {
    this.sceneManager.setOnObjectRemoved((objectId) => {
      this.cancelSessionsForObject(objectId, 'object-removed');
    });
  }

  handleGestureEvent(evt: GestureEventPayload): void {
    if (evt.position && (evt.phase === 'START' || evt.phase === 'UPDATE')) {
      const worldPt = this.mapper.projectToDefaultPlane(evt.position);
      this.cursor.update(
        worldPt,
        this.cameraController.camera,
        evt.type === 'PINCH' || evt.type === 'GRAB'
      );
    }

    if (evt.type === 'POINT' && evt.position && (evt.phase === 'START' || evt.phase === 'UPDATE')) {
      const hit = this.raycaster.pickObject(evt.position, this.sceneManager.registry.list());
      if (hit) this.selection.select(hit.object.id);
      return;
    }

    if (evt.type === 'PINCH' || evt.type === 'GRAB') {
      if (evt.phase === 'START' && evt.position) {
        if (this.grabRuntime) return;
        const picked =
          this.raycaster.pickObject(evt.position, this.sceneManager.registry.list()) ??
          this.findNearestDynamicObject(evt.position, 1.35);
        if (!picked || picked.object.bodyKind === 'static') return;
        if (!this.arbitrator.canAcquireObject(picked.object.id, 'grab')) return;

        const obj = picked.object;
        this.selection.select(obj.id);
        const sessionId = `session-${this.nextSessionNum++}`;
        const session: TransformSession = {
          sessionId,
          objectId: obj.id,
          trackIds: evt.trackId ? [evt.trackId] : [],
          gestureType: evt.type,
          kind: 'grab',
          owner: 'hand-gesture',
          startedAtEpochMs: evt.timestampEpochMs,
          initialPosition: obj.mesh.position.clone(),
          initialRotation: obj.mesh.quaternion.clone(),
          initialScale: obj.scale,
          currentScale: obj.scale,
        };

        this.arbitrator.registerSession(session);
        obj.lockedBySessionId = sessionId;
        this.physics.beginKinematicControl(obj.id);

        const anchorPlanePoint = obj.mesh.position.clone();
        const initialProjected = this.mapper.projectOntoCameraPlane(evt.position, anchorPlanePoint, 0);
        const grabOffset = obj.mesh.position.clone().sub(initialProjected);

        this.grabRuntime = {
          sessionId,
          anchorPlanePoint,
          grabOffset,
          smoothedTarget: obj.mesh.position.clone(),
          lastTarget: obj.mesh.position.clone(),
          filteredVelocity: new THREE.Vector3(),
          lastUpdateEpochMs: evt.timestampEpochMs,
        };
        return;
      }

      if (evt.phase === 'UPDATE' && evt.position && this.grabRuntime) {
        const session = this.arbitrator.getSessionByKind('grab');
        if (!session || (evt.trackId && session.trackIds.length > 0 && !session.trackIds.includes(evt.trackId))) {
          return;
        }

        const rawProjected = this.mapper.projectOntoCameraPlane(
          evt.position,
          this.grabRuntime.anchorPlanePoint,
          evt.position.z * 0.45
        );
        const desired = rawProjected.add(this.grabRuntime.grabOffset);

        if (!Number.isFinite(desired.x) || !Number.isFinite(desired.y) || !Number.isFinite(desired.z)) {
          return;
        }
        const maxStepDist = 0.85;
        const delta = desired.clone().sub(this.grabRuntime.smoothedTarget);
        if (delta.length() > maxStepDist) {
          delta.setLength(maxStepDist);
        }
        const alpha = Math.min(0.65, 0.28 + delta.length() * 0.45);
        this.grabRuntime.smoothedTarget.addScaledVector(delta, alpha);

        const dtSec = Math.max(0.008, (evt.timestampEpochMs - this.grabRuntime.lastUpdateEpochMs) / 1000);
        const instVel = this.grabRuntime.smoothedTarget
          .clone()
          .sub(this.grabRuntime.lastTarget)
          .divideScalar(dtSec);

        this.grabRuntime.filteredVelocity.lerp(instVel.clampLength(0, 14), 0.35);
        this.grabRuntime.lastTarget.copy(this.grabRuntime.smoothedTarget);
        this.grabRuntime.lastUpdateEpochMs = evt.timestampEpochMs;

        this.physics.setKinematicTarget(session.objectId, this.grabRuntime.smoothedTarget);
        return;
      }

      if ((evt.phase === 'END' || evt.phase === 'CANCEL') && this.grabRuntime) {
        const session = this.arbitrator.getSessionByKind('grab');
        if (!session || (evt.trackId && session.trackIds.length > 0 && !session.trackIds.includes(evt.trackId))) {
          return;
        }
        const reason: InteractionTerminationReason =
          evt.phase === 'END'
            ? 'completed'
            : evt.reason === 'watchdog-timeout'
              ? 'watchdog'
              : 'tracking-lost';
        const vel =
          evt.phase === 'END'
            ? {
                x: this.grabRuntime.filteredVelocity.x,
                y: this.grabRuntime.filteredVelocity.y,
                z: this.grabRuntime.filteredVelocity.z,
              }
            : { x: 0, y: 0, z: 0 };
        this.finishSession(session.sessionId, reason, vel);
        return;
      }
    }

    if (evt.type === 'TWO_HAND_SCALE') {
      if (evt.phase === 'START' && typeof evt.value === 'number' && evt.value > 0.02) {
        const selId = this.selection.getSelectedId();
        const obj = selId ? this.sceneManager.registry.get(selId) : null;
        if (!obj || !this.arbitrator.canAcquireObject(obj.id, 'two-hand-scale')) return;

        const sessionId = `session-${this.nextSessionNum++}`;
        const session: TransformSession = {
          sessionId,
          objectId: obj.id,
          trackIds: evt.trackId ? evt.trackId.split('+') : [],
          gestureType: 'TWO_HAND_SCALE',
          kind: 'two-hand-scale',
          owner: 'hand-gesture',
          startedAtEpochMs: evt.timestampEpochMs,
          initialPosition: obj.mesh.position.clone(),
          initialRotation: obj.mesh.quaternion.clone(),
          initialScale: obj.scale,
          currentScale: obj.scale,
        };
        this.arbitrator.registerSession(session);
        obj.lockedBySessionId = sessionId;
        this.twoHandScaleInitialDist = evt.value;
        this.physics.beginKinematicControl(obj.id);
      } else if (evt.phase === 'UPDATE' && typeof evt.value === 'number' && this.twoHandScaleInitialDist) {
        const session = this.arbitrator.getSessionByKind('two-hand-scale');
        if (!session) return;
        const nextScale = Math.max(
          0.35,
          Math.min(2.6, session.initialScale * (evt.value / this.twoHandScaleInitialDist))
        );
        session.currentScale = nextScale;
        this.sceneManager.setObjectScale(session.objectId, nextScale, false);
      } else if (evt.phase === 'END' || evt.phase === 'CANCEL') {
        const session = this.arbitrator.getSessionByKind('two-hand-scale');
        if (session) {
          this.sceneManager.setObjectScale(session.objectId, session.currentScale, true);
          this.finishSession(
            session.sessionId,
            evt.phase === 'END' ? 'completed' : evt.reason === 'watchdog-timeout' ? 'watchdog' : 'tracking-lost'
          );
        }
        this.twoHandScaleInitialDist = null;
      }
      return;
    }

    if (evt.type === 'TWO_HAND_ROTATE') {
      if (evt.phase === 'START' && typeof evt.value === 'number') {
        const selId = this.selection.getSelectedId();
        const obj = selId ? this.sceneManager.registry.get(selId) : null;
        if (!obj || !this.arbitrator.canAcquireObject(obj.id, 'two-hand-rotate')) return;

        const sessionId = `session-${this.nextSessionNum++}`;
        const session: TransformSession = {
          sessionId,
          objectId: obj.id,
          trackIds: evt.trackId ? evt.trackId.split('+') : [],
          gestureType: 'TWO_HAND_ROTATE',
          kind: 'two-hand-rotate',
          owner: 'hand-gesture',
          startedAtEpochMs: evt.timestampEpochMs,
          initialPosition: obj.mesh.position.clone(),
          initialRotation: obj.mesh.quaternion.clone(),
          initialScale: obj.scale,
          currentScale: obj.scale,
        };
        this.arbitrator.registerSession(session);
        obj.lockedBySessionId = sessionId;
        this.twoHandRotateInitialAngle = evt.value;
        this.physics.beginKinematicControl(obj.id);
      } else if (evt.phase === 'UPDATE' && typeof evt.value === 'number' && this.twoHandRotateInitialAngle !== null) {
        const session = this.arbitrator.getSessionByKind('two-hand-rotate');
        if (!session) return;
        const obj = this.sceneManager.registry.get(session.objectId);
        if (!obj) return;
        const deltaAngle = evt.value - this.twoHandRotateInitialAngle;
        const qDelta = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -deltaAngle);
        const nextQuat = session.initialRotation.clone().multiply(qDelta);
        this.physics.setKinematicTarget(session.objectId, obj.mesh.position, nextQuat);
      } else if (evt.phase === 'END' || evt.phase === 'CANCEL') {
        const session = this.arbitrator.getSessionByKind('two-hand-rotate');
        if (session) {
          this.finishSession(
            session.sessionId,
            evt.phase === 'END' ? 'completed' : evt.reason === 'watchdog-timeout' ? 'watchdog' : 'tracking-lost'
          );
        }
        this.twoHandRotateInitialAngle = null;
      }
      return;
    }

    if (evt.type === 'RELEASE' && evt.phase === 'START') {
      this.cancelAllSessions('completed');
      return;
    }

    if (evt.type === 'OPEN_PALM') {
      const fieldId = `gesture-open-palm-${evt.hand}`;
      if ((evt.phase === 'START' || evt.phase === 'UPDATE') && evt.position && !this.arbitrator.hasAnySession()) {
        const origin = this.mapper.projectToDefaultPlane(evt.position);
        this.physics.forceFields.upsertField({
          id: fieldId,
          kind: 'radial',
          origin: { x: origin.x, y: origin.y, z: origin.z },
          strength: -18,
          radius: 4.2,
          expiresAtEpochMs: sharedClock.nowEpochMs() + 260,
        });
      } else if (evt.phase === 'END' || evt.phase === 'CANCEL') {
        this.physics.forceFields.removeField(fieldId);
      }
      return;
    }

    if (evt.type === 'SWIPE' && evt.phase === 'START' && evt.vector) {
      const selId = this.selection.getSelectedId();
      if (selId && !this.arbitrator.isObjectLocked(selId)) {
        this.physics.applyImpulse(selId, {
          x: evt.vector.x * 4.5,
          y: Math.max(1.8, evt.vector.y * 4.5),
          z: 0,
        });
      }
    }
  }

  cancelSessionsForObject(objectId: string, reason: InteractionTerminationReason): void {
    for (const s of this.arbitrator.getSessionsForObject(objectId)) {
      this.finishSession(s.sessionId, reason);
    }
  }

  cancelAllSessions(reason: InteractionTerminationReason): void {
    for (const s of [...this.arbitrator.listSessions()]) {
      this.finishSession(s.sessionId, reason);
    }
    this.grabRuntime = null;
    this.twoHandScaleInitialDist = null;
    this.twoHandRotateInitialAngle = null;
    this.cursor.update(null, this.cameraController.camera, false);
  }

  private finishSession(
    sessionId: string,
    reason: InteractionTerminationReason,
    releaseVelocity?: Vec3
  ): void {
    const session = this.arbitrator.removeSession(sessionId);
    if (!session) return;
    session.terminationReason = reason;

    if (this.grabRuntime?.sessionId === sessionId) {
      this.grabRuntime = null;
    }
    if (session.kind === 'two-hand-scale') this.twoHandScaleInitialDist = null;
    if (session.kind === 'two-hand-rotate') this.twoHandRotateInitialAngle = null;

    const remaining = this.arbitrator.getSessionsForObject(session.objectId);
    const obj = this.sceneManager.registry.get(session.objectId);
    if (remaining.length === 0) {
      if (obj) obj.lockedBySessionId = null;
      this.physics.endKinematicControl(
        session.objectId,
        reason === 'completed' ? releaseVelocity : { x: 0, y: 0, z: 0 }
      );
    } else if (obj) {
      obj.lockedBySessionId = remaining[0].sessionId;
    }
  }

  private findNearestDynamicObject(
    interactionPos: Vec3,
    maxDist: number
  ): { object: SpatialObject; hitPoint: THREE.Vector3; distance: number } | null {
    const worldPt = this.mapper.projectToDefaultPlane(interactionPos);
    let best: SpatialObject | null = null;
    let bestDist = maxDist;
    for (const obj of this.sceneManager.registry.list()) {
      if (obj.bodyKind === 'static') continue;
      const d = obj.mesh.position.distanceTo(worldPt);
      if (d < bestDist) {
        bestDist = d;
        best = obj;
      }
    }
    return best ? { object: best, hitPoint: best.mesh.position.clone(), distance: bestDist } : null;
  }
}

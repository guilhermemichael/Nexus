import * as THREE from 'three';
import type { GestureEventPayload, NexusFrame, SensorModality, Vec3 } from '@core/contracts';
import { sharedClock } from '@core/time/Clock';
import type {
  ExperienceOperationalState,
  SpatialEngineContext,
  SpatialExperience,
} from '../contracts';

export type TelekinesisMode = 'precision-grab' | 'multi-suspend' | 'orbital-ring' | 'force-wave';

export class TelekinesisExperience implements SpatialExperience {
  readonly id = 'telekinesis' as const;
  readonly name = 'NEXUS Telekinesis';
  readonly description =
    'Poder I (Sovereign Hands): targeting espacial a distância, tether telecinético, levitação individual/múltipla, órbita de objetos, ondas de repulsão e arremesso físico real.';
  readonly requiredSensors: readonly SensorModality[] = ['hands'];

  private state: ExperienceOperationalState = 'idle';
  private tkMode: TelekinesisMode = 'precision-grab';
  private visualGroup: THREE.Group | null = null;
  private tetherLine: THREE.Line | null = null;
  private tetherPositions = new Float32Array(6);
  private levitationRing: THREE.Mesh | null = null;
  private pulseRing: THREE.Mesh | null = null;
  private pulseMat: THREE.MeshBasicMaterial | null = null;
  private handMarker: THREE.Mesh | null = null;

  private pulseProgress = 1;
  private elapsedSec = 0;
  private hoveredObjectId: string | null = null;

  getState(): ExperienceOperationalState {
    return this.state;
  }

  getMode(): TelekinesisMode {
    return this.tkMode;
  }

  setMode(mode: TelekinesisMode): void {
    this.tkMode = mode;
  }

  getMetrics(): Readonly<Record<string, string | number | boolean>> {
    return {
      mode: this.tkMode,
      hoveredObject: this.hoveredObjectId ?? 'none',
    };
  }

  initialize(ctx: SpatialEngineContext): void {
    const group = new THREE.Group();

    // Linha tether telecinética conectando mão → objeto selecionado/agarrado
    const tetherGeo = ctx.resources.acquireGeometry(new THREE.BufferGeometry());
    tetherGeo.setAttribute('position', new THREE.BufferAttribute(this.tetherPositions, 3));
    const tetherMat = ctx.resources.acquireMaterial(
      new THREE.LineBasicMaterial({ color: '#00E5FF', transparent: true, opacity: 0.85 })
    );
    const tetherLine = new THREE.Line(tetherGeo, tetherMat);
    tetherLine.visible = false;
    tetherLine.frustumCulled = false;

    // Anel de levitação ao redor do objeto sob influência telecinética
    const ringGeo = ctx.resources.acquireGeometry(new THREE.TorusGeometry(0.75, 0.02, 12, 48));
    const ringMat = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#8B5CF6',
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
      })
    );
    const levitationRing = new THREE.Mesh(ringGeo, ringMat);
    levitationRing.rotation.x = Math.PI / 2;
    levitationRing.visible = false;

    // Onda de choque direcional de repulsão/impulso
    const pulseGeo = ctx.resources.acquireGeometry(new THREE.RingGeometry(0.45, 0.56, 48));
    const pulseMat = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#00E5FF',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const pulseRing = new THREE.Mesh(pulseGeo, pulseMat);
    pulseRing.visible = false;

    // Marcador da posição telecinética da mão
    const handGeo = ctx.resources.acquireGeometry(new THREE.OctahedronGeometry(0.14, 0));
    const handMat = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#00E5FF',
        wireframe: true,
        transparent: true,
        opacity: 0.85,
      })
    );
    const handMarker = new THREE.Mesh(handGeo, handMat);
    handMarker.visible = false;

    group.add(tetherLine, levitationRing, pulseRing, handMarker);
    group.visible = false;
    ctx.sceneManager.scene.add(group);

    this.visualGroup = group;
    this.tetherLine = tetherLine;
    this.levitationRing = levitationRing;
    this.pulseRing = pulseRing;
    this.pulseMat = pulseMat;
    this.handMarker = handMarker;
    this.state = 'initialized';
  }

  activate(ctx: SpatialEngineContext): void {
    this.state = 'active';
    ctx.sceneManager.setFloorVisible(true);
    ctx.camera.setPresetView('front');
    // Baixa gravidade para sensação telecinética controlada
    ctx.physics.setGravity({ x: 0, y: -2.4, z: 0 });
    ctx.particles.setVisible(true);
    ctx.particles.setBehavior('attract');
    ctx.particles.setColor('#00E5FF');
    this.populateArena(ctx);
    if (this.visualGroup) this.visualGroup.visible = true;
  }

  triggerForcePulse(origin: Vec3, polarity: 'repel' | 'attract', ctx: SpatialEngineContext): void {
    const now = sharedClock.nowEpochMs();
    ctx.physics.forceFields.upsertField({
      id: 'tk-manual-pulse',
      kind: 'radial',
      origin,
      strength: polarity === 'repel' ? -38 : 32,
      radius: 6.5,
      expiresAtEpochMs: now + 320,
    });
    if (this.pulseRing) {
      this.pulseRing.position.set(origin.x, origin.y, origin.z);
      this.pulseRing.visible = true;
      this.pulseProgress = 0;
    }
    ctx.particles.spawnBurst(origin, 280, polarity === 'repel' ? '#00E5FF' : '#8B5CF6');
    ctx.audio.procedural.playPing(polarity === 'repel' ? 280 : 520, 0.16, 0.055);
  }

  update(dtSec: number, frame: NexusFrame | null, ctx: SpatialEngineContext): void {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.elapsedSec += dt;

    const hands = frame?.hands.list ?? [];
    const primaryHand = hands[0] ?? null;
    const handWorld = primaryHand
      ? ctx.mapper.projectToDefaultPlane(primaryHand.palmCenterInteraction)
      : null;

    if (this.handMarker) {
      if (handWorld) {
        this.handMarker.visible = true;
        this.handMarker.position.copy(handWorld);
        this.handMarker.rotation.y += dt * 2.4;
      } else {
        this.handMarker.visible = false;
      }
    }

    // Raycast targeting contínuo quando a mão está visível e não há sessão bloqueando
    if (primaryHand && !ctx.transform.arbitrator.hasAnySession()) {
      const hit = ctx.transform.arbitrator.hasAnySession()
        ? null
        : ctx.sceneManager.registry.list().length > 0
          ? this.pickByIndex(primaryHand.indexTipInteraction, ctx)
          : null;
      this.hoveredObjectId = hit;
      if (hit) ctx.selection.select(hit);
    } else if (!primaryHand) {
      this.hoveredObjectId = null;
    }

    // Atualiza tether visual e anel de levitação no objeto selecionado/agarrado
    const activeSelId = ctx.selection.getSelectedId();
    const selObj = activeSelId ? ctx.sceneManager.registry.get(activeSelId) : null;
    const isLocked = selObj ? Boolean(selObj.lockedBySessionId) : false;

    if (this.tetherLine && handWorld && selObj) {
      this.tetherLine.visible = true;
      this.tetherPositions[0] = handWorld.x;
      this.tetherPositions[1] = handWorld.y;
      this.tetherPositions[2] = handWorld.z;
      this.tetherPositions[3] = selObj.mesh.position.x;
      this.tetherPositions[4] = selObj.mesh.position.y;
      this.tetherPositions[5] = selObj.mesh.position.z;
      this.tetherLine.geometry.attributes.position.needsUpdate = true;
      (this.tetherLine.material as THREE.LineBasicMaterial).color.set(
        isLocked ? '#8B5CF6' : '#00E5FF'
      );
    } else if (this.tetherLine) {
      this.tetherLine.visible = false;
    }

    if (this.levitationRing && selObj) {
      this.levitationRing.visible = true;
      this.levitationRing.position.copy(selObj.mesh.position);
      this.levitationRing.scale.setScalar(selObj.scale * (isLocked ? 1.25 : 1.0));
      this.levitationRing.rotation.z += dt * (isLocked ? 3.5 : 1.2);
    } else if (this.levitationRing) {
      this.levitationRing.visible = false;
    }

    // Sub-modos telecinéticos multi-objeto (integrados via ForceFieldManager em fixed 60 Hz)
    const now = sharedClock.nowEpochMs();
    const anchor = handWorld ?? new THREE.Vector3(0, 2.5, 0);
    const objects = ctx.sceneManager.registry.list();

    if (this.tkMode === 'multi-suspend') {
      const targetHeight = Math.max(1.2, Math.min(4.8, anchor.y));
      for (const obj of objects) {
        if (obj.bodyKind !== 'dynamic' || obj.lockedBySessionId) continue;
        const dy = targetHeight - obj.mesh.position.y;
        ctx.physics.forceFields.upsertField({
          id: `tk-suspend-${obj.id}`,
          kind: 'directional-body',
          targetBodyId: obj.id,
          forceVec: { x: 0, y: Math.max(-18, Math.min(26, dy * 14 + 3.5)), z: 0 },
          expiresAtEpochMs: now + 180,
        });
      }
    } else if (this.tkMode === 'orbital-ring') {
      const count = Math.max(1, objects.length);
      objects.forEach((obj, idx) => {
        if (obj.bodyKind !== 'dynamic' || obj.lockedBySessionId) return;
        const angle = this.elapsedSec * 1.15 + (idx / count) * Math.PI * 2;
        const r = 2.35;
        const tx = anchor.x + Math.cos(angle) * r;
        const ty = Math.max(1.0, anchor.y + Math.sin(angle * 2) * 0.45);
        const tz = anchor.z + Math.sin(angle) * r;
        ctx.physics.forceFields.upsertField({
          id: `tk-orbit-${obj.id}`,
          kind: 'directional-body',
          targetBodyId: obj.id,
          forceVec: {
            x: Math.max(-24, Math.min(24, (tx - obj.mesh.position.x) * 10)),
            y: Math.max(-24, Math.min(24, (ty - obj.mesh.position.y) * 10 + 3.0)),
            z: Math.max(-24, Math.min(24, (tz - obj.mesh.position.z) * 10)),
          },
          expiresAtEpochMs: now + 180,
        });
      });
    } else if (this.tkMode === 'force-wave' && handWorld) {
      const attract = primaryHand && primaryHand.pinchStrength > 0.55;
      ctx.physics.forceFields.upsertField({
        id: 'tk-wave-hand',
        kind: 'radial',
        origin: { x: handWorld.x, y: handWorld.y, z: handWorld.z },
        strength: attract ? 26 : -20,
        radius: 5.2,
        expiresAtEpochMs: now + 200,
      });
    }

    if (this.pulseRing && this.pulseMat && this.pulseProgress < 1) {
      this.pulseProgress = Math.min(1, this.pulseProgress + dt * 2.2);
      this.pulseRing.visible = this.pulseProgress < 1;
      this.pulseRing.quaternion.copy(ctx.camera.camera.quaternion);
      this.pulseRing.scale.setScalar(1 + this.pulseProgress * 5.2);
      this.pulseMat.opacity = (1 - this.pulseProgress) * 0.85;
    }

    const attractors: Vec3[] = hands.map((h) => {
      const p = ctx.mapper.projectToDefaultPlane(h.palmCenterInteraction);
      return { x: p.x, y: p.y, z: p.z };
    });
    ctx.particles.step(dt, attractors);
  }

  onGestureEvent(evt: GestureEventPayload, ctx: SpatialEngineContext): void {
    ctx.transform.handleGestureEvent(evt);
    if (evt.phase === 'START' && (evt.type === 'PINCH' || evt.type === 'GRAB')) {
      ctx.audio.procedural.playPing(560, 0.09, 0.045);
    } else if (evt.phase === 'START' && evt.type === 'OPEN_PALM' && evt.position) {
      const origin = ctx.mapper.projectToDefaultPlane(evt.position);
      this.triggerForcePulse({ x: origin.x, y: origin.y, z: origin.z }, 'repel', ctx);
    } else if (evt.phase === 'START' && evt.type === 'SWIPE') {
      ctx.audio.procedural.playPing(320, 0.12, 0.045);
    }
  }

  deactivate(ctx: SpatialEngineContext): void {
    if (this.visualGroup) this.visualGroup.visible = false;
    ctx.physics.forceFields.clear();
    ctx.sceneManager.clearAllObjects();
    this.hoveredObjectId = null;
    this.state = 'initialized';
  }

  reset(ctx: SpatialEngineContext): void {
    ctx.physics.forceFields.clear();
    ctx.sceneManager.clearAllObjects();
    ctx.physics.setGravity({ x: 0, y: -2.4, z: 0 });
    this.tkMode = 'precision-grab';
    this.populateArena(ctx);
  }

  dispose(ctx: SpatialEngineContext): void {
    if (this.visualGroup) {
      ctx.sceneManager.scene.remove(this.visualGroup);
      ctx.resources.releaseObject3D(this.visualGroup);
      this.visualGroup = null;
    }
    this.tetherLine = null;
    this.levitationRing = null;
    this.pulseRing = null;
    this.pulseMat = null;
    this.handMarker = null;
    this.state = 'disposed';
  }

  private pickByIndex(indexInteraction: Vec3, ctx: SpatialEngineContext): string | null {
    const ray = ctx.mapper.getRayFromInteraction(indexInteraction);
    const rc = new THREE.Raycaster(ray.origin, ray.direction, 0.1, 80);
    const list = ctx.sceneManager.registry.list();
    const hits = rc.intersectObjects(
      list.map((o) => o.mesh),
      false
    );
    if (hits.length === 0) return null;
    const found = list.find((o) => o.mesh === hits[0].object);
    return found ? found.id : null;
  }

  private populateArena(ctx: SpatialEngineContext): void {
    const items = [
      { id: 'tk-core', name: 'Telekinetic Core', geometry: 'sphere' as const, material: 'glass' as const, color: '#00E5FF', position: { x: 0, y: 2.3, z: 0 }, scale: 1.1, mass: 1.3, restitution: 0.55 },
      { id: 'tk-mono-l', name: 'Violet Icosahedron', geometry: 'icosahedron' as const, material: 'metal' as const, color: '#8B5CF6', position: { x: -2.1, y: 2.4, z: 0.2 }, scale: 1.0, mass: 1.8, restitution: 0.45 },
      { id: 'tk-mono-r', name: 'Cyan Gyro Torus', geometry: 'torus' as const, material: 'emissive' as const, color: '#00E5FF', position: { x: 2.1, y: 2.4, z: 0.2 }, scale: 0.95, mass: 1.1, restitution: 0.5 },
      { id: 'tk-cube-l', name: 'Obsidian Cube', geometry: 'box' as const, material: 'obsidian-matte' as const, color: '#3B82F6', position: { x: -1.1, y: 1.4, z: -0.6 }, scale: 0.9, mass: 2.1, restitution: 0.3 },
      { id: 'tk-octa-r', name: 'Fresnel Prism', geometry: 'octahedron' as const, material: 'fresnel-energy' as const, color: '#E8F4FF', position: { x: 1.1, y: 3.1, z: -0.4 }, scale: 0.95, mass: 0.9, restitution: 0.65 },
      { id: 'tk-cyl-c', name: 'Conduit Cylinder', geometry: 'cylinder' as const, material: 'wireframe' as const, color: '#8B5CF6', position: { x: 0, y: 3.7, z: -0.8 }, scale: 0.85, mass: 1.4, restitution: 0.4 },
    ];
    for (const it of items) {
      ctx.sceneManager.spawnObject({ ...it, bodyKind: 'dynamic', friction: 0.42 });
    }
    ctx.selection.select('tk-core');
  }
}

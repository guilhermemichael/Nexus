import * as THREE from 'three';
import type { GestureEventPayload, NexusFrame, SensorModality, Vec3 } from '@core/contracts';
import { sharedClock } from '@core/time/Clock';
import type {
  ExperienceOperationalState,
  SpatialEngineContext,
  SpatialExperience,
} from '../contracts';

export type GenesisPowerId =
  | 'energy-core'
  | 'energy-beam'
  | 'force-pulse'
  | 'gravity-well'
  | 'energy-shield'
  | 'spatial-portal'
  | 'lightning-field';

const GENESIS_FRESNEL_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uWave;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying float vPattern;
  void main() {
    float n = sin(position.x * 6.0 + uTime * 3.6) * cos(position.y * 6.0 - uTime * 2.8) * sin(position.z * 6.0 + uTime * 2.4);
    vPattern = n;
    vec3 displaced = position + normal * (n * uWave);
    vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const GENESIS_FRESNEL_FRAG = /* glsl */ `
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform float uIntensity;
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying float vPattern;
  void main() {
    float ndotv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.2);
    vec3 col = mix(uColorA, uColorB, clamp(fresnel * 0.75 + (0.5 + 0.5 * vPattern) * 0.45, 0.0, 1.0));
    gl_FragColor = vec4(col * uIntensity, clamp((0.2 + fresnel * 0.8) * uOpacity, 0.0, 0.96));
  }
`;

const LIGHTNING_SEGMENTS = 18;

export class GenesisFieldExperience implements SpatialExperience {
  readonly id = 'genesis-field' as const;
  readonly name = 'NEXUS Genesis Field';
  readonly description =
    'Poder II (Sovereign Hands): manipulação energética procedural controlada por sensores reais — Energy Core, Energy Beam, Force Pulse, Gravity Well, Energy Shield, Spatial Portal e Lightning Field.';
  readonly requiredSensors: readonly SensorModality[] = ['hands'];

  private state: ExperienceOperationalState = 'idle';
  private activePower: GenesisPowerId = 'energy-core';
  private powerStateLabel = 'DORMANT';
  private intensity01 = 0.45;
  private elapsedSec = 0;

  private rootGroup: THREE.Group | null = null;
  private coreMesh: THREE.Mesh | null = null;
  private coreMat: THREE.ShaderMaterial | null = null;
  private beamMesh: THREE.Mesh | null = null;
  private pulseDome: THREE.Mesh | null = null;
  private pulseDomeMat: THREE.MeshBasicMaterial | null = null;
  private wellMesh: THREE.Mesh | null = null;
  private shieldMesh: THREE.Mesh | null = null;
  private portalGroup: THREE.Group | null = null;
  private lightningLines: THREE.Line[] = [];
  private lightningBuffers: Float32Array[] = [];

  private pulseProgress = 1;
  private portalTeleportCooldown = new Map<string, number>();

  getState(): ExperienceOperationalState {
    return this.state;
  }

  getActivePower(): GenesisPowerId {
    return this.activePower;
  }

  setActivePower(power: GenesisPowerId, ctx?: SpatialEngineContext): void {
    this.activePower = power;
    this.powerStateLabel = 'READY';
    this.syncPowerVisibility();
    if (ctx) {
      ctx.physics.forceFields.clear();
      if (power === 'gravity-well') ctx.particles.setBehavior('attract');
      else if (power === 'force-pulse') ctx.particles.setBehavior('repel');
      else if (power === 'spatial-portal') ctx.particles.setBehavior('vortex');
      else if (power === 'lightning-field') ctx.particles.setBehavior('turbulence');
      else ctx.particles.setBehavior('orbital');
      ctx.audio.procedural.playPing(440, 0.1, 0.04);
    }
  }

  getMetrics(): Readonly<Record<string, string | number | boolean>> {
    return {
      power: this.activePower,
      powerState: this.powerStateLabel,
      intensity: Number(this.intensity01.toFixed(2)),
    };
  }

  initialize(ctx: SpatialEngineContext): void {
    const root = new THREE.Group();

    // 1. Energy Core (plasma Fresnel multi-camada)
    const coreGeo = ctx.resources.acquireGeometry(new THREE.IcosahedronGeometry(0.68, 3));
    const coreMat = ctx.resources.acquireMaterial(
      new THREE.ShaderMaterial({
        vertexShader: GENESIS_FRESNEL_VERT,
        fragmentShader: GENESIS_FRESNEL_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uWave: { value: 0.07 },
          uColorA: { value: new THREE.Color('#00E5FF') },
          uColorB: { value: new THREE.Color('#8B5CF6') },
          uIntensity: { value: 1.5 },
          uOpacity: { value: 0.92 },
        },
      })
    );
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.set(0, 2.4, 0);

    // 2. Energy Beam (feixe direcional + interação física)
    const beamGeo = ctx.resources.acquireGeometry(new THREE.CylinderGeometry(0.06, 0.18, 6.5, 16, 1, true));
    beamGeo.translate(0, 3.25, 0);
    beamGeo.rotateX(Math.PI / 2);
    const beamMat = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#00E5FF',
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);

    // 3. Force Pulse (cúpula expansiva)
    const pulseGeo = ctx.resources.acquireGeometry(new THREE.SphereGeometry(0.65, 28, 20));
    const pulseDomeMat = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#00E5FF',
        wireframe: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const pulseDome = new THREE.Mesh(pulseGeo, pulseDomeMat);

    // 4. Gravity Well (singularidade obsidian/violet)
    const wellGeo = ctx.resources.acquireGeometry(new THREE.SphereGeometry(0.48, 28, 20));
    const wellMat = ctx.resources.acquireMaterial(
      new THREE.MeshStandardMaterial({
        color: '#080B10',
        emissive: '#8B5CF6',
        emissiveIntensity: 0.95,
        roughness: 0.15,
        metalness: 0.9,
      })
    );
    const wellMesh = new THREE.Mesh(wellGeo, wellMat);
    wellMesh.position.set(0, 2.4, 0);

    // 5. Energy Shield (barreira hexagonal Fresnel orientada pela palma)
    const shieldGeo = ctx.resources.acquireGeometry(new THREE.CylinderGeometry(1.15, 1.15, 0.05, 6));
    shieldGeo.rotateX(Math.PI / 2);
    const shieldMat = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#00E5FF',
        wireframe: true,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
      })
    );
    const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
    shieldMesh.position.set(0, 2.3, 0.4);

    // 6. Spatial Portal (toro luminoso + horizonte de eventos)
    const portalGroup = new THREE.Group();
    portalGroup.position.set(0, 2.35, 0);
    const portalRingGeo = ctx.resources.acquireGeometry(new THREE.TorusGeometry(1.15, 0.07, 16, 56));
    const portalRingMat = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#8B5CF6',
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
      })
    );
    const portalDiscGeo = ctx.resources.acquireGeometry(new THREE.CircleGeometry(1.08, 40));
    const portalDiscMat = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#00E5FF',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.25,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    portalGroup.add(new THREE.Mesh(portalRingGeo, portalRingMat), new THREE.Mesh(portalDiscGeo, portalDiscMat));

    // 7. Lightning Field (3 arcos elétricos procedurais)
    const lightningLines: THREE.Line[] = [];
    const lightningBuffers: Float32Array[] = [];
    for (let k = 0; k < 3; k++) {
      const buf = new Float32Array(LIGHTNING_SEGMENTS * 3);
      const lGeo = ctx.resources.acquireGeometry(new THREE.BufferGeometry());
      lGeo.setAttribute('position', new THREE.BufferAttribute(buf, 3));
      const lMat = ctx.resources.acquireMaterial(
        new THREE.LineBasicMaterial({
          color: k === 0 ? '#E8F4FF' : k === 1 ? '#00E5FF' : '#8B5CF6',
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
        })
      );
      const line = new THREE.Line(lGeo, lMat);
      line.frustumCulled = false;
      root.add(line);
      lightningLines.push(line);
      lightningBuffers.push(buf);
    }

    root.add(coreMesh, beamMesh, pulseDome, wellMesh, shieldMesh, portalGroup);
    root.visible = false;
    ctx.sceneManager.scene.add(root);

    this.rootGroup = root;
    this.coreMesh = coreMesh;
    this.coreMat = coreMat;
    this.beamMesh = beamMesh;
    this.pulseDome = pulseDome;
    this.pulseDomeMat = pulseDomeMat;
    this.wellMesh = wellMesh;
    this.shieldMesh = shieldMesh;
    this.portalGroup = portalGroup;
    this.lightningLines = lightningLines;
    this.lightningBuffers = lightningBuffers;
    this.state = 'initialized';
  }

  activate(ctx: SpatialEngineContext): void {
    this.state = 'active';
    ctx.sceneManager.setFloorVisible(true);
    ctx.camera.setPresetView('front');
    ctx.physics.setGravity({ x: 0, y: -3.2, z: 0 });
    ctx.particles.setVisible(true);
    ctx.particles.setColor('#00E5FF');
    this.spawnInteractiveTargets(ctx);
    this.setActivePower(this.activePower, ctx);
    if (this.rootGroup) this.rootGroup.visible = true;
  }

  triggerPowerAction(ctx: SpatialEngineContext): void {
    const center: Vec3 = { x: 0, y: 2.35, z: 0 };
    if (this.activePower === 'force-pulse' || this.activePower === 'energy-core') {
      this.fireForcePulse(center, ctx);
    } else if (this.activePower === 'energy-beam') {
      this.fireBeamImpulse(new THREE.Vector3(0, 2.35, 1.5), new THREE.Vector3(0, 0, -1), ctx);
    } else if (this.activePower === 'spatial-portal') {
      ctx.particles.spawnBurst(center, 350, '#8B5CF6');
      ctx.audio.procedural.playPing(390, 0.18, 0.05);
    } else if (this.activePower === 'lightning-field') {
      ctx.particles.spawnBurst(center, 260, '#E8F4FF');
      ctx.audio.procedural.playPing(760, 0.08, 0.045);
    } else {
      ctx.particles.spawnBurst(center, 250, '#00E5FF');
    }
  }

  update(dtSec: number, frame: NexusFrame | null, ctx: SpatialEngineContext): void {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.elapsedSec += dt;

    const hands = frame?.hands.list ?? [];
    const rel = frame?.hands.relation ?? null;
    const primary = hands[0] ?? null;
    const secondary = hands[1] ?? null;
    const p1 = primary ? ctx.mapper.projectToDefaultPlane(primary.palmCenterInteraction) : new THREE.Vector3(0, 2.35, 0);
    const p2 = secondary ? ctx.mapper.projectToDefaultPlane(secondary.palmCenterInteraction) : null;
    const now = sharedClock.nowEpochMs();

    this.intensity01 = primary
      ? Math.min(1, 0.45 + primary.pinchStrength * 0.4 + Math.hypot(primary.velocity.x, primary.velocity.y) * 0.08)
      : 0.35;

    if (this.coreMat) {
      this.coreMat.uniforms.uTime.value = this.elapsedSec;
      this.coreMat.uniforms.uIntensity.value = 1.0 + this.intensity01 * 1.1;
      this.coreMat.uniforms.uWave.value = 0.04 + this.intensity01 * 0.08;
    }

    const attractors: Vec3[] = [];

    if (this.activePower === 'energy-core' && this.coreMesh) {
      const targetPos = rel ? ctx.mapper.projectToDefaultPlane(rel.midpointInteraction) : p1;
      const targetScale = rel ? Math.max(0.55, Math.min(1.9, rel.distanceAspectCorrected * 2.2)) : 0.95;
      this.coreMesh.position.lerp(targetPos, Math.min(1, dt * 8));
      this.coreMesh.scale.setScalar(
        this.coreMesh.scale.x + (targetScale - this.coreMesh.scale.x) * Math.min(1, dt * 7)
      );
      this.coreMesh.rotation.y += dt * (1.2 + this.intensity01 * 2.5);
      this.powerStateLabel = rel ? 'BIMANUAL CORE' : primary ? 'SINGLE-HAND CHARGE' : 'DORMANT';
      attractors.push({ x: this.coreMesh.position.x, y: this.coreMesh.position.y, z: this.coreMesh.position.z });
      ctx.audio.procedural.updateEnergyHum(this.intensity01, this.coreMesh.scale.x);
    } else if (this.activePower === 'energy-beam' && this.beamMesh) {
      const origin = p1.clone();
      const dir = primary
        ? new THREE.Vector3(primary.palmNormal.x, -primary.palmNormal.y, -1).normalize()
        : new THREE.Vector3(Math.sin(this.elapsedSec * 0.9) * 0.45, -0.08, -1).normalize();
      this.beamMesh.position.copy(origin);
      this.beamMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      this.powerStateLabel = primary ? 'BEAM ACTIVE' : 'IDLE BEAM';
      if (primary && primary.pinchStrength > 0.5) {
        this.fireBeamImpulse(origin, dir, ctx);
        this.powerStateLabel = 'FIRING IMPULSE';
      }
      attractors.push({ x: origin.x + dir.x * 2, y: origin.y + dir.y * 2, z: origin.z + dir.z * 2 });
    } else if (this.activePower === 'gravity-well' && this.wellMesh) {
      this.wellMesh.position.lerp(p1, Math.min(1, dt * 7));
      this.wellMesh.rotation.y += dt * 2.8;
      ctx.physics.forceFields.upsertField({
        id: 'genesis-gravity-well',
        kind: 'radial',
        origin: { x: this.wellMesh.position.x, y: this.wellMesh.position.y, z: this.wellMesh.position.z },
        strength: 28 * (0.6 + this.intensity01),
        radius: 5.8,
        expiresAtEpochMs: now + 220,
      });
      this.powerStateLabel = primary ? 'SINGULARITY PULLING' : 'AMBIENT WELL';
      attractors.push({ x: this.wellMesh.position.x, y: this.wellMesh.position.y, z: this.wellMesh.position.z });
    } else if (this.activePower === 'energy-shield' && this.shieldMesh) {
      this.shieldMesh.position.lerp(p1, Math.min(1, dt * 9));
      if (primary) {
        const normal = new THREE.Vector3(primary.palmNormal.x, -primary.palmNormal.y, Math.max(0.25, Math.abs(primary.palmNormal.z))).normalize();
        this.shieldMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      } else {
        this.shieldMesh.rotation.z += dt * 0.5;
      }
      // Deflete objetos físicos próximos ao escudo
      ctx.physics.forceFields.upsertField({
        id: 'genesis-shield-deflect',
        kind: 'radial',
        origin: { x: this.shieldMesh.position.x, y: this.shieldMesh.position.y, z: this.shieldMesh.position.z },
        strength: -34,
        radius: 1.65,
        expiresAtEpochMs: now + 180,
      });
      this.powerStateLabel = primary ? 'SHIELD DEPLOYED' : 'STANDBY SHIELD';
      attractors.push({ x: this.shieldMesh.position.x, y: this.shieldMesh.position.y, z: this.shieldMesh.position.z });
    } else if (this.activePower === 'spatial-portal' && this.portalGroup) {
      const portalCenter = rel ? ctx.mapper.projectToDefaultPlane(rel.midpointInteraction) : p1;
      const portalScale = rel ? Math.max(0.65, Math.min(1.85, rel.distanceAspectCorrected * 2.1)) : 1.05;
      this.portalGroup.position.lerp(portalCenter, Math.min(1, dt * 6));
      this.portalGroup.scale.setScalar(portalScale);
      this.portalGroup.rotation.z += dt * 1.9;
      this.powerStateLabel = rel ? 'PORTAL EXPANDING' : 'PORTAL OPEN';

      // Teleporta objetos dinâmicos que atravessam o raio do portal
      for (const obj of ctx.sceneManager.registry.list()) {
        if (obj.bodyKind !== 'dynamic' || obj.lockedBySessionId) continue;
        const lastTp = this.portalTeleportCooldown.get(obj.id) ?? 0;
        if (now - lastTp < 1400) continue;
        const d = obj.mesh.position.distanceTo(this.portalGroup.position);
        if (d < 1.05 * portalScale) {
          this.portalTeleportCooldown.set(obj.id, now);
          ctx.physics.beginKinematicControl(obj.id);
          ctx.physics.setKinematicTarget(obj.id, {
            x: (Math.random() - 0.5) * 3.4,
            y: 4.9,
            z: (Math.random() - 0.5) * 1.2,
          });
          ctx.physics.endKinematicControl(obj.id, { x: 0, y: -1.5, z: 0 });
          ctx.particles.spawnBurst(
            { x: this.portalGroup.position.x, y: this.portalGroup.position.y, z: this.portalGroup.position.z },
            180,
            '#8B5CF6'
          );
          ctx.audio.procedural.playPing(660, 0.14, 0.045);
        }
      }
      attractors.push({ x: this.portalGroup.position.x, y: this.portalGroup.position.y, z: this.portalGroup.position.z });
    } else if (this.activePower === 'lightning-field') {
      const objects = ctx.sceneManager.registry.list();
      const startPt = p1;
      const endA = p2 ?? (objects[0]?.mesh.position.clone() ?? new THREE.Vector3(2.2, 2.3, 0));
      const endB = objects[1]?.mesh.position.clone() ?? new THREE.Vector3(-2.2, 2.3, 0);
      const endC = objects[2]?.mesh.position.clone() ?? new THREE.Vector3(0, 3.8, -0.8);
      const targets = [endA, endB, endC];
      this.lightningLines.forEach((line, idx) => {
        this.rebuildLightningArc(this.lightningBuffers[idx], startPt, targets[idx], 0.22 + this.intensity01 * 0.25);
        line.geometry.attributes.position.needsUpdate = true;
      });
      this.powerStateLabel = p2 ? 'DUAL-HAND ARC' : primary ? 'TARGETING ARC' : 'STATIC DISCHARGE';
      attractors.push({ x: startPt.x, y: startPt.y, z: startPt.z });
    } else {
      this.powerStateLabel = primary ? 'PULSE ARMED (OPEN PALM)' : 'STANDBY PULSE';
      attractors.push({ x: p1.x, y: p1.y, z: p1.z });
    }

    // Animação da cúpula de Force Pulse
    if (this.pulseDome && this.pulseDomeMat && this.pulseProgress < 1) {
      this.pulseProgress = Math.min(1, this.pulseProgress + dt * 2.0);
      this.pulseDome.visible = this.pulseProgress < 1;
      this.pulseDome.scale.setScalar(0.8 + this.pulseProgress * 5.8);
      this.pulseDomeMat.opacity = (1 - this.pulseProgress) * 0.72;
    }

    ctx.particles.step(dt, attractors);
  }

  onGestureEvent(evt: GestureEventPayload, ctx: SpatialEngineContext): void {
    if (evt.phase === 'START' && evt.type === 'OPEN_PALM' && evt.position) {
      const origin = ctx.mapper.projectToDefaultPlane(evt.position);
      this.fireForcePulse({ x: origin.x, y: origin.y, z: origin.z }, ctx);
    } else if (evt.phase === 'START' && evt.type === 'SWIPE' && evt.position) {
      const origin = ctx.mapper.projectToDefaultPlane(evt.position);
      this.fireForcePulse({ x: origin.x, y: origin.y, z: origin.z }, ctx);
    }
  }

  deactivate(ctx: SpatialEngineContext): void {
    if (this.rootGroup) this.rootGroup.visible = false;
    ctx.physics.forceFields.clear();
    ctx.audio.procedural.stopEnergyHum();
    ctx.sceneManager.clearAllObjects();
    this.state = 'initialized';
  }

  reset(ctx: SpatialEngineContext): void {
    ctx.physics.forceFields.clear();
    ctx.sceneManager.clearAllObjects();
    this.spawnInteractiveTargets(ctx);
    this.syncPowerVisibility();
  }

  dispose(ctx: SpatialEngineContext): void {
    ctx.audio.procedural.stopEnergyHum();
    if (this.rootGroup) {
      ctx.sceneManager.scene.remove(this.rootGroup);
      ctx.resources.releaseObject3D(this.rootGroup);
      this.rootGroup = null;
    }
    this.lightningLines = [];
    this.lightningBuffers = [];
    this.state = 'disposed';
  }

  private fireForcePulse(origin: Vec3, ctx: SpatialEngineContext): void {
    const now = sharedClock.nowEpochMs();
    ctx.physics.forceFields.upsertField({
      id: 'genesis-force-pulse',
      kind: 'radial',
      origin,
      strength: -45,
      radius: 7.0,
      expiresAtEpochMs: now + 350,
    });
    if (this.pulseDome) {
      this.pulseDome.position.set(origin.x, origin.y, origin.z);
      this.pulseDome.visible = true;
      this.pulseProgress = 0;
    }
    ctx.particles.spawnBurst(origin, 380, '#00E5FF');
    ctx.audio.procedural.playPing(240, 0.2, 0.06);
  }

  private fireBeamImpulse(origin: THREE.Vector3, dir: THREE.Vector3, ctx: SpatialEngineContext): void {
    const rc = new THREE.Raycaster(origin, dir, 0.1, 14);
    const list = ctx.sceneManager.registry.list();
    const hits = rc.intersectObjects(
      list.map((o) => o.mesh),
      false
    );
    if (hits.length > 0) {
      const hitObj = list.find((o) => o.mesh === hits[0].object);
      if (hitObj) {
        ctx.physics.applyImpulse(hitObj.id, {
          x: dir.x * 5.5,
          y: Math.max(1.2, dir.y * 5.5),
          z: dir.z * 5.5,
        });
      }
    }
  }

  private rebuildLightningArc(
    buffer: Float32Array,
    start: THREE.Vector3,
    end: THREE.Vector3,
    jitter: number
  ): void {
    for (let i = 0; i < LIGHTNING_SEGMENTS; i++) {
      const t = i / (LIGHTNING_SEGMENTS - 1);
      const envelope = Math.sin(t * Math.PI);
      buffer[i * 3] = start.x + (end.x - start.x) * t + (Math.random() - 0.5) * jitter * envelope;
      buffer[i * 3 + 1] = start.y + (end.y - start.y) * t + (Math.random() - 0.5) * jitter * envelope;
      buffer[i * 3 + 2] = start.z + (end.z - start.z) * t + (Math.random() - 0.5) * jitter * envelope;
    }
  }

  private syncPowerVisibility(): void {
    if (this.coreMesh) this.coreMesh.visible = this.activePower === 'energy-core';
    if (this.beamMesh) this.beamMesh.visible = this.activePower === 'energy-beam';
    if (this.wellMesh) this.wellMesh.visible = this.activePower === 'gravity-well';
    if (this.shieldMesh) this.shieldMesh.visible = this.activePower === 'energy-shield';
    if (this.portalGroup) this.portalGroup.visible = this.activePower === 'spatial-portal';
    for (const l of this.lightningLines) {
      l.visible = this.activePower === 'lightning-field';
    }
  }

  private spawnInteractiveTargets(ctx: SpatialEngineContext): void {
    const targets = [
      { id: 'gf-node-1', name: 'Aether Sphere', geometry: 'sphere' as const, material: 'glass' as const, color: '#00E5FF', position: { x: -2.2, y: 2.2, z: -0.6 }, scale: 0.9, mass: 1.2 },
      { id: 'gf-node-2', name: 'Flux Octahedron', geometry: 'octahedron' as const, material: 'fresnel-energy' as const, color: '#8B5CF6', position: { x: 2.2, y: 2.3, z: -0.6 }, scale: 0.95, mass: 1.0 },
      { id: 'gf-node-3', name: 'Relay Cube', geometry: 'box' as const, material: 'metal' as const, color: '#E8F4FF', position: { x: 0, y: 3.4, z: -1.4 }, scale: 0.85, mass: 1.5 },
      { id: 'gf-node-4', name: 'Conduit Torus', geometry: 'torus' as const, material: 'emissive' as const, color: '#00E5FF', position: { x: -1.2, y: 1.4, z: -1.2 }, scale: 0.8, mass: 1.1 },
    ];
    for (const t of targets) {
      ctx.sceneManager.spawnObject({ ...t, bodyKind: 'dynamic', friction: 0.35, restitution: 0.65 });
    }
  }
}

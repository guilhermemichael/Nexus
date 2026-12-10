import * as THREE from 'three';
import type { GestureEventPayload, NexusFrame, SensorModality } from '@core/contracts';
import type {
  ExperienceOperationalState,
  SpatialEngineContext,
  SpatialExperience,
} from '../contracts';

export type EnergySphereState =
  | 'DORMANT'
  | 'FORMING'
  | 'STABLE'
  | 'COMPRESSING'
  | 'EXPANDING'
  | 'CHARGING'
  | 'ROTATING'
  | 'PROJECTILE'
  | 'DISSIPATING';

const PLASMA_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uDistortion;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying float vNoise;

  void main() {
    float wave = sin(position.x * 5.0 + uTime * 3.4) *
                 cos(position.y * 5.0 - uTime * 2.7) *
                 sin(position.z * 5.0 + uTime * 2.1);
    vNoise = wave;
    vec3 displaced = position + normal * (wave * uDistortion);
    vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PLASMA_FRAG = /* glsl */ `
  uniform vec3 uPrimaryColor;
  uniform vec3 uSecondaryColor;
  uniform float uEnergy;
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying float vNoise;

  void main() {
    float ndotv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.2);
    float band = clamp(0.5 + 0.5 * vNoise, 0.0, 1.0);
    vec3 col = mix(uPrimaryColor, uSecondaryColor, clamp(band * 0.55 + fresnel * 0.65, 0.0, 1.0));
    col *= (0.75 + uEnergy * 1.15);
    float alpha = clamp((0.22 + fresnel * 0.78) * uOpacity, 0.0, 0.96);
    gl_FragColor = vec4(col, alpha);
  }
`;

const ORBIT_DOT_VERT = /* glsl */ `
  attribute float aSize;
  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * (18.0 / max(1.0, -mvPos.z)), 1.5, 24.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const ORBIT_DOT_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float alpha = (1.0 - smoothstep(0.06, 0.5, d)) * uOpacity;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

export class EnergySphereExperience implements SpatialExperience {
  readonly id = 'energy-sphere' as const;
  readonly name = 'Energy Sphere';
  readonly description =
    'Esfera energética procedural responsiva às mãos: forme entre as palmas, comprima, expanda, carregue, rotacione e lance como projétil com áudio procedural.';
  readonly requiredSensors: readonly SensorModality[] = ['hands'];

  private opState: ExperienceOperationalState = 'idle';
  private sphereState: EnergySphereState = 'DORMANT';
  private rootGroup: THREE.Group | null = null;
  private coreMesh: THREE.Mesh | null = null;
  private shellMesh: THREE.Mesh | null = null;
  private ringA: THREE.Mesh | null = null;
  private ringB: THREE.Mesh | null = null;
  private shockwaveMesh: THREE.Mesh | null = null;
  private orbitPoints: THREE.Points | null = null;

  private coreMat: THREE.ShaderMaterial | null = null;
  private shellMat: THREE.ShaderMaterial | null = null;
  private orbitMat: THREE.ShaderMaterial | null = null;
  private shockMat: THREE.MeshBasicMaterial | null = null;

  private elapsedSec = 0;
  private energyLevel = 0.28; // [0..1]
  private radius = 0.75;
  private targetRadius = 0.85;
  private position = new THREE.Vector3(0, 2.35, 0);
  private targetPosition = new THREE.Vector3(0, 2.35, 0);
  private velocity = new THREE.Vector3();
  private spinSpeed = 0.9;
  private interactionDurationSec = 0;
  private shockwaveProgress = 1; // 1 = inativo
  private dissipateTimerSec = 0;
  private lastHandDist: number | null = null;

  getState(): ExperienceOperationalState {
    return this.opState;
  }

  getSphereState(): EnergySphereState {
    return this.sphereState;
  }

  getMetrics(): Readonly<Record<string, string | number | boolean>> {
    return {
      sphereState: this.sphereState,
      energy: Number(this.energyLevel.toFixed(2)),
      radius: Number(this.radius.toFixed(2)),
      interactionSec: Number(this.interactionDurationSec.toFixed(1)),
    };
  }

  initialize(ctx: SpatialEngineContext): void {
    const group = new THREE.Group();
    group.position.copy(this.position);

    const coreGeo = ctx.resources.acquireGeometry(new THREE.IcosahedronGeometry(0.55, 3));
    const coreMat = ctx.resources.acquireMaterial(
      new THREE.ShaderMaterial({
        vertexShader: PLASMA_VERT,
        fragmentShader: PLASMA_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uDistortion: { value: 0.06 },
          uPrimaryColor: { value: new THREE.Color('#00E5FF') },
          uSecondaryColor: { value: new THREE.Color('#E8F4FF') },
          uEnergy: { value: 0.5 },
          uOpacity: { value: 0.95 },
        },
      })
    );
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);

    const shellGeo = ctx.resources.acquireGeometry(new THREE.SphereGeometry(0.95, 32, 24));
    const shellMat = ctx.resources.acquireMaterial(
      new THREE.ShaderMaterial({
        vertexShader: PLASMA_VERT,
        fragmentShader: PLASMA_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uDistortion: { value: 0.04 },
          uPrimaryColor: { value: new THREE.Color('#00E5FF') },
          uSecondaryColor: { value: new THREE.Color('#8B5CF6') },
          uEnergy: { value: 0.5 },
          uOpacity: { value: 0.72 },
        },
      })
    );
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);

    const ringGeo = ctx.resources.acquireGeometry(new THREE.TorusGeometry(1.18, 0.018, 12, 64));
    const ringMatA = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#00E5FF',
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
      })
    );
    const ringMatB = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#8B5CF6',
        transparent: true,
        opacity: 0.58,
        blending: THREE.AdditiveBlending,
      })
    );
    const ringA = new THREE.Mesh(ringGeo, ringMatA);
    const ringB = new THREE.Mesh(ctx.resources.acquireGeometry(ringGeo), ringMatB);
    ringB.rotation.x = Math.PI / 2.2;

    const shockGeo = ctx.resources.acquireGeometry(new THREE.RingGeometry(0.85, 0.98, 48));
    const shockMat = ctx.resources.acquireMaterial(
      new THREE.MeshBasicMaterial({
        color: '#E8F4FF',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const shockwaveMesh = new THREE.Mesh(shockGeo, shockMat);
    shockwaveMesh.visible = false;

    const orbitCount = 240;
    const pos = new Float32Array(orbitCount * 3);
    const sizes = new Float32Array(orbitCount);
    for (let i = 0; i < orbitCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 1.05 + Math.random() * 0.45;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      sizes[i] = 1.8 + Math.random() * 2.2;
    }
    const orbitGeo = ctx.resources.acquireGeometry(new THREE.BufferGeometry());
    orbitGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    orbitGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const orbitMat = ctx.resources.acquireMaterial(
      new THREE.ShaderMaterial({
        vertexShader: ORBIT_DOT_VERT,
        fragmentShader: ORBIT_DOT_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color('#00E5FF') },
          uOpacity: { value: 0.85 },
        },
      })
    );
    const orbitPoints = new THREE.Points(orbitGeo, orbitMat);

    group.add(coreMesh, shellMesh, ringA, ringB, shockwaveMesh, orbitPoints);
    group.visible = false;
    ctx.sceneManager.scene.add(group);

    this.rootGroup = group;
    this.coreMesh = coreMesh;
    this.shellMesh = shellMesh;
    this.ringA = ringA;
    this.ringB = ringB;
    this.shockwaveMesh = shockwaveMesh;
    this.orbitPoints = orbitPoints;
    this.coreMat = coreMat;
    this.shellMat = shellMat;
    this.orbitMat = orbitMat;
    this.shockMat = shockMat;
    this.opState = 'initialized';
  }

  activate(ctx: SpatialEngineContext): void {
    this.opState = 'active';
    ctx.sceneManager.clearAllObjects();
    ctx.sceneManager.setFloorVisible(true);
    ctx.camera.setPresetView('front');
    ctx.particles.setVisible(true);
    ctx.particles.setBehavior('orbital');
    ctx.particles.setColor('#8B5CF6');
    this.resetInternal();
    if (this.rootGroup) this.rootGroup.visible = true;
  }

  /** Controles convencionais explícitos para testar estados sem webcam. */
  triggerManualState(action: 'charge' | 'compress' | 'expand' | 'launch' | 'dissipate', ctx: SpatialEngineContext): void {
    if (action === 'charge') {
      this.sphereState = 'CHARGING';
      this.energyLevel = Math.min(1, this.energyLevel + 0.35);
      this.spinSpeed = 3.2;
      ctx.audio.procedural.playPing(480, 0.14, 0.05);
    } else if (action === 'compress') {
      this.sphereState = 'COMPRESSING';
      this.targetRadius = 0.52;
      this.energyLevel = Math.min(1, this.energyLevel + 0.25);
    } else if (action === 'expand') {
      this.sphereState = 'EXPANDING';
      this.targetRadius = 1.65;
      this.energyLevel = Math.min(1, this.energyLevel + 0.15);
    } else if (action === 'launch') {
      this.launchProjectile(new THREE.Vector3(2.8, 1.4, -3.5), ctx);
    } else if (action === 'dissipate') {
      this.sphereState = 'DISSIPATING';
      this.dissipateTimerSec = 1.2;
      this.triggerShockwave();
      ctx.particles.spawnBurst(
        { x: this.position.x, y: this.position.y, z: this.position.z },
        380,
        '#00E5FF'
      );
    }
  }

  update(dtSec: number, frame: NexusFrame | null, ctx: SpatialEngineContext): void {
    if (!this.rootGroup) return;
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.elapsedSec += dt;

    const hands = frame?.hands.list ?? [];
    const rel = frame?.hands.relation ?? null;

    if (this.sphereState === 'PROJECTILE') {
      this.position.addScaledVector(this.velocity, dt);
      this.velocity.multiplyScalar(Math.pow(0.55, dt));
      if (this.position.length() > 6.5 || this.velocity.length() < 0.35) {
        this.sphereState = 'DISSIPATING';
        this.dissipateTimerSec = 1.0;
        this.triggerShockwave();
        ctx.particles.spawnBurst(
          { x: this.position.x, y: this.position.y, z: this.position.z },
          350,
          '#8B5CF6'
        );
      }
    } else if (this.sphereState === 'DISSIPATING') {
      this.dissipateTimerSec -= dt;
      this.energyLevel = Math.max(0.08, this.energyLevel - dt * 0.75);
      this.targetRadius = Math.max(0.35, this.targetRadius - dt * 0.4);
      if (this.dissipateTimerSec <= 0) {
        this.resetInternal();
      }
    } else if (rel && hands.length >= 2) {
      this.interactionDurationSec += dt;
      const midWorld = ctx.mapper.projectToDefaultPlane(rel.midpointInteraction);
      this.targetPosition.copy(midWorld);

      const dist = rel.distanceAspectCorrected;
      this.targetRadius = Math.max(0.45, Math.min(1.9, dist * 2.2));
      const dDist = this.lastHandDist !== null ? (dist - this.lastHandDist) / dt : 0;
      this.lastHandDist = dist;

      const avgSpeed =
        (Math.hypot(hands[0].velocity.x, hands[0].velocity.y) +
          Math.hypot(hands[1].velocity.x, hands[1].velocity.y)) /
        2;

      if (this.sphereState === 'DORMANT') {
        this.sphereState = 'FORMING';
      } else if (Math.abs(rel.deltaAngleRadPerSec) > 1.1) {
        this.sphereState = 'ROTATING';
        this.spinSpeed = 2.6 + Math.min(3.5, Math.abs(rel.deltaAngleRadPerSec));
      } else if (dDist < -0.18) {
        this.sphereState = 'COMPRESSING';
        this.energyLevel = Math.min(1.0, this.energyLevel + dt * 0.65);
      } else if (dDist > 0.22) {
        this.sphereState = 'EXPANDING';
        this.energyLevel = Math.min(1.0, this.energyLevel + dt * 0.35);
      } else if (dist < 0.24 && this.interactionDurationSec > 0.6) {
        this.sphereState = 'CHARGING';
        this.energyLevel = Math.min(1.0, this.energyLevel + dt * 0.45);
      } else {
        this.sphereState = 'STABLE';
        this.energyLevel = Math.max(0.45, Math.min(0.95, 0.5 + avgSpeed * 0.12));
      }
    } else if (hands.length === 1) {
      this.interactionDurationSec += dt;
      this.lastHandDist = null;
      const h = hands[0];
      const worldPt = ctx.mapper.projectToDefaultPlane(h.palmCenterInteraction);
      this.targetPosition.copy(worldPt);
      if (h.pinchStrength > 0.65) {
        this.sphereState = 'CHARGING';
        this.targetRadius = 0.65;
        this.energyLevel = Math.min(1.0, this.energyLevel + dt * 0.4);
      } else if (h.openness > 0.75) {
        this.sphereState = 'EXPANDING';
        this.targetRadius = 1.25;
      } else {
        this.sphereState = 'STABLE';
        this.targetRadius = 0.9;
      }
    } else {
      this.lastHandDist = null;
      this.interactionDurationSec = Math.max(0, this.interactionDurationSec - dt * 0.5);
      if (this.sphereState !== 'CHARGING' && this.sphereState !== 'COMPRESSING' && this.sphereState !== 'EXPANDING') {
        this.sphereState = 'DORMANT';
        this.targetPosition.set(0, 2.35 + Math.sin(this.elapsedSec * 1.4) * 0.12, 0);
        this.targetRadius = 0.85;
        this.energyLevel = Math.max(0.28, this.energyLevel - dt * 0.25);
        this.spinSpeed = 0.9;
      }
    }

    if (this.sphereState !== 'PROJECTILE') {
      this.position.lerp(this.targetPosition, Math.min(1, dt * 8));
    }
    this.radius += (this.targetRadius - this.radius) * Math.min(1, dt * 7);

    this.rootGroup.position.copy(this.position);
    this.rootGroup.scale.setScalar(this.radius);

    if (this.coreMesh) {
      this.coreMesh.rotation.y += dt * this.spinSpeed * 1.3;
      this.coreMesh.rotation.x += dt * this.spinSpeed * 0.6;
    }
    if (this.shellMesh) {
      this.shellMesh.rotation.y -= dt * this.spinSpeed * 0.7;
    }
    if (this.ringA && this.ringB) {
      this.ringA.rotation.z += dt * this.spinSpeed * 1.5;
      this.ringA.rotation.x = Math.sin(this.elapsedSec * 0.9) * 0.55;
      this.ringB.rotation.y -= dt * this.spinSpeed * 1.8;
    }
    if (this.orbitPoints) {
      this.orbitPoints.rotation.y += dt * (0.8 + this.energyLevel * 2.2);
      this.orbitPoints.rotation.z += dt * 0.35;
    }

    if (this.coreMat && this.shellMat && this.orbitMat) {
      this.coreMat.uniforms.uTime.value = this.elapsedSec;
      this.coreMat.uniforms.uEnergy.value = this.energyLevel;
      this.coreMat.uniforms.uDistortion.value = 0.03 + this.energyLevel * 0.09;
      this.shellMat.uniforms.uTime.value = this.elapsedSec * 1.15;
      this.shellMat.uniforms.uEnergy.value = this.energyLevel;
      this.shellMat.uniforms.uDistortion.value = 0.02 + this.energyLevel * 0.06;
      this.orbitMat.uniforms.uOpacity.value = 0.45 + this.energyLevel * 0.5;
    }

    if (this.shockwaveMesh && this.shockMat && this.shockwaveProgress < 1) {
      this.shockwaveProgress = Math.min(1, this.shockwaveProgress + dt * 1.8);
      this.shockwaveMesh.visible = this.shockwaveProgress < 1;
      this.shockwaveMesh.quaternion.copy(ctx.camera.camera.quaternion);
      this.shockwaveMesh.scale.setScalar(1 + this.shockwaveProgress * 3.8);
      this.shockMat.opacity = (1 - this.shockwaveProgress) * 0.85;
    }

    ctx.audio.procedural.updateEnergyHum(this.energyLevel, this.radius);
    ctx.particles.step(dt, [{ x: this.position.x, y: this.position.y, z: this.position.z }]);
  }

  onGestureEvent(evt: GestureEventPayload, ctx: SpatialEngineContext): void {
    if (evt.type === 'SWIPE' && evt.phase === 'START' && evt.vector) {
      this.launchProjectile(
        new THREE.Vector3(evt.vector.x * 3.2, evt.vector.y * 2.2, -2.6),
        ctx
      );
    } else if (evt.type === 'OPEN_PALM' && evt.phase === 'START' && this.energyLevel > 0.72) {
      this.triggerManualState('dissipate', ctx);
    }
  }

  deactivate(ctx: SpatialEngineContext): void {
    if (this.rootGroup) this.rootGroup.visible = false;
    ctx.audio.procedural.stopEnergyHum();
    this.opState = 'initialized';
  }

  reset(ctx: SpatialEngineContext): void {
    this.resetInternal();
    ctx.particles.reset();
    ctx.particles.setBehavior('orbital');
  }

  dispose(ctx: SpatialEngineContext): void {
    ctx.audio.procedural.stopEnergyHum();
    if (this.rootGroup) {
      ctx.sceneManager.scene.remove(this.rootGroup);
      ctx.resources.releaseObject3D(this.rootGroup);
      this.rootGroup = null;
    }
    this.coreMesh = null;
    this.shellMesh = null;
    this.ringA = null;
    this.ringB = null;
    this.shockwaveMesh = null;
    this.orbitPoints = null;
    this.opState = 'disposed';
  }

  private launchProjectile(vel: THREE.Vector3, ctx: SpatialEngineContext): void {
    this.sphereState = 'PROJECTILE';
    this.velocity.copy(vel.clampLength(2.2, 8.5));
    this.triggerShockwave();
    ctx.audio.procedural.playPing(260, 0.22, 0.06);
  }

  private triggerShockwave(): void {
    this.shockwaveProgress = 0;
    if (this.shockwaveMesh) this.shockwaveMesh.visible = true;
  }

  private resetInternal(): void {
    this.sphereState = 'DORMANT';
    this.energyLevel = 0.32;
    this.radius = 0.85;
    this.targetRadius = 0.85;
    this.position.set(0, 2.35, 0);
    this.targetPosition.set(0, 2.35, 0);
    this.velocity.set(0, 0, 0);
    this.spinSpeed = 0.9;
    this.interactionDurationSec = 0;
    this.shockwaveProgress = 1;
    this.lastHandDist = null;
    if (this.shockwaveMesh) this.shockwaveMesh.visible = false;
  }
}

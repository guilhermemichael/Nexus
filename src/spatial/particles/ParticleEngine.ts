import * as THREE from 'three';
import type { Vec3 } from '@core/contracts';
import type { ParticleBehaviorMode } from '../types';
import type { ResourceManager } from '../resources/ResourceManager';

const PARTICLE_VERT = /* glsl */ `
  attribute float aSize;
  uniform float uPixelRatio;
  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = clamp(aSize * uPixelRatio * (18.0 / max(1.0, -mvPos.z)), 1.5, 48.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

// GLSL estritamente válido: edge0 < edge1 (0.05 < 0.5), invertido por (1.0 - smoothstep)
const PARTICLE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float radial = 1.0 - smoothstep(0.05, 0.5, d);
    gl_FragColor = vec4(uColor, radial * uOpacity);
  }
`;

export class ParticleEmitter {
  emitBurst(
    positions: Float32Array,
    velocities: Float32Array,
    activeCount: number,
    center: Vec3,
    burstCount: number,
    speedRange: [number, number] = [0.6, 2.8]
  ): void {
    const n = Math.min(activeCount, Math.max(10, Math.floor(burstCount)));
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = speedRange[0] + Math.random() * (speedRange[1] - speedRange[0]);
      positions[i3] = center.x + (Math.random() - 0.5) * 0.25;
      positions[i3 + 1] = center.y + (Math.random() - 0.5) * 0.25;
      positions[i3 + 2] = center.z + (Math.random() - 0.5) * 0.25;
      velocities[i3] = Math.sin(phi) * Math.cos(theta) * speed;
      velocities[i3 + 1] = Math.cos(phi) * speed;
      velocities[i3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;
    }
  }
}

export class ParticleFieldController {
  mode: ParticleBehaviorMode = 'attract';
  intensity = 1.0;
  turbulence = 0.6;
  dampingRate = 0.28;

  stepField(
    positions: Float32Array,
    velocities: Float32Array,
    count: number,
    dtSec: number,
    elapsedSec: number,
    attractors: readonly Vec3[]
  ): void {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    const damping = Math.pow(this.dampingRate, dt);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      let px = positions[i3];
      let py = positions[i3 + 1];
      let pz = positions[i3 + 2];
      let vx = velocities[i3];
      let vy = velocities[i3 + 1];
      let vz = velocities[i3 + 2];

      for (const target of attractors) {
        const dx = target.x - px;
        const dy = target.y - py;
        const dz = target.z - pz;
        const distSq = dx * dx + dy * dy + dz * dz + 0.14;
        const invDist = 1 / Math.sqrt(distSq);

        if (this.mode === 'attract') {
          const f = (5.2 * this.intensity) / distSq;
          vx += dx * invDist * f * dt;
          vy += dy * invDist * f * dt;
          vz += dz * invDist * f * dt;
        } else if (this.mode === 'repel') {
          const f = (-7.0 * this.intensity) / distSq;
          vx += dx * invDist * f * dt;
          vy += dy * invDist * f * dt;
          vz += dz * invDist * f * dt;
        } else if (this.mode === 'vortex' || this.mode === 'orbital') {
          const pull = ((this.mode === 'orbital' ? 4.4 : 3.2) * this.intensity) / distSq;
          const swirl = 3.8 * this.intensity;
          vx += (dx * invDist * pull - dz * invDist * swirl) * dt;
          vy += dy * invDist * pull * 0.6 * dt;
          vz += (dz * invDist * pull + dx * invDist * swirl) * dt;
        } else if (this.mode === 'turbulence') {
          const t = this.turbulence * 2.8;
          vx += Math.sin(py * 2.1 + elapsedSec * 2.2) * t * dt;
          vy += Math.cos(pz * 2.1 + elapsedSec * 1.9) * t * dt;
          vz += Math.sin(px * 2.1 - elapsedSec * 2.0) * t * dt;
        }
      }

      vx *= damping;
      vy *= damping;
      vz *= damping;
      px += vx * dt;
      py += vy * dt;
      pz += vz * dt;

      if (px > 5.5 || px < -5.5) vx *= -0.7;
      if (py > 6.2 || py < 0.1) vy *= -0.7;
      if (pz > 4.5 || pz < -4.5) vz *= -0.7;

      positions[i3] = Math.max(-5.5, Math.min(5.5, px));
      positions[i3 + 1] = Math.max(0.1, Math.min(6.2, py));
      positions[i3 + 2] = Math.max(-4.5, Math.min(4.5, pz));
      velocities[i3] = vx;
      velocities[i3 + 1] = vy;
      velocities[i3 + 2] = vz;
    }
  }
}

export class ParticleEngine {
  readonly points: THREE.Points;
  readonly emitter = new ParticleEmitter();
  readonly field = new ParticleFieldController();

  private readonly maxCapacity: number;
  private activeCount: number;
  private readonly positions: Float32Array;
  private readonly velocities: Float32Array;
  private readonly sizes: Float32Array;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private elapsedSec = 0;
  private colorHex = '#00E5FF';

  constructor(
    private readonly resources: ResourceManager,
    maxCapacity = 3000,
    initialCount = 1200
  ) {
    this.maxCapacity = maxCapacity;
    this.activeCount = Math.min(maxCapacity, Math.max(50, initialCount));
    this.positions = new Float32Array(maxCapacity * 3);
    this.velocities = new Float32Array(maxCapacity * 3);
    this.sizes = new Float32Array(maxCapacity);

    this.seed();

    this.geometry = resources.acquireGeometry(new THREE.BufferGeometry());
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setDrawRange(0, this.activeCount);

    this.material = resources.acquireMaterial(
      new THREE.ShaderMaterial({
        vertexShader: PARTICLE_VERT,
        fragmentShader: PARTICLE_FRAG,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color(this.colorHex) },
          uOpacity: { value: 0.82 },
          uPixelRatio: { value: 1 },
        },
      })
    );

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
  }

  setVisible(visible: boolean): void {
    this.points.visible = visible;
  }

  isVisible(): boolean {
    return this.points.visible;
  }

  setActiveCount(count: number): void {
    this.activeCount = Math.min(this.maxCapacity, Math.max(50, Math.floor(count)));
    this.geometry.setDrawRange(0, this.activeCount);
  }

  getActiveCount(): number {
    return this.activeCount;
  }

  getBehavior(): ParticleBehaviorMode {
    return this.field.mode;
  }

  setBehavior(mode: ParticleBehaviorMode): void {
    this.field.mode = mode;
  }

  getColor(): string {
    return this.colorHex;
  }

  setColor(hex: string): void {
    this.colorHex = hex;
    (this.material.uniforms.uColor.value as THREE.Color).set(hex);
  }

  setPixelRatio(ratio: number): void {
    this.material.uniforms.uPixelRatio.value = ratio;
  }

  spawnBurst(center: Vec3, count = 250, colorHex?: string): void {
    if (colorHex) this.setColor(colorHex);
    this.emitter.emitBurst(this.positions, this.velocities, this.activeCount, center, count);
    this.geometry.attributes.position.needsUpdate = true;
  }

  step(dtSec: number, attractors: readonly Vec3[]): void {
    if (!this.points.visible) return;
    this.elapsedSec += dtSec;
    this.field.stepField(this.positions, this.velocities, this.activeCount, dtSec, this.elapsedSec, attractors);
    this.geometry.attributes.position.needsUpdate = true;
  }

  reset(): void {
    this.seed();
    this.setColor('#00E5FF');
    this.field.mode = 'attract';
    this.field.intensity = 1.0;
    this.field.turbulence = 0.6;
    this.geometry.attributes.position.needsUpdate = true;
  }

  dispose(): void {
    this.resources.releaseGeometry(this.geometry);
    this.resources.releaseMaterial(this.material);
  }

  private seed(): void {
    for (let i = 0; i < this.maxCapacity; i++) {
      const i3 = i * 3;
      this.positions[i3] = (Math.random() - 0.5) * 7.5;
      this.positions[i3 + 1] = 0.5 + Math.random() * 4.5;
      this.positions[i3 + 2] = (Math.random() - 0.5) * 4.5;
      this.velocities[i3] = (Math.random() - 0.5) * 0.2;
      this.velocities[i3 + 1] = (Math.random() - 0.5) * 0.2;
      this.velocities[i3 + 2] = (Math.random() - 0.5) * 0.2;
      this.sizes[i] = 1.6 + Math.random() * 2.4;
    }
  }
}

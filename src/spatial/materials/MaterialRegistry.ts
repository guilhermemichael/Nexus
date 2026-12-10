import * as THREE from 'three';
import type { SpatialMaterialPreset } from '../types';
import type { ResourceManager } from '../resources/ResourceManager';

const FRESNEL_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FRESNEL_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    float ndotv = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.5);
    float pulse = 0.88 + 0.12 * sin(uTime * 3.0);
    vec3 baseCol = vec3(0.031, 0.043, 0.063);
    vec3 outCol = mix(baseCol, uColor * uIntensity * pulse, clamp(fresnel * 1.3 + 0.16, 0.0, 1.0));
    gl_FragColor = vec4(outCol, clamp(0.28 + fresnel * 0.68, 0.0, 0.94));
  }
`;

export class MaterialRegistry {
  // Single-pass por padrão (otimizado para Intel Iris Xe / 8 GB RAM); transmission multi-pass apenas em Ultra
  private highFidelityGlass = false;
  private readonly animatedShaders = new Set<THREE.ShaderMaterial>();

  constructor(private readonly resources: ResourceManager) {}

  setHighFidelityGlass(enabled: boolean): void {
    this.highFidelityGlass = enabled;
  }

  isHighFidelityGlass(): boolean {
    return this.highFidelityGlass;
  }

  createMaterial(preset: SpatialMaterialPreset, colorHex: string): THREE.Material {
    const color = new THREE.Color(colorHex);

    switch (preset) {
      case 'glass':
        return this.resources.acquireMaterial(
          new THREE.MeshPhysicalMaterial({
            color,
            roughness: 0.09,
            metalness: 0.08,
            clearcoat: 1.0,
            clearcoatRoughness: 0.08,
            reflectivity: 0.92,
            transmission: this.highFidelityGlass ? 0.68 : 0.0,
            transparent: true,
            opacity: this.highFidelityGlass ? 0.9 : 0.44,
            ior: 1.45,
            thickness: 0.45,
            emissive: color,
            emissiveIntensity: 0.14,
          })
        );

      case 'metal':
        return this.resources.acquireMaterial(
          new THREE.MeshStandardMaterial({
            color,
            roughness: 0.24,
            metalness: 0.88,
            emissive: color,
            emissiveIntensity: 0.06,
          })
        );

      case 'emissive':
        return this.resources.acquireMaterial(
          new THREE.MeshStandardMaterial({
            color,
            roughness: 0.28,
            metalness: 0.18,
            emissive: color,
            emissiveIntensity: 0.85,
          })
        );

      case 'wireframe':
        return this.resources.acquireMaterial(
          new THREE.MeshBasicMaterial({
            color,
            wireframe: true,
            transparent: true,
            opacity: 0.85,
          })
        );

      case 'fresnel-energy': {
        const shader = this.resources.acquireMaterial(
          new THREE.ShaderMaterial({
            vertexShader: FRESNEL_VERT,
            fragmentShader: FRESNEL_FRAG,
            transparent: true,
            depthTest: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            uniforms: {
              uColor: { value: color },
              uIntensity: { value: 1.35 },
              uTime: { value: 0 },
            },
          })
        );
        this.animatedShaders.add(shader);
        return shader;
      }

      case 'obsidian-matte':
      default:
        return this.resources.acquireMaterial(
          new THREE.MeshStandardMaterial({
            color,
            roughness: 0.62,
            metalness: 0.18,
          })
        );
    }
  }

  releaseMaterial(mat: THREE.Material): void {
    if (mat instanceof THREE.ShaderMaterial) {
      this.animatedShaders.delete(mat);
    }
    this.resources.releaseMaterial(mat);
  }

  updateUniforms(elapsedSec: number): void {
    for (const mat of this.animatedShaders) {
      if (mat.uniforms.uTime) mat.uniforms.uTime.value = elapsedSec;
    }
  }
}

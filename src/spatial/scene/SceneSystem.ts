import * as THREE from 'three';
import type { Vec3 } from '@core/contracts';
import type {
  PhysicsBodyKind,
  SpatialGeometryKind,
  SpatialMaterialPreset,
  SpatialObjectDescriptor,
} from '../types';
import type { ResourceManager } from '../resources/ResourceManager';
import type { MaterialRegistry } from '../materials/MaterialRegistry';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { LightingManager } from '../lighting/LightingSystem';

export const MAX_SCENE_OBJECTS = 48;

export class GeometryFactory {
  private readonly sharedCache = new Map<SpatialGeometryKind, THREE.BufferGeometry>();

  constructor(private readonly resources: ResourceManager) {}

  acquire(kind: SpatialGeometryKind): THREE.BufferGeometry {
    let geo = this.sharedCache.get(kind);
    if (!geo) {
      geo = this.createGeometry(kind);
      this.sharedCache.set(kind, geo);
      this.resources.acquireGeometry(geo);
    }
    return this.resources.acquireGeometry(geo);
  }

  release(geo: THREE.BufferGeometry): void {
    this.resources.releaseGeometry(geo);
  }

  disposeCache(): void {
    for (const geo of this.sharedCache.values()) {
      this.resources.releaseGeometry(geo);
    }
    this.sharedCache.clear();
  }

  private createGeometry(kind: SpatialGeometryKind): THREE.BufferGeometry {
    switch (kind) {
      case 'sphere':
        return new THREE.SphereGeometry(0.45, 28, 22);
      case 'box':
        return new THREE.BoxGeometry(0.84, 0.84, 0.84);
      case 'torus':
        return new THREE.TorusGeometry(0.42, 0.16, 18, 40);
      case 'icosahedron':
        return new THREE.IcosahedronGeometry(0.48, 0);
      case 'octahedron':
        return new THREE.OctahedronGeometry(0.48, 0);
      case 'cylinder':
        return new THREE.CylinderGeometry(0.35, 0.35, 0.9, 24);
    }
  }
}

export class SpatialObject {
  readonly id: string;
  readonly name: string;
  readonly geometryKind: SpatialGeometryKind;
  readonly bodyKind: PhysicsBodyKind;
  readonly mesh: THREE.Mesh;
  readonly physicsHandle: number | null;
  materialPreset: SpatialMaterialPreset;
  colorHex: string;
  scale: number;
  selected = false;
  lockedBySessionId: string | null = null;

  constructor(params: {
    id: string;
    name: string;
    geometryKind: SpatialGeometryKind;
    bodyKind: PhysicsBodyKind;
    materialPreset: SpatialMaterialPreset;
    colorHex: string;
    scale: number;
    mesh: THREE.Mesh;
    physicsHandle: number | null;
  }) {
    this.id = params.id;
    this.name = params.name;
    this.geometryKind = params.geometryKind;
    this.bodyKind = params.bodyKind;
    this.materialPreset = params.materialPreset;
    this.colorHex = params.colorHex;
    this.scale = params.scale;
    this.mesh = params.mesh;
    this.physicsHandle = params.physicsHandle;
  }
}

export class ObjectRegistry {
  private readonly objects = new Map<string, SpatialObject>();

  add(obj: SpatialObject): void {
    this.objects.set(obj.id, obj);
  }

  get(id: string): SpatialObject | null {
    return this.objects.get(id) ?? null;
  }

  findByMesh(mesh: THREE.Object3D): SpatialObject | null {
    for (const obj of this.objects.values()) {
      if (obj.mesh === mesh) return obj;
    }
    return null;
  }

  remove(id: string): SpatialObject | null {
    const found = this.objects.get(id) ?? null;
    if (found) this.objects.delete(id);
    return found;
  }

  list(): readonly SpatialObject[] {
    return Array.from(this.objects.values());
  }

  count(): number {
    return this.objects.size;
  }

  clear(): void {
    this.objects.clear();
  }
}

export interface SceneStateSnapshot {
  readonly objectCount: number;
  readonly gravity: Vec3;
  readonly objects: readonly {
    readonly id: string;
    readonly name: string;
    readonly geometry: SpatialGeometryKind;
    readonly material: SpatialMaterialPreset;
    readonly color: string;
    readonly scale: number;
    readonly selected: boolean;
    readonly lockedBySessionId: string | null;
  }[];
}

export class SceneManager {
  readonly scene = new THREE.Scene();
  readonly registry = new ObjectRegistry();
  readonly geometries: GeometryFactory;
  private readonly objectsGroup = new THREE.Group();
  private readonly floorGrid: THREE.GridHelper;
  private readonly floorMesh: THREE.Mesh;
  private nextObjNum = 1;
  private onObjectRemovedHook?: (objectId: string) => void;

  constructor(
    private readonly resources: ResourceManager,
    private readonly materials: MaterialRegistry,
    private readonly physics: PhysicsWorld,
    readonly lighting: LightingManager
  ) {
    this.geometries = new GeometryFactory(resources);
    this.scene.background = new THREE.Color('#080B10');
    this.scene.fog = new THREE.FogExp2('#080B10', 0.032);
    this.scene.add(lighting.group, this.objectsGroup);

    const floorGeo = resources.acquireGeometry(new THREE.PlaneGeometry(16, 14));
    const floorMat = resources.acquireMaterial(
      new THREE.MeshStandardMaterial({ color: '#0B1018', roughness: 0.78, metalness: 0.15 })
    );
    this.floorMesh = new THREE.Mesh(floorGeo, floorMat);
    this.floorMesh.rotation.x = -Math.PI / 2;
    this.floorMesh.receiveShadow = true;

    this.floorGrid = new THREE.GridHelper(14, 28, '#00E5FF', '#151B26');
    this.floorGrid.position.y = 0.004;
    const gridMats = Array.isArray(this.floorGrid.material)
      ? this.floorGrid.material
      : [this.floorGrid.material];
    for (const m of gridMats) {
      m.transparent = true;
      m.opacity = 0.28;
    }

    this.scene.add(this.floorMesh, this.floorGrid);
  }

  setFloorVisible(visible: boolean): void {
    this.floorMesh.visible = visible;
    this.floorGrid.visible = visible;
  }

  setOnObjectRemoved(hook: (objectId: string) => void): void {
    this.onObjectRemovedHook = hook;
  }

  spawnObject(desc: SpatialObjectDescriptor): SpatialObject {
    if (this.registry.count() >= MAX_SCENE_OBJECTS) {
      throw new Error(`Limite máximo de objetos (${MAX_SCENE_OBJECTS}) atingido.`);
    }

    const id = desc.id ?? `obj-${this.nextObjNum++}`;
    const scale = Math.max(0.35, Math.min(2.6, desc.scale ?? 1.0));
    const geometry = this.geometries.acquire(desc.geometry);
    const material = this.materials.createMaterial(desc.material, desc.color);

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(desc.position.x, desc.position.y, desc.position.z);
    mesh.scale.setScalar(scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = id;

    let physicsHandle: number | null = null;
    if (this.physics.isReady()) {
      physicsHandle = this.physics.createBody({
        id,
        geometry: desc.geometry,
        kind: desc.bodyKind,
        position: desc.position,
        scale,
        mass: desc.mass ?? 1.5,
        friction: desc.friction ?? 0.5,
        restitution: desc.restitution ?? 0.42,
      });
    }

    const obj = new SpatialObject({
      id,
      name: desc.name ?? `${desc.geometry}-${id}`,
      geometryKind: desc.geometry,
      bodyKind: desc.bodyKind,
      materialPreset: desc.material,
      colorHex: desc.color,
      scale,
      mesh,
      physicsHandle,
    });

    this.objectsGroup.add(mesh);
    this.registry.add(obj);
    return obj;
  }

  removeObject(id: string): boolean {
    const obj = this.registry.remove(id);
    if (!obj) return false;
    this.onObjectRemovedHook?.(id);
    this.physics.removeBody(id);
    this.objectsGroup.remove(obj.mesh);
    this.geometries.release(obj.mesh.geometry);
    const mats = Array.isArray(obj.mesh.material) ? obj.mesh.material : [obj.mesh.material];
    for (const m of mats) this.materials.releaseMaterial(m);
    return true;
  }

  setObjectMaterial(id: string, preset: SpatialMaterialPreset): boolean {
    const obj = this.registry.get(id);
    if (!obj) return false;
    const prevMat = obj.mesh.material;
    const nextMat = this.materials.createMaterial(preset, obj.colorHex);
    obj.mesh.material = nextMat;
    obj.materialPreset = preset;
    if (Array.isArray(prevMat)) prevMat.forEach((m) => this.materials.releaseMaterial(m));
    else this.materials.releaseMaterial(prevMat);
    return true;
  }

  setObjectColor(id: string, colorHex: string): boolean {
    const obj = this.registry.get(id);
    if (!obj) return false;
    obj.colorHex = colorHex;
    const mat = obj.mesh.material;
    if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshBasicMaterial) {
      mat.color.set(colorHex);
      if (mat instanceof THREE.MeshStandardMaterial) mat.emissive.set(colorHex);
    } else if (mat instanceof THREE.ShaderMaterial && mat.uniforms.uColor) {
      (mat.uniforms.uColor.value as THREE.Color).set(colorHex);
    }
    return true;
  }

  setObjectScale(id: string, scale: number, commitCollider = false): boolean {
    const obj = this.registry.get(id);
    if (!obj) return false;
    const clamped = Math.max(0.35, Math.min(2.6, scale));
    obj.scale = clamped;
    obj.mesh.scale.setScalar(clamped);
    if (this.physics.isReady()) {
      this.physics.updateBodyScale(id, clamped, commitCollider);
    }
    return true;
  }

  syncPhysicsToMeshes(alpha: number): void {
    for (const obj of this.registry.list()) {
      if (obj.physicsHandle !== null) {
        this.physics.syncMeshInterpolated(obj.id, obj.mesh, alpha);
      }
    }
  }

  clearAllObjects(): void {
    for (const obj of [...this.registry.list()]) {
      this.removeObject(obj.id);
    }
  }

  getSnapshot(): SceneStateSnapshot {
    return {
      objectCount: this.registry.count(),
      gravity: this.physics.getGravity(),
      objects: this.registry.list().map((o) => ({
        id: o.id,
        name: o.name,
        geometry: o.geometryKind,
        material: o.materialPreset,
        color: o.colorHex,
        scale: o.scale,
        selected: o.selected,
        lockedBySessionId: o.lockedBySessionId,
      })),
    };
  }

  dispose(): void {
    this.clearAllObjects();
    this.geometries.disposeCache();
    this.resources.releaseObject3D(this.floorMesh);
    this.floorGrid.geometry.dispose();
    const gridMats = Array.isArray(this.floorGrid.material)
      ? this.floorGrid.material
      : [this.floorGrid.material];
    gridMats.forEach((m) => m.dispose());
  }
}

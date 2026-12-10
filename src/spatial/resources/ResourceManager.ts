import * as THREE from 'three';

type TrackableResource =
  | THREE.BufferGeometry
  | THREE.Material
  | THREE.Texture
  | THREE.WebGLRenderTarget;

export class ResourceLifecycle {
  private readonly cleanups = new Set<() => void>();
  private disposed = false;

  add(cleanup: () => void): () => void {
    if (this.disposed) {
      cleanup();
      return () => {};
    }
    this.cleanups.add(cleanup);
    return () => {
      if (this.cleanups.delete(cleanup)) {
        cleanup();
      }
    };
  }

  addEventListener<K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    listener: (ev: WindowEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions
  ): () => void;
  addEventListener(
    target: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ): () => void;
  addEventListener(
    target: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ): () => void {
    target.addEventListener(type, listener, options);
    return this.add(() => target.removeEventListener(type, listener, options));
  }

  disposeAll(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const fn of [...this.cleanups]) {
      try {
        fn();
      } catch {
        // garante limpeza de todos os hooks
      }
    }
    this.cleanups.clear();
  }
}

/**
 * Gerencia ownership explícito e reference counting para recursos WebGL compartilhados.
 * Um recurso compartilhado só é efetivamente descartado quando seu refCount chega a 0.
 */
export class ResourceManager {
  private readonly geometryRefs = new Map<THREE.BufferGeometry, number>();
  private readonly materialRefs = new Map<THREE.Material, number>();
  private readonly textureRefs = new Map<THREE.Texture, number>();
  private readonly renderTargets = new Set<THREE.WebGLRenderTarget>();

  acquireGeometry<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometryRefs.set(geo, (this.geometryRefs.get(geo) ?? 0) + 1);
    return geo;
  }

  releaseGeometry(geo: THREE.BufferGeometry): boolean {
    const next = (this.geometryRefs.get(geo) ?? 0) - 1;
    if (next <= 0) {
      if (this.geometryRefs.delete(geo)) {
        geo.dispose();
        return true;
      }
      return false;
    }
    this.geometryRefs.set(geo, next);
    return false;
  }

  acquireMaterial<T extends THREE.Material>(mat: T): T {
    this.materialRefs.set(mat, (this.materialRefs.get(mat) ?? 0) + 1);
    return mat;
  }

  releaseMaterial(mat: THREE.Material): boolean {
    const next = (this.materialRefs.get(mat) ?? 0) - 1;
    if (next <= 0) {
      if (this.materialRefs.delete(mat)) {
        mat.dispose();
        return true;
      }
      return false;
    }
    this.materialRefs.set(mat, next);
    return false;
  }

  acquireTexture<T extends THREE.Texture>(tex: T): T {
    this.textureRefs.set(tex, (this.textureRefs.get(tex) ?? 0) + 1);
    return tex;
  }

  releaseTexture(tex: THREE.Texture): boolean {
    const next = (this.textureRefs.get(tex) ?? 0) - 1;
    if (next <= 0) {
      if (this.textureRefs.delete(tex)) {
        tex.dispose();
        return true;
      }
      return false;
    }
    this.textureRefs.set(tex, next);
    return false;
  }

  trackRenderTarget<T extends THREE.WebGLRenderTarget>(rt: T): T {
    this.renderTargets.add(rt);
    return rt;
  }

  releaseRenderTarget(rt: THREE.WebGLRenderTarget): void {
    if (this.renderTargets.delete(rt)) {
      rt.dispose();
    }
  }

  releaseObject3D(obj: THREE.Object3D): void {
    obj.traverse((node) => {
      if (node instanceof THREE.Mesh || node instanceof THREE.Points || node instanceof THREE.Line) {
        if (node.geometry) this.releaseGeometry(node.geometry);
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) {
          if (m) this.releaseMaterial(m);
        }
      }
    });
  }

  getRefCount(resource: TrackableResource): number {
    if (resource instanceof THREE.BufferGeometry) return this.geometryRefs.get(resource) ?? 0;
    if (resource instanceof THREE.Material) return this.materialRefs.get(resource) ?? 0;
    if (resource instanceof THREE.Texture) return this.textureRefs.get(resource) ?? 0;
    return this.renderTargets.has(resource) ? 1 : 0;
  }

  getCounts(): { geometries: number; materials: number; textures: number; renderTargets: number } {
    return {
      geometries: this.geometryRefs.size,
      materials: this.materialRefs.size,
      textures: this.textureRefs.size,
      renderTargets: this.renderTargets.size,
    };
  }

  disposeAll(): void {
    for (const g of this.geometryRefs.keys()) g.dispose();
    for (const m of this.materialRefs.keys()) m.dispose();
    for (const t of this.textureRefs.keys()) t.dispose();
    for (const rt of this.renderTargets.values()) rt.dispose();
    this.geometryRefs.clear();
    this.materialRefs.clear();
    this.textureRefs.clear();
    this.renderTargets.clear();
  }
}

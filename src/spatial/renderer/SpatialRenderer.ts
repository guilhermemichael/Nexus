import * as THREE from 'three';
import type { PerformanceProfile } from '@core/contracts';
import type { LightingManager } from '../lighting/LightingSystem';
import type { MaterialRegistry } from '../materials/MaterialRegistry';
import type { ParticleEngine } from '../particles/ParticleEngine';
import type { CameraController } from '../camera/CameraSystem';
import { ResourceLifecycle } from '../resources/ResourceManager';

export class ViewportManager {
  private width = 1;
  private height = 1;

  measure(container: HTMLElement): { width: number; height: number } {
    this.width = Math.max(1, container.clientWidth);
    this.height = Math.max(1, container.clientHeight);
    return { width: this.width, height: this.height };
  }

  getSize(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }
}

export class PostProcessingManager {
  private bloomEnabled = false;

  setBloomEnabled(enabled: boolean): void {
    // Em iGPU Iris Xe (8 GB RAM), bloom multi-pass só é sinalizado no perfil Ultra
    this.bloomEnabled = enabled;
  }

  isBloomEnabled(): boolean {
    return this.bloomEnabled;
  }
}

export class AdaptiveQualityController {
  applyProfile(
    profile: PerformanceProfile,
    targets: {
      renderer: THREE.WebGLRenderer;
      lighting: LightingManager;
      materials: MaterialRegistry;
      particles: ParticleEngine;
      postProcessing: PostProcessingManager;
    }
  ): void {
    const dpr = Math.min(window.devicePixelRatio || 1, profile.pixelRatioCap);
    targets.renderer.setPixelRatio(dpr);
    targets.renderer.shadowMap.enabled = profile.shadowsEnabled;

    const shadowMapSize: 512 | 1024 | 2048 =
      profile.id === 'ultra' ? 2048 : profile.id === 'balanced' ? 1024 : 512;
    targets.lighting.applyQuality({ shadowsEnabled: profile.shadowsEnabled, shadowMapSize });

    targets.materials.setHighFidelityGlass(profile.id === 'ultra');
    targets.particles.setActiveCount(profile.maxParticles);
    targets.particles.setPixelRatio(dpr);
    targets.postProcessing.setBloomEnabled(profile.postProcessingEnabled);
  }
}

export class RenderingPipeline {
  readonly postProcessing = new PostProcessingManager();

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    renderer.render(scene, camera);
  }
}

export class RenderLoop {
  private rafId: number | null = null;
  private lastNowMs = 0;
  private running = false;

  start(onTick: (dtSec: number, frameTimeMs: number) => void): void {
    if (this.running) return;
    this.running = true;
    this.lastNowMs = performance.now();

    const step = (now: number) => {
      if (!this.running) return;
      const frameTimeMs = Math.max(0.1, now - this.lastNowMs);
      this.lastNowMs = now;
      onTick(Math.min(0.05, frameTimeMs / 1000), frameTimeMs);
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  isRunning(): boolean {
    return this.running;
  }
}

export class SpatialRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly viewport = new ViewportManager();
  readonly quality = new AdaptiveQualityController();
  readonly pipeline = new RenderingPipeline();
  readonly loop = new RenderLoop();
  private readonly lifecycle = new ResourceLifecycle();
  private contextLost = false;

  constructor(
    canvas: HTMLCanvasElement,
    options?: { onContextLost?: () => void; onContextRestored?: () => void }
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.lifecycle.addEventListener(canvas, 'webglcontextlost', (ev) => {
      ev.preventDefault();
      this.contextLost = true;
      options?.onContextLost?.();
    });

    this.lifecycle.addEventListener(canvas, 'webglcontextrestored', () => {
      this.contextLost = false;
      options?.onContextRestored?.();
    });
  }

  isContextLost(): boolean {
    return this.contextLost;
  }

  resizeToContainer(container: HTMLElement, cameraController: CameraController): void {
    const { width, height } = this.viewport.measure(container);
    this.renderer.setSize(width, height, false);
    cameraController.resize(width, height);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    if (this.contextLost) return;
    this.pipeline.render(this.renderer, scene, camera);
  }

  getDrawStats(): { drawCalls: number; triangles: number } {
    return {
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  dispose(): void {
    this.loop.stop();
    this.lifecycle.disposeAll();
    this.renderer.dispose();
  }
}

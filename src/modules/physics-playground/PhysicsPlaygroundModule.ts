import type {
  ExperiencePlugin,
  NexusCore,
  NexusFrame,
  PerformanceProfile,
  SensorModality,
} from '@core/contracts';
import {
  CameraController,
  CoordinateMapper,
  LightingManager,
  MaterialRegistry,
  ParticleEngine,
  PhysicsDebugRenderer,
  PhysicsWorld,
  RaycastingService,
  ResourceLifecycle,
  ResourceManager,
  SceneManager,
  SelectionManager,
  SpatialAudioEngine,
  SpatialCursor,
  SpatialRenderer,
  TransformController,
  type SpatialMetrics,
} from '../../spatial';
import type { PlaygroundExperienceId, SpatialEngineContext } from './contracts';
import { ExperienceController } from './ExperienceController';
import { registerRealSpatialActions } from './registerSpatialActions';
import { ObjectManipulationExperience } from './experiences/ObjectManipulationExperience';
import { ParticleFieldExperience } from './experiences/ParticleFieldExperience';
import { EnergySphereExperience } from './experiences/EnergySphereExperience';
import { GravityLaboratoryExperience } from './experiences/GravityLaboratoryExperience';
import { OrbitalSystemExperience } from './experiences/OrbitalSystemExperience';
import { TelekinesisExperience } from './experiences/TelekinesisExperience';
import {
  GenesisFieldExperience,
  type GenesisPowerId,
} from './experiences/GenesisFieldExperience';

export class PhysicsPlaygroundModule implements ExperiencePlugin {
  readonly id = 'physics-playground';
  readonly name = 'Physics Playground';
  readonly description =
    'Ambiente espacial 3D (Three.js + Rapier WASM) com 5 experiências interativas controladas por gestos e ações espaciais validadas.';
  readonly status = 'implemented' as const;
  readonly requiredSensors: readonly SensorModality[] = ['hands'];

  readonly resources = new ResourceManager();
  readonly physics = new PhysicsWorld();
  readonly lighting = new LightingManager();
  readonly materials = new MaterialRegistry(this.resources);
  readonly camera = new CameraController();
  readonly mapper = new CoordinateMapper(this.camera);
  readonly audio = new SpatialAudioEngine();

  readonly sceneManager: SceneManager;
  readonly debugRenderer: PhysicsDebugRenderer;
  readonly particles: ParticleEngine;
  readonly selection: SelectionManager;
  readonly cursor: SpatialCursor;
  readonly raycaster: RaycastingService;
  readonly transform: TransformController;

  readonly telekinesis = new TelekinesisExperience();
  readonly genesisField = new GenesisFieldExperience();
  readonly objectManipulation = new ObjectManipulationExperience();
  readonly particleField = new ParticleFieldExperience();
  readonly energySphere = new EnergySphereExperience();
  readonly gravityLab = new GravityLaboratoryExperience();
  readonly orbitalSystem = new OrbitalSystemExperience();

  private core: NexusCore | null = null;
  private renderer: SpatialRenderer | null = null;
  private experiences: ExperienceController | null = null;
  private latestFrame: NexusFrame | null = null;
  private activeSessionLifecycle: ResourceLifecycle | null = null;
  private disposed = false;
  private elapsedSec = 0;
  private resizeObserver: ResizeObserver | null = null;
  private lastExperienceId: PlaygroundExperienceId = 'object-manipulation';

  constructor() {
    this.sceneManager = new SceneManager(
      this.resources,
      this.materials,
      this.physics,
      this.lighting
    );
    this.debugRenderer = new PhysicsDebugRenderer(this.resources);
    this.particles = new ParticleEngine(this.resources, 3000, 1200);
    this.selection = new SelectionManager(this.sceneManager, this.resources);
    this.cursor = new SpatialCursor(this.resources);
    this.raycaster = new RaycastingService(this.mapper);
    this.transform = new TransformController(
      this.sceneManager,
      this.physics,
      this.selection,
      this.raycaster,
      this.mapper,
      this.camera,
      this.cursor
    );

    this.sceneManager.scene.add(
      this.debugRenderer.lines,
      this.particles.points,
      this.cursor.mesh
    );
  }

  getExperienceController(): ExperienceController | null {
    return this.experiences;
  }

  async onActivate(core: NexusCore): Promise<void> {
    if (this.disposed) throw new Error('PhysicsPlaygroundModule já foi descartado.');
    this.core = core;
    await this.physics.initialize({ x: 0, y: -9.81, z: 0 });
    if (this.disposed) return;

    const ctx: SpatialEngineContext = {
      core,
      sceneManager: this.sceneManager,
      physics: this.physics,
      debugRenderer: this.debugRenderer,
      particles: this.particles,
      selection: this.selection,
      transform: this.transform,
      camera: this.camera,
      mapper: this.mapper,
      resources: this.resources,
      audio: this.audio,
    };

    if (!this.experiences) {
      const controller = new ExperienceController(ctx);
      controller.registry.register(this.telekinesis);
      controller.registry.register(this.genesisField);
      controller.registry.register(this.objectManipulation);
      controller.registry.register(this.particleField);
      controller.registry.register(this.energySphere);
      controller.registry.register(this.gravityLab);
      controller.registry.register(this.orbitalSystem);
      this.experiences = controller;
    }

    registerRealSpatialActions(core.actions, this.id, ctx, {
      isDisposed: () => this.disposed || this.core === null,
      onResetScene: () => this.experiences?.resetActive(),
    });

    this.activeSessionLifecycle?.disposeAll();
    const sessionLifecycle = new ResourceLifecycle();
    this.activeSessionLifecycle = sessionLifecycle;

    sessionLifecycle.add(
      core.events.on('gesture:event', (evt) => {
        this.experiences?.handleGesture(evt);
      })
    );
    sessionLifecycle.add(
      core.events.on('performance:profile-changed', (profile) => {
        this.applyPerformanceProfile(profile);
      })
    );
    sessionLifecycle.add(
      core.events.on('sensor:status', (snap) => {
        if (!snap.cameraActive && snap.cameraPhase === 'idle') {
          this.transform.cancelAllSessions('camera-stopped');
        }
      })
    );

    await this.experiences.switchTo(this.lastExperienceId);
  }

  mountCanvas(canvas: HTMLCanvasElement, container: HTMLElement): void {
    this.unmountCanvas();
    this.renderer = new SpatialRenderer(canvas, {
      onContextLost: () => {
        this.transform.cancelAllSessions('render-interrupted');
      },
      onContextRestored: () => {
        if (this.core) this.applyPerformanceProfile(this.core.getPerformanceProfile());
      },
    });
    this.renderer.resizeToContainer(container, this.camera);
    if (this.core) this.applyPerformanceProfile(this.core.getPerformanceProfile());

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.renderer) {
          this.renderer.resizeToContainer(container, this.camera);
        }
      });
      this.resizeObserver.observe(container);
    }

    this.renderer.loop.start((dtSec, frameTimeMs) => {
      this.tickFrame(dtSec, frameTimeMs);
    });
  }

  unmountCanvas(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.renderer) {
      this.transform.cancelAllSessions('render-interrupted');
      this.renderer.dispose();
      this.renderer = null;
    }
  }

  async switchExperience(id: PlaygroundExperienceId): Promise<void> {
    this.lastExperienceId = id;
    await this.experiences?.switchTo(id);
  }

  private buildContext(): SpatialEngineContext | null {
    if (!this.core) return null;
    return {
      core: this.core,
      sceneManager: this.sceneManager,
      physics: this.physics,
      debugRenderer: this.debugRenderer,
      particles: this.particles,
      selection: this.selection,
      transform: this.transform,
      camera: this.camera,
      mapper: this.mapper,
      resources: this.resources,
      audio: this.audio,
    };
  }

  triggerTelekinesisPulse(polarity: 'repel' | 'attract'): void {
    const ctx = this.buildContext();
    if (!ctx) return;
    this.telekinesis.triggerForcePulse({ x: 0, y: 2.3, z: 0 }, polarity, ctx);
  }

  setGenesisPower(power: GenesisPowerId): void {
    const ctx = this.buildContext();
    this.genesisField.setActivePower(power, ctx ?? undefined);
  }

  triggerGenesisPowerAction(): void {
    const ctx = this.buildContext();
    if (!ctx) return;
    this.genesisField.triggerPowerAction(ctx);
  }

  triggerEnergySphereState(action: 'charge' | 'compress' | 'expand' | 'launch' | 'dissipate'): void {
    const ctx = this.buildContext();
    if (!ctx) return;
    this.energySphere.triggerManualState(action, ctx);
  }

  onFrame(frame: NexusFrame): void {
    this.latestFrame = frame;
  }

  cancelInteractionsForSourceSwitch(): void {
    this.transform.cancelAllSessions('source-switch');
    this.latestFrame = null;
  }

  applyPerformanceProfile(profile: PerformanceProfile): void {
    if (!this.renderer) return;
    this.renderer.quality.applyProfile(profile, {
      renderer: this.renderer.renderer,
      lighting: this.lighting,
      materials: this.materials,
      particles: this.particles,
      postProcessing: this.renderer.pipeline.postProcessing,
    });
  }

  getSpatialMetrics(): SpatialMetrics {
    const snap = this.core?.telemetry.getSnapshot();
    const draw = this.renderer?.getDrawStats() ?? { drawCalls: 0, triangles: 0 };
    return {
      renderFps: snap?.renderFps ?? null,
      frameTimeMs: snap?.frameTimeMs ?? null,
      physicsStepTimeMs: snap?.physicsStepTimeMs ?? this.physics.getLastStepTimeMs(),
      activeObjects: this.sceneManager.registry.count(),
      activeParticles: this.particles.isVisible() ? this.particles.getActiveCount() : 0,
      drawCalls: draw.drawCalls,
      triangles: draw.triangles,
      qualityTier: this.core?.getPerformanceProfile().id ?? 'balanced',
    };
  }

  async onDeactivate(): Promise<void> {
    this.unmountCanvas();
    this.activeSessionLifecycle?.disposeAll();
    this.activeSessionLifecycle = null;
    await this.experiences?.deactivateActive();
    this.latestFrame = null;
    this.core = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unmountCanvas();
    this.activeSessionLifecycle?.disposeAll();
    this.activeSessionLifecycle = null;
    this.experiences?.disposeAll();
    this.experiences = null;
    this.latestFrame = null;
    this.core = null;
    this.selection.dispose();
    this.cursor.dispose();
    this.debugRenderer.dispose();
    this.particles.dispose();
    this.sceneManager.dispose();
    this.physics.dispose();
    this.audio.dispose();
    this.resources.disposeAll();
  }

  private tickFrame(dtSec: number, frameTimeMs: number): void {
    if (this.disposed || !this.renderer) return;
    this.elapsedSec += dtSec;

    this.core?.telemetry.recordRenderTick(frameTimeMs);
    this.core?.tickWatchdog();

    const { alpha, stepTimeMs } = this.physics.step(dtSec);
    this.core?.telemetry.recordPhysicsStep(stepTimeMs);
    this.sceneManager.syncPhysicsToMeshes(alpha);
    this.debugRenderer.update(this.physics.getRawWorld());

    this.experiences?.update(dtSec, this.latestFrame);
    this.materials.updateUniforms(this.elapsedSec);
    this.selection.updateVisual();

    if (this.latestFrame && this.latestFrame.hands.list.length > 0) {
      const primary = this.latestFrame.hands.list[0];
      const pt = this.mapper.projectToDefaultPlane(primary.indexTipInteraction);
      this.cursor.update(pt, this.camera.camera, this.transform.arbitrator.hasAnySession());
    } else if (!this.transform.arbitrator.hasAnySession()) {
      this.cursor.update(null, this.camera.camera, false);
    }

    this.core?.telemetry.updateRuntimeStatus({
      activeObjectsCount: this.sceneManager.registry.count(),
      activeParticlesCount: this.particles.isVisible() ? this.particles.getActiveCount() : 0,
    });

    this.renderer.render(this.sceneManager.scene, this.camera.camera);
  }
}

import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { NexusCore } from '../../src/core/NexusCore';
import { SensorFusionEngine } from '../../src/core/fusion/SensorFusionEngine';
import { InteractionEngine } from '../../src/core/interaction/InteractionEngine';
import { buildSyntheticHandLandmarks } from '../../src/core/perception/TestPlaybackProvider';
import {
  CameraController,
  CoordinateMapper,
  LightingManager,
  MaterialRegistry,
  PhysicsWorld,
  RaycastingService,
  ResourceManager,
  SceneManager,
  SelectionManager,
  SpatialCursor,
  TransformController,
} from '../../src/spatial';
import { PhysicsPlaygroundModule } from '../../src/modules/physics-playground/PhysicsPlaygroundModule';

describe('Operation ASCENSION — Hardening, Spatial Engine & Physics Playground', () => {
  describe('1. Hardening da Base (NexusCore async dispose & TelemetrySource)', () => {
    it('executa rollback e limpa plugin/ações quando dispose() ocorre durante activatePlugin() assíncrono', async () => {
      const core = new NexusCore('balanced');
      let resolveActivate!: () => void;
      const onDeactivate = vi.fn();

      core.registerPlugin({
        id: 'slow-plugin',
        name: 'Slow Async Plugin',
        description: 'Simula inicialização assíncrona longa',
        status: 'implemented',
        requiredSensors: ['hands'],
        onActivate: async (c) => {
          c.actions.register({
            name: 'tempAction',
            moduleId: 'slow-plugin',
            description: 'Ação temporária',
            parameters: {},
            execute: () => ({ ok: true, message: 'ok' }),
          });
          await new Promise<void>((resolve) => {
            resolveActivate = resolve;
          });
        },
        onDeactivate,
      });

      const activatePromise = core.activatePlugin('slow-plugin');
      await Promise.resolve();
      const disposePromise = core.dispose();
      resolveActivate();

      await Promise.all([activatePromise, disposePromise]);

      expect(core.getLifecycleState()).toBe('disposed');
      expect(core.getActivePluginId()).toBeNull();
      expect(core.actions.listDefinitions('slow-plugin')).toHaveLength(0);
      expect(onDeactivate).toHaveBeenCalled();
    });

    it('separa estritamente telemetrySource (live-webcam vs test-playback vs none) e mede physicsStepTimeMs', () => {
      const core = new NexusCore('balanced');
      core.attachFusionEngine(new SensorFusionEngine());
      core.attachInteractionEngine(new InteractionEngine());

      const snapBefore = core.telemetry.getSnapshot();
      const base = snapBefore.timestampEpochMs;
      const lm = buildSyntheticHandLandmarks({ cx: 0.5, cy: 0.5 });

      core.ingestRawPerception(
        {
          frameId: 1,
          sourceImageWidth: 640,
          sourceImageHeight: 360,
          browserFrameAcquiredEpochMs: base,
          inferenceStartEpochMs: base + 1,
          inferenceEndEpochMs: base + 3,
          hands: [{ handedness: 'right', handednessScore: 0.95, landmarks: lm, worldLandmarks: null }],
        },
        true
      );
      const afterIngest = core.telemetry.getSnapshot();
      core.telemetry.recordPhysicsStep(0.85, afterIngest.timestampEpochMs);

      const snapPlayback = core.telemetry.getSnapshot(afterIngest.timestampEpochMs + 10);
      expect(snapPlayback.telemetrySource).toBe('test-playback');
      expect(snapPlayback.physicsStepTimeMs).toBeCloseTo(0.85, 2);

      // Após TTL (1500ms), fonte expira para 'none' e physicsStepTimeMs para null
      const snapExpired = core.telemetry.getSnapshot(afterIngest.timestampEpochMs + 3000);
      expect(snapExpired.telemetrySource).toBe('none');
      expect(snapExpired.physicsStepTimeMs).toBeNull();
    });
  });

  describe('2. ResourceManager — Ownership & Reference Counting', () => {
    it('mantém recurso compartilhado vivo enquanto refCount > 0 e descarta de forma idempotente ao zerar', () => {
      const rm = new ResourceManager();
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const disposeSpy = vi.spyOn(geo, 'dispose');

      rm.acquireGeometry(geo);
      rm.acquireGeometry(geo);
      expect(rm.getRefCount(geo)).toBe(2);

      expect(rm.releaseGeometry(geo)).toBe(false);
      expect(disposeSpy).not.toHaveBeenCalled();
      expect(rm.getRefCount(geo)).toBe(1);

      expect(rm.releaseGeometry(geo)).toBe(true);
      expect(disposeSpy).toHaveBeenCalledTimes(1);
      expect(rm.getRefCount(geo)).toBe(0);

      // Chamada extra é idempotente
      expect(rm.releaseGeometry(geo)).toBe(false);
      expect(disposeSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('3. PhysicsWorld — Concorrência, Colisões, Arremesso, Escala Controlada e ForceField Fixed Timestep', () => {
    it('suporta inicialização concorrente, simula gravidade/colisão com chão e limita velocidade de arremesso', async () => {
      const physics = new PhysicsWorld();
      await Promise.all([physics.initialize({ x: 0, y: -9.81, z: 0 }), physics.initialize()]);
      expect(physics.isReady()).toBe(true);

      physics.createBody({
        id: 'ball-1',
        geometry: 'sphere',
        kind: 'dynamic',
        position: { x: 0, y: 2.2, z: 0 },
        scale: 1,
        mass: 1.5,
        friction: 0.5,
        restitution: 0.35,
      });

      const mesh = new THREE.Object3D();
      for (let i = 0; i < 95; i++) {
        const { alpha } = physics.step(1 / 60, 1000 + i * 16.67);
        physics.syncMeshInterpolated('ball-1', mesh, alpha);
      }

      // Colidiu com o piso (y = 0) sem atravessar
      expect(mesh.position.y).toBeGreaterThan(0.25);
      expect(mesh.position.y).toBeLessThan(1.4);

      // Arremesso absurdo é clampado (maxThrowSpeed = 14)
      physics.beginKinematicControl('ball-1');
      physics.setKinematicTarget('ball-1', { x: 0, y: 2.0, z: 0 });
      physics.step(1 / 60, 5000);
      physics.endKinematicControl('ball-1', { x: 9999, y: 0, z: 0 });
      const vel = physics.getBodyLinearVelocity('ball-1')!;
      expect(Math.hypot(vel.x, vel.y, vel.z)).toBeLessThanOrEqual(14.01);

      physics.dispose();
      expect(physics.isReady()).toBe(false);
    });

    it('impede inicialização residual quando dispose() é chamado durante initialize()', async () => {
      const physics = new PhysicsWorld();
      const initP = physics.initialize();
      physics.dispose();
      await initP;
      expect(physics.isReady()).toBe(false);
    });

    it('aplica limiar controlado (>= 6%) na reconstrução de colisor e evita interpenetração com o piso', async () => {
      const physics = new PhysicsWorld();
      await physics.initialize({ x: 0, y: 0, z: 0 });
      physics.createBody({
        id: 'scale-body',
        geometry: 'sphere',
        kind: 'dynamic',
        position: { x: 0, y: 0.48, z: 0 },
        scale: 1.0,
        mass: 1.5,
        friction: 0.5,
        restitution: 0.3,
      });

      // Variação < 6% não reconstrói colisor
      expect(physics.updateBodyScale('scale-body', 1.03, false)).toBe(false);
      // Variação >= 6% reconstrói e eleva corpo acima do piso (0.46 * 2.0 + 0.02 = 0.94)
      expect(physics.updateBodyScale('scale-body', 2.0, false)).toBe(true);
      const pos = physics.getBodyPosition('scale-body')!;
      expect(pos.y).toBeGreaterThanOrEqual(0.9);

      physics.dispose();
    });

    it('mantém consistência temporal de ForceFieldManager entre atualizações a 15 Hz e 30 Hz', async () => {
      const runWithRefreshHz = async (hz: number) => {
        const physics = new PhysicsWorld();
        await physics.initialize({ x: 0, y: 0, z: 0 });
        physics.createBody({
          id: 'target',
          geometry: 'sphere',
          kind: 'dynamic',
          position: { x: 0, y: 2, z: 0 },
          scale: 1,
          mass: 2.0,
          friction: 0,
          restitution: 0,
        });

        const totalSteps = 30; // 0.5s em 60Hz
        const refreshEvery = Math.round(60 / hz);
        for (let step = 0; step < totalSteps; step++) {
          const nowMs = 10000 + step * (1000 / 60);
          if (step % refreshEvery === 0) {
            physics.forceFields.upsertField({
              id: 'const-field',
              kind: 'directional-body',
              targetBodyId: 'target',
              forceVec: { x: 10, y: 0, z: 0 },
              expiresAtEpochMs: nowMs + 250,
            });
          }
          physics.step(1 / 60, nowMs);
        }
        const finalPos = physics.getBodyPosition('target')!;
        physics.dispose();
        return finalPos.x;
      };

      const x15 = await runWithRefreshHz(15);
      const x30 = await runWithRefreshHz(30);
      expect(x15).toBeGreaterThan(0.2);
      // Tolerância estreita (< 2%) entre 15 Hz e 30 Hz de entrada
      expect(Math.abs(x15 - x30) / x30).toBeLessThan(0.02);
    });
  });

  describe('4. TransformController — Raycasting, Grab Offset, Bloqueio, Imunidade a Troca de Seleção e Cancelamento', () => {
    it('preserva grab offset sem saltos, bloqueia objeto, protege TWO_HAND_SCALE/ROTATE contra troca de seleção e libera em cancelamento', async () => {
      const resources = new ResourceManager();
      const physics = new PhysicsWorld();
      await physics.initialize({ x: 0, y: 0, z: 0 });
      const lighting = new LightingManager();
      const materials = new MaterialRegistry(resources);
      const sceneManager = new SceneManager(resources, materials, physics, lighting);
      const camera = new CameraController(16 / 9);
      const mapper = new CoordinateMapper(camera);
      const selection = new SelectionManager(sceneManager, resources);
      const cursor = new SpatialCursor(resources);
      const raycaster = new RaycastingService(mapper);
      const transform = new TransformController(
        sceneManager,
        physics,
        selection,
        raycaster,
        mapper,
        camera,
        cursor
      );

      const objA = sceneManager.spawnObject({
        id: 'obj-a',
        geometry: 'sphere',
        material: 'glass',
        color: '#00E5FF',
        position: { x: 0, y: 2.1, z: 0 },
        scale: 1,
        bodyKind: 'dynamic',
      });
      const objB = sceneManager.spawnObject({
        id: 'obj-b',
        geometry: 'box',
        material: 'metal',
        color: '#8B5CF6',
        position: { x: 2.2, y: 2.1, z: 0 },
        scale: 1,
        bodyKind: 'dynamic',
      });
      objA.mesh.updateMatrixWorld(true);
      objB.mesh.updateMatrixWorld(true);

      // 1) Raycast selection via POINT no centro (0,0) atinge objA
      transform.handleGestureEvent({
        type: 'POINT',
        phase: 'START',
        hand: 'right',
        trackId: 't1',
        timestampEpochMs: 1000,
        score: 0.9,
        position: { x: 0, y: 0, z: 0 },
      });
      expect(selection.getSelectedId()).toBe('obj-a');

      // 2) Grab com posição deslocada preserva offset (zero salto imediato!)
      const beforePos = objA.mesh.position.clone();
      transform.handleGestureEvent({
        type: 'PINCH',
        phase: 'START',
        hand: 'right',
        trackId: 't1',
        timestampEpochMs: 1020,
        score: 0.92,
        position: { x: 0.08, y: 0.05, z: 0 },
      });
      expect(physics.isBodyKinematicOverride('obj-a')).toBe(true);
      // Update na mesma coordenada do START não deve causar salto
      transform.handleGestureEvent({
        type: 'PINCH',
        phase: 'UPDATE',
        hand: 'right',
        trackId: 't1',
        timestampEpochMs: 1050,
        score: 0.92,
        position: { x: 0.08, y: 0.05, z: 0 },
      });
      physics.step(1 / 60, 1050);
      sceneManager.syncPhysicsToMeshes(1);
      expect(objA.mesh.position.distanceTo(beforePos)).toBeLessThan(0.05);

      // Cancelamento por watchdog libera objA do estado cinemático
      transform.handleGestureEvent({
        type: 'PINCH',
        phase: 'CANCEL',
        hand: 'right',
        trackId: 't1',
        timestampEpochMs: 1600,
        score: 0,
        position: null,
        reason: 'watchdog-timeout',
      });
      expect(physics.isBodyKinematicOverride('obj-a')).toBe(false);

      // 3) TWO_HAND_SCALE + TWO_HAND_ROTATE vinculados a obj-a permanecem imunes à troca de seleção para obj-b!
      selection.select('obj-a');
      transform.handleGestureEvent({
        type: 'TWO_HAND_SCALE',
        phase: 'START',
        hand: 'both',
        trackId: 't1+t2',
        timestampEpochMs: 2000,
        score: 0.95,
        position: { x: 0, y: 0, z: 0 },
        value: 0.4,
      });
      transform.handleGestureEvent({
        type: 'TWO_HAND_ROTATE',
        phase: 'START',
        hand: 'both',
        trackId: 't1+t2',
        timestampEpochMs: 2000,
        score: 0.95,
        position: { x: 0, y: 0, z: 0 },
        value: 0.0,
      });

      // Troca seleção no meio da transformação!
      selection.select('obj-b');

      transform.handleGestureEvent({
        type: 'TWO_HAND_SCALE',
        phase: 'UPDATE',
        hand: 'both',
        trackId: 't1+t2',
        timestampEpochMs: 2040,
        score: 0.95,
        position: { x: 0, y: 0, z: 0 },
        value: 0.6, // 1.5x
      });
      transform.handleGestureEvent({
        type: 'TWO_HAND_ROTATE',
        phase: 'UPDATE',
        hand: 'both',
        trackId: 't1+t2',
        timestampEpochMs: 2040,
        score: 0.95,
        position: { x: 0, y: 0, z: 0 },
        value: 0.5,
      });

      // obj-a recebeu a escala (1.5x), obj-b permaneceu intocado (1.0x) e não-cinemático!
      expect(objA.scale).toBeCloseTo(1.5, 2);
      expect(objB.scale).toBeCloseTo(1.0, 2);
      expect(physics.isBodyKinematicOverride('obj-b')).toBe(false);

      // Cancelamento global libera todas as sessões e restaura obj-a para Dynamic
      transform.cancelAllSessions('tracking-lost');
      expect(transform.arbitrator.listSessions()).toHaveLength(0);
      expect(physics.isBodyKinematicOverride('obj-a')).toBe(false);

      // Remoção de objeto durante sessão ativa também limpa tudo
      selection.select('obj-b');
      transform.handleGestureEvent({
        type: 'TWO_HAND_SCALE',
        phase: 'START',
        hand: 'both',
        trackId: 't1+t2',
        timestampEpochMs: 2500,
        score: 0.95,
        position: { x: 0, y: 0, z: 0 },
        value: 0.4,
      });
      expect(transform.arbitrator.isObjectLocked('obj-b')).toBe(true);
      sceneManager.removeObject('obj-b');
      expect(transform.arbitrator.isObjectLocked('obj-b')).toBe(false);

      selection.dispose();
      cursor.dispose();
      sceneManager.dispose();
      physics.dispose();
      resources.disposeAll();
    });
  });

  describe('5. Integração Real — PhysicsPlaygroundModule, 5 Experiências & 11 Ações Espaciais', () => {
    it('alterna entre as 5 experiências e executa as 11 ações reais diretamente sobre SceneManager/PhysicsWorld', async () => {
      const core = new NexusCore('balanced');
      const playground = new PhysicsPlaygroundModule();
      core.registerPlugin(playground);
      await core.activatePlugin('physics-playground');

      // Todas as 11 ferramentas registradas para o módulo
      expect(core.actions.listDefinitions('physics-playground')).toHaveLength(11);
      expect(playground.sceneManager.registry.count()).toBeGreaterThanOrEqual(5);

      // 1. spawnObject
      const spawned = await core.actions.execute(
        'spawnObject',
        { geometry: 'icosahedron', material: 'glass', color: '#00E5FF', scale: 1.1, x: 0.5, y: 3.0, z: 0 },
        'ai-director',
        { activeModuleId: 'physics-playground' }
      );
      expect(spawned.ok).toBe(true);
      const objId = String(spawned.data?.objectId);
      expect(playground.sceneManager.registry.get(objId)).not.toBeNull();

      // 2. setMaterial
      const matRes = await core.actions.execute(
        'setMaterial',
        { objectId: objId, material: 'metal' },
        'ai-director',
        { activeModuleId: 'physics-playground' }
      );
      expect(matRes.ok).toBe(true);
      expect(playground.sceneManager.registry.get(objId)?.materialPreset).toBe('metal');

      // 3. setObjectColor
      const colRes = await core.actions.execute(
        'setObjectColor',
        { objectId: objId, color: '#F43F5E' },
        'ai-director',
        { activeModuleId: 'physics-playground' }
      );
      expect(colRes.ok).toBe(true);
      expect(playground.sceneManager.registry.get(objId)?.colorHex).toBe('#F43F5E');

      // 4. setObjectScale
      const scRes = await core.actions.execute(
        'setObjectScale',
        { objectId: objId, scale: 1.8 },
        'ai-director',
        { activeModuleId: 'physics-playground' }
      );
      expect(scRes.ok).toBe(true);
      expect(playground.sceneManager.registry.get(objId)?.scale).toBeCloseTo(1.8, 2);

      // 5. setGravity
      const gravRes = await core.actions.execute(
        'setGravity',
        { y: -1.62 },
        'ai-director',
        { activeModuleId: 'physics-playground' }
      );
      expect(gravRes.ok).toBe(true);
      expect(playground.physics.getGravity().y).toBeCloseTo(-1.62, 2);

      // 6. setLightColor
      const lightRes = await core.actions.execute(
        'setLightColor',
        { color: '#8B5CF6' },
        'ai-director',
        { activeModuleId: 'physics-playground' }
      );
      expect(lightRes.ok).toBe(true);
      expect(playground.lighting.getKeyLightColor()).toBe('#8B5CF6');

      // 7 & 8. spawnParticles + setParticleBehavior
      const pbRes = await core.actions.execute(
        'setParticleBehavior',
        { behavior: 'vortex' },
        'ai-director',
        { activeModuleId: 'physics-playground' }
      );
      const spRes = await core.actions.execute(
        'spawnParticles',
        { count: 200, color: '#00E5FF' },
        'ai-director',
        { activeModuleId: 'physics-playground' }
      );
      expect(pbRes.ok).toBe(true);
      expect(spRes.ok).toBe(true);
      expect(playground.particles.getBehavior()).toBe('vortex');

      // 9. applyForce (impulse e continuous)
      const impRes = await core.actions.execute(
        'applyForce',
        { objectId: objId, mode: 'impulse', fx: 0, fy: 6, fz: 0 },
        'ai-director',
        { activeModuleId: 'physics-playground' }
      );
      const contRes = await core.actions.execute(
        'applyForce',
        { objectId: objId, mode: 'continuous', fx: 0, fy: 12, fz: 0, durationMs: 400 },
        'ai-director',
        { activeModuleId: 'physics-playground' }
      );
      expect(impRes.ok).toBe(true);
      expect(contRes.ok).toBe(true);

      // 10. removeObject
      const remRes = await core.actions.execute(
        'removeObject',
        { objectId: objId },
        'ai-director',
        { activeModuleId: 'physics-playground' }
      );
      expect(remRes.ok).toBe(true);
      expect(playground.sceneManager.registry.get(objId)).toBeNull();

      // 11. resetScene
      const rstRes = await core.actions.execute(
        'resetScene',
        {},
        'ai-director',
        { activeModuleId: 'physics-playground' }
      );
      expect(rstRes.ok).toBe(true);
      expect(playground.physics.getGravity().y).toBeCloseTo(-9.81, 2);

      // Alternância entre as 5 experiências
      for (const expId of [
        'particle-field',
        'energy-sphere',
        'gravity-laboratory',
        'orbital-system',
        'object-manipulation',
      ] as const) {
        await playground.switchExperience(expId);
        expect(playground.getExperienceController()?.getActiveId()).toBe(expId);
      }

      // Valida estados da Energy Sphere
      await playground.switchExperience('energy-sphere');
      expect(playground.energySphere.getSphereState()).toBe('DORMANT');
      playground.triggerEnergySphereState('charge');
      expect(playground.energySphere.getSphereState()).toBe('CHARGING');
      playground.triggerEnergySphereState('launch');
      expect(playground.energySphere.getSphereState()).toBe('PROJECTILE');

      // Descarte impede ações após encerramento
      await core.dispose();
      playground.dispose();
      expect(core.actions.listDefinitions('physics-playground')).toHaveLength(0);
    });
  });
});

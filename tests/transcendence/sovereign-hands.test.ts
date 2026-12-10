import { describe, it, expect } from 'vitest';
import { NexusCore } from '../../src/core/NexusCore';
import {
  DEFAULT_HAND_MODEL_URL,
  DEFAULT_MEDIAPIPE_WASM_URL,
  MEDIAPIPE_TASKS_VISION_VERSION,
  VisionWorkerClient,
} from '../../src/core/perception/VisionWorkerClient';
import { SensorRuntimeRegistry } from '../../src/core/perception/SensorRuntimeRegistry';
import { TelemetryEngine } from '../../src/core/telemetry/TelemetryEngine';
import { PhysicsPlaygroundModule } from '../../src/modules/physics-playground/PhysicsPlaygroundModule';
import type { GenesisPowerId } from '../../src/modules/physics-playground/experiences/GenesisFieldExperience';
import type { TelekinesisMode } from '../../src/modules/physics-playground/experiences/TelekinesisExperience';

describe('Operation TRANSCENDENCE 01 — Sovereign Hands (Telekinesis, Genesis Field & Sensor Matrix)', () => {
  it('usa caminhos versionados imutáveis para MediaPipe WASM e modelo .task', () => {
    expect(DEFAULT_MEDIAPIPE_WASM_URL).toBe(`/mediapipe/${MEDIAPIPE_TASKS_VISION_VERSION}/wasm`);
    expect(DEFAULT_HAND_MODEL_URL).toBe(
      `/mediapipe/${MEDIAPIPE_TASKS_VISION_VERSION}/models/hand_landmarker.task`
    );
  });

  it('expõe NEXUS Sensor Matrix com estado real de hands e modalidades futuras marcadas como planned', () => {
    const registry = new SensorRuntimeRegistry();
    const telemetry = new TelemetryEngine();
    const workerDiag = new VisionWorkerClient().getDiagnostics();

    const matrix = registry.buildMatrix({
      telemetry: telemetry.getSnapshot(),
      workerDiag: { ...workerDiag, state: 'ready', delegateUsed: 'GPU', framesProcessed: 12 },
      cameraActive: true,
      isTestPlayback: false,
    });

    const hands = matrix.find((m) => m.modality === 'hands');
    expect(hands?.state).toBe('producing');
    expect(hands?.delegate).toBe('GPU');

    const plannedModalities = matrix.filter((m) => m.modality !== 'hands');
    expect(plannedModalities.length).toBeGreaterThanOrEqual(6);
    for (const mod of plannedModalities) {
      expect(mod.state).toBe('planned');
    }
  });

  it('executa NEXUS Telekinesis (4 modos + pulsos físicos Rapier + cancelamento seguro)', async () => {
    const core = new NexusCore('balanced');
    const playground = new PhysicsPlaygroundModule();
    core.registerPlugin(playground);
    await core.activatePlugin('physics-playground');
    await playground.switchExperience('telekinesis');

    expect(playground.getExperienceController()?.getActiveId()).toBe('telekinesis');
    expect(playground.sceneManager.registry.count()).toBeGreaterThanOrEqual(6);

    for (const mode of ['precision-grab', 'multi-suspend', 'orbital-ring', 'force-wave'] as TelekinesisMode[]) {
      playground.telekinesis.setMode(mode);
      expect(playground.telekinesis.getMode()).toBe(mode);
      playground.getExperienceController()?.update(1 / 60, null);
      playground.physics.step(1 / 60);
    }

    playground.triggerTelekinesisPulse('repel');
    expect(playground.physics.forceFields.listActive().length).toBeGreaterThanOrEqual(1);

    await core.dispose();
    playground.dispose();
  });

  it('executa NEXUS Genesis Field com os 7 poderes procedurais e integração física real', async () => {
    const core = new NexusCore('balanced');
    const playground = new PhysicsPlaygroundModule();
    core.registerPlugin(playground);
    await core.activatePlugin('physics-playground');
    await playground.switchExperience('genesis-field');

    expect(playground.getExperienceController()?.getActiveId()).toBe('genesis-field');
    expect(playground.sceneManager.registry.count()).toBeGreaterThanOrEqual(4);

    const powers: GenesisPowerId[] = [
      'energy-core',
      'energy-beam',
      'force-pulse',
      'gravity-well',
      'energy-shield',
      'spatial-portal',
      'lightning-field',
    ];

    for (const p of powers) {
      playground.setGenesisPower(p);
      expect(playground.genesisField.getActivePower()).toBe(p);
      playground.getExperienceController()?.update(1 / 60, null);
      playground.triggerGenesisPowerAction();
      playground.physics.step(1 / 60);
    }

    // Gravity well cria campo radial contínuo real no ForceFieldManager
    playground.setGenesisPower('gravity-well');
    playground.getExperienceController()?.update(1 / 60, null);
    expect(
      playground.physics.forceFields.listActive().some((f) => f.id === 'genesis-gravity-well')
    ).toBe(true);

    await core.dispose();
    playground.dispose();
  });
});

import { describe, it, expect, vi, afterEach } from 'vitest';
import { SensorManager } from '../../src/core/sensors/SensorManager';
import { TelemetryEngine } from '../../src/core/telemetry/TelemetryEngine';
import { ActionRegistry } from '../../src/core/actions/ActionRegistry';
import { PerformanceManager } from '../../src/core/performance/PerformanceManager';
import { NexusCore } from '../../src/core/NexusCore';
import { OneEuroFilter } from '../../src/core/fusion/OneEuroFilter';
import { SensorFusionEngine } from '../../src/core/fusion/SensorFusionEngine';
import { InteractionEngine } from '../../src/core/interaction/InteractionEngine';
import { buildSyntheticHandLandmarks } from '../../src/core/perception/TestPlaybackProvider';
import { aspectCorrectedDistance2D, displayNormalizedToInteractionXY } from '../../src/core/contracts';
import { ManipulationStage } from '../../src/perception-lab/ManipulationStage';

describe('NEXUS — Operação Foundation Hardening & Pipeline Completo', () => {
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'navigator', { value: originalNavigator, configurable: true });
  });

  describe('2.1 SensorManager — Concorrência, Cancelamento e Descarte', () => {
    it('NÃO ativa câmera se stopCamera() for chamado enquanto getUserMedia estiver pendente e encerra stream obsoleta', async () => {
      let resolveGUM!: (stream: MediaStream) => void;
      const pending = new Promise<MediaStream>((res) => {
        resolveGUM = res;
      });
      const stopTrack = vi.fn();
      const fakeStream = {
        getTracks: () => [{ stop: stopTrack, onended: null }],
        getVideoTracks: () => [{ stop: stopTrack, onended: null, getSettings: () => ({ width: 640, height: 360 }) }],
      } as unknown as MediaStream;

      Object.defineProperty(globalThis, 'navigator', {
        value: { mediaDevices: { getUserMedia: vi.fn(() => pending) } },
        configurable: true,
      });

      const sm = new SensorManager();
      const startPromise = sm.startCamera();
      expect(sm.getStatus().cameraPhase).toBe('initializing');

      sm.stopCamera();
      resolveGUM(fakeStream);
      const returned = await startPromise;

      expect(returned).toBeNull();
      expect(stopTrack).toHaveBeenCalledTimes(1);
      expect(sm.getStatus().cameraActive).toBe(false);
      expect(sm.getActiveVideoStream()).toBeNull();
    });

    it('trata chamadas concorrentes de startCamera descartando a primeira stream', async () => {
      let resolveFirst!: (s: MediaStream) => void;
      let resolveSecond!: (s: MediaStream) => void;
      const stopFirst = vi.fn();
      const stopSecond = vi.fn();
      const stream1 = {
        getTracks: () => [{ stop: stopFirst, onended: null }],
        getVideoTracks: () => [{ stop: stopFirst, onended: null, getSettings: () => ({}) }],
      } as unknown as MediaStream;
      const stream2 = {
        getTracks: () => [{ stop: stopSecond, onended: null }],
        getVideoTracks: () => [{ stop: stopSecond, onended: null, getSettings: () => ({ width: 640, height: 360 }) }],
      } as unknown as MediaStream;

      const getUserMedia = vi
        .fn()
        .mockReturnValueOnce(new Promise<MediaStream>((r) => (resolveFirst = r)))
        .mockReturnValueOnce(new Promise<MediaStream>((r) => (resolveSecond = r)));

      Object.defineProperty(globalThis, 'navigator', {
        value: { mediaDevices: { getUserMedia } },
        configurable: true,
      });

      const sm = new SensorManager();
      const p1 = sm.startCamera();
      const p2 = sm.startCamera();
      resolveSecond(stream2);
      resolveFirst(stream1);

      expect(await p1).toBeNull();
      expect(await p2).toBe(stream2);
      expect(stopFirst).toHaveBeenCalledTimes(1);
      expect(stopSecond).not.toHaveBeenCalled();

      await sm.disposeAll();
      await sm.disposeAll();
      expect(stopSecond).toHaveBeenCalledTimes(1);
    });

    it('detecta encerramento externo do microfone (track.onended)', async () => {
      const audioTrack = { stop: vi.fn(), onended: null as null | (() => void) };
      const micStream = {
        getTracks: () => [audioTrack],
        getAudioTracks: () => [audioTrack],
      } as unknown as MediaStream;

      Object.defineProperty(globalThis, 'navigator', {
        value: { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(micStream) } },
        configurable: true,
      });

      const sm = new SensorManager();
      await sm.startMicrophone();
      expect(sm.getStatus().microphoneActive).toBe(true);

      audioTrack.onended?.();
      expect(sm.getStatus().microphoneActive).toBe(false);
      expect(sm.getStatus().lastError).toMatch(/microfone/i);
    });
  });

  describe('2.2 TelemetryEngine — Sensores reais vs solicitados & Expiração', () => {
    it('NÃO marca sensor solicitado como ativo e expira FPS quando o fluxo para', () => {
      const tel = new TelemetryEngine({ metricTtlMs: 1000 });
      tel.setRequestedSensors(['hands']);
      const snapBefore = tel.getSnapshot(2000);
      expect(snapBefore.requestedSensors).toEqual(['hands']);
      expect(snapBefore.activeSensors).toEqual([]);

      tel.recordInferenceSample({
        inferenceTimeMs: 12,
        internalProcessingLatencyMs: 1.2,
        browserFrameToInteractionLatencyMs: 18,
        handsDetected: 1,
        landmarksCount: 21,
        nowEpochMs: 2000,
      });
      tel.recordInferenceSample({
        inferenceTimeMs: 12,
        internalProcessingLatencyMs: 1.2,
        browserFrameToInteractionLatencyMs: 18,
        handsDetected: 1,
        landmarksCount: 21,
        nowEpochMs: 2050,
      });

      expect(tel.getSnapshot(2100).inferenceFps).toBeCloseTo(20, 0);
      const expired = tel.getSnapshot(3500);
      expect(expired.isInferenceStreamStale).toBe(true);
      expect(expired.inferenceFps).toBeNull();
      expect(expired.handsDetected).toBe(0);
    });
  });

  describe('2.3 ActionRegistry — Prototype Pollution & Validação Estrita', () => {
    it('rejeita toString, __proto__, constructor, entradas inválidas e cores malformadas', async () => {
      const reg = new ActionRegistry();
      reg.register({
        name: 'setObjectColor',
        moduleId: 'physics',
        description: 'Cor do objeto',
        parameters: {
          color: { type: 'color', description: 'Hex', required: true },
        },
        execute: () => ({ ok: true, message: 'ok' }),
      });

      const protoAttack = await reg.execute('setObjectColor', { color: '#00E5FF', toString: 'evil' }, 'ai-director');
      expect(protoAttack.ok).toBe(false);

      const badInput = await reg.execute('setObjectColor', ['not-an-object'], 'ai-director');
      expect(badInput.ok).toBe(false);

      const badColor = await reg.execute('setObjectColor', { color: 'javascript:alert(1)' }, 'ai-director');
      expect(badColor.ok).toBe(false);

      const wrongModule = await reg.execute(
        'setObjectColor',
        { color: '#00E5FF' },
        'ai-director',
        { activeModuleId: 'other-module' }
      );
      expect(wrongModule.ok).toBe(false);

      const valid = await reg.execute(
        'setObjectColor',
        { color: '#00e5ff' },
        'ai-director',
        { activeModuleId: 'physics' }
      );
      expect(valid.ok).toBe(true);
    });
  });

  describe('2.4 PerformanceManager — Degradação Monotônica e Separação de Gargalos', () => {
    it('NUNCA aumenta valores customizados baixos durante sobrecarga e respeita NaN/Infinity', () => {
      const pm = new PerformanceManager('balanced', { minAdaptationIntervalMs: 0 });
      pm.updateCustom({
        targetInferenceFps: 5,
        maxParticles: 100,
        pixelRatioCap: 0.75,
        shadowsEnabled: false,
        postProcessingEnabled: false,
      });

      for (let i = 0; i < 4; i++) {
        pm.evaluateAdaptation({ renderFps: 15, inferenceTimeMs: 250 }, 1000 + i * 5000);
      }

      const p = pm.getProfile();
      expect(p.targetInferenceFps).toBeLessThanOrEqual(5);
      expect(p.maxParticles).toBeLessThanOrEqual(100);
      expect(p.pixelRatioCap).toBeLessThanOrEqual(0.75);

      const beforeSanitize = pm.getProfile();
      pm.updateCustom({ targetInferenceFps: Number.NaN, maxParticles: Number.POSITIVE_INFINITY });
      expect(pm.getProfile().targetInferenceFps).toBe(beforeSanitize.targetInferenceFps);
      expect(pm.getProfile().maxParticles).toBe(beforeSanitize.maxParticles);
    });
  });

  describe('2.6 NexusCore — Ativação Transacional e Rollback de Plugin', () => {
    it('faz rollback completo quando onActivate lança erro e remove ações registradas', async () => {
      const core = new NexusCore('balanced');
      core.registerPlugin({
        id: 'broken-mod',
        name: 'Broken',
        description: 'Falha no onActivate',
        status: 'implemented',
        requiredSensors: ['hands'],
        onActivate: (c) => {
          c.actions.register({
            name: 'orphanAction',
            moduleId: 'broken-mod',
            description: 'Não pode sobreviver ao rollback',
            parameters: {},
            execute: () => ({ ok: true, message: 'ok' }),
          });
          throw new Error('Falha deliberada na ativação');
        },
      });

      await expect(core.activatePlugin('broken-mod')).rejects.toThrow(/Falha deliberada/);
      expect(core.getActivePluginId()).toBeNull();
      expect(core.getLifecycleState()).toBe('idle');
      expect(core.actions.listDefinitions()).toHaveLength(0);
      expect(core.telemetry.getSnapshot().activeSensors).toEqual([]);
    });
  });

  describe('Etapas 02 & 03 — One Euro, Sincronização Temporal, Colisão de Lateralidade, FSM e Watchdog', () => {
    it('OneEuroFilter reduz jitter de alta frequência e reseta após interrupção longa', () => {
      const f = new OneEuroFilter({ minCutoff: 1.0, beta: 0.2, maxGapSec: 0.5 });
      const samples = [0.5, 0.52, 0.48, 0.51, 0.49, 0.52, 0.48];
      const filtered = samples.map((v, i) => f.filter(v, 1 + i * 0.033));
      const rawVar = samples.reduce((acc, v) => acc + (v - 0.5) ** 2, 0);
      const filtVar = filtered.reduce((acc, v) => acc + (v - 0.5) ** 2, 0);
      expect(filtVar).toBeLessThan(rawVar);
      expect(f.filter(0.95, 5.0)).toBeCloseTo(0.95, 5);
    });

    it('rejeita frames duplicados/fora de ordem e calcula distância corrigida por aspect ratio', () => {
      const fusion = new SensorFusionEngine();
      const lm = buildSyntheticHandLandmarks({ cx: 0.5, cy: 0.5 });

      const r1 = fusion.ingest({
        frameId: 1,
        sourceImageWidth: 640,
        sourceImageHeight: 360,
        browserFrameAcquiredEpochMs: 1000,
        inferenceStartEpochMs: 1001,
        inferenceEndEpochMs: 1010,
        hands: [{ handedness: 'right', handednessScore: 0.9, landmarks: lm, worldLandmarks: null }],
      });
      expect(r1.accepted).toBe(true);

      const dup = fusion.ingest({
        frameId: 2,
        sourceImageWidth: 640,
        sourceImageHeight: 360,
        browserFrameAcquiredEpochMs: 1000,
        inferenceStartEpochMs: 1001,
        inferenceEndEpochMs: 1010,
        hands: [],
      });
      expect(dup.reason).toBe('duplicate');

      const ooo = fusion.ingest({
        frameId: 3,
        sourceImageWidth: 640,
        sourceImageHeight: 360,
        browserFrameAcquiredEpochMs: 950,
        inferenceStartEpochMs: 951,
        inferenceEndEpochMs: 960,
        hands: [],
      });
      expect(ooo.reason).toBe('out-of-order');

      expect(aspectCorrectedDistance2D(0, 0, 0.5, 0, 16 / 9)).toBeCloseTo((0.5 * 16) / 9, 4);
      expect(displayNormalizedToInteractionXY(1, 0)).toEqual({ x: 1, y: 1 });
    });

    it('desempata colisão de lateralidade quando o modelo classifica ambas as mãos com o mesmo rótulo', () => {
      const fusion = new SensorFusionEngine({ mirrorHorizontal: true });
      // raw cx=0.75 -> display x=0.25 (esquerda na tela espelhada)
      // raw cx=0.25 -> display x=0.75 (direita na tela espelhada)
      const lmLeftOnScreen = buildSyntheticHandLandmarks({ cx: 0.75, cy: 0.5 });
      const lmRightOnScreen = buildSyntheticHandLandmarks({ cx: 0.25, cy: 0.5 });

      const ing = fusion.ingest({
        frameId: 1,
        sourceImageWidth: 640,
        sourceImageHeight: 360,
        browserFrameAcquiredEpochMs: 2000,
        inferenceStartEpochMs: 2001,
        inferenceEndEpochMs: 2008,
        hands: [
          { handedness: 'left', handednessScore: 0.7, landmarks: lmLeftOnScreen, worldLandmarks: null },
          { handedness: 'left', handednessScore: 0.65, landmarks: lmRightOnScreen, worldLandmarks: null },
        ],
      });

      expect(ing.accepted).toBe(true);
      expect(ing.frame!.hands.list).toHaveLength(2);
      expect(ing.frame!.hands.left).not.toBeNull();
      expect(ing.frame!.hands.right).not.toBeNull();
      expect(ing.frame!.hands.left!.trackId).not.toBe(ing.frame!.hands.right!.trackId);
      expect(
        ing.frame!.hands.left!.handednessDisambiguated ||
          ing.frame!.hands.right!.handednessDisambiguated
      ).toBe(true);
    });

    it('reconhece PINCH com debounce/histerese, mede activeDurationMs, manipula objeto e cancela via Watchdog', () => {
      const fusion = new SensorFusionEngine({ mirrorHorizontal: true });
      const interaction = new InteractionEngine({ watchdogTimeoutMs: 300 });
      const stage = new ManipulationStage(100);

      let started = false;
      for (let i = 0; i < 4; i++) {
        const t = 5000 + i * 35;
        const lm = buildSyntheticHandLandmarks({ cx: 0.5 + i * 0.03, cy: 0.5, pinchAmount: 0.96 });
        const ing = fusion.ingest(
          {
            frameId: i + 1,
            sourceImageWidth: 640,
            sourceImageHeight: 360,
            browserFrameAcquiredEpochMs: t,
            inferenceStartEpochMs: t + 1,
            inferenceEndEpochMs: t + 8,
            hands: [{ handedness: 'left', handednessScore: 0.95, landmarks: lm, worldLandmarks: null }],
          },
          true
        );
        const events = interaction.processFrame(ing.frame!);
        for (const ev of events) {
          stage.handleGestureEvent(ev);
          if (ev.type === 'PINCH' && ev.phase === 'START') started = true;
        }
      }

      expect(started).toBe(true);
      expect(stage.artifact.grabbedByTrackId).not.toBeNull();

      const pinchSnap = interaction
        .getGestureSnapshots()
        .find((s) => s.type === 'PINCH' && s.fsmState === 'ACTIVE');
      expect(pinchSnap).toBeDefined();
      expect(pinchSnap!.activeDurationMs).toBeGreaterThan(0);

      const watchdogEvents = interaction.checkWatchdog(5600);
      for (const ev of watchdogEvents) stage.handleGestureEvent(ev);

      expect(watchdogEvents.some((e) => e.phase === 'CANCEL' && e.reason === 'watchdog-timeout')).toBe(true);
      expect(stage.artifact.grabbedByTrackId).toBeNull();
    });
  });
});

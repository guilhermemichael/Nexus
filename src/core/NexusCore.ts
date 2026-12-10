import type {
  CoreLifecycleState,
  ExperiencePlugin,
  InteractionEngine,
  NexusCore as INexusCore,
  NexusFrame,
  PerformancePresetId,
  PerformanceProfile,
  RawPerceptionResult,
  SensorFusionEngine,
} from './contracts';
import { NexusEventBus } from './events/NexusEventBus';
import { TelemetryEngine } from './telemetry/TelemetryEngine';
import { PerformanceManager } from './performance/PerformanceManager';
import { SensorManager } from './sensors/SensorManager';
import { ActionRegistry } from './actions/ActionRegistry';
import { sharedClock } from './time/Clock';

export class NexusCore implements INexusCore {
  readonly events: NexusEventBus;
  readonly sensors: SensorManager;
  readonly telemetry: TelemetryEngine;
  readonly actions: ActionRegistry;

  private readonly performanceManager: PerformanceManager;
  private readonly plugins = new Map<string, ExperiencePlugin>();
  private activePluginId: string | null = null;
  private pendingPluginId: string | null = null;
  private activationGen = 0;
  private lifecycleState: CoreLifecycleState = 'idle';

  private fusionEngine: SensorFusionEngine | null = null;
  private interactionEngine: InteractionEngine | null = null;
  private previousTracks = new Map<string, { hand: 'left' | 'right' }>();

  constructor(initialPreset: Exclude<PerformancePresetId, 'custom'> = 'balanced') {
    this.events = new NexusEventBus(250);
    this.telemetry = new TelemetryEngine();
    this.performanceManager = new PerformanceManager(initialPreset);

    this.sensors = new SensorManager({
      onStatusChange: (snapshot) => {
        this.events.emit('sensor:status', snapshot);
        if (snapshot.cameraPhase === 'initializing') {
          this.telemetry.setSensorState('hands', 'awaiting-permission');
        } else if (snapshot.cameraActive) {
          this.telemetry.setSensorState('hands', 'active');
        } else if (snapshot.cameraPermission === 'denied') {
          this.telemetry.setSensorState('hands', 'unavailable');
        } else if (snapshot.lastError) {
          this.telemetry.setSensorState('hands', 'error');
        } else {
          this.telemetry.setSensorState('hands', 'available');
        }
      },
    });

    this.actions = new ActionRegistry({
      onExecuted: (entry) => this.events.emit('action:executed', entry),
    });

    this.events.on('system:error', (err) => {
      this.telemetry.recordError(err.source, err.message);
    });
  }

  getLifecycleState(): CoreLifecycleState {
    return this.lifecycleState;
  }

  private isDisposed(): boolean {
    return this.lifecycleState === 'disposed';
  }

  getPerformanceProfile(): PerformanceProfile {
    return this.performanceManager.getProfile();
  }

  setPerformancePreset(presetId: PerformancePresetId): void {
    const next = this.performanceManager.setPreset(presetId);
    this.events.emit('performance:profile-changed', next);
  }

  updateCustomPerformance(partial: Partial<PerformanceProfile>): void {
    const next = this.performanceManager.updateCustom(partial);
    this.events.emit('performance:profile-changed', next);
  }

  registerPlugin(plugin: ExperiencePlugin): void {
    if (this.lifecycleState === 'disposed') return;
    this.plugins.set(plugin.id, plugin);
  }

  listPlugins(): readonly ExperiencePlugin[] {
    return Array.from(this.plugins.values());
  }

  async activatePlugin(pluginId: string): Promise<void> {
    if (this.lifecycleState === 'disposed') {
      throw new Error('NexusCore já foi encerrado.');
    }
    if (this.lifecycleState === 'activating' || this.lifecycleState === 'deactivating') {
      throw new Error(`Transição concorrente bloqueada durante estado "${this.lifecycleState}".`);
    }

    const next = this.plugins.get(pluginId);
    if (!next) throw new Error(`Plugin não registrado: "${pluginId}"`);
    if (next.status !== 'implemented') {
      throw new Error(`Módulo "${next.name}" está planejado e ainda não foi implementado.`);
    }
    if (this.activePluginId === pluginId) return;

    const myGen = ++this.activationGen;
    const previousId = this.activePluginId;
    this.lifecycleState = 'activating';
    this.pendingPluginId = pluginId;

    try {
      if (previousId) {
        const cancelEvents = this.interactionEngine?.cancelAll(
          sharedClock.nowEpochMs(),
          'module-switch'
        );
        cancelEvents?.forEach((e) => this.events.emit('gesture:event', e));
        this.actions.unregisterByModule(previousId);
        try {
          await this.plugins.get(previousId)?.onDeactivate?.(this);
        } catch (err) {
          this.events.emit('system:error', {
            source: `Plugin.onDeactivate(${previousId})`,
            message: err instanceof Error ? err.message : String(err),
            timestampEpochMs: sharedClock.nowEpochMs(),
          });
        }
        this.activePluginId = null;
      }

      if (this.isDisposed() || myGen !== this.activationGen) {
        return;
      }

      await next.onActivate?.(this);

      // Proteção contra dispose() ou invalidação geracional durante onActivate() assíncrono
      if (this.isDisposed() || myGen !== this.activationGen) {
        this.actions.unregisterByModule(pluginId);
        try {
          await next.onDeactivate?.(this);
        } catch {
          // rollback seguro pós-descarte
        }
        return;
      }

      this.pendingPluginId = null;
      this.activePluginId = pluginId;
      this.lifecycleState = 'active';
      this.telemetry.setRequestedSensors(next.requiredSensors);
      this.events.emit('module:changed', { previousId, activeId: pluginId });
    } catch (err) {
      this.pendingPluginId = null;
      this.actions.unregisterByModule(pluginId);
      this.activePluginId = null;
      if (!this.isDisposed()) {
        this.lifecycleState = 'idle';
      }
      this.telemetry.setRequestedSensors([]);
      this.events.emit('system:error', {
        source: `Plugin.onActivate(${pluginId})`,
        message: err instanceof Error ? err.message : String(err),
        timestampEpochMs: sharedClock.nowEpochMs(),
      });
      throw err;
    }
  }

  async deactivateActivePlugin(): Promise<void> {
    if (!this.activePluginId || this.lifecycleState === 'disposed') return;
    if (this.lifecycleState === 'activating' || this.lifecycleState === 'deactivating') {
      throw new Error(`Transição concorrente bloqueada durante estado "${this.lifecycleState}".`);
    }

    const prevId = this.activePluginId;
    this.lifecycleState = 'deactivating';
    try {
      const cancelEvents = this.interactionEngine?.cancelAll(
        sharedClock.nowEpochMs(),
        'module-switch'
      );
      cancelEvents?.forEach((e) => this.events.emit('gesture:event', e));
      this.actions.unregisterByModule(prevId);
      await this.plugins.get(prevId)?.onDeactivate?.(this);
    } finally {
      this.activePluginId = null;
      this.lifecycleState = 'idle';
      this.telemetry.setRequestedSensors([]);
      this.events.emit('module:changed', { previousId: prevId, activeId: null });
    }
  }

  getActivePluginId(): string | null {
    return this.activePluginId;
  }

  attachFusionEngine(fusion: SensorFusionEngine): void {
    this.fusionEngine = fusion;
  }

  attachInteractionEngine(interaction: InteractionEngine): void {
    this.interactionEngine = interaction;
  }

  ingestRawPerception(raw: RawPerceptionResult, isTestPlayback = false): NexusFrame | null {
    if (this.lifecycleState === 'disposed' || !this.fusionEngine) return null;

    const internalStart = sharedClock.nowEpochMs();
    const ingestion = this.fusionEngine.ingest(raw, isTestPlayback);

    if (!ingestion.accepted || !ingestion.frame) {
      this.telemetry.recordResultRejected();
      return null;
    }

    const frame = ingestion.frame;

    const currentTracks = new Map<string, { hand: 'left' | 'right' }>();
    for (const h of frame.hands.list) {
      if (h.provenance !== 'unavailable') {
        currentTracks.set(h.trackId, { hand: h.handedness });
      }
    }

    for (const [trackId, meta] of this.previousTracks.entries()) {
      if (!currentTracks.has(trackId)) {
        this.events.emit('tracking:lost', {
          hand: meta.hand,
          trackId,
          timestampEpochMs: frame.temporal.fusionCompleteEpochMs,
        });
      }
    }
    for (const [trackId, meta] of currentTracks.entries()) {
      if (!this.previousTracks.has(trackId)) {
        this.events.emit('tracking:recovered', {
          hand: meta.hand,
          trackId,
          timestampEpochMs: frame.temporal.fusionCompleteEpochMs,
        });
      }
    }
    this.previousTracks = currentTracks;

    let activeGestureNames: string[] = [];
    if (this.interactionEngine) {
      const gestureEvents = this.interactionEngine.processFrame(frame);
      for (const evt of gestureEvents) {
        this.events.emit('gesture:event', evt);
      }
      activeGestureNames = this.interactionEngine
        .getGestureSnapshots()
        .filter((s) => s.fsmState === 'ACTIVE')
        .map((s) => `${s.type}:${s.hand}`);
    }

    const internalEnd = sharedClock.nowEpochMs();
    const inferenceTimeMs = Math.max(0, raw.inferenceEndEpochMs - raw.inferenceStartEpochMs);
    const internalProcessingLatencyMs = Math.max(0, internalEnd - internalStart);
    const browserFrameToInteractionLatencyMs = Math.max(
      0,
      internalEnd - raw.browserFrameAcquiredEpochMs
    );

    this.telemetry.setTelemetrySource(isTestPlayback ? 'test-playback' : 'live-webcam');
    if (!isTestPlayback) {
      this.telemetry.setSensorState('hands', 'producing');
    }

    this.telemetry.recordInferenceSample({
      inferenceTimeMs,
      internalProcessingLatencyMs,
      browserFrameToInteractionLatencyMs,
      handsDetected: frame.tracking.handsDetectedCount,
      landmarksCount: frame.tracking.totalLandmarksCount,
      nowEpochMs: internalEnd,
    });
    this.telemetry.updateRuntimeStatus({ activeGestures: activeGestureNames });
    this.events.emit('frame:updated', frame);

    if (this.activePluginId) {
      try {
        this.plugins.get(this.activePluginId)?.onFrame?.(frame);
      } catch (err) {
        this.events.emit('system:error', {
          source: `Plugin.onFrame(${this.activePluginId})`,
          message: err instanceof Error ? err.message : String(err),
          timestampEpochMs: sharedClock.nowEpochMs(),
        });
      }
    }

    return frame;
  }

  tickWatchdog(nowEpochMs = sharedClock.nowEpochMs()): void {
    if (this.lifecycleState === 'disposed' || !this.interactionEngine) return;
    const cancelled = this.interactionEngine.checkWatchdog(nowEpochMs);
    for (const evt of cancelled) {
      this.events.emit('gesture:event', evt);
    }
    if (cancelled.length > 0) {
      this.telemetry.updateRuntimeStatus({ activeGestures: [] });
    }
  }

  evaluateAdaptivePerformance(nowEpochMs = sharedClock.nowEpochMs()): void {
    const snap = this.telemetry.getSnapshot(nowEpochMs);
    const adjusted = this.performanceManager.evaluateAdaptation(
      {
        renderFps: snap.renderFps,
        inferenceTimeMs: snap.inferenceTimeMs,
        internalProcessingLatencyMs: snap.internalProcessingLatencyMs,
      },
      nowEpochMs
    );
    if (adjusted) {
      this.events.emit('performance:profile-changed', adjusted);
    }
  }

  async dispose(): Promise<void> {
    if (this.lifecycleState === 'disposed') return;
    this.activationGen++;
    const toCleanup = new Set<string>();
    if (this.activePluginId) toCleanup.add(this.activePluginId);
    if (this.pendingPluginId) toCleanup.add(this.pendingPluginId);

    this.lifecycleState = 'disposed';
    this.activePluginId = null;
    this.pendingPluginId = null;

    try {
      const cancelled = this.interactionEngine?.cancelAll(
        sharedClock.nowEpochMs(),
        'module-switch'
      );
      cancelled?.forEach((e) => this.events.emit('gesture:event', e));
    } catch {
      // ignora durante shutdown
    }

    for (const pid of toCleanup) {
      this.actions.unregisterByModule(pid);
      try {
        await this.plugins.get(pid)?.onDeactivate?.(this);
      } catch {
        // garante continuidade do shutdown mesmo sob exceção no plugin
      }
    }

    try {
      this.fusionEngine?.reset();
      this.interactionEngine?.reset();
    } finally {
      await this.sensors.disposeAll();
      this.previousTracks.clear();
      this.events.removeAllListeners();
    }
  }
}
